// S3 (D316): a figure built from the joints read in its own model stands where the model stands, joint for joint, and its fingers bend to the palm.
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { bodyDims, DEFAULT_BODY, limbsOf } from './body'
import { applyPose, asModelled, mannequin, POSES } from './builders'
import { figureChain } from './ik'
import { FINGERS, SIDES, SKELETON } from './jointNames'
import { measuredOf } from './modelSkeleton'
import { bodyWith, READ } from './modelSkeleton.testing'

const mat = new THREE.MeshBasicMaterial()
const made = (body = bodyWith()) => { const fig = mannequin(mat, POSES.stand, undefined, body), g = new THREE.Group(); g.add(fig.root); g.updateMatrixWorld(true); return { fig, g } }
const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3())
/** Where a joint was read, in the figure's world: its size, its hips over the origin. */
const read = (body = bodyWith()) => { const m = measuredOf(body)!, s = bodyDims(body).scale; return (j: string) => new THREE.Vector3(...body.skeleton!.joints[j]).sub(new THREE.Vector3(m.origin.x, 0, m.origin.z)).multiplyScalar(m.scale * s) }

describe('a figure from its own model (S3)', () => {
  it('stands with every joint and every point where it was read, in the pose the model stands in', () => {
    for (const body of [bodyWith(), bodyWith(undefined, { height_m: 1.6, legs: 0.9, head: 1.2, joint_offsets: { spine: [0, 0.02, 0] } })]) {
      const { fig, g } = made(body), want = read(body)
      asModelled(fig.joints, fig.own!); g.updateMatrixWorld(true)
      for (const j of SKELETON) expect(at(fig.joints[j]!).distanceTo(want(j)), j).toBeLessThan(1e-6)
      fig.own!.points.forEach((p) => { const o = [fig.markers, fig.wholebody!.feet, fig.wholebody!.right, fig.wholebody!.left].flat().some((m) => at(m).distanceTo(want(p.name)) < 1e-6); expect(o, p.name).toBe(true) })
    }
  })
  it('keeps its size: the nose as high as the same body had it', () => {
    const body = bodyWith(undefined, { height_m: 1.82, torso: 1.1 }), plain = made({ ...body, skeleton: null }), own = made(body)
    asModelled(own.fig.joints, own.fig.own!); own.g.updateMatrixWorld(true)
    expect(at(own.fig.markers[0]).y).toBeCloseTo(at(plain.fig.markers[0]).y, 6)
  })
  it('at rest hangs its arms and legs straight down at their own lengths, the feet flat on the floor', () => {
    const { fig, g } = made(), s = bodyDims(bodyWith()).scale
    applyPose(fig.joints, { j: {} }); g.updateMatrixWorld(true)
    const floor: number[] = []
    for (const q of SIDES) {
      const L = limbsOf(fig.limbs, q)
      expect(at(fig.joints[`${q}_shoulder`]).sub(at(fig.joints[`${q}_wrist`])).toArray()).toEqual([0, (L.upper_arm + L.forearm) * s, 0].map((v) => expect.closeTo(v, 6)))
      expect(at(fig.joints[`${q}_hip`]).sub(at(fig.joints[`${q}_ankle`])).toArray()).toEqual([0, (L.thigh + L.shin) * s, 0].map((v) => expect.closeTo(v, 6)))
      floor.push(at(fig.joints[`${q}_ankle`]).y - read()(`${q}_ankle`).y)
    }
    expect((floor[0] + floor[1]) / 2).toBeCloseTo(0, 6)                       // both legs straight, as high over the floor as the model's ankles are
    expect(figureChain(fig.limbs, 'r_arm').b).toBe(limbsOf(fig.limbs, 'r').forearm)
  })
  it('bends every finger to the palm, and lays it flat at nought', () => {
    const { fig, g } = made()
    for (const q of SIDES) {
      const tip = (f: string) => at(fig.wholebody![q === 'r' ? 'right' : 'left'][4 + 4 * FINGERS.indexOf(f as never)])
      const pose = (v: number) => { applyPose(fig.joints, { j: {} }, Object.fromEntries(FINGERS.flatMap((f) => [1, 2, 3].map((k) => [`${q}_${f}${k}`, [v, 0, 0]])))); g.updateMatrixWorld(true) }
      pose(0)
      const w = at(fig.joints[`${q}_wrist`]), a = at(fig.joints[`${q}_index1`]!), m = at(fig.joints[`${q}_middle1`]!), p = at(fig.joints[`${q}_pinky1`]!)
      const up = m.clone().sub(w).normalize(), across = a.clone().sub(p), palm = (q === 'r' ? across.clone().cross(up) : up.clone().cross(across)).normalize()
      const flat = Object.fromEntries(FINGERS.map((f) => [f, tip(f)]))
      for (const f of FINGERS.slice(1)) expect(Math.abs(flat[f].clone().sub(at(fig.joints[`${q}_${f}1`]!)).normalize().dot(palm)), f).toBeLessThan(0.02)
      pose(60)
      for (const f of FINGERS) expect(tip(f).sub(flat[f]).dot(palm), `${q} ${f}`).toBeGreaterThan(0.01)
    }
  })
  it('holds its fingers as the model does until a pose says otherwise', () => {
    const { fig } = made(), q = (j: string) => (fig.joints as Record<string, THREE.Object3D>)[j].quaternion.clone()
    const rest = q('r_index2')
    applyPose(fig.joints, POSES.stand, { r_index2: [80, 0, 0] }); expect(q('r_index2').angleTo(rest)).toBeGreaterThan(0.3)
    applyPose(fig.joints, POSES.walk, {}); expect(q('r_index2').angleTo(rest)).toBeLessThan(1e-9)
  })
  it('does without a hand, a toe or an ear nobody read: the guide leaves them out', () => {
    const joints = Object.fromEntries(Object.entries(READ.joints).filter(([j]) => !/^l_(thumb|index|middle|ring|pinky)/.test(j) && !['l_toe', 'r_ear', 'l_eye'].includes(j))), { fig } = made(bodyWith(joints))
    expect(fig.own!.hands).toEqual(['r'])
    expect(fig.wholebody!.left.map((m) => !!m.userData.hidden)).toEqual(Array(21).fill(true))
    expect(fig.wholebody!.feet.map((m) => !!m.userData.hidden)).toEqual([true, false, false, false, false, false])
    expect(fig.markers).toHaveLength(18)
  })
  it('leaves everybody without joints of their own as they were', () => {
    const { fig } = made(DEFAULT_BODY)
    expect(fig.own).toBeUndefined(); expect(fig.limbs.sides).toBeUndefined()
  })
})
