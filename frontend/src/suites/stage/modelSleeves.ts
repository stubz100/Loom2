// S3 (D316, .docs/proto05/20): which of a model's cloth is an arm's. The bone heat gives an arm the side of the coat that hangs beside it; the fitted
// mannequin's arm (E84, shellWeights.ts `sleeveWeights`) lies beside a wide sleeve rather than in it. A figure built from its model's own joints
// knows where the hand is, so the sleeve is followed from there: over the cloth, up the arm. What can only be reached by going round through the
// armpit is the body's, however near it hangs; and where a sleeve has grown together with the coat, what lies further from the bone than the
// sleeve's outer side does is the body's too.
import * as THREE from 'three'
import { smoothOver, type Graph, type Segment, type Skin, heatField, normalised, topFour } from './shellWeights'

export interface ArmLine { shoulder: THREE.Vector3; elbow: THREE.Vector3; wrist: THREE.Vector3; hand: THREE.Vector3; upper: number; fore: number }

const ease = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t) }
/** How far up the arm the way from the hand may have to go beyond a point for it to be the arm's still, and where it is none (metres on 1.75 m). */
const ROUND = [0.03, 0.08] as const
/** How much further from the bone than the sleeve's outer side: the same. */
const WIDE = [1.2, 1.6] as const
const BIN = 0.03

/** How much of each joined point may be the arm's, 0…1. */
export function sleeveOf(g: Graph, arm: ArmLine, body: [THREE.Vector3, THREE.Vector3], size: number): Float32Array {
  const pieces = [[arm.shoulder, arm.elbow], [arm.elbow, arm.wrist], [arm.wrist, arm.hand]] as const, from: number[] = [0]
  for (const [a, b] of pieces) from.push(from.at(-1)! + a.distanceTo(b))
  const p = new THREE.Vector3(), q = new THREE.Vector3(), e = new THREE.Vector3(), out = new THREE.Vector3()
  const along = new Float32Array(g.m), far = new Float32Array(g.m), outer = new Float32Array(g.m), mid = new THREE.Line3(...body), c = new THREE.Vector3()
  for (let v = 0; v < g.m; v++) {
    p.fromArray(g.xs as unknown as number[], v * 3); far[v] = Infinity
    pieces.forEach(([a, b], k) => {
      e.copy(b).sub(a); const L = e.length(), t = Math.min(1, Math.max(0, q.copy(p).sub(a).dot(e) / (L * L))), d = q.copy(a).addScaledVector(e, t).distanceTo(p)
      if (d >= far[v]) return
      far[v] = d; along[v] = from[k] + t * L
      mid.closestPointToPoint(q, true, c); out.copy(q).sub(c).addScaledVector(e, -out.dot(e) / (L * L)).normalize()
      outer[v] = p.clone().sub(q).dot(out) / Math.max(1e-6, d)
    })
  }
  // the way from the hand to every point that stays as far down the arm as it can: how far up it has to go
  const start = new Int32Array(g.m + 1), to = new Int32Array(2 * g.ea.length), top = new Float32Array(g.m).fill(-1)
  for (let k = 0; k < g.ea.length; k++) { start[g.ea[k] + 1]++; start[g.eb[k] + 1]++ }
  for (let v = 0; v < g.m; v++) start[v + 1] += start[v]
  const put = start.slice()
  for (let k = 0; k < g.ea.length; k++) { to[put[g.ea[k]]++] = g.eb[k]; to[put[g.eb[k]]++] = g.ea[k] }
  const order = Array.from({ length: g.m }, (_, v) => v).filter((v) => far[v] < 0.05 * size && along[v] > from[2])
  // buckets of a millimetre, from the hand up
  const step = 0.001 * size, heap: number[][] = Array.from({ length: Math.ceil(from[3] / step) + 2 }, () => []), at = (x: number) => Math.max(0, Math.floor(x / step))
  for (const v of order) { top[v] = along[v]; heap[at(along[v])].push(v) }
  for (let b = heap.length - 1; b >= 0; b--) for (let n = 0; n < heap[b].length; n++) {
    const v = heap[b][n]
    if (at(top[v]) !== b) continue
    for (let k = start[v]; k < start[v + 1]; k++) { const w = to[k], reach = Math.min(top[v], along[w]); if (reach > top[w] + 1e-9) { top[w] = reach; heap[at(reach)].push(w) } }
  }
  // how wide the sleeve is on its outer side, piece by piece of the arm
  const wide: number[][] = Array.from({ length: Math.ceil(from[3] / (BIN * size)) + 1 }, () => [])
  for (let v = 0; v < g.m; v++) if (along[v] - top[v] < ROUND[0] * size && outer[v] > 0.35) wide[Math.floor(along[v] / (BIN * size))].push(far[v])
  const radius = wide.map((l) => (l.length > 5 ? l.sort((x, y) => x - y)[Math.floor(0.85 * l.length)] : 0)), R = radius.map((_, k) => Math.max(...radius.slice(Math.max(0, k - 1), k + 2)) || 0.08 * size)
  return Float32Array.from({ length: g.m }, (_, v) => {
    if (top[v] < 0) return 0
    const r = R[Math.min(R.length - 1, Math.floor(along[v] / (BIN * size)))]
    return (1 - ease(((along[v] - top[v]) / size - ROUND[0]) / (ROUND[1] - ROUND[0]))) * (outer[v] > 0.2 ? 1 : 1 - ease((far[v] / r - WIDE[0]) / (WIDE[1] - WIDE[0])))
  })
}

/** The bone heat with each arm held to its own sleeve; what an arm gives up goes to the body, in the heat's proportions. */
export function ownSleeveWeights(g: Graph, segs: Segment[], arms: ArmLine[], body: [THREE.Vector3, THREE.Vector3], size: number,
                                 opts: { maxIter?: number; core?: number; hybridSmooth?: number } = {}): Skin {
  const h = heatField(g, segs, opts.maxIter, opts.core), H = normalised(g, h.W), spine = segs.findIndex((s) => s.j === 'spine')
  const all = new Set(arms.flatMap((a) => [a.upper, a.fore]))
  for (const arm of arms) {
    const own = sleeveOf(g, arm, body, size), held = new Float64Array(g.m)
    for (let v = 0; v < g.m; v++) held[v] = own[v] * (H[arm.upper][v] + H[arm.fore][v])
    const may = smoothOver(g, held, opts.hybridSmooth ?? 24)
    for (let v = 0; v < g.m; v++) {
      const has = H[arm.upper][v] + H[arm.fore][v]
      if (has <= may[v] + 1e-9) continue
      const keep = may[v] / has, freed = has - may[v]
      H[arm.upper][v] *= keep; H[arm.fore][v] *= keep
      let rest = 0; H.forEach((w, k) => { if (!all.has(k)) rest += w[v] })
      if (rest > 1e-9) H.forEach((w, k) => { if (!all.has(k)) w[v] += freed * (w[v] / rest) })
      else if (spine >= 0) H[spine][v] += freed
    }
  }
  return topFour(g, H, h.near)
}
