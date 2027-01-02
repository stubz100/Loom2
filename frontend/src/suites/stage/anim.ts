// P13 / ST4 (D81, 16 §8): keyframes, pure. The document keeps `keyframes.camera[camId]` and `keyframes.objects[objId]` as sorted lists
// of keys; a key holds the state at its frame and how to reach it from the previous key (`linear` or `ease` = smoothstep). Between
// keys the state interpolates; before the first and after the last it holds. Without keys an object or camera is what the document
// says (the base state). Frames are integers at the project's fps (D18: 24); `range {start, end}` is inclusive.
// CS3 (proto01_UIcast 06 §2.10, D136 U19): `keyframes.skeleton[objId]` — skeleton keys: from a key's frame the figure's body is the key's
// (or, with none, the figure's own: Cast's), reached over the key's transition from the body before it; before the first key its own.
import type { StageCamera, StageDoc, StageObject } from '../../api/types'
import { calmOf, isCalm, turnOf } from './calm'
import { isJoint, jointOfOld, type SkeletonJoint } from './jointNames'
import { sampleHeld } from './jointKeys'
import { laid, type How, type LaidRun } from './motionRows'
import { JOINTS, POSES, type Joint } from './presetPoses'
import { expanded } from './scatter'
import { sampleProps, type PropKeys } from './propKeys'
import { hermite, hermiteV, squadDeg, type Near } from './spline'

/** How a key is reached from the one before: straight, eased (smoothstep: it arrives at rest), smooth (CV1, D242: through it without
 *  stopping — a spline through the neighbours, turns as whole rotations) or held (the state before holds until this key's frame). */
export type Ease = 'linear' | 'ease' | 'smooth' | 'hold'
/** CV3 (D244): a smooth key's tangent weights — how steeply the motion arrives (`in`) and leaves (`out`), 1 the spline's own, 0 flat. */
export interface Tangents { in: number; out: number }
export interface CameraKey { frame: number; ease: Ease; pos: number[]; target: number[]; focal_mm: number; tangents?: Tangents }
export interface ObjectKey { correction?: boolean; /** S2 (D315): what the key holds (jointKeys.ts); none: everything */ holds?: string[]; frame: number; ease: Ease; tangents?: Tangents; transform: { pos: number[]; rot: number[]; scale: number[] }; pose?: { preset?: string | null; joints: Record<string, number[]>; extra?: Record<string, number[]>; ground?: number; pins?: Record<string, number[]>;
  contacts?: NonNullable<StageObject['pose']>['contacts']; gaze?: NonNullable<StageObject['pose']>['gaze'] } | null }
/** CS3: from `frame` the figure's body is `body` (null: the figure's own — its Cast version's, whatever it is now), reached over
 *  `transition` frames from the body before it (0: a cut). */
export interface SkeletonKey { frame: number; transition: number; body: StageObject['body'] | null }
export interface Keyframes { camera: Record<string, CameraKey[]>; objects: Record<string, ObjectKey[]>; skeleton?: Record<string, SkeletonKey[]>
  /** K7c (proto03 17 §2.3): keys on declared properties — object id → property path → keys (propKeys.ts). */
  props?: PropKeys }

export const EMPTY_KEYS: Keyframes = { camera: {}, objects: {} }
export const smoothstep = (t: number) => t * t * (3 - 2 * t)
const lerp = (a: number, b: number, w: number) => a + (b - a) * w
const lerpV = (a: number[], b: number[], w: number) => a.map((x, i) => lerp(x, b[i] ?? x, w))
/** Rotations in degrees take the short way round. */
const shorter = (d: number): number => { d %= 360; return d > 180 ? d - 360 : d < -180 ? d + 360 : d }
const lerpDeg = (a: number[], b: number[], w: number) => a.map((x, i) => x + shorter((b[i] ?? x) - x) * w)
/** D319: a joint's turn has two writings, and a knee bent past 90 degrees comes out of a motion as (83, 180, 180) instead of (97, 0, 0): of the
 *  two the one nearer to where the joint comes from, or it goes round by the back on its way there. */
const asNear = (a: number[], b: number[]): number[] => {
  const other = [180 - b[0], b[1] + 180, b[2] + 180], far = (v: number[]) => v.reduce((n, x, i) => n + Math.abs(shorter(x - a[i])), 0)
  return b.length === 3 && a.length === 3 && far(other) < far(b) - 1 ? other : b
}

