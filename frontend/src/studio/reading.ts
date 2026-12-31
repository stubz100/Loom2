// proto05 wave 3, step 3b (D300): a reading of a picture's people (orchestrator/loom2/people.py) turned into an arrangement — how far the
// camera looks down and how high it stands, where everybody is, and their pose on loom2's own figure. Pure maths: no store, no DOM.
//
// A reading is in the camera's space: metres, x to the right, y up, z towards the camera, which is at 0 and looks along −z. The camera's tilt
// turns it upright; then everybody's bones go through the maths a library motion goes through (suites/stage/motion/retarget.ts).
import * as THREE from 'three'
import type { components } from '../api/schema'
import { bodyDims, type Body } from '../suites/stage/body'
import type { Joint } from '../suites/stage/builders'
import { poseContact } from '../suites/stage/motion/contact'
import { feetExtra, poseOf, restOf, type Part, type Rest, type Snap } from '../suites/stage/motion/retarget'

export type PeopleRead = components['schemas']['PeopleRead']
export type FromPicture = components['schemas']['FromPicture']
type AsRead = components['schemas']['AsRead']
type Bones = Record<string, number[]>
/** Somebody of the picture, by their number in the reading, and who they are: a member of the cast, or nobody known (null). */
export interface Chosen { n: number; member: string | null; version: string | null; body: Body | null }
export interface Framing { x: number; y: number; width: number }
/** What the author said about the camera; null: as read. `floor`: everybody stands on it, whatever the reading says. */
export interface Given { tilt: number | null; height: number | null; floor: boolean }

const UP = new THREE.Vector3(0, 1, 0), RIGHT = new THREE.Vector3(1, 0, 0)
const FILM = 36                                           // a lens is said for a picture this wide
const ANKLE = 0.074, BALL = 0.021                         // the reading's body at rest: how high an ankle and a ball of the foot are over the floor
// how far each hint of the camera's tilt is off, in degrees (six keyframes whose camera is known, 2026-12-30): somebody standing leans a little, a
// foot is seldom flat, and a floor is known as well as its people are far apart
const STANDS = 6, SOLES = 12, LEVEL = 30, FLOOR_M = 0.08, FLOOR_GUESS_M = 0.25                                        // … much less well when nobody's height is known
/** Somebody whose height nobody said is as tall as the floor under their feet makes them, a child or a giant. */
const SMALLEST = 0.5, TALLEST = 1.4
const deg = THREE.MathUtils.radToDeg, rad = THREE.MathUtils.degToRad
/** Somebody who looks straight ahead is read with the head 8° down (eight heads of the six keyframes, 6° to 15°). */
const LEVEL_HEAD = new THREE.Quaternion().setFromAxisAngle(RIGHT, -rad(8))
const round = (v: number, n: number) => Math.round(v * 10 ** n) / 10 ** n || 0

const at = (b: Bones, k: string) => new THREE.Vector3(b[k][0], b[k][1], b[k][2])
const turned = (b: Bones, k: string) => new THREE.Quaternion(b[k][3], b[k][4], b[k][5], b[k][6])
const middle = (b: Bones, a: string, c: string) => at(b, a).add(at(b, c)).multiplyScalar(0.5)
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
/** From the camera's space into the room's, for a camera that looks down by so many degrees. */
const upright = (tilt: number) => new THREE.Quaternion().setFromAxisAngle(RIGHT, -rad(tilt))

const SPINE: [string, string, string][] = [['spineBase', 'neck', 'chest'], ['neck', 'head', 'neck']]                       // from, to, the bone they turn with
/** The bones as the pose maths takes them, turned by `q`. The figure's trunk, neck and head stand straight up one over the other; the reading's
 *  neck leans 17° forward at rest and its trunk 4°. So their lines are given as they are away from rest, or everybody would stoop. */
