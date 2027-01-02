// S4 (D315, .docs/proto05/23): motions over one another. A motion on the timeline that moves only a part of the body, lies on top of what is
// below, is not at full strength or has keys of its own is laid over the figure as the rows beneath leave it: row by row upwards, only on the
// joints it moves and says something of, as strongly as it says and as far as its way in and out have come. What hangs together goes together,
// as with keys (jointKeys.ts): how far somebody is let down belongs to the legs, where they look to the head, a hand held to something to its
// arm. Motions of the whole body at full strength are played as they always were (anim.ts sampleFigure). Pure.
import type { StageObject } from '../../api/types'
import type { ObjectKey } from './anim'
import { calmOf, turnOf } from './calm'
import { holdsOf, PLACE, type Held } from './jointKeys'
import { isJoint, jointOfOld, partOf, SIDES, SKELETON, type BodyPart, type SkeletonJoint } from './jointNames'
import { JOINTS } from './presetPoses'
import { eulerOf, quatOf } from './spline'

export type MotionPart = BodyPart | typeof PLACE
type Pose = NonNullable<StageObject['pose']>
type PinEnd = 'r_hand' | 'l_hand' | 'r_foot' | 'l_foot'
const ENDS: Record<PinEnd, BodyPart> = { r_hand: 'r_arm', l_hand: 'l_arm', r_foot: 'r_leg', l_foot: 'l_leg' }

/** How a motion lies over the rows beneath it. */
export interface Over {
  parts: readonly MotionPart[] | null                       // what it moves; null: everything
  lies: 'instead' | 'on_top'
  strength: number
  own: boolean                                              // its keys are its own (not a recorded or saved motion's)
}
/** A motion worked out (anim.ts BlockRun), as far as laying it over another reads it. */
export interface LaidRun { start: number; end: number; blendIn: number; /** frames it goes out over */ blendOut?: number; keys: ObjectKey[]; over?: Over; /** the height of the floor it was made for */ floor?: number
  /** S4: corrections kept in the motion itself, in the scene's frames */ corrections?: ObjectKey[] }

const ease = (t: number) => t * t * (3 - 2 * t)
const lerp = (a: number, b: number, w: number) => a + (b - a) * w
export const partOfHeld = (h: Held): MotionPart => (h === PLACE ? PLACE : partOf(h))

/** How strongly a motion counts at a frame: nothing outside it, its strength in the middle, and the ways in and out. */
export function weightAt(r: LaidRun, frame: number): number {
  const o = r.over
  if (!o || frame < r.start || frame > r.end) return 0
  const into = r.blendIn > 0 && frame < r.start + r.blendIn ? ease((frame - r.start) / r.blendIn) : 1
  const out = r.blendOut && frame > r.end - r.blendOut ? ease((r.end - frame) / r.blendOut) : 1
  return o.strength * into * out
}

const isHandOf = (j: string) => /_(wrist|(thumb|index|middle|ring|pinky)[123])$/.test(j)
/** What a recorded pose of the whole body speaks of besides the twelve joints: the back and the collarbones it has folded into them (they rest),
 *  and the feet. */
const WHOLE: readonly SkeletonJoint[] = [...JOINTS, 'waist', 'chest', ...SIDES.flatMap((s) => [`${s}_collar`, `${s}_ankle`, `${s}_ball`] as SkeletonJoint[])]
const said = new WeakMap<ObjectKey[], Held[]>()
/** The joints a motion's keys say something of, and the spot: a whole key everything but the hands it does not name, a key of a part what it holds. */
export function saidBy(keys: ObjectKey[]): Held[] {
  const had = said.get(keys)
  if (had) return had
  const out = new Set<Held>()
  for (const k of keys) {
    const held = holdsOf(k)
    if (held) { held.forEach((h) => out.add(h)); continue }
    out.add(PLACE)
    if (!k.pose) continue
    WHOLE.forEach((j) => out.add(j))
    for (const n of [...Object.keys(k.pose.joints ?? {}), ...Object.keys(k.pose.extra ?? {})]) { const j = jointOfOld(n); if (j && isHandOf(j)) out.add(j) }
  }
  const all = [PLACE, ...SKELETON].filter((h) => out.has(h as Held)) as Held[]
  said.set(keys, all)
  return all
}
/** What a motion over others moves. */
export const movedBy = (r: Pick<LaidRun, 'keys' | 'over'>): Held[] => saidBy(r.keys).filter((h) => !r.over?.parts || r.over.parts.includes(partOfHeld(h)))