/** The document's keyframes with every list sorted and typed (a document from the server carries them as plain JSON). */
export function keyframesOf(doc: Pick<StageDoc, 'keyframes'>): Keyframes {
  const k = (doc.keyframes ?? {}) as Partial<Keyframes>
  const sortBy = <T extends { frame: number }>(xs: T[] | undefined) => [...(xs ?? [])].sort((a, b) => a.frame - b.frame)
  return { camera: Object.fromEntries(Object.entries(k.camera ?? {}).map(([id, ks]) => [id, sortBy(ks)])), objects: Object.fromEntries(Object.entries(k.objects ?? {}).map(([id, ks]) => [id, sortBy(ks)])),
    skeleton: Object.fromEntries(Object.entries(k.skeleton ?? {}).filter(([, ks]) => ks?.length).map(([id, ks]) => [id, sortBy(ks)])),
    ...(k.props && Object.keys(k.props).length ? { props: k.props } : {}) }   // K7c: carried through every edit that spreads the keyframes
}

/** The two keys around a frame and the eased weight between them; null without keys. */
export function bracket<T extends { frame: number; ease: Ease }>(keys: T[], frame: number): { a: T; b: T; w: number } | null {
  const g = gapAt(keys, frame)
  return g && { a: g.a, b: g.b, w: g.w }
}

/** CV1: the gap a frame lies in — its keys, the eased weight, the plain share `t`, and on a smooth gap the neighbours that shape it:
 *  `p0` the key before `a` (null when `a` is reached eased or held — the motion leaves it from rest) and `p3` the key after `b` (null when
 *  that key is reached eased or held — the motion arrives at `b` at rest). */
export function gapAt<T extends { frame: number; ease: Ease }>(keys: T[], frame: number): { a: T; b: T; w: number; t: number; p0: T | null; p3: T | null } | null {
  if (!keys.length) return null
  if (frame <= keys[0].frame) return { a: keys[0], b: keys[0], w: 0, t: 0, p0: null, p3: null }
  const last = keys[keys.length - 1]
  if (frame >= last.frame) return { a: last, b: last, w: 0, t: 0, p0: null, p3: null }
  let i = 0
  while (i + 1 < keys.length && keys[i + 1].frame <= frame) i++
  const a = keys[i], b = keys[i + 1]
  const t = b.frame === a.frame ? 0 : (frame - a.frame) / (b.frame - a.frame)
  const flows = (k: T | undefined) => !!k && (k.ease === 'smooth' || k.ease === 'linear')
  const p0 = i > 0 && flows(a) ? keys[i - 1] : null, p3 = flows(keys[i + 2]) ? keys[i + 2] : null
  return { a, b, t, p0, p3, w: b.ease === 'ease' ? smoothstep(t) : b.ease === 'hold' ? 0 : t }
}
const nearV = (k: { frame: number } | null, v: number[] | undefined): Near<number[]> | null => (k && v ? { v, f: k.frame } : null)

export function sampleCamera(cam: StageCamera, keys: CameraKey[] | undefined, frame: number): StageCamera {
  const br = keys ? gapAt(keys, frame) : null
  if (!br) return cam
  const { a, b, w, t, p0, p3 } = br
  const wa = a.tangents?.out ?? 1, wb = b.tangents?.in ?? 1                                           // CV3
  if (b.ease === 'smooth' && a !== b) return { ...cam, pos: hermiteV(a.pos, b.pos, a.frame, b.frame, nearV(p0, p0?.pos), nearV(p3, p3?.pos), t, wa, wb),   // CV1
    target: hermiteV(a.target, b.target, a.frame, b.frame, nearV(p0, p0?.target), nearV(p3, p3?.target), t, wa, wb),
    focal_mm: hermite(a.focal_mm, b.focal_mm, a.frame, b.frame, p0 ? { v: p0.focal_mm, f: p0.frame } : null, p3 ? { v: p3.focal_mm, f: p3.frame } : null, t, wa, wb) }
  return { ...cam, pos: lerpV(a.pos, b.pos, w), target: lerpV(a.target, b.target, w), focal_mm: lerp(a.focal_mm, b.focal_mm, w) }
}

/** A joint's angles in a pose, whichever way the pose keeps them: under the joint's name, in `extra` under an old one, or not at all — then its
 *  preset's. (An old name's angles are the bone's own; motion between two of them is what it was.) */
