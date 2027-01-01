// S3 (D316): the fingers of a figure built from its model's joints — picked, turned and preset on the joints themselves; what an older scene kept
// under a mannequin's bone names means the same hand.
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { applyPose, mannequin, POSES } from './builders'
import { makeDetailed } from './detailed'
import { modelHands } from './modelHands'
import { namedPose } from './jointTurns'
import { bodyWith, READ } from './modelSkeleton.testing'
import { testRig } from './sameAsBefore.testing'

function made(rigged = true, joints = READ.joints) {
  const fig = mannequin(new THREE.MeshBasicMaterial(), POSES.stand, undefined, bodyWith(joints)), holder = new THREE.Group()
  holder.add(fig.root); holder.updateMatrixWorld(true)
  const d = rigged ? makeDetailed(testRig(), 'unreal', fig.joints.root.parent!, fig.joints, fig.limbs, {}) : null
  return { fig, d, hands: modelHands(fig, d), q: (j: string) => (fig.joints as Record<string, THREE.Object3D>)[j].quaternion }
}
const quat = (e: number[]) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...(e.map(THREE.MathUtils.degToRad) as [number, number, number]), 'YXZ'))

describe('the fingers of a model’s own joints', () => {
  it('are there without a mannequin: 30 joints, the openpose points, presets as angles from a flat hand', () => {
    const { fig, hands } = made(false)
    expect(hands.fingerJoints).toHaveLength(30); expect(hands.wholebody).toBe(fig.wholebody)
    expect(hands.handPreset('r', 'fist')).toMatchObject({ r_index1: [85, 0, 0], r_index2: [95, 0, 0], r_thumb1: [30, 0, 0] })
    expect(Object.keys(hands.handPreset('l', 'open')).every((j) => j.startsWith('l_'))).toBe(true)
    expect(hands.named(hands.handPreset('r', 'fist'), false)).toEqual(hands.handPreset('r', 'fist'))
  })
  it('leaves a hand nobody read alone', () => {
    const { hands } = made(false, Object.fromEntries(Object.entries(READ.joints).filter(([j]) => !/^l_(thumb|index|middle|ring|pinky)/.test(j))))
    expect(hands.fingerJoints.every((f) => f.side === 'r')).toBe(true); expect(hands.handPreset('l', 'fist')).toEqual({})
  })
  it('shows an older scene’s fist as a fist, and lets go of it when the pose does', () => {
    const { fig, d, hands, q } = made(), rest = q('r_index2').clone(), old = { ...d!.handPreset('r', 'fist'), hand_r: [0, 0, 20] }
    hands.follow(fig.joints, old, {})
    expect(THREE.MathUtils.radToDeg(q('r_index2').angleTo(quat([95, 0, 0])))).toBeLessThan(1)
    const wrist = q('r_wrist').clone(); expect(wrist.angleTo(new THREE.Quaternion())).toBeGreaterThan(0.2)
    hands.follow(fig.joints, old, {}); expect(q('r_wrist').angleTo(wrist)).toBeLessThan(1e-6)                       // drawn twice, turned once
    hands.follow(fig.joints, {}, {}); expect(q('r_index2').angleTo(rest)).toBeLessThan(1e-6); expect(q('r_wrist').angleTo(new THREE.Quaternion())).toBeLessThan(1e-6)
    const now = namedPose({ joints: {}, extra: old }, hands.named, true)                                            // written down when something of it is changed
    applyPose(fig.joints, POSES.stand, now.joints); expect(now.extra).toEqual({})
    expect(THREE.MathUtils.radToDeg(q('r_index2').angleTo(quat([95, 0, 0])))).toBeLessThan(1); expect(q('r_wrist').angleTo(wrist)).toBeLessThan(1e-6)
  })
  it('leaves the joint under the rings to the rings', () => {
    const { fig, d, hands, q } = made(), old = { ...d!.handPreset('r', 'fist'), hand_r: [0, 0, 20] }
    hands.follow(fig.joints, old, {}); hands.hold('r_index1')
    q('r_index1').copy(quat([10, 0, 5])); q('r_wrist').multiply(quat([0, 30, 0])); const wrist = q('r_wrist').clone()
    hands.follow(fig.joints, old, {})
    expect(hands.turnOf('r_index1')).toEqual([10, 0, 5]); expect(q('r_wrist').angleTo(wrist)).toBeLessThan(1e-6)
  })
})
