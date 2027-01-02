// S2c (D315, .docs/proto05/19 §3): which of a figure's joints a key gets when something is turned or *Key* is pressed — what was moved, the
// part of the body it belongs to, or everything — and how a key is given up, moved or taken away one part at a time. Pure; jointKeys.ts works
// out what such keys play. A key for everything that is already there stays one.
import * as THREE from 'three'
import type { StageObject } from '../../api/types'
import { angleOf, withKey, withoutKey, type Ease, type ObjectKey } from './anim'
import { holdsOf, PLACE, type Held } from './jointKeys'
import { BODY_PARTS, isJoint, jointsOf, jointWord, partOf, partWord, SKELETON, type BodyPart, type SkeletonJoint } from './jointNames'
import { inOrder, isFinger } from './jointTurns'

export type KeyWay = 'moved' | 'part' | 'all'
export const KEY_WAYS: { way: KeyWay; label: string; holds: string; text: string }[] = [
  { way: 'moved', label: 'What I moved', holds: 'what I moved', text: 'the joints that were turned, or its spot if somebody was moved; Key what is picked takes the picked joint' },
  { way: 'part', label: 'This part', holds: 'this part', text: 'the whole part of the body the joint is in: an arm, a hand, a leg, the back, the head' },
  { way: 'all', label: 'Everything', holds: 'everything', text: 'its spot and every joint' }]
/** What a row of the timeline can be of: a part of the body, or where the figure is. */
export type KeyPart = BodyPart | typeof PLACE
export const KEY_PARTS: readonly KeyPart[] = [PLACE, ...BODY_PARTS]
export const keyPartWord = (p: KeyPart): string => (p === PLACE ? 'spot' : partWord(p))
const partHeld = (h: Held): KeyPart => (h === PLACE ? PLACE : partOf(h))
/** The parts a key for a part has something of; null: a key for everything. */
export const partsOf = (k: Pick<ObjectKey, 'holds'>): KeyPart[] | null => { const h = holdsOf(k); return h && KEY_PARTS.filter((p) => h.some((x) => partHeld(x) === p)) }
/** What a key holds, in words: "the right arm, the head" — or a single joint by its name. */
export function heldWords(k: Pick<ObjectKey, 'holds'>): string {
  const h = holdsOf(k)
  if (!h) return 'everything'
  return partsOf(k)!.map((p) => { const js = h.filter((x): x is SkeletonJoint => x !== PLACE && partHeld(x) === p); return p === PLACE ? 'its spot' : js.length > 2 ? `the ${partWord(p)}` : js.map(jointWord).join(', ') }).join(', ')
}

const quat = (e: number[]) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...([0, 1, 2].map((i) => THREE.MathUtils.degToRad(e[i] ?? 0)) as [number, number, number]), 'YXZ'))
/** How far apart two turns are, in degrees (angles can say the same turn in two ways). */
const between = (a: number[], b: number[]): number => (a.every((v, i) => v === b[i]) ? 0 : THREE.MathUtils.radToDeg(quat(a).angleTo(quat(b))))
const LIMB_OF = { r_hand: 'r_arm', l_hand: 'l_arm', r_foot: 'r_leg', l_foot: 'l_leg' } as const
type State = Pick<StageObject, 'transform' | 'pose'>

/** What an edit changed: the joints turned by more than a tenth of a degree, the place, and through what hangs on them the head (where
 *  somebody looks), an arm or a leg (held to something, let go). */
export function touched(was: State, now: State): Held[] {
  const out = new Set<Held>(SKELETON.filter((j) => between(angleOf(was.pose, j), angleOf(now.pose, j)) > 0.1))
  if (JSON.stringify(was.transform) !== JSON.stringify(now.transform)) out.add(PLACE)
  if (JSON.stringify(was.pose?.gaze ?? null) !== JSON.stringify(now.pose?.gaze ?? null)) { out.add('neck'); out.add('head') }
  for (const [end, part] of Object.entries(LIMB_OF) as [keyof typeof LIMB_OF, BodyPart][])
    if (['pins', 'contacts'].some((w) => JSON.stringify((was.pose as never as Record<string, Record<string, unknown>> | null)?.[w]?.[end] ?? null) !== JSON.stringify((now.pose as never as Record<string, Record<string, unknown>> | null)?.[w]?.[end] ?? null))) jointsOf(part).forEach((j) => out.add(j))
  if (Math.abs((was.pose?.ground ?? 0) - (now.pose?.ground ?? 0)) > 1e-4) for (const p of ['r_leg', 'l_leg'] as const) jointsOf(p).forEach((j) => out.add(j))
  return [PLACE, ...SKELETON].filter((h) => out.has(h as Held)) as Held[]
}
/** The parts those are in, whole. */
export const widened = (what: Held[]): Held[] => { const ps = new Set(what.map(partHeld)); return [...(ps.has(PLACE) ? [PLACE as Held] : []), ...BODY_PARTS.filter((p) => ps.has(p)).flatMap((p) => jointsOf(p))] }