export function angleOf(pose: StageObject['pose'] | undefined, j: SkeletonJoint): number[] {
  return saidOf(pose, j) ?? (POSES[pose?.preset ?? 'stand'] ?? POSES.stand).j[j as Joint] ?? [0, 0, 0]
}
/** What a pose itself says of a joint; null: nothing. A foot's old pitch counts toes up at the ball, the joint's angle toes down. */
function saidOf(pose: { joints?: Record<string, number[]>; extra?: Record<string, number[]> } | null | undefined, j: SkeletonJoint): number[] | null {
  const own = pose?.joints?.[j], foot = pose?.extra?.[j]
  if (own) return own
  if (foot) return j.endsWith('_ball') ? foot.map((v) => -v || 0) : foot
  for (const [n, v] of Object.entries(pose?.extra ?? {})) if (jointOfOld(n) === j) return v
  return null
}
const TWELVE: ReadonlySet<string> = new Set(JOINTS)
const finger = (j: string) => /_(thumb|index|middle|ring|pinky)[123]$/.test(j)
/** S2: a joint beyond the twelve that one of two poses says nothing of: a finger rests as the figure's own pose has it, all else at nothing.
 *  Null: nobody knows (a hand whose resting curl was never written down), and the one that does speak holds, as the old turns did. */
const restOf = (o: StageObject, j: string): number[] | null => (finger(j) ? o.pose?.joints?.[j] ?? null : [0, 0, 0])

/** A figure or a thing at a frame, by its keys: whole ones as `sampleWhole` has it, and over them the joints (or the place) that some keys hold
 *  by themselves (S2, jointKeys.ts). */
export const sampleObject = (o: StageObject, keys: ObjectKey[] | undefined, frame: number): StageObject => sampleHeld(o, keys, frame, sampleWhole, angleOf)

