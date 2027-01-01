// S3 (D316, .docs/proto05/20): the skin of a 3D model laid on a figure built from its own joints (modelSkeleton.ts). Nothing has to be placed,
// stretched or guessed from a picture: the figure takes the pose the model stands in, and the model lies on it as it was read. Its weights are
// found as every shell's are (proxy.ts, shellWeights.ts); what is new is the hand, whose part of the arm is dealt out to the palm and the
// fingers, and the foot, which has an ankle and toes of its own. The model's own hands and feet, nothing put on (D296).
import * as THREE from 'three'
import { applyPose, asModelled, JOINTS, POSES, type Joint } from './builders'
import { FINGERS, SIDES, type Side, type SkeletonJoint } from './jointNames'
import type { Measured } from './modelSkeleton'
import { backOf, clayOf, share, weigh, withoutFaces, type BindOptions, type Proxy, type Segment } from './proxy'
import { holdCuffs, type Hold } from './shellArms'
import { ownSleeveWeights, type ArmLine } from './modelSleeves'
import { surfaceGraph, tidyWeights, toPieces, type Graph } from './shellWeights'

/** The bones behind the twelve, in this order: painted weights name the twelve by number (D231), so those keep theirs. */
const MORE: SkeletonJoint[] = ['r_ankle', 'r_ball', 'l_ankle', 'l_ball', 'waist', 'chest', 'r_wrist', 'l_wrist', ...SIDES.flatMap((s) => FINGERS.flatMap((f) => [1, 2, 3].map((k) => `${s}_${f}${k}` as SkeletonJoint)))]
/** How thick a body is around each of its bones (metres on somebody of 1.75 m): what a point beside a hanging hand belongs to. */
const THICK: Record<string, number> = { shoulder: 0.05, hip: 0.075, knee: 0.05, spine: 0.13, root: 0.12, neck: 0.05, head: 0.09 }
const PALM = 0.02, FINGER = 0.013
/** How near the surface a foot's ball and toes must lie for the shoe to follow them: under a long robe there is none to bend. */
const FOOT_REACH = 0.06
type Line = [THREE.Vector3, THREE.Vector3]
interface Hand { side: Side; wrist: THREE.Vector3; fore: THREE.Vector3; arm: number; way: THREE.Vector3; long: number; palm: Line[]; fingers: { at: THREE.Vector3[]; bones: number[]; knees: [number, number]; long: number }[]; elbow: number; twist: number; bone: number }

const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t) }

/** Whose skin is the hand's: what hangs together around its bones and is nearer to them, for how thick a hand is, than to the rest of the body —
 *  a hand beside a coat takes none of the coat with it. That part follows the forearm alone, from a little above the wrist on. */
function handSkin(g: Graph, h: Hand, segs: Segment[], size: number): Hold {
  const claimed = new Float32Array(g.m), seed: number[] = [], v = new THREE.Vector3()
  const others = segs.filter((_, k) => k !== h.elbow && k < JOINTS.length).map((s) => ({ s, r: (THICK[s.j.replace(/^[rl]_/, '')] ?? 0.05) * size }))
  for (let i = 0; i < g.m; i++) {
    v.fromArray(g.xs as unknown as number[], i * 3)
    if (v.distanceTo(h.wrist) > 1.6 * h.long) continue
    const t = v.clone().sub(h.wrist).dot(h.way)
    if (t < -0.25 * h.long) continue
    const d = Math.min(toPieces(v, h.palm) / (PALM * size), ...h.fingers.map((f) => toPieces(v, lines(f.at)) / (FINGER * size)))
    if (t < 0 ? d > 3 : d > 1.15 * Math.min(...others.map((o) => toPieces(v, [[o.s.a, o.s.b], ...(o.s.also ?? [])]) / o.r))) continue
    claimed[i] = smooth((t + 0.25 * h.long) / (0.25 * h.long)) || 1e-6
    if (t > 0 && d < 1.5) seed.push(i)
  }
  const next = neighbours(g), mine = new Uint8Array(g.m), todo = seed
  for (const i of todo) mine[i] = 1
  while (todo.length) { const i = todo.pop()!; for (let k = next.from[i]; k < next.from[i + 1]; k++) { const q = next.to[k]; if (claimed[q] && !mine[q]) { mine[q] = 1; todo.push(q) } } }
  return { share: Float32Array.from({ length: g.n }, (_, i) => (mine[g.ids[i]] ? claimed[g.ids[i]] : 0)), seg: new Uint8Array(g.n).fill(h.elbow) }
}
const lines = (at: THREE.Vector3[]): Line[] => at.slice(1).map((b, i) => [at[i], b])
const beside = new WeakMap<Graph, { from: Int32Array; to: Int32Array }>()
function neighbours(g: Graph): { from: Int32Array; to: Int32Array } {
  const was = beside.get(g)
  if (was) return was
  const from = new Int32Array(g.m + 1)
  for (let e = 0; e < g.ea.length; e++) { from[g.ea[e] + 1]++; from[g.eb[e] + 1]++ }
  for (let i = 0; i < g.m; i++) from[i + 1] += from[i]
  const at = from.slice(), to = new Int32Array(from[g.m])
  for (let e = 0; e < g.ea.length; e++) { to[at[g.ea[e]]++] = g.eb[e]; to[at[g.eb[e]]++] = g.ea[e] }
  const out = { from, to }; beside.set(g, out); return out
}

