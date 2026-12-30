// The shell's arms and hands (shellArms.ts; D295 2f): the arms found where the shell holds them, in front of the flat skeleton; its own hands cut
// off flat past the wrist and closed; the end of the sleeve on the forearm alone. Before, a hand 22 cm in front was pulled into the skeleton's
// wrist, and the sleeve hung in shreds.
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { DEFAULT_BODY } from './body'
import { mannequin, POSES } from './builders'
import { A_POSE, bindProxy, type Segment } from './proxy'
import { armFits, cutHands, holdCuffs, inside } from './shellArms'

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
/** A closed tube from `a` to `b`, as a shell comes: every triangle its own three vertices. */
function tube(a: THREE.Vector3, b: THREE.Vector3, r: number, rows = 24): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r, r, a.distanceTo(b), 16, rows)
  g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()), V(1, 1, 1)))
  return g.toNonIndexed()
}
function together(...gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry()
  for (const k of ['position', 'normal', 'uv']) { const size = k === 'uv' ? 2 : 3; out.setAttribute(k, new THREE.BufferAttribute(Float32Array.from(gs.flatMap((g) => [...g.attributes[k].array])), size)) }
  return out
}
const points = (g: THREE.BufferGeometry) => Array.from({ length: g.attributes.position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(g.attributes.position, i))
const ids = (g: THREE.BufferGeometry) => Int32Array.from({ length: g.attributes.position.count }, (_, i) => i)

describe('the arms in the shell', () => {
  const joints = { r: { shoulder: V(-0.2, 1.4, 0), elbow: V(-0.3, 1.15, 0), wrist: V(-0.35, 0.95, 0) }, l: { shoulder: V(0.2, 1.4, 0), elbow: V(0.3, 1.15, 0), wrist: V(0.35, 0.95, 0) } }
  const body = tube(V(0, 1.5, 0), V(0, 0.8, 0), 0.15)
  it('says where a line is inside the shell', () => {
    const got = inside([body, tube(V(0, 1.2, 0.4), V(0, 0.9, 0.4), 0.05)], V(0.003, 1.02, 0), V(0, 0, 1))
    expect(got).toHaveLength(2)
    expect(got[0][0]).toBeCloseTo(-0.148, 2); expect(got[1][0]).toBeCloseTo(0.35, 2); expect(got[1][1]).toBeCloseTo(0.45, 2)
  })
  it('finds hands held forward, and what carries the flat skeleton there', () => {
    const e = V(-0.3, 1.15, 0.06), w = V(-0.35, 0.95, 0.22)
    const shell = [body, tube(joints.r.shoulder, e, 0.05), tube(e, w.clone().addScaledVector(w.clone().sub(e).normalize(), 0.15), 0.035)]
    const fits = armFits(shell, joints, V(0, 0, 1))
    expect(fits.map((f) => f.side)).toEqual(['r'])                              // the left arm is not in this shell: it keeps the skeleton's
    const f = fits[0]
    expect(f.wrist.distanceTo(w)).toBeLessThan(0.015); expect(f.elbow.distanceTo(e)).toBeLessThan(0.03)
    expect(joints.r.elbow.clone().applyMatrix4(f.upper).distanceTo(f.elbow)).toBeLessThan(1e-6)
    expect(joints.r.shoulder.clone().applyMatrix4(f.upper).distanceTo(joints.r.shoulder)).toBeLessThan(1e-6)
    expect(joints.r.wrist.clone().applyMatrix4(f.fore).distanceTo(f.wrist)).toBeLessThan(1e-6)
  })
  it('takes the picture for where an arm is, across; the depth is the shell’s', () => {
    const w = V(-0.4, 0.95, 0.2), e = V(-0.33, 1.15, 0.05)
    const [f] = armFits([body, tube(e, w.clone().addScaledVector(w.clone().sub(e).normalize(), 0.12), 0.035)], joints, V(0, 0, 1), { r: { elbow: V(-0.33, 1.15, 0), wrist: V(-0.4, 0.95, 0) } })
    expect(f.wrist.distanceTo(w)).toBeLessThan(0.015)
  })
})

describe('the hands cut off', () => {
  const segs: Segment[] = [{ j: 'r_elbow', a: V(0, 1, 0), b: V(0, 0.52, 0) }, { j: 'r_hip', a: V(0.16, 1, 0), b: V(0.16, 0.4, 0) }]
  const arm = { side: 'r' as const, wrist: V(0, 0.7, 0), way: V(0, -1, 0) }
  const sleeve = tube(V(0, 1, 0), V(0, 0.5, 0), 0.04, 25), coat = tube(V(0.16, 1, 0), V(0.16, 0.4, 0), 0.05)
  const made = () => { const g = together(sleeve, coat); return cutHands(g, ids(g), [arm], segs, { past: 0.013, reach: 0.3, cuff: 0.05 }) }
  it('off flat past the wrist, the coat beside a hanging hand whole', () => {
    const { geo, orig, uvs, cut } = made(), ps = points(geo), n = sleeve.attributes.position.count
    expect(cut).toBeGreaterThan(100); expect(uvs).toHaveLength(cut * 2)
    expect(Math.min(...ps.filter((p) => p.x < 0.08).map((p) => p.y))).toBeCloseTo(0.687, 3)
    expect(orig.filter((i) => i >= n)).toHaveLength(coat.attributes.position.count)
    const was = points(together(sleeve, coat))
    ps.forEach((p, i) => { if (p.y > 0.7) expect(p.distanceTo(was[orig[i]])).toBeLessThan(1e-6) })                       // what is painted on a point stays with it
  })
  it('closed: every edge has its neighbour, and the end faces away from the arm', () => {
    const { geo } = made(), ps = points(geo), key = (p: THREE.Vector3) => p.toArray().map((x) => Math.round(x * 1e4)).join(), edges = new Map<string, number>()
    for (let t = 0; t < ps.length; t += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const k = [key(ps[t + a]), key(ps[t + b])]; if (k[0] !== k[1]) edges.set(k.sort().join('|'), (edges.get(k.sort().join('|')) ?? 0) + 1) }
    expect([...edges.values()].filter((x) => x % 2)).toEqual([])
    let area = 0
    for (let t = 0; t < ps.length; t += 3) {
      if (![0, 1, 2].every((q) => ps[t + q].x < 0.08 && Math.abs(ps[t + q].y - 0.687) < 1e-3)) continue
      const n = ps[t + 1].clone().sub(ps[t]).cross(ps[t + 2].clone().sub(ps[t]))
      expect(n.y).toBeLessThan(0); area += n.length() / 2
    }
    expect(area).toBeCloseTo(Math.PI * 0.04 ** 2, 3)
  })
  it('the end of the sleeve goes with the forearm alone, the coat does not', () => {
    const { geo, hold } = made(), ps = points(geo), n = ps.length, skin = { idx: new Uint16Array(n * 4), wts: new Float32Array(n * 4) }
    for (let i = 0; i < n; i++) { skin.idx[i * 4] = 1; skin.wts[i * 4] = 1 }                                                // weighed to the hip, all of it
    holdCuffs(skin, hold!)
    ps.forEach((p, i) => {
      const own = [0, 1, 2, 3].reduce((a, k) => a + (skin.idx[i * 4 + k] === 0 ? skin.wts[i * 4 + k] : 0), 0), all = [0, 1, 2, 3].reduce((a, k) => a + skin.wts[i * 4 + k], 0)
      expect(all).toBeCloseTo(1, 5)
      if (p.x > 0.08 || p.y > 0.74) expect(own).toBe(0)
      else if (p.y < 0.7) expect(own).toBeCloseTo(1, 5)
    })
  })
  it('a sleeve inside a sleeve: both ends closed, both held', () => {
    const inner = tube(V(0, 1, 0), V(0, 0.5, 0), 0.025, 25), q = inner.attributes.position.array
    for (let t = 0; t < q.length; t += 9) for (let k = 0; k < 3; k++) [q[t + k], q[t + 3 + k]] = [q[t + 3 + k], q[t + k]]          // a layer facing in, as Pixal3D makes a sleeve
    const g = together(sleeve, inner), { geo, hold } = cutHands(g, ids(g), [arm], segs, { past: 0.01, reach: 0.3, cuff: 0.05 })
    const ps = points(geo)
    for (let t = 0; t < ps.length; t += 3) if ([0, 1, 2].every((k) => ps[t + k].y < 0.6903)) expect(ps[t + 1].clone().sub(ps[t]).cross(ps[t + 2].clone().sub(ps[t])).y).toBeLessThan(0)   // both face out
    ps.forEach((p, i) => { if (p.y < 0.6905) expect(hold!.share[i]).toBeCloseTo(1, 5) })                            // the inner end too, a hair off its ring
  })
  it('no hand there: the shell as it came', () => {
    const g = tube(V(0, 1.2, 0), V(0, 0.8, 0), 0.04), r = cutHands(g, ids(g), [arm], segs, { past: 0.01, reach: 0.3, cuff: 0.05 })
    expect(r.geo).toBe(g); expect(r.cut).toBe(0); expect(r.hold).toBeNull()
  })
})

describe('bound', () => {
  /** A dummy's shell: a body, legs, and arms held forward of the skeleton's by `ahead` at the wrist. */
  const bound = (ahead: number, place: Record<string, unknown> = { own_hands: false }) => {
    const fig = mannequin(new THREE.MeshBasicMaterial(), POSES.stand, A_POSE, DEFAULT_BODY), root = new THREE.Group(); root.add(fig.root); root.updateMatrixWorld(true)
    const at = (o: THREE.Object3D) => o.getWorldPosition(V(0, 0, 0)), parts = [tube(V(0, 1.78, 0), V(0, 0.75, 0), 0.13), tube(V(-0.09, 0.85, 0), V(-0.09, 0, 0), 0.07), tube(V(0.09, 0.85, 0), V(0.09, 0, 0), 0.07)]
    for (const [s, k] of [['r', 4], ['l', 7]] as const) {
      const e = at(fig.joints[`${s}_elbow`]), w = at(fig.markers[k]); e.z += ahead * 0.3; w.z += ahead
      parts.push(tube(at(fig.joints[`${s}_shoulder`]), e, 0.05), tube(e, w.clone().addScaledVector(w.clone().sub(e).normalize(), 0.14), 0.035))
    }
    const model = new THREE.Group(); model.add(new THREE.Mesh(together(...parts)))
    const px = bindProxy(model, fig.joints, fig.limbs, root, { preset: 'stand', joints: A_POSE }, { visible: true, hands: true, markers: fig.markers, place })
    root.updateMatrixWorld(true); px.meshes[0].skeleton.update()
    const g = px.meshes[0].geometry, ends = (wrist: THREE.Vector3) => { const c = V(0, 0, 0); let n = 0; for (let i = 0; i < g.attributes.position.count; i++) { const p = px.meshes[0].applyBoneTransform(i, V(0, 0, 0).fromBufferAttribute(g.attributes.position, i)); if (p.distanceTo(wrist) < 0.05) { c.add(p); n++ } } return n ? c.divideScalar(n).distanceTo(wrist) : Infinity }
    /** The furthest the shell reaches past a wrist, and how far any of its hand is from riding on the forearm alone. */
    const hand = (k: number, j: 'r_elbow' | 'l_elbow') => {
      const bone = px.meshes[0].skeleton.bones.indexOf(fig.joints[j] as unknown as THREE.Bone), w = at(fig.markers[k]), e = at(fig.joints[j]), way = w.clone().sub(e).normalize(), si = g.attributes.skinIndex, sw = g.attributes.skinWeight
      let far = 0, loose = 0
      for (let i = 0; i < g.attributes.position.count; i++) {
        const p = px.meshes[0].applyBoneTransform(i, V(0, 0, 0).fromBufferAttribute(g.attributes.position, i)).sub(w), t = p.dot(way)
        if (t < 0.01 || p.length() > 0.25 || p.addScaledVector(way, -t).length() > 0.05) continue
        far = Math.max(far, t); loose = Math.max(loose, 1 - [0, 1, 2, 3].reduce((a, q) => a + (si.getComponent(i, q) === bone ? sw.getComponent(i, q) : 0), 0))
      }
      return { far, loose }
    }
    return { off: Math.max(ends(at(fig.markers[4])), ends(at(fig.markers[7]))), hands: [hand(4, 'r_elbow'), hand(7, 'l_elbow')], stub: px.stub }
  }
  it('a hand held 20 cm forward: the sleeve’s end sits on the skeleton’s wrist, where the hand rig’s hand is', () => {
    expect(bound(0.2).off).toBeLessThan(0.03)
    expect(bound(0).off).toBeLessThan(0.03)                                                                                 // in the plane, as before
  })
  it('the model’s own hands stay on, each on its forearm alone (D296)', () => {
    for (const ahead of [0, 0.2]) {
      const { hands, stub } = bound(ahead, {})
      expect(stub).toBeNull()                                                                                               // the hand rig's are not drawn
      for (const h of hands) { expect(h.far).toBeGreaterThan(0.08); expect(h.loose).toBeLessThan(1e-5) }
    }
    expect(Math.max(...bound(0.2).hands.map((h) => h.far))).toBeLessThan(0.03)                                              // cut off: only the end of the sleeve
  })
  it('switched off, the arm stays where the shell has it', () => { expect(bound(0.2, { own_hands: false, arm_depth: false }).off).toBeGreaterThan(0.1) })
})
