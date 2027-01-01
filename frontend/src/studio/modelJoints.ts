// S3 (D316, D317, .docs/proto05/20): the joints in somebody's 3D model as one sets them by hand — where the two views look, what a dot pulled in one
// of them does, what goes along with it, the other side made alike, and a skeleton begun from the sizes when the model could not be read. All in
// the model's own frame: shares of its height, the floor at 0, its middle at 0, facing +z, its left at +x. Pure; the screen is SkeletonView.tsx.
import * as THREE from 'three'
import { mannequin, POSES } from '../suites/stage/builders'
import { bodyDims, type Body } from '../suites/stage/body'
import { FINGERS, isJoint, jointWord, parentOf, partOf, SIDES, SKELETON, type BodyPart, type Side, type SkeletonJoint } from '../suites/stage/jointNames'
import type { ModelSkeleton } from '../suites/stage/modelSkeleton'

export type Joints = Record<string, number[]>
type V = [number, number, number]

// ---- names -----------------------------------------------------------------------------------------------------------------------------------
/** What a point that turns nothing rides on. */
const RIDES: Record<string, string> = { nose: 'head', eye: 'head', ear: 'head', toe: 'ball', small: 'ball', heel: 'ankle' }
const WORDS: Record<string, string> = { eye: 'eye', ear: 'ear', toe: 'big toe', small: 'small toe', heel: 'heel' }
export function hangsOn(name: string): string | null {
  if (isJoint(name)) return parentOf(name)
  const tip = /^(.+)_tip$/.exec(name), [, s, rest] = /^([rl])_(.+)$/.exec(name) ?? []
  return tip ? `${tip[1]}3` : rest ? (RIDES[rest] === 'head' ? 'head' : `${s}_${RIDES[rest]}`) : RIDES[name] ?? null
}
export function pointWord(name: string): string {
  if (isJoint(name)) return jointWord(name)
  const [, s, rest] = /^([rl])_(.+)$/.exec(name) ?? [], tip = /^(.+)_tip$/.exec(rest ?? '')
  return rest ? `${s === 'r' ? 'right' : 'left'} ${tip ? `${tip[1]} · tip` : WORDS[rest] ?? rest}` : name
}
export const partOfPoint = (name: string): BodyPart => { let j: string | null = name; while (j && !isJoint(j)) j = hangsOn(j); return partOf(j as SkeletonJoint) }
/** The names of a part in order, a finger's tip behind its joints and a foot's points behind its foot. */
export const namesOf = (part: BodyPart, joints: Joints): string[] => {
  const own = Object.keys(joints).filter((n) => !isJoint(n) && partOfPoint(n) === part)
  return SKELETON.filter((j) => partOf(j) === part && joints[j]).flatMap((j) => [j as string, ...own.filter((n) => hangsOn(n) === j)])
}
/** A joint and all that hangs from it. */
export const below = (name: string, joints: Joints): string[] => Object.keys(joints).filter((n) => { for (let j: string | null = n; j; j = hangsOn(j)) if (j === name) return true; return false })
/** What one means by pulling it: a wrist takes its hand along, an ankle its foot, the head its face, a knuckle its finger; an elbow goes alone. */
export const goesWith = (name: string): boolean => /_(wrist|ankle|ball)$|^head$|_(thumb|index|middle|ring|pinky)[123]$/.test(name)

/** The lines that are drawn: every joint to the one it hangs on, but the shoulders and hips straight to the trunk. */
export const bones = (joints: Joints): [string, string][] => Object.keys(joints).flatMap((n): [string, string][] => { const p = hangsOn(n); return p && joints[p] && !/_(eye|ear)$/.test(n) ? [[p, n]] : [] })
export const sideOf = (name: string): Side | null => (/^([rl])_/.exec(name)?.[1] as Side | undefined) ?? null

