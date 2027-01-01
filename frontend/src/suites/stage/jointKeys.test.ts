// S2a (D315, .docs/proto05/19 §2–§4): the names of the one skeleton, and keys that hold only what was moved.
import { describe, expect, it } from 'vitest'
import type { StageObject } from '../../api/types'
import { sampleFigure, sampleObject, type Ease, type ObjectKey } from './anim'
import { fingerBone } from './detailed'
import { BODY_PARTS, FINGERS, isJoint, jointOfOld, jointsOf, jointWord, parentOf, partOf, SIDES, SKELETON } from './jointNames'
import { RIGS, type Part, type RigName } from './motion/retarget'
import { JOINTS, POSES } from './presetPoses'

const fig = (pose: Partial<NonNullable<StageObject['pose']>> = {}): StageObject => ({ id: 'a', kind: 'mannequin', transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] },
  pose: { preset: 'stand', joints: {}, extra: {}, ground: 0, pins: {}, contacts: {}, gaze: null, ...pose } }) as unknown as StageObject
const key = (frame: number, joints: Record<string, number[]>, more: Partial<ObjectKey> & { at?: number[]; preset?: string; ground?: number; extra?: Record<string, number[]> } = {}): ObjectKey => {
  const { at, preset, ground, extra, ...rest } = more
  return { frame, ease: 'linear', transform: { pos: at ?? [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, pose: { preset: preset ?? 'stand', joints, extra: extra ?? {}, ground: ground ?? 0, pins: {}, contacts: {}, gaze: null }, ...rest }
}
const all = (x: number): Record<string, number[]> => Object.fromEntries(JOINTS.map((j, i) => [j, [x + i, 0, 0]]))
const turn = (o: StageObject, j: string) => o.pose?.joints?.[j]?.map((v) => Math.round(v * 1e6) / 1e6)

describe('the skeleton', () => {
  it('has fifty-two joints in one tree, the twelve of before among them, each in one part', () => {
    expect(SKELETON).toHaveLength(52)
    expect(new Set(SKELETON).size).toBe(52)
    for (const j of JOINTS) expect(SKELETON).toContain(j)
    for (const [i, j] of SKELETON.entries()) { const p = parentOf(j); expect(p === null ? i : SKELETON.indexOf(p)).toBeLessThanOrEqual(i); if (i) expect(p).not.toBeNull() }
    expect(BODY_PARTS.flatMap(jointsOf).sort()).toEqual([...SKELETON].sort())
    expect(partOf('r_index2')).toBe('r_hand'); expect(partOf('l_wrist')).toBe('l_arm'); expect(partOf('neck')).toBe('head')
  })

  it('says a joint in words', () => {
    expect([jointWord('r_elbow'), jointWord('l_index1'), jointWord('root'), jointWord('l_ball'), jointWord('waist')]).toEqual(['right elbow', 'left index · knuckle', 'hips', 'left toes', 'waist'])
  })

  it('knows the joint behind every name a turn was kept under, for the three rigs', () => {
    const is: Record<Part, string> = { hips: 'root', spineBase: 'spine', chest: 'chest', neck: 'neck', head: 'head', r_upper: 'r_shoulder', r_lower: 'r_elbow', r_hand: 'r_wrist', l_upper: 'l_shoulder', l_lower: 'l_elbow', l_hand: 'l_wrist',
      r_thigh: 'r_hip', r_calf: 'r_knee', r_foot: 'r_ankle', l_thigh: 'l_hip', l_calf: 'l_knee', l_foot: 'l_ankle' }
    for (const rig of Object.keys(RIGS) as RigName[]) {
      for (const [part, bone] of Object.entries(RIGS[rig]) as [Part, string][]) expect([rig, bone, jointOfOld(bone)]).toEqual([rig, bone, is[part]])
      for (const s of SIDES) for (const f of FINGERS) for (const k of [1, 2, 3] as const) expect(jointOfOld(fingerBone(rig, s, f, k))).toBe(`${s}_${f}${k}`)
    }
    expect([jointOfOld('r_ankle'), jointOfOld('l_ball'), jointOfOld('clavicle_r'), jointOfOld('index_04_leaf_r'), jointOfOld('lowerarm_twist_01_r'), jointOfOld('something')]).toEqual(['r_ankle', 'l_ball', 'r_collar', null, null, null])
    expect(isJoint('index_01_r')).toBe(false)
  })
})

describe('keys that hold only what was moved', () => {
  const walk = [key(0, all(0), { at: [0, 0, 0] }), key(10, all(20), { at: [0, 0, 1] }), key(20, all(-10), { at: [0, 0, 3] })]

  it('a key for one joint moves that joint and leaves everything else as it was', () => {
    for (const ease of ['linear', 'ease', 'smooth', 'hold'] as Ease[]) {
      const keys = walk.map((k) => ({ ...k, ease })), arm = { ...key(5, { r_shoulder: [-90, 0, 0] }), ease, holds: ['r_shoulder'] }
      for (let f = -2; f <= 22; f++) {
        const was = sampleObject(fig(), keys, f), now = sampleObject(fig(), [...keys, arm].sort((a, b) => a.frame - b.frame), f)
        expect(now.transform).toEqual(was.transform)
        for (const j of JOINTS) if (j !== 'r_shoulder') expect(now.pose!.joints![j]).toEqual(was.pose!.joints![j])
      }
      expect(turn(sampleObject(fig(), [keys[0], arm, keys[1], keys[2]], 5), 'r_shoulder')).toEqual([-90, 0, 0])
    }
  })

  it('each joint goes through the keys that hold it: between two keys of the arm, whole keys in between count for it too', () => {
    const keys = [walk[0], { ...key(5, { r_shoulder: [-90, 0, 0] }), holds: ['r_shoulder'] }, walk[1], walk[2]], i = JOINTS.indexOf('r_shoulder')
    expect(turn(sampleObject(fig(), keys, 2.5 as number), 'r_shoulder')![0]).toBeCloseTo((i - 90) / 2, 6)        // from the whole key before it
    expect(turn(sampleObject(fig(), keys, 7.5 as number), 'r_shoulder')![0]).toBeCloseTo((-90 + 20 + i) / 2, 6)  // to the whole key after it
    expect(turn(sampleObject(fig(), keys, 15), 'r_shoulder')![0]).toBeCloseTo((20 - 10) / 2 + i, 6)
  })

  it('a joint the key before does not name starts from that key’s preset, not from nothing', () => {
    const keys = [key(0, {}, { preset: 'sit' }), { ...key(10, { r_knee: [0, 0, 0] }), holds: ['r_knee'] }]
    expect(turn(sampleObject(fig({ preset: 'sit' }), keys, 0), 'r_knee')).toEqual(POSES.sit.j.r_knee)
    expect(turn(sampleObject(fig({ preset: 'sit' }), keys, 5), 'r_knee')).toEqual([44, 0, 0])
    expect(sampleObject(fig({ preset: 'sit' }), keys, 5).pose!.preset).toBe('sit')
  })

  it('keys with no whole one among them move what they hold and leave the figure as it stands', () => {
    const keys = [{ ...key(0, { head: [0, 0, 0] }), holds: ['head'] }, { ...key(10, { head: [0, 40, 0] }), holds: ['head'] }], o = fig({ preset: 'walk', joints: { l_hip: [7, 0, 0] } })
    const at = sampleObject(o, keys, 5)
    expect(turn(at, 'head')).toEqual([0, 20, 0]); expect(at.pose!.preset).toBe('walk'); expect(at.pose!.joints!.l_hip).toEqual([7, 0, 0])
    expect(at.transform).toEqual(o.transform)
  })

  it('a key for the place moves the figure and not its joints', () => {
    const keys = [walk[0], { ...key(5, {}, { at: [4, 0, 0] }), holds: ['place'] }, walk[1]]
    const was = sampleObject(fig(), [walk[0], walk[1]], 5), now = sampleObject(fig(), keys, 5)
    expect(now.transform.pos).toEqual([4, 0, 0]); expect(now.pose!.joints).toEqual(was.pose!.joints)
  })

  it('what hangs together goes together: the letting down with the legs, a held hand with its arm, the look with the head', () => {
    const base = [key(0, all(0), { ground: 0 }), key(10, all(0), { ground: 0.4 })]
    const arm = { ...key(5, { r_elbow: [-90, 0, 0] }, { ground: 9 }), holds: ['r_elbow'] }
    arm.pose = { ...arm.pose!, pins: { r_hand: [1, 1, 1], l_hand: [2, 2, 2] }, gaze: { camera: true } as never }
    const a = sampleObject(fig(), [base[0], arm, base[1]], 5).pose!
    expect(a.ground).toBeCloseTo(0.2, 9); expect(a.pins).toEqual({ r_hand: [1, 1, 1] }); expect(a.gaze).toBeNull()
    const leg = { ...key(5, { l_knee: [60, 0, 0] }, { ground: 0.3 }), holds: ['l_knee'] }
    expect(sampleObject(fig(), [base[0], leg, base[1]], 5).pose!.ground).toBeCloseTo(0.3, 9)
    const head = { ...arm, holds: ['head'] }
    const h = sampleObject(fig(), [base[0], head, base[1]], 5).pose!
    expect(h.gaze).toEqual({ camera: true }); expect(h.pins).toEqual({})
  })

  it('a turn kept under an old name gives way to the joint’s own, and is where it starts from', () => {
    const keys = [key(0, all(0), { extra: { hand_r: [10, 0, 0], index_01_r: [5, 0, 0] } }), { ...key(10, { r_wrist: [30, 0, 0] }), holds: ['r_wrist'] }]
    const at = sampleObject(fig(), keys, 5).pose!
    expect(at.joints!.r_wrist).toEqual([20, 0, 0]); expect(at.extra).toEqual({ index_01_r: [5, 0, 0] })
  })

  it('a name from a later loom2 is passed over, and a key that holds nothing changes nothing', () => {
    for (const holds of [['tail'], []]) expect(sampleObject(fig(), [walk[0], { ...key(5, { r_elbow: [-90, 0, 0] }), holds }, walk[1]], 5).pose!.joints).toEqual(sampleObject(fig(), [walk[0], walk[1]], 5).pose!.joints)
  })

  it('inside a movement it lies over it as a correction does', () => {
    const run = { id: 'b', start: 0, end: 20, blendIn: 0, keys: walk }, k = { ...key(10, { head: [0, 30, 0] }), holds: ['head'] }
    const at = sampleFigure(fig(), [k], [run], 10), was = sampleFigure(fig(), [], [run], 10)
    expect(turn(at, 'head')).toEqual([0, 30, 0]); expect(turn(at, 'l_knee')).toEqual(turn(was, 'l_knee')); expect(at.transform).toEqual(was.transform)
  })
})