/** The arm's part of every point dealt out: the forearm, its end that rolls with the wrist, the palm, and along each finger from joint to joint.
 *  Fingers are often grown together in such a model, so the nearest one has a point, and the skin between two goes with both. */
function deal(g: Graph, h: Hand, skin: { idx: THREE.BufferAttribute; wts: THREE.BufferAttribute }): void {
  const first = new Int32Array(g.m).fill(-1), P = 3 + 3 * h.fingers.length, v = new THREE.Vector3(), at: number[] = []
  for (let i = g.n - 1; i >= 0; i--) first[g.ids[i]] = i
  const has = (i: number) => { let w = 0; for (let k = 0; k < 4; k++) if (skin.idx.getComponent(i, k) === h.elbow) w += skin.wts.getComponent(i, k); return w > 1e-4 }
  for (let i = 0; i < g.m; i++) if (has(first[i])) at.push(i)
  let W = new Float32Array(at.length * P)
  const row = new Map(at.map((i, n) => [i, n]))
  at.forEach((i, n) => {
    v.fromArray(g.xs as unknown as number[], i * 3)
    const d = v.clone().sub(h.wrist), near = Math.min(toPieces(v, h.palm), ...h.fingers.map((f) => toPieces(v, lines(f.at))))
    const hand = smooth((d.dot(h.way) + 0.17 * h.long) / (0.25 * h.long)) * (1 - smooth((near - 0.35 * h.long) / (0.25 * h.long)))
    const roll = smooth((1 + d.dot(h.fore) / h.arm - 0.1) / 0.8)
    W[n * P] = (1 - hand) * (1 - roll); W[n * P + 1] = (1 - hand) * roll
    let best = Infinity, who = 0, u = 0
    h.fingers.forEach((f, k) => { let gone = 0; for (let b = 0; b < 3; b++) {
      const a = f.at[b], e = f.at[b + 1].clone().sub(a), L = e.length(), t = Math.min(b === 2 ? 1.4 : 1, Math.max(b === 0 ? -0.6 : 0, v.clone().sub(a).dot(e) / (L * L))), q = v.distanceTo(a.clone().addScaledVector(e, t))
      if (q < best) { best = q; who = k; u = (gone + t * L) / f.long }
      gone += L
    } })
    if (!h.fingers.length) { W[n * P + 2] = hand; return }
    const [a1, a2] = h.fingers[who].knees, f = smooth((u + 0.08) / (who ? 0.34 : 0.3)), w1 = smooth((u - a1 + 0.08) / 0.16), w2 = smooth((u - a2 + 0.07) / 0.14), o = n * P + 3 + 3 * who
    W[n * P + 2] = hand * (1 - f); W[o] = hand * f * (1 - w1); W[o + 1] = hand * f * w1 * (1 - w2); W[o + 2] = hand * f * w1 * w2
  })
  const next = neighbours(g)
  for (let pass = 0; pass < 2; pass++) {
    const N = W.slice()
    at.forEach((i, n) => {
      const near: number[] = []
      for (let k = next.from[i]; k < next.from[i + 1]; k++) { const q = row.get(next.to[k]); if (q !== undefined) near.push(q) }
      if (near.length) for (let p = 0; p < P; p++) { let m = 0; for (const q of near) m += W[q * P + p]; N[n * P + p] = 0.5 * W[n * P + p] + (0.5 * m) / near.length }
    })
    W = N
  }
  const bones = [h.elbow, h.twist, h.bone, ...h.fingers.flatMap((f) => f.bones)]
  for (let i = 0; i < g.n; i++) { const n = row.get(g.ids[i]); if (n !== undefined) share(skin.idx, skin.wts, i, h.elbow, bones.map((b, p) => [b, W[n * P + p]])) }
}

