// S2b (D315, .docs/proto05/19 §2): what a pose kept under old names — a wrist or a finger under a bone's name and in that bone's axes, a foot's
// pitch — put under the joints' own names. Only when a figure's hands, feet or back are changed, never by opening a scene; then for the whole
// figure at once, its own pose and every key, so that two keys of it are always told in the same words. Pure: the axes are the rig's
// (`Detailed.named`, handed in as `named`).
import type { StageDoc, StageObject } from '../../api/types'
import { keyframesOf, sampleObject, type ObjectKey } from './anim'
import { isJoint, jointOfOld, partOf, SKELETON, type SkeletonJoint } from './jointNames'
import { JOINTS } from './presetPoses'

export type Turns = Partial<Record<SkeletonJoint, number[]>>
/** A rig's own reading of `extra` (detailed.ts): with `all` also what it leaves at rest. */
export type Named = (extra?: Record<string, number[]> | null, all?: boolean) => Turns
type Pose = NonNullable<StageObject['pose']>

export const TWELVE: ReadonlySet<string> = new Set(JOINTS)
export const isFinger = (j: string): boolean => isJoint(j) && /_hand$/.test(partOf(j))
/** A turn worth keeping: a joint but a finger rests at nothing, so nothing is what its absence says. */
const says = (j: string, v: number[]) => isFinger(j) || v.some((x) => Math.abs(x) > 1e-6)

/** A pose with its old names read into the joints' own. `whole`: it stands for everything, so the fingers it does not speak of are named where
 *  they rest (each hand's own curl, which no name's absence could tell two keys). */
export function namedPose<P extends { joints?: Record<string, number[]>; extra?: Record<string, number[]> }>(pose: P, named: Named, whole: boolean): P {
  const old = Object.keys(pose.extra ?? {})
  const turns = Object.fromEntries(Object.entries(named(pose.extra, whole)).filter(([j, v]) => says(j, v!))) as Record<string, number[]>
  return { ...pose, joints: inOrder({ ...turns, ...(pose.joints ?? {}) }), extra: Object.fromEntries(old.filter((n) => !jointOfOld(n)).map((n) => [n, pose.extra![n]])) }
}
/** The same joints, the twelve first and in their own order, then the others as the tree has them. */
export const inOrder = (joints: Record<string, number[]>): Record<string, number[]> =>
  Object.fromEntries([...JOINTS, ...SKELETON.filter((j) => !TWELVE.has(j)), ...Object.keys(joints).filter((n) => !isJoint(n))].filter((n) => joints[n]).map((n) => [n, joints[n]]))

/** True when nothing of the figure is kept under an old name and its whole keys all speak of its fingers, or none of it does. */
const done = (o: StageObject, keys: ObjectKey[], named: Named): boolean => {
  const fingers = Object.keys(named(null, true)).filter(isFinger)                                    // those this figure's hands have
  const poses = [o.pose, ...keys.filter((k) => !k.holds && !k.correction).map((k) => k.pose)].filter((p): p is Pose => !!p)
  return ![...poses, ...keys.map((k) => k.pose)].some((p) => Object.keys(p?.extra ?? {}).some((n) => jointOfOld(n))) && poses.every((p) => fingers.every((j) => p.joints?.[j]))
}
/** The scene with one figure told in the joints' names throughout. The same scene when there is nothing to do. */
export function namedFigure(doc: StageDoc, id: string, named: Named | null | undefined): StageDoc {
  const o = doc.objects.find((x) => x.id === id), k = keyframesOf(doc), keys = k.objects[id] ?? []
  if (!named || o?.kind !== 'mannequin' || done(o, keys, named)) return doc
  const own = namedPose({ preset: 'stand', joints: {}, extra: {}, ground: 0, pins: {}, contacts: {}, gaze: null, ...(o.pose ?? {}) } as Pose, named, true)
  const objects = doc.objects.map((x) => (x.id === id ? { ...x, pose: own } : x))
  if (!keys.length) return { ...doc, objects }
  // a whole key that says nothing of a bone showed the turn of the key beside it: that is what it says from now on, and the figure stands as it did
  const whole = keys.filter((q) => !q.holds && !q.correction), shown = (q: ObjectKey) => sampleObject(o, whole, q.frame).pose?.extra ?? q.pose!.extra
  return { ...doc, objects, keyframes: { ...k, objects: { ...k.objects, [id]: keys.map((q) => (!q.pose ? q : whole.includes(q) ? { ...q, pose: namedPose({ ...q.pose, extra: shown(q) }, named, true) } : { ...q, pose: namedPose(q.pose, named, false) })) } } } as StageDoc
}

/** What a pose keeps of its hands when another is put in its place: a preset says nothing of fingers and wrists. */
export const handsOf = (joints: Record<string, number[]> | undefined): Record<string, number[]> =>
  Object.fromEntries(Object.entries(joints ?? {}).filter(([j]) => isFinger(j) || /_wrist$/.test(j)))