function sampleWhole(o: StageObject, keys: ObjectKey[] | undefined, frame: number): StageObject {
  const br = keys ? gapAt(keys, frame) : null
  if (!br) return o
  const { a, b, w, t, p0, p3 } = br
  const smooth = b.ease === 'smooth' && a !== b                                                     // CV1: through the key, turns whole
  const wa = a.tangents?.out ?? 1, wb = b.tangents?.in ?? 1                                           // CV3: the keys' tangent weights
  const transform = smooth
    ? { pos: hermiteV(a.transform.pos, b.transform.pos, a.frame, b.frame, nearV(p0, p0?.transform.pos), nearV(p3, p3?.transform.pos), t, wa, wb),
        rot: squadDeg(a.transform.rot, b.transform.rot, p0?.transform.rot ?? null, p3?.transform.rot ?? null, t, 'XYZ', wa, wb),
        scale: hermiteV(a.transform.scale, b.transform.scale, a.frame, b.frame, nearV(p0, p0?.transform.scale), nearV(p3, p3?.transform.scale), t, wa, wb) }
    : { pos: lerpV(a.transform.pos, b.transform.pos, w), rot: lerpDeg(a.transform.rot, b.transform.rot, w), scale: lerpV(a.transform.scale, b.transform.scale, w) }
  // a pose preset switches at the halfway point; explicit joints interpolate when both keys carry the same joint names
  let pose = o.pose
  const pa = a.pose ?? o.pose, pb = b.pose ?? o.pose
  if (pa || pb) {
    const near = w < 0.5 ? pa : pb
    const ja = pa?.joints ?? {}, jb = pb?.joints ?? {}
    const names = Object.keys(ja).filter((n) => n in jb && TWELVE.has(n))
    // CA1: two keys that both carry every joint (a library clip's, a preset keyed on a keyed figure) interpolate across a preset change too
    const full = names.length >= 12
    const j0 = smooth ? (p0?.pose ?? o.pose)?.joints ?? {} : {}, j3 = smooth ? (p3?.pose ?? o.pose)?.joints ?? {} : {}
    const turn = (u: number[], v: number[], n: string, x0: Record<string, number[]>, x3: Record<string, number[]>) =>
      smooth ? squadDeg(u, v, p0 ? x0[n] ?? null : null, p3 ? x3[n] ?? null : null, t, 'YXZ', wa, wb) : lerpDeg(u, asNear(u, v), w)   // CV1: a joint turns whole
    // S3c (D318): with calm curves the joint goes where its three curves go; at a key it stands as the key has it
    const calm = isCalm(o), joint = (u: number[], v: number[], n: string): number[] => {
      if (!calm || !isJoint(n)) return turn(u, v, n, j0, j3)
      if (a === b || t === 0 || w === 0) return u
      const cu = calmOf(n, u), cv = calmOf(n, v), before = (k: ObjectKey | null, x: Record<string, number[]>) => nearV(k, k && x[n] ? calmOf(n, x[n]) : undefined)
      return turnOf(n, smooth ? hermiteV(cu, cv, a.frame, b.frame, before(p0, j0), before(p3, j3), t, wa, wb) : lerpV(cu, cv, w), lerpDeg(u, v, w))
    }
    let joints: Record<string, number[]> = names.length && (pa?.preset === pb?.preset || full) ? Object.fromEntries(names.map((n) => [n, joint(ja[n], jb[n], n)])) : (near?.joints ?? {})
    const more = [...new Set([...Object.keys(ja), ...Object.keys(jb)])].filter((n) => !TWELVE.has(n))   // S2: the joints beyond the twelve, whatever the presets are
    if (more.length) joints = { ...joints, ...Object.fromEntries(more.map((n) => {
      const u = (isJoint(n) ? saidOf(pa, n) : ja[n]) ?? restOf(o, n), v = (isJoint(n) ? saidOf(pb, n) : jb[n]) ?? restOf(o, n)
      return [n, u && v ? joint(u, v, n) : (u ?? v)!]
    })) }
    // CA1: the Detailed level's own bones interpolate the same way (a bone only one key has holds that key's turn)
    const xa = pa?.extra ?? {}, xb = pb?.extra ?? {}
    const x0 = smooth ? (p0?.pose ?? o.pose)?.extra ?? {} : {}, x3 = smooth ? (p3?.pose ?? o.pose)?.extra ?? {} : {}
    const extra = Object.fromEntries([...new Set([...Object.keys(xa), ...Object.keys(xb)])].map((n) => [n, xa[n] && xb[n] ? turn(xa[n], xb[n], n, x0, x3) : (w < 0.5 ? xa[n] ?? xb[n] : xb[n] ?? xa[n])]))
    pose = { preset: near?.preset ?? 'stand', joints, extra, ground: lerp(pa?.ground ?? 0, pb?.ground ?? 0, w), pins: { ...(near?.pins ?? {}) }, contacts: { ...(near?.contacts ?? {}) }, gaze: near?.gaze ?? null }   // AP1: the drop eases between keys; AP1b: the nearer key's pins, contacts and gaze
  }
  return { ...o, transform, pose }
}

// ---- U5 (D157 G8; proto01_UI2 04 §3.2): clip blocks under the key layer ----
/** A clip block evaluated (blocks.ts): its keys at the stage's frames from `start` to `end`, and how many frames it eases in over. S4
 *  (proto05/23): on which row it lies, and with `over` how it lies on the rows beneath (motionRows.ts); without, it moves the whole figure. */
export interface BlockRun extends LaidRun { id: string; row?: number }
/** The frames a key of the layer reaches into a block it lies in: a correction eases in and out over them. */
export const CORRECTION_FRAMES = 6
let runsOf: (doc: StageDoc, objectId: string, layer?: ObjectKey[]) => BlockRun[] = () => []
/** blocks.ts registers the evaluated blocks here (anim.ts stays pure of the motion library and its loads). */
export function setBlockRuns(fn: (doc: StageDoc, objectId: string, layer?: ObjectKey[]) => BlockRun[]): void { runsOf = fn }

const keyOf = (o: StageObject, frame: number, ease: Ease = 'linear'): ObjectKey => ({ frame, ease, transform: o.transform, pose: o.pose ? { ...o.pose, joints: o.pose.joints ?? {} } : null })
/** Two states of a figure mixed (w = 0: a, 1: b), by the keys' own interpolation. */
export function mixObjects(o: StageObject, a: StageObject, b: StageObject, w: number): StageObject {
  return w <= 0 ? a : w >= 1 ? b : sampleObject(o, [keyOf(a, 0), keyOf(b, 1)], w)
}

/** A figure at a frame under its blocks and its key layer (04 §3.2). Outside the blocks the layer interpolates as before, reaching each
 *  block's first pose and leaving from its last; inside a block (the latest started wins) the block plays, eased in over its `blendIn`
 *  from where the figure was, and each layer key inside it is a correction easing in and out over CORRECTION_FRAMES. */
