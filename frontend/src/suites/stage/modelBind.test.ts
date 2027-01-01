// S3 (D316): a model's skin on its own joints — laid on as it is, its own fingers bent one by one, its sleeves the arms' and its coat the body's.
import * as THREE from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { applyPose, asModelled, mannequin, POSES, type Mannequin } from './builders'
import type { SkeletonJoint } from './jointNames'
import { bodyWith, modelAround } from './modelSkeleton.testing'
import { bindProxy, type Proxy } from './proxy'

let fig: Mannequin, holder: THREE.Group, px: Proxy, bound: THREE.Vector3[]
const J = () => fig.joints as Record<SkeletonJoint, THREE.Object3D>
const at = (j: SkeletonJoint) => J()[j].getWorldPosition(new THREE.Vector3())
/** The skin's points where the figure's joints now have them. */
const skin = () => {
  holder.updateMatrixWorld(true); px.back()
  return px.meshes.flatMap((m) => { m.skeleton.update(); const p = m.geometry.attributes.position; return Array.from({ length: p.count }, (_, i) => m.applyBoneTransform(i, new THREE.Vector3().fromBufferAttribute(p, i))) })
}
const turned = (joints: Record<string, number[]>) => { asModelled(fig.joints, fig.own!); for (const [j, e] of Object.entries(joints)) J()[j as SkeletonJoint].rotation.set(...(e.map(THREE.MathUtils.degToRad) as [number, number, number]), 'YXZ'); return skin() }
const moved = (to: THREE.Vector3[], which: (v: THREE.Vector3) => boolean) => to.reduce((far, v, i) => (which(bound[i]) ? Math.max(far, v.distanceTo(bound[i])) : far), 0)

beforeAll(() => {
  const body = bodyWith()
  fig = mannequin(new THREE.MeshBasicMaterial(), POSES.stand, undefined, body); holder = new THREE.Group(); holder.add(fig.root); holder.rotation.y = 0.6; holder.updateMatrixWorld(true)
  px = bindProxy(modelAround(), fig.joints, fig.limbs, holder, null, { visible: true, weights: 'sleeves' })
  bound = px.meshes.flatMap((m) => { const p = m.geometry.attributes.position; return Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i)) })
}, 30000)

describe('a model on its own joints (S3)', () => {
  it('lies as it was made when the figure stands as the model does', () => { expect(moved(turned({}), () => true)).toBeLessThan(1e-5) })
  it('bends the finger that is bent, and no other part of the body', () => {
    const wrist = (turned({}), at('r_wrist')), tip = fig.wholebody!.right[8].getWorldPosition(new THREE.Vector3()), elbow = at('r_elbow')
    const was = fig.own!.rest.r_index1, to = turned({ r_index1: [was[0] + 60, was[1], was[2]] }), gone = fig.wholebody!.right[8].getWorldPosition(new THREE.Vector3()).distanceTo(tip)
    expect(gone).toBeGreaterThan(0.03)
    expect(moved(to, (v) => v.distanceTo(tip) < 0.008)).toBeGreaterThan(0.6 * gone)                                 // its tip goes with the joints
    expect(moved(to, (v) => v.distanceTo(wrist) > 0.25 || v.distanceTo(elbow) < 0.2)).toBeLessThan(1e-6)
  })
  it('takes the sleeve along with a raised arm and leaves the coat beside it where it hangs', () => {
    turned({})
    const elbow = at('r_elbow'), root = at('root'), out = elbow.clone().sub(root).setY(0).normalize(), side = (v: THREE.Vector3) => v.clone().sub(root).dot(out)
    const height = (v: THREE.Vector3) => Math.abs(v.y - elbow.y + 0.03) < 0.05, sleeve = (v: THREE.Vector3) => height(v) && v.distanceTo(elbow) < 0.08 && side(v) > side(elbow), coat = (v: THREE.Vector3) => height(v) && side(v) > 0.1 && side(v) < side(elbow) - 0.085
    expect([bound.filter(sleeve).length, bound.filter(coat).length].every((n) => n > 50)).toBe(true)
    const to = turned({ r_shoulder: [0, 0, -100] }), d = at('r_elbow').distanceTo(elbow)
    expect(to.every((v, i) => !sleeve(bound[i]) || v.distanceTo(bound[i]) > 0.75 * d)).toBe(true)
    expect(moved(to, coat)).toBeLessThan(0.1 * d)
  })
  it('rolls a wrist without wringing the forearm', () => {
    turned({})
    const a = at('r_elbow'), b = at('r_wrist'), line = new THREE.Line3(a, b), off = (v: THREE.Vector3) => v.distanceTo(line.closestPointToPoint(v, true, new THREE.Vector3()))
    const ring = bound.map((v, i) => [line.closestPointToPointParameter(v, false), i]).filter(([t, i]) => t > 0.3 && t < 0.97 && off(bound[i]) < 0.08).map(([, i]) => i), to = turned({ r_wrist: [0, 85, 0] })
    expect(ring.length).toBeGreaterThan(100)
    for (const i of ring) expect(off(to[i])).toBeGreaterThan(0.6 * off(bound[i]))
  })
  it('rolls a foot at its ankle and its toes at the ball', () => {
    turned({})
    const ball = at('l_ball'), ankle = at('l_ankle'), toe = fig.wholebody!.feet[0].getWorldPosition(new THREE.Vector3()), knee = at('l_knee')
    expect(px.footPoints.l!.rigged).toBe(true)
    const up = turned({ l_ball: [-35, 0, 0] })
    const toes = moved(up, (v) => v.distanceTo(toe) < 0.07)
    expect(toes).toBeGreaterThan(0.025)
    expect(moved(up, (v) => v.distanceTo(ankle) < 0.06 || v.distanceTo(knee) < 0.3)).toBeLessThan(0.2 * toes)
    expect(at('l_ball').distanceTo(ball)).toBeLessThan(1e-6)
  })
  it('weighs every point whole, in every pose the same', () => {
    applyPose(fig.joints, POSES.sit); holder.updateMatrixWorld(true)
    for (const m of px.meshes) { const w = m.geometry.attributes.skinWeight; for (let i = 0; i < w.count; i += 37) expect(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i)).toBeCloseTo(1, 4) }
  })
})
