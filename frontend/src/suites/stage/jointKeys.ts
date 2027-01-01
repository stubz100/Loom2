// S2 (D315, .docs/proto05/19 §3): keys that hold only what was moved. A key without `holds` is a key for everything, as all keys were before;
// one with it holds the joints it names, the figure's place, or both. Each joint goes its own way through the keys that hold it, by the same
// reckoning as a whole key (anim.ts sampleObject): smooth, eased, straight or held, with its handles. What hangs together goes together: how
// far the figure is let down belongs to the legs, a hand or foot held to something to its arm or leg, where somebody looks to the head.
// A figure whose keys all hold everything is worked out as it always was, to the last digit: nothing here runs for it. Pure.
import type { StageObject } from '../../api/types'
import type { ObjectKey } from './anim'
import { isJoint, jointOfOld, partOf, type BodyPart, type SkeletonJoint } from './jointNames'

/** The figure's place, turn and size, as one of the things a key can hold. */
export const PLACE = 'place'
export type Held = SkeletonJoint | typeof PLACE
type Pose = NonNullable<StageObject['pose']>
type PinEnd = 'r_hand' | 'l_hand' | 'r_foot' | 'l_foot'
const ENDS: Record<PinEnd, BodyPart> = { r_hand: 'r_arm', l_hand: 'l_arm', r_foot: 'r_leg', l_foot: 'l_leg' }

/** What a key holds; null: everything. Names nobody knows (a later loom2's) are passed over. */
export const holdsOf = (k: Pick<ObjectKey, 'holds'>): Held[] | null => (k.holds ? k.holds.filter((h): h is Held => h === PLACE || isJoint(h)) : null)
export const holds = (k: Pick<ObjectKey, 'holds'>, what: Held): boolean => !k.holds || k.holds.includes(what)
const holdsPart = (k: ObjectKey, parts: BodyPart[]): boolean => !k.holds || k.holds.some((h) => isJoint(h) && parts.includes(partOf(h)))

/** A figure at a frame. `whole`: today's reckoning (anim.ts sampleObject). `angleOf`: a joint's angles in a pose, whichever way the pose keeps
 *  them (named, in `extra` under an old name, or not at all: its preset's). */
export function sampleHeld(o: StageObject, keys: ObjectKey[] | undefined, frame: number, whole: (o: StageObject, keys: ObjectKey[] | undefined, frame: number) => StageObject,
  angleOf: (pose: Pose | null | undefined, j: SkeletonJoint) => number[]): StageObject {
  if (!keys?.some((k) => k.holds)) return whole(o, keys, frame)
  const base = whole(o, keys.filter((k) => !k.holds), frame)
  const some = keys.filter((k) => k.holds), named = new Set(some.flatMap((k) => holdsOf(k)!))
  const through = (held: (k: ObjectKey) => boolean) => whole(o, keys.filter(held), frame)
  // joints held by the very same keys go through them together
  const groups = new Map<string, SkeletonJoint[]>()
  for (const j of named) if (j !== PLACE) { const who = some.flatMap((k, i) => (k.holds!.includes(j) ? [i] : [])).join(' '); groups.set(who, [...(groups.get(who) ?? []), j]) }
  const joints: Record<string, number[]> = {}
  for (const js of groups.values()) {
    const way = keys.filter((k) => holds(k, js[0])).map((k): ObjectKey => ({ ...k, holds: undefined,
      pose: { preset: 'stand', joints: Object.fromEntries(js.map((j) => [j, angleOf((k.pose ?? o.pose) as Pose | null | undefined, j)])) } }))
    Object.assign(joints, whole({ ...o, pose: null }, way, frame).pose?.joints)
  }
  const now: Pose = { preset: 'stand', joints: {}, extra: {}, ground: 0, pins: {}, contacts: {}, gaze: null, ...(base.pose ?? {}) }
  const own = (name: string) => { const j = jointOfOld(name); return !j || !named.has(j) }                     // a turn kept under an old name gives way to the joint's own
  const pose: Pose = { ...now, joints: { ...now.joints, ...joints }, extra: Object.fromEntries(Object.entries(now.extra ?? {}).filter(([n]) => own(n))),
    pins: { ...now.pins }, contacts: { ...now.contacts } }
  const any = (parts: BodyPart[]) => some.some((k) => holdsPart(k, parts))
  if (any(['r_leg', 'l_leg'])) pose.ground = through((k) => holdsPart(k, ['r_leg', 'l_leg'])).pose?.ground ?? 0
  if (any(['head'])) pose.gaze = through((k) => holdsPart(k, ['head'])).pose?.gaze ?? null
  for (const [end, part] of Object.entries(ENDS) as [PinEnd, BodyPart][]) if (any([part])) {
    const at = through((k) => holdsPart(k, [part])).pose
    for (const what of ['pins', 'contacts'] as const) {
      const v = at?.[what]?.[end], into = pose[what] as Record<string, unknown>
      if (v) into[end] = v; else delete into[end]
    }
  }
  return { ...o, transform: named.has(PLACE) ? through((k) => holds(k, PLACE)).transform : base.transform, pose }
}