export function sampleFigure(o: StageObject, layer: ObjectKey[] | undefined, runs: BlockRun[], frame: number): StageObject {
  if (!runs.some((r) => r.over)) return sampleChain(o, layer, runs, runs, frame)
  const rows = rowsAt(o, layer, runs, frame)
  return rows.length ? rows[rows.length - 1].at : beneath(o, layer, runs, frame)
}
/** S4: the figure under its keys and the motions that move all of it, without those that lie over them. */
export const beneath = (o: StageObject, layer: ObjectKey[] | undefined, runs: BlockRun[], frame: number): StageObject => sampleChain(o, layer, runs.filter((r) => !r.over), runs, frame)
/** S4: the motions that lie over the figure at a frame, from the lowest row up, each with the figure before and after it is laid; a motion of
 *  the whole figure hides what lies under it. */
export function rowsAt(o: StageObject, layer: ObjectKey[] | undefined, runs: BlockRun[], frame: number): { run: BlockRun; under: StageObject; at: StageObject }[] {
  const run = playing(runs.filter((r) => !r.over), frame)
  let under = beneath(o, layer, runs, frame)
  const floor = run?.floor ?? under.transform.pos[1]
  return runs.filter((r) => r.over && frame >= r.start && frame <= r.end && (!run || (r.row ?? 0) > (run.row ?? 0))).sort((a, b) => (a.row ?? 0) - (b.row ?? 0) || a.start - b.start)
    .map((r) => { const was = under; under = laid(o, was, r, frame, floor, HOW); return { run: r, under: was, at: under } })
}
/** The motion of the whole figure that plays at a frame: on the upper row, and of two on one row the one that began later. */
const playing = (chain: BlockRun[], frame: number): BlockRun | undefined =>
  [...chain].sort((a, b) => (a.row ?? 0) - (b.row ?? 0) || a.start - b.start).filter((r) => frame >= r.start && frame <= r.end).pop()

/** The figure under its keys and the motions that move all of it (`runs`); `all`: these and those that lie over them. */
function sampleChain(o: StageObject, layer: ObjectKey[] | undefined, runs: BlockRun[], all: BlockRun[], frame: number): StageObject {
  if (!runs.length) return sampleObject(o, layer, frame)
  const inBlock = (f: number) => runs.some((r) => f >= r.start && f <= r.end)
  const outside = [...(layer ?? []).filter((k) => !inBlock(k.frame)),
    ...runs.flatMap((r) => [{ ...withHands(o, r.keys[0]), frame: r.start, ease: 'ease' as Ease }, { ...withHands(o, r.keys[r.keys.length - 1]), frame: r.end }])].sort((a, b) => a.frame - b.frame)
  const run = playing(runs, frame)
  if (!run) return sampleObject(o, outside, frame)
  let at = withHands(o, sampleObject(o, run.keys, frame))
  if (run.row) {                                                       // S4: on an upper row it comes out of what goes on beneath, and may go back into it
    const under = all.filter((r) => (r.row ?? 0) < run.row!), goesOn = under.some((r) => !r.over && r.start <= run.end && r.end > run.end)
    const into = run.blendIn > 0 && frame < run.start + run.blendIn ? smoothstep((frame - run.start) / run.blendIn) : 1
    const out = goesOn && run.blendOut && frame > run.end - run.blendOut ? smoothstep((run.end - frame) / run.blendOut) : 1
    if (into * out < 1) at = mixObjects(o, sampleFigure(o, layer, under, frame), at, into * out)
  } else if (run.blendIn > 0 && frame < run.start + run.blendIn) {
    // D319: one that begins while another still plays comes out of where that one has brought the figure; only its first frame lies before this
    // one's start, and somebody jumped back to the beginning of their walk
    const earlier = runs.filter((r) => r.start < run.start), goesOn = earlier.some((r) => r.end >= run.start)
    const before = goesOn ? sampleChain(o, layer, earlier, all, run.start) : sampleObject(o, outside.filter((k) => k.frame < run.start), run.start)
    at = mixObjects(o, before, at, smoothstep((frame - run.start) / run.blendIn))
  }
  if (run.corrections?.length) at = correctedBy(o, at, run.corrections, frame)
  return correctedBy(o, at, (layer ?? []).filter((k) => k.frame >= run.start && k.frame <= run.end), frame)
}