function snap(b: Bones, rest: Bones, q: THREE.Quaternion): Snap {
  const pos = {} as Snap['pos'], rot = {} as Snap['rot']
  for (const k of Object.keys(b)) if (!k.endsWith('_toe')) { pos[k as Part] = at(b, k).applyQuaternion(q); rot[k as Part] = q.clone().multiply(turned(b, k)) }
  for (const [from, to, bone] of SPINE) {
    const line = at(b, to).sub(at(b, from)), away = turned(b, bone).multiply(turned(rest, bone).invert()), straight = new THREE.Quaternion().setFromUnitVectors(at(rest, to).sub(at(rest, from)).normalize(), UP)
    pos[to as Part] = line.applyQuaternion(away.clone().multiply(straight).multiply(away.clone().invert())).applyQuaternion(q).add(pos[from as Part])
  }
  if (b !== rest) rot.head = q.clone().multiply(turned(b, 'head')).multiply(turned(rest, 'head').invert()).multiply(LEVEL_HEAD).multiply(turned(rest, 'head'))
  return { pos, rot, toe: { r: b.r_toe ? q.clone().multiply(turned(b, 'r_toe')) : null, l: b.l_toe ? q.clone().multiply(turned(b, 'l_toe')) : null } }
}

/** A leg and the trunk, in metres: what somebody's size is measured by, however they stand or sit. */
function reach(b: Bones): number {
  const leg = (['r', 'l'] as const).reduce((s, x) => s + at(b, `${x}_thigh`).distanceTo(at(b, `${x}_calf`)) + at(b, `${x}_calf`).distanceTo(at(b, `${x}_foot`)), 0) / 2
  return leg + middle(b, 'r_upper', 'l_upper').distanceTo(middle(b, 'r_thigh', 'l_thigh'))
}
/** How much larger or smaller somebody is than the reading took them for: it says how much farther away or nearer they are. */
export function sizeOf(read: PeopleRead, c: Chosen): number {
  const tall = c.body ? c.body.height_m : bodyDims(null).top, rest = at(read.rest, 'head').y + 0.2                 // the reading's body: the head's pivot, and what is above it
  const share = reach(read.people[c.n].now) / reach(read.rest)
  return tall / (rest * share)
}

/** The lowest points of somebody's feet: under the ankles and under the balls, turned as the feet are. */
function soles(read: PeopleRead, b: Bones, q: THREE.Quaternion): THREE.Vector3[] {
  return ['r_foot', 'l_foot', 'r_toe', 'l_toe'].filter((k) => b[k]).map((k) => {
    const away = turned(b, k).multiply(turned(read.rest, k).invert())
    return at(b, k).add(new THREE.Vector3(0, k.endsWith('foot') ? -ANKLE : -BALL, 0).applyQuaternion(away)).applyQuaternion(q)
  })
}

/** How far the camera looks down, by everybody chosen: those who stand are upright, soles lie on the floor, and one floor carries them all. */
export function tiltOf(read: PeopleRead, who: Chosen[]): number {
  const hints: [number, number][] = [[0, LEVEL]]                                                                      // [degrees, how far off it may be]
  const leans = (v: THREE.Vector3) => deg(Math.atan2(v.z, v.y))
  const feet: THREE.Vector3[] = []
  for (const c of who) {
    const b = read.people[c.n].now, ankles = middle(b, 'r_foot', 'l_foot'), hips = middle(b, 'r_thigh', 'l_thigh'), neck = middle(b, 'r_upper', 'l_upper')
    const body = neck.clone().sub(ankles), legs = reach(b) - neck.distanceTo(hips)
    const straight = (body.length() / (neck.distanceTo(hips) + hips.distanceTo(ankles))) * (hips.distanceTo(ankles) / legs), stands = Math.min(1, (straight - 0.85) / 0.1)
    if (stands > 0) hints.push([leans(body), STANDS / Math.sqrt(stands)])
    hints.push([mean((['r_foot', 'l_foot'] as const).map((k) => leans(UP.clone().applyQuaternion(turned(b, k).multiply(turned(read.rest, k).invert()))))), SOLES])
    feet.push(ankles.multiplyScalar(sizeOf(read, c)))
  }
  const y = mean(feet.map((f) => f.y)), z = mean(feet.map((f) => f.z)), apart = feet.reduce((s, f) => s + (f.z - z) ** 2, 0)
  if (apart > 0.05) hints.push([deg(Math.atan(-feet.reduce((s, f) => s + (f.y - y) * (f.z - z), 0) / apart)), deg((who.every((c) => c.body) ? FLOOR_M : FLOOR_GUESS_M) / Math.sqrt(apart))])
  const sum = hints.reduce((s, [v, off]) => [s[0] + v / off ** 2, s[1] + 1 / off ** 2], [0, 0])
  return round(Math.min(80, Math.max(-45, sum[0] / sum[1])), 1)
}

