// D240: fingers as joints in the pose editor — the Detailed rig lists its finger joints, reads a turned joint as `extra` keeps it, and leaves
// the joint under the rotate rings where the rings hold it until it is let go.
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { mannequin, POSES } from './builders'
import { FINGER_LABEL, makeDetailed } from './detailed'

function rig(): THREE.Object3D {
  const root = new THREE.Group(); root.name = 'Armature'
  const bone = (name: string, parent: THREE.Object3D, x: number, y: number, z: number) => { const b = new THREE.Bone(); b.name = name; b.position.set(x, y, z); parent.add(b); return b }
  const pelvis = bone('pelvis', root, 0, 1, 0)
  const sp1 = bone('spine_01', pelvis, 0, 0.1, 0), sp2 = bone('spine_02', sp1, 0, 0.15, 0), sp3 = bone('spine_03', sp2, 0, 0.15, 0)
  const neck = bone('neck_01', sp3, 0, 0.2, 0); bone('Head', neck, 0, 0.1, 0)
  for (const [side, sx] of [['r', -1], ['l', 1]] as const) {
    const cl = bone(`clavicle_${side}`, sp3, sx * 0.05, 0.15, 0)
    const up = bone(`upperarm_${side}`, cl, sx * 0.15, 0, 0), low = bone(`lowerarm_${side}`, up, sx * 0.3, 0, 0)
    const hand = bone(`hand_${side}`, low, sx * 0.25, 0, 0)
    const i1 = bone(`index_01_${side}`, hand, sx * 0.08, 0, 0.02); const i2 = bone(`index_02_${side}`, i1, sx * 0.04, 0, 0); bone(`index_03_${side}`, i2, sx * 0.03, 0, 0)
    bone(`pinky_01_${side}`, hand, sx * 0.08, 0, -0.03)
    const th = bone(`thigh_${side}`, pelvis, sx * 0.1, -0.05, 0), calf = bone(`calf_${side}`, th, 0, -0.45, 0); bone(`foot_${side}`, calf, 0, -0.45, 0)
  }
  return root
}

function setup() {
  const fig = mannequin(new THREE.MeshBasicMaterial(), POSES.stand)
  const holder = new THREE.Group(); holder.add(fig.root); holder.updateMatrixWorld(true)
  return { fig, d: makeDetailed(rig(), 'unreal', holder, fig.joints, fig.limbs) }
}

describe('fingers as joints (D240)', () => {
  it('lists the finger joints the rig has, each named for the pose tab', () => {
    const { d } = setup()
    const names = d.fingerJoints.map((j) => j.name).sort()
    expect(names).toEqual(['index_01_l', 'index_01_r', 'index_02_l', 'index_02_r', 'index_03_l', 'index_03_r', 'pinky_01_l', 'pinky_01_r'])
    const j = d.fingerJoints.find((x) => x.name === 'index_02_r')!
    expect(FINGER_LABEL(j)).toBe('right index · middle joint')
  })
  it("reads a joint's turn on its rest as extra keeps it, and follow gives the same turn back", () => {
    const { fig, d } = setup()
    const bone = d.fingerJoints.find((x) => x.name === 'index_01_r')!.bone
    expect(d.turnOf('index_01_r')![2]).not.toBe(0)                              // nothing kept: the resting hand's curl (relaxed)
    d.follow(fig.joints, { index_01_r: [0, 0, 0] })                            // Straighten: flat on its rest
    expect(d.turnOf('index_01_r')).toEqual([0, 0, 0])
    bone.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(30), THREE.MathUtils.degToRad(-10), 0, 'YXZ')))
    const turn = d.turnOf('index_01_r')!
    expect(turn[0]).toBeCloseTo(30, 1); expect(turn[1]).toBeCloseTo(-10, 1)
    const turned = bone.quaternion.clone()
    d.follow(fig.joints, { index_01_r: [0, 0, 0] })                            // back to flat …
    expect(bone.quaternion.angleTo(turned)).toBeGreaterThan(0.1)
    d.follow(fig.joints, { index_01_r: turn })                                 // … and the kept turn puts it where the rings left it
    expect(bone.quaternion.angleTo(turned)).toBeLessThan(1e-3)
  })
  it('leaves the held joint as the rings hold it, and lets it go', () => {
    const { fig, d } = setup()
    const bone = d.fingerJoints.find((x) => x.name === 'pinky_01_l')!.bone
    d.follow(fig.joints, {})
    bone.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.6))
    const held = bone.quaternion.clone()
    d.hold('pinky_01_l')
    d.follow(fig.joints, {})
    expect(bone.quaternion.angleTo(held)).toBeLessThan(1e-6)
    d.hold(null)
    d.follow(fig.joints, {})
    expect(bone.quaternion.angleTo(held)).toBeGreaterThan(0.5)
  })
  it('knows no bone that is not a finger joint', () => {
    expect(setup().d.turnOf('hand_r')).toBeNull()
  })
})