// ---- looking --------------------------------------------------------------------------------------------------------------------------------
/** What a view shows: its middle, how much of the model is as high as the view, and the side it is seen from (0: from the front, 90: its left). */
export interface Look { at: V; span: number; yaw: number; pitch: number }
export function axes(l: Pick<Look, 'yaw' | 'pitch'>): { right: V; up: V; to: V } {
  const y = THREE.MathUtils.degToRad(l.yaw), p = THREE.MathUtils.degToRad(l.pitch), to: V = [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)], right: V = [Math.cos(y), 0, -Math.sin(y)]
  return { right, to, up: [to[1] * right[2] - to[2] * right[1], to[2] * right[0] - to[0] * right[2], to[0] * right[1] - to[1] * right[0]] }
}
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export function toScreen(p: readonly number[], l: Look, w: number, h: number): [number, number] {
  const { right, up } = axes(l), d = [p[0] - l.at[0], p[1] - l.at[1], p[2] - l.at[2]], k = h / l.span
  return [w / 2 + dot(d, right) * k, h / 2 - dot(d, up) * k]
}
/** As they are drawn: the nearest last, so that it lies on top and is the one that is taken; the picked one over all of them. */
export function nearestLast(names: string[], joints: Joints, l: Look, sel: string | null = null): string[] {
  const { to } = axes(l), near = (n: string) => (n === sel ? Infinity : dot(joints[n], to))
  return [...names].sort((a, b) => near(a) - near(b))
}
/** So far on the screen, in the model: to the side and up as the view has them, never nearer or further. */
export function across(dx: number, dy: number, l: Look, h: number): V {
  const { right, up } = axes(l), k = l.span / h
  return [0, 1, 2].map((i) => (right[i] * dx - up[i] * dy) * k) as V
}
/** Nearer or further about the point the pointer is on. */
export function zoomed(l: Look, by: number, x: number, y: number, w: number, h: number): Look {
  const span = Math.min(2.5, Math.max(0.03, l.span * by)), d = across((x - w / 2) * (1 - span / l.span), (y - h / 2) * (1 - span / l.span), l, h)
  return { ...l, span, at: [l.at[0] + d[0], l.at[1] + d[1], l.at[2] + d[2]] }
}
export const FRAMES = [['whole', 'All of it'], ['head', 'Head'], ['r_hand', 'Right hand'], ['l_hand', 'Left hand'], ['feet', 'Feet']] as const
export type Framing = (typeof FRAMES)[number][0]
/** So that the part is whole in a view `wide` times as wide as high. */
export function framed(f: Framing, joints: Joints | null, wide = 1): Pick<Look, 'at' | 'span'> {
  const inIt = f === 'whole' || !joints ? [] : Object.keys(joints).filter((n) => (f === 'head' ? partOfPoint(n) === 'head' : f === 'feet' ? /_(ankle|ball|toe|small|heel)$/.test(n) : partOfPoint(n) === f || n === `${f[0]}_wrist`))
  if (inIt.length < 2) return { at: [0, 0.5, 0], span: 1.12 }
  const box = new THREE.Box3().setFromPoints(inIt.map((n) => new THREE.Vector3(...(joints![n] as V)))), size = box.getSize(new THREE.Vector3())
  return { at: box.getCenter(new THREE.Vector3()).toArray() as V, span: Math.max(0.12, 1.45 * Math.max(size.y, Math.max(size.x, size.z) / Math.min(1, wide))) }
}

// ---- moving ---------------------------------------------------------------------------------------------------------------------------------
/** All of them as they stand now, bent or not, and never closer than one standing. */
export function whole(joints: Joints, wide = 1): Pick<Look, 'at' | 'span'> {
  const box = new THREE.Box3().setFromPoints(Object.values(joints).map((p) => new THREE.Vector3(...(p as V)))), size = box.getSize(new THREE.Vector3()), low = Math.min(0, box.min.y), top = Math.max(1, box.max.y + 0.08)
  return { at: [0, (low + top) / 2, 0], span: Math.max(1.12 * (top - low), (size.x + 0.15) / Math.min(1, wide), (size.z + 0.15) / Math.min(1, wide)) }
}
/** The side the second view looks from when this is framed: a hand from its own. */
export const seenFrom = (f: Framing): number => (f === 'r_hand' ? -90 : 90)
const clean = (v: number) => Math.round(v * 1e5) / 1e5
export function pulled(joints: Joints, name: string, by: V, along: boolean): Joints {
  const go = along ? below(name, joints) : [name]
  return Object.fromEntries(go.map((n) => [n, joints[n].map((x, i) => clean(x + by[i]))]))
}
/** A joint and what hangs from it as they stand, on the other side: what there is of it there. */
export function otherSide(joints: Joints, name: string): Joints {
  const s = sideOf(name)
  if (!s) return {}
  const mid = ((joints.r_hip?.[0] ?? 0) + (joints.l_hip?.[0] ?? 0)) / 2, o = s === 'r' ? 'l' : 'r'
  return Object.fromEntries(below(name, joints).filter((n) => sideOf(n) === s).map((n) => [n.replace(/^[rl]/, o), [clean(2 * mid - joints[n][0]), joints[n][1], joints[n][2]]]))
}

// ---- begun from the sizes ------------------------------------------------------------------------------------------------------------------------
/** A hand at rest at the end of a forearm, as long as such a forearm's hand is, the palm to the body: where each joint lies along the hand, out of
 *  the palm and to the thumb's side, in forearms. */
const HAND: Record<(typeof FINGERS)[number], [number, number, number][]> = {
  thumb: [[0.1, 0.04, 0.1], [0.22, 0.08, 0.17], [0.34, 0.11, 0.2], [0.44, 0.13, 0.21]], index: [[0.38, 0, 0.11], [0.53, 0.03, 0.115], [0.62, 0.07, 0.115], [0.69, 0.11, 0.11]],
  middle: [[0.39, 0, 0.03], [0.555, 0.03, 0.03], [0.655, 0.075, 0.03], [0.73, 0.12, 0.03]], ring: [[0.37, 0, -0.045], [0.52, 0.035, -0.05], [0.615, 0.08, -0.05], [0.685, 0.12, -0.05]],
  pinky: [[0.34, 0, -0.11], [0.45, 0.03, -0.125], [0.52, 0.065, -0.13], [0.58, 0.1, -0.13]] }