/** A key at `frame` with `what` of a figure as it is now, on top of what the key there already holds. A key for everything there stays one. */
export function partKey(way: KeyWay, frame: number, ease: Ease, now: State, what: Held[], there: ObjectKey | undefined): ObjectKey {
  const transform = { pos: [...now.transform.pos], rot: [...now.transform.rot], scale: [...now.transform.scale] }
  const whole = way === 'all' || (there && !there.holds && !there.correction)
  if (whole || !what.length) return { frame, ease, transform, pose: now.pose as ObjectKey['pose'] }
  const had = there ? holdsOf(there) ?? [] : [], add = way === 'part' ? widened(what) : what
  const holds = [PLACE, ...SKELETON].filter((h) => (had as string[]).includes(h) || (add as string[]).includes(h)) as Held[]
  return only({ frame, ease, transform: add.includes(PLACE) || !had.includes(PLACE) ? transform : there!.transform, pose: now.pose as ObjectKey['pose'],
    ...(there?.tangents ? { tangents: there.tangents } : {}) }, holds)
}

/** A key cut down to what it is to hold: those joints by their angles, and of the rest of the pose what hangs on them. */
export function only(k: ObjectKey, holds: Held[]): ObjectKey {
  const p = k.pose, js = holds.filter((h): h is SkeletonJoint => h !== PLACE && isJoint(h)), parts = new Set(js.map(partOf))
  const ends = (Object.keys(LIMB_OF) as (keyof typeof LIMB_OF)[]).filter((e) => parts.has(LIMB_OF[e])), pick = <T,>(r: Record<string, T> | undefined) => Object.fromEntries(ends.filter((e) => r?.[e]).map((e) => [e, r![e]]))
  return { ...k, holds, pose: js.length ? { preset: p?.preset ?? 'stand', joints: inOrder(Object.fromEntries(js.map((j) => [j, [...angleOf(p as never, j)]]))), extra: {},
    ground: parts.has('r_leg') || parts.has('l_leg') ? p?.ground ?? 0 : 0, pins: pick(p?.pins) as never, contacts: pick(p?.contacts as never) as never, gaze: parts.has('head') ? p?.gaze ?? null : null } : null }
}
/** What a key for everything holds when it is told one by one (a finger only where the key speaks of it). */
export const everything = (k: ObjectKey): Held[] => (k.pose ? [PLACE, ...SKELETON.filter((j) => !isFinger(j) || k.pose?.joints?.[j])] : [PLACE]) as Held[]
/** A key without some of what it holds; null: nothing is left of it. */
export function keyWithout(k: ObjectKey, drop: (h: Held) => boolean): ObjectKey | null {
  const had = holdsOf(k) ?? everything(k), left = had.filter((h) => !drop(h))
  return left.length === had.length ? k : left.length ? only(k, left) : null
}
export const keyWith = (k: ObjectKey, into: ObjectKey | undefined): ObjectKey => {
  if (!into) return k
  if (!into.holds) return { ...into, pose: into.pose || k.pose ? { ...(into.pose ?? k.pose!), joints: inOrder({ ...(into.pose?.joints ?? {}), ...(k.pose?.joints ?? {}) }) } : into.pose, transform: holdsOf(k)?.includes(PLACE) ? k.transform : into.transform }
  const a = holdsOf(into)!, b = holdsOf(k)!, holds = [PLACE, ...SKELETON].filter((h) => (a as string[]).includes(h) || (b as string[]).includes(h)) as Held[]
  const pa = into.pose, pb = k.pose, legs = b.some((h) => h !== PLACE && /leg$/.test(partOf(h))), head = b.some((h) => h !== PLACE && partOf(h) === 'head')
  return { ...into, holds, transform: b.includes(PLACE) ? k.transform : into.transform, pose: !pa || !pb ? pa ?? pb : { ...pa, joints: inOrder({ ...pa.joints, ...pb.joints }), ground: legs ? pb.ground : pa.ground,
    gaze: head ? pb.gaze : pa.gaze, pins: { ...pa.pins, ...pb.pins }, contacts: { ...pa.contacts, ...pb.contacts } as never } }
}
/** One part of a key taken to another frame, the rest of the key left where it is. */
export function partMoved(keys: ObjectKey[], part: KeyPart, from: number, to: number, copy = false): ObjectKey[] {
  const k = keys.find((x) => x.frame === from), h = k && holdsOf(k)
  if (!k || !h || from === to) return keys
  const mine = h.filter((x) => partHeld(x) === part)
  if (!mine.length) return keys
  const rest = keyWithout(k, (x) => partHeld(x) === part), there = keys.find((x) => x.frame === to), left = withoutKey(keys, from)
  return withKey(copy ? keys : rest ? withKey(left, rest) : left, keyWith({ ...only(k, mine), frame: to }, there))
}
/** One part taken out of the key at a frame. */
export function partRemoved(keys: ObjectKey[], part: KeyPart, frame: number): ObjectKey[] {
  const k = keys.find((x) => x.frame === frame), rest = k && keyWithout(k, (x) => partHeld(x) === part)
  return !k ? keys : rest ? withKey(keys, rest) : withoutKey(keys, frame)
}
/** One joint taken out of it. */
export function jointRemoved(keys: ObjectKey[], joint: SkeletonJoint, frame: number): ObjectKey[] {
  const k = keys.find((x) => x.frame === frame), rest = k && keyWithout(k, (x) => x === joint)
  return !k ? keys : rest ? withKey(keys, rest) : withoutKey(keys, frame)
}
/** Every key's part of it gone. */
export const partGone = (keys: ObjectKey[], part: KeyPart): ObjectKey[] => keys.flatMap((k) => { const r = k.holds ? keyWithout(k, (x) => partHeld(x) === part) : k; return r ? [r] : [] })
