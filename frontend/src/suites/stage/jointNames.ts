// S2 (D315, .docs/proto05/19 §2): the one skeleton — fifty-two joints in one tree, the same for the clay, the openpose and (S3, S4) a model's own
// bones and a recorded movement. The twelve joints there always were keep their names; waist, chest, the collars, the wrists, the fingers and
// the feet are new among them. At rest the new ones turn nothing. Pure: names and who hangs from whom, no three.js.

export type Side = 'r' | 'l'
export const SIDES: Side[] = ['r', 'l']
export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const
export type Finger = (typeof FINGERS)[number]
type Trunk = 'root' | 'spine' | 'waist' | 'chest' | 'neck' | 'head'
type Limb = 'collar' | 'shoulder' | 'elbow' | 'wrist' | 'hip' | 'knee' | 'ankle' | 'ball'
/** A joint of the skeleton; a finger's are counted from the knuckle out (1 to 3). */
export type SkeletonJoint = Trunk | `${Side}_${Limb}` | `${Side}_${Finger}${1 | 2 | 3}`

/** The parts of a body, as its rows on the timeline and *This part* know them. */
export const BODY_PARTS = ['body', 'head', 'r_arm', 'l_arm', 'r_hand', 'l_hand', 'r_leg', 'l_leg'] as const
export type BodyPart = (typeof BODY_PARTS)[number]

const TREE: [SkeletonJoint, SkeletonJoint | null, BodyPart][] = [
  ['root', null, 'body'], ['spine', 'root', 'body'], ['waist', 'spine', 'body'], ['chest', 'waist', 'body'], ['neck', 'chest', 'head'], ['head', 'neck', 'head'],
  ...SIDES.flatMap((s): [SkeletonJoint, SkeletonJoint | null, BodyPart][] => [
    [`${s}_collar`, 'chest', `${s}_arm`], [`${s}_shoulder`, `${s}_collar`, `${s}_arm`], [`${s}_elbow`, `${s}_shoulder`, `${s}_arm`], [`${s}_wrist`, `${s}_elbow`, `${s}_arm`],
    ...FINGERS.flatMap((f): [SkeletonJoint, SkeletonJoint | null, BodyPart][] => [
      [`${s}_${f}1`, `${s}_wrist`, `${s}_hand`], [`${s}_${f}2`, `${s}_${f}1`, `${s}_hand`], [`${s}_${f}3`, `${s}_${f}2`, `${s}_hand`]]),
    [`${s}_hip`, 'root', `${s}_leg`], [`${s}_knee`, `${s}_hip`, `${s}_leg`], [`${s}_ankle`, `${s}_knee`, `${s}_leg`], [`${s}_ball`, `${s}_ankle`, `${s}_leg`],
  ]),
]
const PARENT = new Map(TREE.map(([j, p]) => [j, p])), PART = new Map(TREE.map(([j, , p]) => [j, p]))

/** All fifty-two, whoever holds another before what hangs from them. */
export const SKELETON: readonly SkeletonJoint[] = TREE.map(([j]) => j)
export const isJoint = (name: string): name is SkeletonJoint => PARENT.has(name as SkeletonJoint)
export const parentOf = (j: SkeletonJoint): SkeletonJoint | null => PARENT.get(j) ?? null
export const partOf = (j: SkeletonJoint): BodyPart => PART.get(j)!
export const jointsOf = (part: BodyPart): SkeletonJoint[] => SKELETON.filter((j) => partOf(j) === part)

const KNUCKLE = ['', 'knuckle', 'middle joint', 'tip joint'], SIDE = { r: 'right', l: 'left' } as const, WORD: Record<string, string> = { root: 'hips', ball: 'toes' }
/** A joint in words: "right elbow", "left index · knuckle". */
export function jointWord(j: SkeletonJoint): string {
  const [, side, rest] = /^([rl])_(.+)$/.exec(j) ?? [], finger = rest && /^([a-z]+)([123])$/.exec(rest)
  const name = finger ? `${finger[1]} · ${KNUCKLE[Number(finger[2])]}` : WORD[rest ?? j] ?? rest ?? j
  return side ? `${SIDE[side as Side]} ${name}` : name
}
export const partWord = (p: BodyPart): string => p.replace(/^([rl])_/, (_m, s: Side) => `${SIDE[s]} `)

/** What a turn is kept under in `Pose.extra`: loom2's own names for the feet, and the bone names of the three rigs (retarget.ts) for wrists,
 *  fingers and whatever else of them was turned. The joint it is, or null (a bone this skeleton has no joint for: a finger's very tip, a
 *  twist bone). Its angles stay in that bone's axes — whoever reads them turns them (detailed.ts). */
export function jointOfOld(name: string): SkeletonJoint | null {
  if (isJoint(name)) return name
  const s = name.replace(/^mixamorig:?/i, '').replace(/^DEF-/i, '').toLowerCase()
  const at = /(?:^|[._])([rl])$/.exec(s) ?? /^(right|left)/.exec(s), side = at ? (at[1][0] as Side) : null
  const bare = s.replace(/[._][rl]$/, '').replace(/^(right|left)/, '')
  if (!side) return TRUNK[bare] ?? null
  const finger = /^(?:f_|hand)?(thumb|index|middle|ring|pinky)[._]?0?([1-9])(_leaf)?$/.exec(bare)
  if (finger) return !finger[3] && Number(finger[2]) <= 3 ? `${side}_${finger[1] as Finger}${Number(finger[2]) as 1 | 2 | 3}` : null
  const limb = LIMBS[bare]
  return limb ? `${side}_${limb}` : null
}
const TRUNK: Record<string, SkeletonJoint> = { pelvis: 'root', hips: 'root', spine_01: 'spine', 'spine.001': 'spine', spine: 'spine', spine_02: 'waist', 'spine.002': 'waist', spine1: 'waist',
  spine_03: 'chest', 'spine.003': 'chest', spine2: 'chest', neck_01: 'neck', neck: 'neck', head: 'head' }
const LIMBS: Record<string, Limb> = { clavicle: 'collar', shoulder: 'collar', upperarm: 'shoulder', upper_arm: 'shoulder', arm: 'shoulder', lowerarm: 'elbow', forearm: 'elbow', hand: 'wrist',
  thigh: 'hip', upleg: 'hip', calf: 'knee', shin: 'knee', leg: 'knee', foot: 'ankle', ball: 'ball', toe: 'ball', toebase: 'ball' }