/** proxy.ts `bindProxy` for a figure that was built from its model's own joints. */
export function bindModel(model: THREE.Object3D, tree: Record<Joint, THREE.Object3D>, own: Measured, figureRoot: THREE.Object3D,
                          pose: { preset?: string | null; joints?: Record<string, number[]>; ground?: number } | null, opts: BindOptions): Proxy {
  const t0 = performance.now(), J = tree as Record<SkeletonJoint, THREE.Object3D>
  asModelled(J, own); figureRoot.updateMatrixWorld(true)
  const W = (j: SkeletonJoint) => J[j].getWorldPosition(new THREE.Vector3()), frame = J.root.parent!
  const P = (name: string) => { const p = own.points.find((x) => x.name === name); return p ? J[p.on].localToWorld(p.at.clone()) : null }
  const unit = frame.getWorldScale(new THREE.Vector3()).y, size = unit * (own.scale / 1.75)                    // against somebody of 1.75 m
  // the model laid in as it was read: its own height is what the joints are shares of
  model.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(model, true), mid = box.getCenter(new THREE.Vector3()), k = own.scale / Math.max(1e-6, box.max.y - box.min.y)
  const place = frame.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(-own.origin.x * own.scale, 0, -own.origin.z * own.scale))
    .multiply(new THREE.Matrix4().makeScale(k, k, k)).multiply(new THREE.Matrix4().makeTranslation(-mid.x, -box.min.y, -mid.z))
  const { placed, looks } = clayOf(model, place, !!opts.visible)
  const nearest = (p: THREE.Vector3) => { let d = Infinity; const v = new THREE.Vector3(); for (const g of placed) { const a = g.attributes.position; for (let i = 0; i < a.count; i++) d = Math.min(d, v.fromBufferAttribute(a, i).distanceToSquared(p)) } return Math.sqrt(d) }
  // the bones: the twelve, the rest of the tree, and one in each forearm that takes half of what the wrist rolls
  const twists = SIDES.map((s) => { const b = new THREE.Object3D(); b.position.copy(J[`${s}_wrist`].position); J[`${s}_elbow`].add(b); b.updateWorldMatrix(true, false); return b })
  const bones = [...JOINTS.map((j) => J[j]), ...MORE.map((j) => J[j] ?? J.root), ...twists], of = (j: SkeletonJoint) => JOINTS.length + MORE.indexOf(j), twelfth = (j: Joint) => JOINTS.indexOf(j)
  const skeleton = new THREE.Skeleton(bones as unknown as THREE.Bone[])
  skeleton.calculateInverses()
  const hands: Hand[] = SIDES.map((side, n) => {
    const wrist = W(`${side}_wrist`), elbow = W(`${side}_elbow`), fore = wrist.clone().sub(elbow), arm = fore.length(), has = own.hands.includes(side); fore.normalize()
    const fingers = !has ? [] : FINGERS.map((f) => {
      const at = [...[1, 2, 3].map((i) => W(`${side}_${f}${i}` as SkeletonJoint)), P(`${side}_${f}_tip`)!], L = lines(at).map(([a, b]) => a.distanceTo(b)), long = L[0] + L[1] + L[2]
      return { at, bones: [1, 2, 3].map((i) => of(`${side}_${f}${i}` as SkeletonJoint)), knees: [L[0] / long, (L[0] + L[1]) / long] as [number, number], long }
    })
    const long = has ? wrist.distanceTo(fingers[2].at[0]) + fingers[2].long : 0.19 * size, to = has ? fingers[2].at[0].clone().sub(wrist).normalize() : fore
    return { side, wrist, fore, arm, way: fore.clone().add(to).normalize(), long, fingers, palm: has ? fingers.map((f) => [wrist, f.at[0]] as Line) : [[wrist, wrist.clone().addScaledVector(fore, long)] as Line],
      elbow: twelfth(`${side}_elbow`), twist: bones.length - 2 + n, bone: of(`${side}_wrist`) }
  })
  const up = new THREE.Vector3(0, 1, 0).transformDirection(frame.matrixWorld), ears = P('r_ear') && P('l_ear') ? P('r_ear')!.distanceTo(P('l_ear')!) : 0.15 * size
  const seg = (j: Joint): Segment => {
    const a = W(j), to = (b: THREE.Vector3, also?: Line[]): Segment => ({ j, a, b, also })
    if (j === 'spine') return to(a.clone().lerp(W('neck'), 0.95))
    if (j === 'neck') return to(W('head'))
    if (j === 'head') return to(a.clone().addScaledVector(up, 0.6 * ears))
    if (j === 'root') return to(a.clone().addScaledVector(up, -0.04 * size))
    const s = j[0] as Side
    if (/shoulder/.test(j)) return to(W(`${s}_elbow`))
    if (/hip/.test(j)) return to(W(`${s}_knee`))
    if (/knee/.test(j)) return to(W(`${s}_ankle`))
    const h = hands[SIDES.indexOf(s)]
    return to(h.wrist, [...h.palm, ...h.fingers.flatMap((f) => lines(f.at))])
  }
  const segs = JOINTS.map(seg), to = JOINTS.map((_, n) => n)                                // each segment, and the bone it stands for
  const footPoints: Proxy['footPoints'] = {}
  for (const s of SIDES) {
    const ankle = W(`${s}_ankle`), ball = W(`${s}_ball`), heel = P(`${s}_heel`), tips = [P(`${s}_toe`), P(`${s}_small`)].filter((p) => !!p), toe = tips.length ? tips.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(tips.length) : ball.clone().multiplyScalar(2).sub(ankle).setY(ball.y)
    const missed = Math.max(nearest(ball), nearest(toe)), rigged = missed <= FOOT_REACH * size, knee = `${s}_knee` as Joint, foot: Line[] = heel ? [[ankle, heel]] : []
    footPoints[s] = { ankle, ball, toe, heel: heel ?? ankle, rigged, missed }
    if (!rigged) { segs[twelfth(knee)].also = [[ankle, ball], ...foot]; continue }
    segs.push({ j: knee, a: ankle, b: ball, also: foot }, { j: knee, a: ball, b: toe }); to.push(of(`${s}_ankle`), of(`${s}_ball`))
  }
  const material = opts.visible ? new THREE.MeshLambertMaterial({ color: 0xb4b4b8 }) : new THREE.MeshBasicMaterial({ color: 0x888888, colorWrite: false, depthWrite: false })
  // 'sleeves' (the default): the mannequin is not asked, the model shows which cloth is the arm's (modelSleeves.ts)
  const sleeved = opts.weights === 'sleeves', sleeves: ArmLine[] = hands.map((h) => ({ shoulder: W(`${h.side}_shoulder`), elbow: W(`${h.side}_elbow`), wrist: h.wrist,
    hand: h.wrist.clone().addScaledVector(h.way, h.long), upper: twelfth(`${h.side}_shoulder`), fore: h.elbow }))
  const meshes = placed.map((g0, mi) => {
    const { geo, orig } = withoutFaces(g0, opts.edits?.removed?.[String(mi)]), pos = geo.attributes.position, graph = surfaceGraph(pos)
    const { idx, wts } = tidyWeights(pos, sleeved ? ownSleeveWeights(graph, segs, sleeves, [W('root'), W('neck')], size, opts.calc ?? {}) : weigh(pos, segs, opts, []), segs.length, opts.edits?.clean ?? 0, opts.edits?.smooth ?? 0)
    const painted = opts.edits?.weights?.[String(mi)]
    if (painted) for (let i = 0; i < orig.length; i++) { const w = painted[String(orig[i])]; if (w && w.length >= 8 && w.slice(0, 4).every((b) => b < JOINTS.length)) for (let n = 0; n < 4; n++) { idx[i * 4 + n] = Math.max(0, w[n] | 0); wts[i * 4 + n] = w[4 + n] } }
    for (const h of hands) if (h.fingers.length) holdCuffs({ idx, wts }, handSkin(graph, h, segs, size))
    for (let i = 0; i < idx.length; i++) idx[i] = to[idx[i]]
    const skin = { idx: new THREE.Uint16BufferAttribute(idx, 4), wts: new THREE.Float32BufferAttribute(wts, 4) }
    for (const h of hands) deal(graph, h, skin)
    geo.setAttribute('skinIndex', skin.idx); geo.setAttribute('skinWeight', skin.wts)
    const m = new THREE.SkinnedMesh(geo, material)
    Object.assign(m.userData, { mesh: mi, orig, proxy: !opts.visible })
    m.bind(skeleton, new THREE.Matrix4())
    m.castShadow = true; m.receiveShadow = !!opts.visible; m.frustumCulled = false
    return m
  })
  const bend = backOf(meshes, skeleton, [J.waist, J.chest], twelfth('spine'), of('waist'), of('chest')), ms = performance.now() - t0
  applyPose(J, POSES[pose?.preset ?? 'stand'] ?? POSES.stand, pose?.joints, pose?.ground ?? 0)
  figureRoot.updateMatrixWorld(true)
  const back = () => {
    bend()
    SIDES.forEach((s, n) => { const q = J[`${s}_wrist`].quaternion, a = 2 * Math.atan2(q.y, q.w); twists[n].quaternion.setFromAxisAngle(UP, (a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a) / 2); twists[n].updateMatrixWorld(true) })
  }
  return { meshes, back, segments: segs, ms, stub: null, depth: 0, own: looks, handUvs: [], footPoints, feet: () => {}, landmark: () => () => {},
    dispose: () => { for (const m of meshes) { m.geometry.dispose(); m.removeFromParent() } for (const b of twists) b.removeFromParent(); material.dispose(); for (const o of looks) { (o as THREE.MeshStandardMaterial | null)?.map?.dispose(); o?.dispose() } } }
}
const UP = new THREE.Vector3(0, 1, 0)