export function handAt(side: Side, elbow: THREE.Vector3, wrist: THREE.Vector3): Joints {
  const fore = wrist.clone().sub(elbow), L = fore.length(), up = fore.normalize(), palm = new THREE.Vector3(side === 'r' ? 1 : -1, 0, 0)
  palm.addScaledVector(up, -palm.dot(up)).normalize()
  const thumb = side === 'r' ? up.clone().cross(palm) : palm.clone().cross(up)                                         // forward, when the arm hangs
  return Object.fromEntries(FINGERS.flatMap((f) => HAND[f].map(([a, n, t], i) => [`${side}_${f}${i < 3 ? i + 1 : '_tip'}`, wrist.clone().addScaledVector(up, a * L).addScaledVector(palm, n * L).addScaledVector(thumb, t * L).toArray().map(clean)])))
}
/** Every joint where somebody of these sizes has it, standing as the picture shows them: what one begins from when a model cannot be read. */
export function fromSizes(body: Body, stance: Record<string, number[]> | null): { how: 'picture'; joints: Joints; nose_y: number } {
  const fig = mannequin(new THREE.MeshBasicMaterial(), POSES.stand, stance ?? undefined, { ...body, skeleton: null }), g = new THREE.Group()
  g.add(fig.root); g.updateMatrixWorld(true)
  const k = 1 / body.height_m, at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3()), J = fig.joints as Partial<Record<SkeletonJoint, THREE.Object3D>>, s = bodyDims(body).scale
  const low = Math.min(at(J.r_ankle!).y, at(J.l_ankle!).y) - (0.09 + (body.sole ?? 0)) * s, x0 = at(J.root!).x, z0 = at(J.root!).z, share = (p: THREE.Vector3) => [(p.x - x0) * k, (p.y - low) * k, (p.z - z0) * k].map(clean)
  const joints: Joints = {}
  for (const j of SKELETON) if (J[j]) joints[j] = share(at(J[j]!))
  const [nose, , , , , , , , , , , , , , rEye, lEye, rEar, lEar] = fig.markers
  Object.assign(joints, { nose: share(at(nose)), r_eye: share(at(rEye)), l_eye: share(at(lEye)), r_ear: share(at(rEar)), l_ear: share(at(lEar)) })
  for (const q of SIDES) {
    const a = joints[`${q}_ankle`], b = joints[`${q}_ball`], f = [b[0] - a[0], 0, b[2] - a[2]], n = Math.hypot(...f) || 1, go = (along: number, out: number, y: number) => [a[0] + (f[0] / n) * along * n + (q === 'r' ? -1 : 1) * out, y, a[2] + (f[2] / n) * along * n].map(clean)
    Object.assign(joints, { [`${q}_toe`]: go(1.45, -0.012, b[1]), [`${q}_small`]: go(1.25, 0.018, b[1]), [`${q}_heel`]: go(-0.4, 0, b[1]) })
    Object.assign(joints, handAt(q, new THREE.Vector3(...(joints[`${q}_elbow`] as V)), new THREE.Vector3(...(joints[`${q}_wrist`] as V))))
  }
  return { how: 'picture', joints, nose_y: joints.nose[1] }
}

// ---- how sure -------------------------------------------------------------------------------------------------------------------------------------
type Read = { of?: string; off_cm?: Record<string, number>; sides?: Record<string, number>; lost?: string[] } | null | undefined
/** What is known of where a joint stands, in a few words; `doubt`: it wants a look. */
export function sureOf(name: string, s: Pick<ModelSkeleton, 'by_hand' | 'of' | 'how'>, read: Read): { says: string; doubt: boolean } {
  if (s.by_hand.includes(name)) return { says: 'by hand', doubt: false }
  if (s.how === 'picture' && !read?.sides?.[name]) return { says: 'from the sizes', doubt: true }
  const r = read?.of === s.of ? read : null, off = r?.off_cm?.[name], n = r?.sides?.[name]
  if (r?.lost?.includes(name) || (r?.lost?.includes(`${name[0]}_hand`) && /_hand$/.test(partOfPoint(name)))) return { says: 'not seen, from the other side', doubt: true }
  if (off === undefined) return { says: r?.off_cm && Object.keys(r.off_cm).length ? 'between the others' : 'read', doubt: false }
  return { says: `± ${off.toFixed(1)} cm, ${n} sides`, doubt: off > (/_hand$/.test(partOfPoint(name)) ? 1 : 3) || (n ?? 9) < 5 }
}
