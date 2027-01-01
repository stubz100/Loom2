// S2b (D315, .docs/proto05/19 §2): the skeleton's new joints in the clay — a bend in the back, a raised collar, a wrist, the feet and the fingers
// by their names, with the skinned figure going where the tree goes; what was kept under the old names means the same under the new ones.
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { DEFAULT_BODY } from './body'
import { applyPose, mannequin, POSES } from './builders'
import { makeDetailed } from './detailed'
import { FINGERS, SKELETON } from './jointNames'
import { testRig } from './sameAsBefore.testing'

const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3())
function figure(feetOut = 0) {
  const fig = mannequin(new THREE.MeshBasicMaterial(), POSES.stand, undefined, DEFAULT_BODY), holder = new THREE.Group()
  holder.add(fig.root); holder.updateMatrixWorld(true)
  const d = makeDetailed(testRig(), 'unreal', fig.joints.root.parent!, fig.joints, fig.limbs, { feetOut })
  const bone = (n: string) => d.bones.get(n.replace(/_/g, ''))!
  const pose = (joints: Record<string, number[]>, extra: Record<string, number[]> | null = null, preset = 'stand') => {
    applyPose(fig.joints, POSES[preset], joints); holder.updateMatrixWorld(true); d.follow(fig.joints, extra, joints); holder.updateMatrixWorld(true)
    return Object.fromEntries([...d.bones.entries()].filter(([, o]) => (o as THREE.Bone).isBone).map(([n, o]) => [n, at(o)]))
  }
  return { fig, d, bone, pose }
}
const apart = (a: Record<string, THREE.Vector3>, b: Record<string, THREE.Vector3>) => Math.max(...Object.keys(a).map((n) => a[n].distanceTo(b[n])))

describe('the one skeleton in the clay', () => {
  it('what the old names kept means the same under the new ones, in any pose', () => {
    const { d, pose } = figure(8)
    const old = { hand_r: [12, -20, 8], hand_l: [-30, 5, 14], index_01_r: [0, 30, 10], index_02_r: [5, 44, -3], thumb_01_l: [-14, 5, 22], r_ankle: [18, 0, 0], l_ball: [25, 0, 0] }
    for (const preset of ['stand', 'sit', 'wave']) {
      const was = pose({}, old, preset), is = pose(d.named(old), null, preset)
      expect(apart(was, is)).toBeLessThan(1e-6)
      expect(apart(pose({}, null, preset), pose(d.named(null), null, preset))).toBeLessThan(1e-6)         // all of them named, at rest
    }
    expect(Object.keys(d.named(old, false)).sort()).toEqual(['l_ball', 'l_thumb1', 'l_wrist', 'r_ankle', 'r_index1', 'r_index2', 'r_wrist'])
    expect(SKELETON.filter((j) => !(j in d.named())).every((j) => !/thumb|index|middle|ring|pinky|wrist|ankle|ball|collar/.test(j))).toBe(true)
  })

  it('a named joint wins over the old name', () => {
    const { pose } = figure()
    expect(apart(pose({ r_wrist: [0, 0, 0], r_ankle: [0, 0, 0] }, { hand_r: [50, 0, 0], r_ankle: [40, 0, 0] }), pose({}))).toBeLessThan(1e-9)
  })

  it('a bend in the waist or the chest carries what is above it and nothing below, the skinned figure with it', () => {
    const { fig, pose, bone } = figure()
    for (const [joint, below] of [['waist', ['pelvis', 'spine01', 'spine02', 'thighr']], ['chest', ['pelvis', 'spine01', 'spine02', 'spine03']]] as const) {
      const rest = pose({}), gap = at(fig.joints.neck).sub(at(bone('neck_01')))
      const bent = pose({ [joint]: [30, 0, 0] })
      for (const b of below) expect(rest[b].distanceTo(bent[b])).toBeLessThan(1e-9)
      for (const b of ['neck01', 'handr', 'handl']) expect(rest[b].distanceTo(bent[b])).toBeGreaterThan(0.02)
      expect(at(fig.joints.neck).sub(at(bone('neck_01'))).distanceTo(gap)).toBeLessThan(1e-6)                        // the tree's neck and the bone's go the same way
    }
  })

  it('a raised collar lifts its shoulder and arm and leaves the other side and the head', () => {
    const { fig, pose, bone } = figure()
    const rest = pose({}), gap = at(fig.joints.r_shoulder).sub(at(bone('upperarm_r'))), up = pose({ r_collar: [0, 0, -25] })
    expect(up.upperarmr.y - rest.upperarmr.y).toBeGreaterThan(0.03)
    for (const b of ['upperarml', 'head', 'spine03', 'claviclel']) expect(rest[b].distanceTo(up[b])).toBeLessThan(1e-9)
    expect(at(fig.joints.r_shoulder).sub(at(bone('upperarm_r'))).distanceTo(gap)).toBeLessThan(1e-6)
  })

  it('a wrist and a foot turn in the axes of the arm and the leg', () => {
    const { fig, pose } = figure()
    const rest = pose({}), nod = pose({ r_wrist: [-40, 0, 0], r_ankle: [30, 0, 0] })
    expect(nod.middle01r.z).toBeGreaterThan(rest.middle01r.z + 0.02)                                              // x pitches it forward, as it does the arm
    expect(nod.ballr.y).toBeLessThan(rest.ballr.y - 0.03); expect(nod.handr.distanceTo(rest.handr)).toBeLessThan(1e-9)
    expect(at(fig.joints.r_wrist).distanceTo(at(fig.markers[4]))).toBe(0)
  })

  it('a bend closes a finger to the palm, on the right hand and on the left alike', () => {
    const { pose } = figure()
    const bends = (x: number) => Object.fromEntries(['r', 'l'].flatMap((s) => FINGERS.flatMap((f) => [1, 2, 3].map((k) => [`${s}_${f}${k}`, [x, 0, 0]]))))
    const flat = pose(bends(0)), fist = pose(bends(70))
    for (const s of ['r', 'l']) for (const f of ['index', 'middle', 'ring', 'pinky']) {
      expect(fist[`${f}04leaf${s}`].distanceTo(fist[`hand${s}`])).toBeLessThan(flat[`${f}04leaf${s}`].distanceTo(flat[`hand${s}`]) * 0.8)
    }
    for (const b of ['index04leaf', 'thumb04leaf', 'pinky03']) {
      const r = fist[`${b}r`], l = fist[`${b}l`]
      expect(new THREE.Vector3(-r.x, r.y, r.z).distanceTo(l)).toBeLessThan(1e-6)                                   // each other's mirror image
    }
  })
})
