// S2b (D315): a figure's hands and feet told in the joints' names — when something of them is changed, for the whole figure at once — and what
// keys, movements, presets and a mirror then do with them.
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import type { StageDoc, StageObject } from '../../api/types'
import { keyframesOf, sampleFigure, sampleObject, type BlockRun, type ObjectKey } from './anim'
import { DEFAULT_BODY } from './body'
import { applyPose, mannequin, POSES } from './builders'
import { makeDetailed } from './detailed'
import { mirrorJoints } from './ik'
import { SKELETON } from './jointNames'
import { handsOf, inOrder, isFinger, namedFigure } from './jointTurns'
import { testRig } from './sameAsBefore.testing'

function rigged() {
  const fig = mannequin(new THREE.MeshBasicMaterial(), POSES.stand, undefined, DEFAULT_BODY), holder = new THREE.Group()
  holder.add(fig.root); holder.updateMatrixWorld(true)
  const d = makeDetailed(testRig(), 'unreal', fig.joints.root.parent!, fig.joints, fig.limbs, { handRest: { preset: 'relaxed', curl: 1, spread: 0 } as never })
  const places = (o: StageObject) => {
    applyPose(fig.joints, POSES[o.pose?.preset ?? 'stand'], o.pose?.joints); holder.updateMatrixWorld(true); d.follow(fig.joints, o.pose?.extra, o.pose?.joints); holder.updateMatrixWorld(true)
    return [...d.bones.values()].filter((b) => (b as THREE.Bone).isBone).map((b) => b.getWorldPosition(new THREE.Vector3()))
  }
  return { d, places }
}
const T = { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }
const pose = (joints: Record<string, number[]> = {}, extra: Record<string, number[]> = {}, preset = 'stand') => ({ preset, joints, extra, ground: 0, pins: {}, contacts: {}, gaze: null })
const figure = (p = pose()) => ({ id: 'f', kind: 'mannequin', name: 'F', transform: T, pose: p }) as unknown as StageObject
const key = (frame: number, p = pose(), more: Partial<ObjectKey> = {}): ObjectKey => ({ frame, ease: 'linear', transform: T, pose: p, ...more })
const scene = (o: StageObject, keys: ObjectKey[] = []) => ({ id: 's', objects: [o], cameras: [], keyframes: { camera: {}, objects: keys.length ? { f: keys } : {} }, range: { start: 0, end: 24 } }) as unknown as StageDoc
const far = (a: THREE.Vector3[], b: THREE.Vector3[]) => Math.max(...a.map((p, i) => p.distanceTo(b[i])))