/** Between two turns of a joint, along its calm curves, about itself the short way round (the motions move meanwhile: a way the long way round
 *  would jump). */
export function betweenTurns(j: SkeletonJoint, a: number[], b: number[], w: number): number[] {
  if (w <= 0) return a
  if (w >= 1) return b
  const u = calmOf(j, a), v = calmOf(j, b), twist = v[2] + Math.round((u[2] - v[2]) / 360) * 360
  return turnOf(j, [lerp(u[0], v[0], w), lerp(u[1], v[1], w), lerp(u[2], twist, w)], b)
}

type Q = [number, number, number, number]
const mul = (a: Q, b: Q): Q => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]]
const inv = (a: Q): Q => [-a[0], -a[1], -a[2], a[3]]
const q = (e: number[]) => quatOf(e, 'YXZ') as Q
/** So much of a turn: half of it, or twice. */
const share = (t: Q, w: number): Q => {
  const s = t[3] < 0 ? -1 : 1, n = Math.hypot(t[0], t[1], t[2])
  if (n < 1e-12) return [0, 0, 0, 1]
  const a = Math.atan2(n, t[3] * s) * w, k = Math.sin(a) / n * s
  return [t[0] * k, t[1] * k, t[2] * k, Math.cos(a)]
}
/** A joint as it stands, and on top of it how far another one has gone from where it was (seen in the axes of what the joint hangs on). */
export const addedTurn = (under: number[], from: number[] | null, to: number[], w: number): number[] =>
  eulerOf(mul(share(from ? mul(q(to), inv(q(from))) : q(to), w), q(under)), 'YXZ')
/** And back: what has to be added to `under` for the joint to stand as `now`. */
export const addition = (under: number[], now: number[]): number[] => eulerOf(mul(q(now), inv(q(under))), 'YXZ')
/** What a motion has to say of a joint for it to stand as `want` over `under` (the way back from `betweenTurns` and `addedTurn`; `from`: where
 *  a recorded one that lies on top begins). */
export function turnWanted(j: SkeletonJoint, under: number[], from: number[] | null, want: number[], w: number, top: boolean): number[] {
  if (top) { const t = share(mul(q(want), inv(q(under))), 1 / w); return eulerOf(from ? mul(t, q(from)) : t, 'YXZ') }
  if (w >= 1) return want
  const u = calmOf(j, under), v = calmOf(j, want)
  return beyond(j, v, [v[0] - u[0], v[1] - u[1], shortWay(u[2], v[2])], 1 / w - 1)
}
/** From a turn on along its curves, `far` times the way that led there. A joint has only so far to go: where the curves end it stops, and what
 *  is asked for is not quite reached (a motion at half its strength cannot bring an arm everywhere). */
function beyond(j: SkeletonJoint, at: number[], way: number[], far: number): number[] {
  const to = (k: number) => at.map((v, i) => v + way[i] * k), real = (k: number) => { const t = to(k), back = calmOf(j, turnOf(j, t)); return Math.abs(way[2]) * (1 + k) < 180 && Math.abs(back[0] - t[0]) + Math.abs(back[1] - t[1]) + Math.abs(shortWay(back[2], t[2])) < 0.01 }
  let k = far
  if (!real(far)) { let lo = 0, hi = far; for (let n = 0; n < 24; n++) { const mid = (lo + hi) / 2; if (real(mid)) lo = mid; else hi = mid } k = lo }
  return turnOf(j, to(k))
}
/** How a joint has to stand beneath a motion that turns it to `to` for `want` to come of it (`w` under 1 when it takes the place of it). */
export function turnBeneath(j: SkeletonJoint, from: number[] | null, to: number[], want: number[], w: number, top: boolean): number[] {
  if (top) return eulerOf(mul(inv(share(from ? mul(q(to), inv(q(from))) : q(to), w)), q(want)), 'YXZ')
  const a = calmOf(j, to), v = calmOf(j, want)
  return beyond(j, v, [v[0] - a[0], v[1] - a[1], shortWay(a[2], v[2])], w / (1 - w))
}
const shortWay = (a: number, b: number) => { let d = (b - a) % 360; if (d > 180) d -= 360; if (d < -180) d += 360; return d }

