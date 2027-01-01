// S2b (D315, .docs/proto05/19 §4): what a figure is measured at to show that the skeleton with its new joints stands where the twelve-joint one
// stood — every preset and twelve poses out of a fixed draw, on four bodies, with the skinned figure following it. Used by the test and, once, by
// the run that wrote sameAsBefore.json with the code of d0856a4c.
import * as THREE from 'three'
import { DEFAULT_BODY, type Body } from './body'
import type { mannequin as Make } from './builders'
import type { makeDetailed as Follow } from './detailed'
import { JOINTS, POSES } from './presetPoses'

export function testRig(): THREE.Object3D {
  const root = new THREE.Group(); root.name = 'Armature'
  const bone = (name: string, parent: THREE.Object3D, x: number, y: number, z: number) => { const b = new THREE.Bone(); b.name = name; b.position.set(x, y, z); parent.add(b); return b }
  const pelvis = bone('pelvis', root, 0, 1, 0)
  const sp1 = bone('spine_01', pelvis, 0, 0.1, 0.01), sp2 = bone('spine_02', sp1, 0, 0.15, -0.01), sp3 = bone('spine_03', sp2, 0, 0.15, -0.02)
  const neck = bone('neck_01', sp3, 0, 0.2, 0.01); bone('Head', neck, 0, 0.1, 0.01)
  for (const [side, sx] of [['r', -1], ['l', 1]] as const) {
    const cl = bone(`clavicle_${side}`, sp3, sx * 0.05, 0.15, 0)
    const up = bone(`upperarm_${side}`, cl, sx * 0.15, 0, -0.02), low = bone(`lowerarm_${side}`, up, sx * 0.3, 0, 0), hand = bone(`hand_${side}`, low, sx * 0.25, 0, 0)
    for (const [f, z] of [['thumb', 0.04], ['index', 0.03], ['middle', 0.01], ['ring', -0.01], ['pinky', -0.03]] as const) {
      const a = bone(`${f}_01_${side}`, hand, sx * (f === 'thumb' ? 0.03 : 0.09), f === 'thumb' ? -0.01 : 0, z), b = bone(`${f}_02_${side}`, a, sx * 0.035, 0, f === 'thumb' ? 0.02 : 0), c = bone(`${f}_03_${side}`, b, sx * 0.025, 0, 0)
      bone(`${f}_04_leaf_${side}`, c, sx * 0.02, 0, 0)
    }
    const th = bone(`thigh_${side}`, pelvis, sx * 0.1, -0.05, 0), calf = bone(`calf_${side}`, th, 0, -0.45, 0.01), foot = bone(`foot_${side}`, calf, 0, -0.45, -0.01), ball = bone(`ball_${side}`, foot, 0, -0.07, 0.13)
    bone(`ball_leaf_${side}`, ball, 0, 0, 0.06)
  }
  return root
}

const BODIES: [string, Body | null][] = [['none', null], ['adult', DEFAULT_BODY],
  ['child', { ...DEFAULT_BODY, height_m: 1.2, head: 1.3, torso: 0.9, shoulders: 0.85, hips: 0.9, build: 'broad', neck: 0.8, head_forward: 12, shoulder_drop: 1.4 } as Body],
  ['placed', { ...DEFAULT_BODY, height_m: 1.9, joint_offsets: { neck: [0, 0.03, 0.01], r_shoulder: [-0.02, 0.01, 0], r_wrist: [0.01, -0.04, 0], l_ankle: [0, 0.03, 0.01], spine: [0, 0.01, 0] } } as Body]]
let seed = 7
const draw = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }

/** Each case by its name: the places (and the turns) of the joints, the eighteen points, and the skinned figure's bones. */
export function measured(mannequin: typeof Make, makeDetailed: typeof Follow): Record<string, number[]> {
  const mat = new THREE.MeshBasicMaterial(), out: Record<string, number[]> = {}
  seed = 7
  const drawn = Array.from({ length: 12 }, () => Object.fromEntries(JOINTS.map((j) => [j, [0, 1, 2].map(() => Math.round((draw() - 0.5) * 120))])))
  const extra = { hand_r: [12, -20, 8], index_01_r: [0, 30, 10], thumb_02_l: [-14, 5, 22], clavicle_l: [3, 4, 5], r_ankle: [18, 0, 0], l_ball: [25, 0, 0] }
  for (const [who, body] of BODIES) for (const [pose, joints] of [...Object.keys(POSES).map((p) => [p, undefined] as const), ...drawn.map((d, i) => [`drawn ${i}`, d] as const)]) {
    const fig = mannequin(mat, POSES[pose] ?? POSES.stand, joints, body, 0.07), holder = new THREE.Group()
    holder.add(fig.root); holder.position.set(1.5, 0, -2); holder.rotation.y = 0.7; holder.updateMatrixWorld(true)
    const d = makeDetailed(testRig(), 'unreal', fig.joints.root.parent!, fig.joints, fig.limbs, { hands: body?.hands, feet: body?.feet, head: body?.head, feetOut: body ? 8 : 0 })
    d.follow(fig.joints, joints ? extra : null); holder.updateMatrixWorld(true)
    const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3()).toArray(), q = (o: THREE.Object3D) => o.getWorldQuaternion(new THREE.Quaternion()).toArray()
    const bones = [...d.bones.entries()].filter(([, o]) => (o as THREE.Bone).isBone).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, o]) => o)
    out[`${who} · ${pose}`] = [...JOINTS.flatMap((j) => at(fig.joints[j])), ...fig.markers.flatMap(at),
      ...(['sit', 'drawn 0', 'drawn 1'].includes(pose) ? [...JOINTS.flatMap((j) => q(fig.joints[j])), ...bones.flatMap(at), ...[...d.wholebody!.feet, ...d.wholebody!.left, ...d.wholebody!.right].flatMap(at)] : [])]   // the skinned figure in three of them
  }
  return out
}