/** How high the camera is over the floor: the middle of what the feet say of those whose height is known, or of everybody. */
export function heightOf(read: PeopleRead, who: Chosen[], tilt: number): number {
  const q = upright(tilt), known = who.filter((c) => c.body)
  return round(Math.min(50, Math.max(0.05, median((known.length ? known : who).map((c) => -sizeOf(read, c) * Math.min(...soles(read, read.people[c.n].now, q).map((p) => p.y)))))), 2)
}

const restingOf = (read: PeopleRead): Rest => restOf(snap(read.rest, read.rest, new THREE.Quaternion()))
/** One person's pose on loom2's figure, whichever way they face; `yaw` is that way. */
export function poseAsRead(read: PeopleRead, c: Pick<Chosen, 'n' | 'body'>, tilt: number, rest: Rest = restingOf(read)): Pick<AsRead, 'joints' | 'extra' | 'ground' | 'yaw'> {
  const b = read.people[c.n].now, q = upright(tilt)
  const ahead = new THREE.Vector3(0, 0, 1).applyQuaternion(q.clone().multiply(turned(b, 'hips')).multiply(turned(read.rest, 'hips').invert()))
  if (Math.hypot(ahead.x, ahead.z) < 0.3) ahead.copy(middle(b, 'r_upper', 'l_upper').sub(middle(b, 'r_thigh', 'l_thigh')).applyQuaternion(q))            // lying: the way the head points
  const yaw = Math.atan2(ahead.x, ahead.z), p = poseOf(rest, snap(b, read.rest, new THREE.Quaternion().setFromAxisAngle(UP, -yaw).multiply(q)))
  const set = poseContact('stand', p.joints as Record<Joint, number[]>, c.body)
  return { yaw: round(deg(yaw), 1), joints: Object.fromEntries(Object.entries(set.joints).map(([k, v]) => [k, v.map((x) => round(x, 2))])) as AsRead['joints'],
    extra: feetExtra({ feet: p.feet }) as AsRead['extra'], ground: set.ground }
}

/** The arrangement: the camera sees what the framing shows; the middle of everybody is the middle of the floor. `aspect`: the whole picture's. */
export function arrange(read: PeopleRead, who: Chosen[], given: Given, framing: Framing, aspect: number, shape: number): FromPicture {
  const tilt = given.tilt ?? tiltOf(read, who), high = given.height ?? heightOf(read, who, tilt), q = upright(tilt), rest = restingOf(read)
  const placed = who.map((c) => {
    const b = read.people[c.n].now, sole = Math.min(...soles(read, b, q).map((s) => s.y)), as = sizeOf(read, c)
    const size = c.body || !given.floor || sole > -0.01 ? 1 : Math.min(TALLEST, Math.max(SMALLEST, high / -sole / as)), k = as * size
    return { c, size, p: middle(b, 'r_thigh', 'l_thigh').applyQuaternion(q).multiplyScalar(k), over: high + k * sole }                                 // … and how far over the floor
  })
  const back = -mean(placed.map((x) => x.p.z))
  // the framing's middle, as a direction from the camera; for a picture shown whole that is straight ahead
  const wide = FILM / read.lens_mm, tall = (framing.width * aspect) / shape
  const look = new THREE.Vector3((framing.x + framing.width / 2 - 0.5) * wide, -((framing.y + tall / 2 - 0.5) * wide) / aspect, -1).applyQuaternion(q).multiplyScalar(back)
  return {
    kind: 'read', lens_mm: round(Math.min(400, Math.max(8, read.lens_mm / framing.width)), 1), pos: [0, high, round(back, 3)], target: [look.x, high + look.y, back + look.z].map((v) => round(v, 3)) as FromPicture['target'],
    people: placed.map(({ c, p, over, size }) => ({ member: c.member, version: c.version, size: round(size, 3), pos: [round(p.x, 3), given.floor ? 0 : round(Math.max(0, over), 3), round(p.z + back, 3)], ...poseAsRead(read, c, tilt, rest) })),
  }
}