describe('a figure told in the joints’ names', () => {
  it('stands at every key where it stood, its hands at rest written down', () => {
    const { d, places } = rigged()
    const fist = d.handPreset('r', 'fist'), keys = [key(0, pose({ r_elbow: [-30, 0, 0] })), key(12, pose({ r_elbow: [-80, 0, 0] }, fist)), key(24, pose({}, { r_ankle: [20, 0, 0], l_ball: [15, 0, 0], index_04_leaf_r: [5, 0, 0] }, 'sit'))]
    const was = scene(figure(pose({}, { hand_l: [10, 0, 20] })), keys), is = namedFigure(was, 'f', d.named)
    expect(is).not.toBe(was)
    for (const f of [0, 12, 24]) expect(far(places(sampleObject(was.objects[0], keys, f)), places(sampleObject(is.objects[0], keyframesOf(is).objects.f, f)))).toBeLessThan(1e-6)
    // between two keys the hand closes evenly now; before, a turn only the later key had stood there from the earlier one on
    const q = keyframesOf(is).objects.f, bend = [0, 3, 6, 9, 12].map((f) => sampleObject(is.objects[0], q, f).pose!.joints.r_index2[0])
    expect(bend[4]).toBeCloseTo(95, 3); bend.slice(1).forEach((v, i) => expect(v - bend[i]).toBeCloseTo((95 - bend[0]) / 4, 3))      // past a right angle, and no turn the long way round
    for (const k of q) expect(SKELETON.filter(isFinger).every((j) => k.pose!.joints[j])).toBe(true)
    expect(q[2].pose!.extra).toEqual({ index_04_leaf_r: [5, 0, 0] })                                      // a bone the skeleton has no joint for keeps its name
    expect(q[2].pose!.joints.l_ball[0]).toBeCloseTo(-15, 4); expect(q[2].pose!.joints.r_ankle[0]).toBeCloseTo(20, 4)
    expect(is.objects[0].pose!.joints.l_wrist).toBeDefined(); expect(is.objects[0].pose!.extra).toEqual({})
    expect(namedFigure(is, 'f', d.named)).toBe(is)                                                          // once is enough
    expect(namedFigure(was, 'f', null)).toBe(was)                                                          // no hands on screen: left as it is
  })

  it('a correction and a key for a part get only what they spoke of', () => {
    const { d } = rigged()
    const is = namedFigure(scene(figure(), [key(4, pose({ head: [0, 20, 0] }), { correction: true }), key(8, pose({}, { hand_r: [0, 0, 30] }), { holds: ['r_wrist'] })]), 'f', d.named), q = keyframesOf(is).objects.f
    expect(Object.keys(q[0].pose!.joints)).toEqual(['head']); expect(Object.keys(q[1].pose!.joints)).toEqual(['r_wrist'])
  })

  it('between a key that names a joint and one that does not, it goes from rest — and a finger from where the figure’s own pose has it', () => {
    const o = figure(pose({ r_index1: [10, 0, 0] })), keys = [key(0), key(10, pose({ waist: [20, 0, 0], r_index1: [70, 0, 0], l_index1: [40, 0, 0] }))]
    const at = sampleObject(o, keys, 5).pose!.joints
    expect(at.waist[0]).toBeCloseTo(10, 4); expect(at.r_index1[0]).toBeCloseTo(40, 4)
    expect(at.l_index1).toEqual([40, 0, 0])                                                                // nobody wrote down where it rests: the key that speaks holds
  })

  it('a fist goes on through a movement that says nothing of hands; its feet stay the movement’s', () => {
    const o = figure(pose({ r_index1: [80, 0, 0], r_ankle: [45, 0, 0] })), run: BlockRun = { id: 'b', start: 0, end: 20, blendIn: 0, keys: [key(0, pose({ r_knee: [0, 0, 0] }, { r_ankle: [5, 0, 0] })), key(20, pose({ r_knee: [40, 0, 0] }, { r_ankle: [25, 0, 0] }))] }
    const at = sampleFigure(o, [], [run], 10).pose!
    expect(at.joints.r_index1).toEqual([80, 0, 0]); expect(at.joints.r_ankle).toBeUndefined(); expect(at.extra!.r_ankle[0]).toBeCloseTo(15, 4)
    // a correction of the ankle eases from the movement's own pitch
    const fix = key(10, pose({ r_ankle: [55, 0, 0] }), { correction: true })
    expect(sampleFigure(o, [fix], [run], 10).pose!.joints.r_ankle[0]).toBeCloseTo(55, 4)
    const near = sampleFigure(o, [fix], [run], 13).pose!.joints.r_ankle[0]
    expect(near).toBeGreaterThan(18); expect(near).toBeLessThan(55)
  })

  it('a figure without new joints plays as it did through a movement', () => {
    const o = figure(pose({ r_elbow: [-10, 0, 0] }, { hand_r: [0, 0, 30] })), run: BlockRun = { id: 'b', start: 0, end: 20, blendIn: 0, keys: [key(0), key(20)] }
    expect(Object.keys(sampleFigure(o, [], [run], 10).pose!.extra!)).toEqual([])                          // as before S2: a movement takes the old turns off
  })

  it('a mirror swaps the hands; a preset leaves them', () => {
    const j = { r_index1: [70, 0, 5], r_wrist: [0, 10, 20], waist: [5, 6, 7], r_elbow: [-20, 3, 4] }
    expect(mirrorJoints(j)).toEqual({ l_elbow: [-20, -3, -4], waist: [5, -6, -7], l_wrist: [0, -10, -20], l_index1: [70, 0, -5] })
    expect(Object.keys(handsOf(j))).toEqual(['r_index1', 'r_wrist'])
    expect(Object.keys(inOrder(j))).toEqual(['r_elbow', 'waist', 'r_wrist', 'r_index1'])
  })
})