/** A motion's pose at a frame with the corrections near it, each over CORRECTION_FRAMES to its both sides. */
function correctedBy(o: StageObject, at: StageObject, keys: ObjectKey[], frame: number): StageObject {
  for (const k of keys) {
    const d = Math.abs(frame - k.frame)
    if (d >= CORRECTION_FRAMES) continue
    const w = smoothstep(1 - d / CORRECTION_FRAMES)
    // C2 (P8): a correction key holds only the joints the author changed — they go over the block's pose, which keeps moving the figure;
    // a key from before C2 (the whole pose) mixes in whole, as it did
    at = mixObjects(o, at, k.correction || k.holds ? corrected(at, k) : sampleObject(o, [k], k.frame), w)
  }
  return at
}
export const HOW: How = { sample: (o, keys, frame) => sampleObject(o, keys, frame), angleOf: (pose, j) => angleOf(pose, j), correct: correctedBy }

/** S2: a movement that says nothing of the hands leaves them as the figure's own pose has them: a fist goes on through a walk. */
function withHands<T extends { pose?: unknown }>(o: StageObject, at: T): T {
  const own = Object.entries(o.pose?.joints ?? {}).filter(([j]) => finger(j) || j.endsWith('_wrist')), pose = at.pose as StageObject['pose']
  if (!own.length || !pose) return at
  const said = new Set([...Object.keys(pose.joints ?? {}), ...Object.keys(pose.extra ?? {}).map(jointOfOld)]), add = own.filter(([j]) => !said.has(j))
  return add.length ? { ...at, pose: { ...pose, joints: { ...pose.joints, ...Object.fromEntries(add) } } } : at
}

/** The block's pose at a frame with a correction's joints (and the Detailed level's bones) laid over it; everything else the block's. */
export function corrected(at: StageObject, k: ObjectKey): StageObject {
  const pose = at.pose ?? { preset: 'stand', joints: {}, extra: {}, ground: 0, pins: {}, contacts: {}, gaze: null }
  const has = (x: unknown) => !!x && typeof x === 'object' && Object.keys(x as object).length > 0
  return { ...at, pose: { ...pose, joints: { ...(pose.joints ?? {}), ...(k.pose?.joints ?? {}) }, extra: { ...(pose.extra ?? {}), ...(k.pose?.extra ?? {}) },
    ...(k.pose?.gaze ? { gaze: k.pose.gaze } : {}), ...(has(k.pose?.pins) ? { pins: k.pose!.pins } : {}), ...(has(k.pose?.contacts) ? { contacts: k.pose!.contacts } : {}) } }   // K12
}

type Body = NonNullable<StageObject['body']>
/** Two bodies blended factor by factor (the hands at rest too); what is not a number switches at the half. */
function lerpBody(a: Body, b: Body, w: number): Body {
  const blend = (x: Record<string, unknown>, y: Record<string, unknown>): Record<string, unknown> => {
    const out: Record<string, unknown> = { ...(w < 0.5 ? x : y) }
    for (const key of Object.keys(y)) {
      const u = x[key], v = y[key]
      if (typeof u === 'number' && typeof v === 'number') out[key] = lerp(u, v, w)
      else if (u && v && typeof u === 'object' && typeof v === 'object' && !Array.isArray(u)) out[key] = blend(u as Record<string, unknown>, v as Record<string, unknown>)
    }
    return out
  }
  return blend(a as unknown as Record<string, unknown>, b as unknown as Record<string, unknown>) as unknown as Body
}

/** CS3: the figure's body at a frame under its skeleton keys — the last key at or before it, reached (smoothstep) over its transition from
 *  the body before it; before the first key, or without keys, the figure's own. */
export function sampleBody(o: StageObject, keys: SkeletonKey[] | undefined, frame: number): StageObject {
  if (!keys?.length) return o
  const own = o.body ?? null
  const of = (k: SkeletonKey) => k.body ?? own
  let i = -1
  while (i + 1 < keys.length && keys[i + 1].frame <= frame) i++
  if (i < 0) return o
  const k = keys[i], to = of(k), from = i > 0 ? of(keys[i - 1]) : own
  const t = k.transition > 0 ? Math.min(1, (frame - k.frame) / k.transition) : 1
  const body = t >= 1 || !from || !to ? to : lerpBody(from, to, smoothstep(t))
  return body === own ? o : { ...o, body }
}