export interface How {
  /** A figure at a frame by some keys (anim.ts sampleObject). */
  sample: (o: StageObject, keys: ObjectKey[], frame: number) => StageObject
  angleOf: (pose: StageObject['pose'] | undefined, j: SkeletonJoint) => number[]
  /** Corrections of a recorded motion laid over it (anim.ts). */
  correct: (o: StageObject, at: StageObject, keys: ObjectKey[], frame: number) => StageObject
}

/** What a motion makes of the figure by itself at a frame. */
export function aloneAt(o: StageObject, r: LaidRun, frame: number, how: How): StageObject {
  const at = how.sample(o, r.keys, frame)
  return r.corrections?.length ? how.correct(o, at, r.corrections, frame) : at
}

/** A motion laid over the figure as the rows beneath leave it. What it does not move is taken over as it is. */
export function laid(o: StageObject, under: StageObject, r: LaidRun, frame: number, floor: number, how: How): StageObject {
  const w = weightAt(r, frame), over = r.over
  if (!over || w <= 0) return under
  const moved = movedBy(r), joints = moved.filter((h): h is SkeletonJoint => isJoint(h)), top = over.lies === 'on_top'
  if (!moved.length) return under
  const at = aloneAt(o, r, frame, how), first = top && !over.own ? how.sample(o, r.keys, r.start) : null, set = new Set<string>(joints)
  const now: Pose = { preset: 'stand', joints: {}, extra: {}, ground: 0, pins: {}, contacts: {}, gaze: null, ...(under.pose ?? {}) }
  const pose: Pose = { ...now, joints: { ...now.joints }, extra: Object.fromEntries(Object.entries(now.extra ?? {}).filter(([n]) => { const j = jointOfOld(n); return !j || !set.has(j) })),
    pins: { ...now.pins }, contacts: { ...now.contacts } }
  for (const j of joints) {
    const u = how.angleOf(under.pose, j), v = how.angleOf(at.pose, j)
    pose.joints![j] = top ? addedTurn(u, first && how.angleOf(first.pose, j), v, w) : betweenTurns(j, u, v, w)
  }
  const parts = new Set(joints.map(partOf)), most = w >= 0.5 && !top
  if (most && parts.has('head')) pose.gaze = at.pose?.gaze ?? null
  for (const [end, part] of Object.entries(ENDS) as [PinEnd, BodyPart][]) if (most && parts.has(part)) for (const what of ['pins', 'contacts'] as const) {
    const held = (at.pose?.[what] as Record<string, unknown> | undefined)?.[end], into = pose[what] as Record<string, unknown>
    if (held) into[end] = held; else delete into[end]
  }
  const legs = parts.has('r_leg') && parts.has('l_leg'), spot = moved.includes(PLACE)
  if (legs && !top) pose.ground = lerp(now.ground ?? 0, at.pose?.ground ?? 0, w)
  else if (legs) pose.ground = (now.ground ?? 0) + ((at.pose?.ground ?? 0) - (first?.pose?.ground ?? 0)) * w
  if (!legs && !spot) return { ...under, pose }
  const t = under.transform, a = at.transform, pos = [...t.pos], rot = [...t.rot]
  let scale = t.scale
  const from = first?.transform ?? (top ? { pos: [0, 0, 0], rot: [0, 0, 0] } : null)
  if (spot) {
    for (const i of over.own ? [0, 1, 2] : [0, 2]) pos[i] = from ? t.pos[i] + (a.pos[i] - from.pos[i]) * w : lerp(t.pos[i], a.pos[i], w)
    for (const i of [0, 1, 2]) rot[i] = from ? t.rot[i] + (a.rot[i] - from.rot[i]) * w : t.rot[i] + shortWay(t.rot[i], a.rot[i]) * w
    if (!top && over.own) scale = t.scale.map((v, i) => lerp(v, a.scale[i] ?? v, w))
  }
  // how high the hips are goes with the legs: so far above the floor as in the motion itself, and not up and down with a walk below
  if (legs && !over.own) pos[1] = from ? t.pos[1] + (a.pos[1] - from.pos[1]) * w : lerp(t.pos[1], floor + a.pos[1] - (r.floor ?? 0), w)
  else if (legs && !spot && !top) pos[1] = lerp(t.pos[1], floor, w)
  return { ...under, transform: { pos, rot, scale }, pose }
}