/** Where each of these people stands in the picture, in words: told apart when nobody has a name. Nothing for one alone, or when a place is not known. */
export function whereIn(read: PeopleRead, ns: number[]): Map<number, string> {
  const at = ns.flatMap((n) => { const b = read.people[n]?.box; return b ? [{ n, x: (b[0] + b[2]) / 2 }] : [] }).sort((a, b) => a.x - b.x), last = at.length - 1
  if (last < 1) return new Map()
  return new Map(at.map(({ n }, i) => [n, i === 0 ? 'at the left' : i === last ? 'at the right' : last === 2 ? 'in the middle' : `${i + 1}${['', 'st', 'nd', 'rd'][i + 1] ?? 'th'} from the left`]))
}
/** Who each person of a reading is, as far as an outline tells: the member whose outline covers them best. `boxes`: member → outline, as parts of the picture. */
export function whoIsWho(read: PeopleRead, boxes: { member: string; version: string; box: number[] }[]): Map<number, { member: string; version: string }> {
  const pairs = read.people.flatMap((p, n) => (p.box ? boxes.map((b) => ({ n, b, share: overlap(inside(p.box!), b.box) })) : [])).filter((x) => x.share > 0.3).sort((a, b) => b.share - a.share)
  const out = new Map<number, { member: string; version: string }>()
  for (const { n, b } of pairs) if (!out.has(n) && ![...out.values()].some((x) => x.member === b.member)) out.set(n, { member: b.member, version: b.version })
  return out
}
/** What of somebody the picture shows: a reading knows legs the edge cuts off. */
const inside = (b: number[]) => b.map((v) => Math.min(1, Math.max(0, v)))
function overlap(a: number[], b: number[]): number {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]), area = (x: number[]) => (x[2] - x[0]) * (x[3] - x[1])
  return w > 0 && h > 0 ? (w * h) / (area(a) + area(b) - w * h) : 0
}
/** Too small to be somebody of the scene: a face on a poster, somebody far down the street. `least`: a part of the tallest one's height; nobody
 *  is who takes up a quarter of the picture's. */
export function small(read: PeopleRead, least: number): Set<number> {
  const tall = read.people.map((p) => (p.box ? p.box[3] - p.box[1] : 0)), most = Math.max(0, ...tall)
  return new Set(tall.flatMap((t, n) => (t < Math.min(0.25, most * least) ? [n] : [])))
}

/** The lines of somebody's bones, as parts of the picture: what is drawn over it. */
const LINES: string[][] = [['head', 'neck', 'chest', 'spineBase', 'hips'], ['l_hand', 'l_lower', 'l_upper', 'neck', 'r_upper', 'r_lower', 'r_hand'], ['l_toe', 'l_foot', 'l_calf', 'l_thigh', 'hips', 'r_thigh', 'r_calf', 'r_foot', 'r_toe']]
export function lines(read: PeopleRead, n: number, aspect: number): [number, number][][] {
  const b = read.people[n].now, f = read.lens_mm / FILM
  return LINES.map((l) => l.filter((k) => b[k] && b[k][2] < -0.05).map((k) => [0.5 - (f * b[k][0]) / b[k][2], 0.5 + (f * aspect * b[k][1]) / b[k][2]]))
}