/** CS3: a body's fingerprint (FNV-1a over its fields in order, numbers to 4 places) — a final's guide stamps one per frame. */
export function bodyHash(body: unknown): string {
  const stable = (v: unknown): string => typeof v === 'number' ? String(Math.round(v * 1e4) / 1e4) : v === null || typeof v !== 'object' ? JSON.stringify(v ?? null)
    : Array.isArray(v) ? `[${v.map(stable).join(',')}]` : `{${Object.keys(v).sort().map((key) => `${JSON.stringify(key)}:${stable((v as Record<string, unknown>)[key])}`).join(',')}}`
  const s = stable(body)
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return h.toString(16).padStart(8, '0')
}

/** The document as it stands at a frame: keyed cameras and objects sampled (CS3: the figures' bodies too), the rest as they are. */
export function sampleDoc(doc: StageDoc, frame: number): StageDoc {
  doc = expanded(doc)                                                   // K7b: a scatter's instances are figures like any other
  const k = keyframesOf(doc), sk = k.skeleton ?? {}
  const tracks = Object.keys(doc.tracks ?? {})                          // U5: a figure with clip blocks and no keys moves too
  const props = k.props ?? {}                                           // K7c: keyed properties (a light's intensity, a visibility …)
  if (!Object.keys(k.camera).length && !Object.keys(k.objects).length && !Object.keys(sk).length && !tracks.length && !Object.keys(props).length) return doc
  return { ...doc, cameras: doc.cameras.map((c) => sampleCamera(c, k.camera[c.id], frame)),
    objects: doc.objects.map((o) => sampleProps(sampleBody(sampleFigure(o, k.objects[o.id], tracks.includes(o.id) ? runsOf(doc, o.id, k.objects[o.id]) : [], frame), sk[o.id], frame), props[o.id], frame)) }
}

/** review K93: one object sampled frame after frame — its keys sorted and its clip blocks' runs read once, not the whole document per frame
 *  (the timeline's back-to-camera rows sampled every object and camera at every frame of the range, per figure, on every edit). The figure's
 *  place, turn and pose as sampleDoc gives them (its skeleton keys aside); null when there is no such object. */
export function objectSampler(doc: StageDoc, objectId: string): ((frame: number) => StageObject) | null {
  doc = expanded(doc)                                                   // K7b
  const o = doc.objects.find((x) => x.id === objectId)
  if (!o) return null
  const k = keyframesOf(doc), layer = k.objects[objectId], props = k.props?.[objectId]
  const runs = doc.tracks && objectId in doc.tracks ? runsOf(doc, objectId, layer) : []
  return (frame) => sampleProps(sampleFigure(o, layer, runs, frame), props, frame)   // K7c: its keyed properties too
}

/** A key written at its frame (replacing one already there), the list kept sorted. */
export function withKey<T extends { frame: number }>(keys: T[] | undefined, key: T): T[] {
  return [...(keys ?? []).filter((k) => k.frame !== key.frame), key].sort((a, b) => a.frame - b.frame)
}
export function withoutKey<T extends { frame: number }>(keys: T[] | undefined, frame: number): T[] {
  return (keys ?? []).filter((k) => k.frame !== frame)
}
/** Every frame that has a key on the camera or on any object — the strip's markers. */
export function keyedFrames(k: Keyframes, cameraId: string | null): number[] {
  const out = new Set<number>()
  if (cameraId) for (const key of k.camera[cameraId] ?? []) out.add(key.frame)
  for (const ks of Object.values(k.objects)) for (const key of ks) out.add(key.frame)
  for (const ks of Object.values(k.skeleton ?? {})) for (const key of ks) out.add(key.frame)
  return [...out].sort((a, b) => a - b)
}
/** The previous / next keyed frame from `frame`, or null. */
export function neighbourKey(frames: number[], frame: number, dir: -1 | 1): number | null {
  const c = dir < 0 ? frames.filter((f) => f < frame) : frames.filter((f) => f > frame)
  return c.length ? (dir < 0 ? c[c.length - 1] : c[0]) : null
}
/** The clip's frame count for a range, snapped to the model's n·step + 1 (LTX: 8n + 1) without exceeding the range. */
export function clipFrames(start: number, end: number, step = 8): number {
  const n = Math.max(2, end - start + 1)
  return Math.max(step + 1, Math.floor((n - 1) / step) * step + 1)
}
