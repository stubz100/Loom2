// D230 (proto01_rig 02): how a shell's vertices are weighted to the figure's segments. Three ways, each a pure function of the placed
// geometry (a triangle soup in the figure's world) and the segments (bindProxy's: the twelve joints', then a rigged foot's):
//   heat       E36 / D138 — Pinocchio's bone heat: each vertex warmed by its nearest segment (1/d²), the heat spread over the surface by its
//              graph Laplacian, (L + H) w = H p, per segment by conjugate gradients
//   visible    the same, but a vertex is warmed only by the nearest segment it can see — the line to it crosses no triangle of the shell
//              (Pinocchio's and Blender's own test, which E36 left out: char01's upper arms warmed the whole chest of a coat, 72 % of the
//              torso pulled, because the arm lies beside it)
//   transfer   from a body with good weights (the Detailed mannequin fitted in the same stance): a vertex near its surface and facing its way
//              copies its weights, the rest are inpainted — harmonic over the surface with the copied ones held (Robust Weight Transfer,
//              Abdrashitov et al. 2023, as Blender's add-on does it)
// The four largest weights a vertex, normalised.
import * as THREE from 'three'

/** `also`: more lines of the same bone (S3: a hand's on its forearm, a heel's on its ankle); a point is as near to it as to the nearest of them. */
export interface Segment { j: string; a: THREE.Vector3; b: THREE.Vector3; also?: [THREE.Vector3, THREE.Vector3][] }
export type Skin = { idx: Uint16Array; wts: Float32Array }

/** The distance of `p` from the segment a–b, and the nearest point on it (into `q`). */
export function nearestOnSegment(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, q?: THREE.Vector3): number {
  const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / Math.max(1e-12, ab.lengthSq())))
  const at = a.clone().addScaledVector(ab, t)
  if (q) q.copy(at)
  return p.distanceTo(at)
}

/** How far `p` is from the nearest of some lines. */
export function toPieces(p: THREE.Vector3, lines: [THREE.Vector3, THREE.Vector3][]): number {
  let best = Infinity
  for (const [a, b] of lines) {
    const x = b.x - a.x, y = b.y - a.y, z = b.z - a.z, u = p.x - a.x, v = p.y - a.y, w = p.z - a.z
    const t = Math.max(0, Math.min(1, (u * x + v * y + w * z) / Math.max(1e-12, x * x + y * y + z * z)))
    best = Math.min(best, Math.hypot(u - x * t, v - y * t, w - z * t))
  }
  return best
}
const toBone = (p: THREE.Vector3, s: Segment) => (s.also ? Math.min(nearestOnSegment(p, s.a, s.b), toPieces(p, s.also)) : nearestOnSegment(p, s.a, s.b))

/** The surface's graph: a soup's vertices joined by their position (0.1 mm), its edges weighted 1 / length². */
export interface Graph { n: number; m: number; ids: Int32Array; xs: Float64Array; ea: Int32Array; eb: Int32Array; ew: Float64Array; deg: Float64Array }
export function surfaceGraph(pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): Graph {
  const n = pos.count
  const ids = new Int32Array(n), keyOf = new Map<string, number>(), xs: number[] = []
  const p = new THREE.Vector3()
  for (let i = 0; i < n; i++) {
    p.fromBufferAttribute(pos, i)
    const k = `${Math.round(p.x * 1e4)},${Math.round(p.y * 1e4)},${Math.round(p.z * 1e4)}`
    let id = keyOf.get(k)
    if (id === undefined) { id = xs.length / 3; keyOf.set(k, id); xs.push(p.x, p.y, p.z) }
    ids[i] = id
  }
  const m = xs.length / 3
  const edges = new Map<number, number>()
  for (let t = 0; t + 2 < n; t += 3) for (const [a, b] of [[ids[t], ids[t + 1]], [ids[t + 1], ids[t + 2]], [ids[t + 2], ids[t]]]) {
    if (a === b) continue
    const lo = Math.min(a, b), hi = Math.max(a, b), key = lo * m + hi
    if (edges.has(key)) continue
    const dx = xs[lo * 3] - xs[hi * 3], dy = xs[lo * 3 + 1] - xs[hi * 3 + 1], dz = xs[lo * 3 + 2] - xs[hi * 3 + 2]
    edges.set(key, 1 / (dx * dx + dy * dy + dz * dz + 1e-8))
  }
  const ea = new Int32Array(edges.size), eb = new Int32Array(edges.size), ew = new Float64Array(edges.size), deg = new Float64Array(m)
  let e = 0
  for (const [key, w] of edges) { ea[e] = Math.floor(key / m); eb[e] = key - ea[e] * m; ew[e] = w; deg[ea[e]] += w; deg[eb[e]] += w; e++ }
  return { n, m, ids, xs: Float64Array.from(xs), ea, eb, ew, deg }
}

/** (L + D) x = b by conjugate gradients, Jacobi-preconditioned; D a diagonal (the heat, or the held weights' pull). */
export function solve(g: Graph, D: Float64Array, b: Float64Array, x0: Float64Array, maxIter = 600): Float64Array {
  const { m, ea, eb, ew, deg } = g
  const diag = new Float64Array(m); for (let v = 0; v < m; v++) diag[v] = deg[v] + D[v]
  const mul = (x: Float64Array, out: Float64Array) => {
    for (let v = 0; v < m; v++) out[v] = diag[v] * x[v]
    for (let k = 0; k < ea.length; k++) { const a = ea[k], c = eb[k], w = ew[k]; out[a] -= w * x[c]; out[c] -= w * x[a] }
  }
  const x = Float64Array.from(x0), r = new Float64Array(m), z = new Float64Array(m), q = new Float64Array(m), Ax = new Float64Array(m)
  mul(x, Ax); for (let v = 0; v < m; v++) { r[v] = b[v] - Ax[v]; z[v] = r[v] / Math.max(1e-30, diag[v]) }
  const d = Float64Array.from(z)
  let rz = 0, bn = 0; for (let v = 0; v < m; v++) { rz += r[v] * z[v]; bn += b[v] * b[v] }
  for (let it = 0; it < maxIter; it++) {
    mul(d, q)
    let dq = 0; for (let v = 0; v < m; v++) dq += d[v] * q[v]
    const alpha = rz / Math.max(1e-30, dq)
    let rr = 0
    for (let v = 0; v < m; v++) { x[v] += alpha * d[v]; r[v] -= alpha * q[v]; rr += r[v] * r[v] }
    if (rr <= 1e-10 * Math.max(1e-30, bn)) break
    let rz2 = 0; for (let v = 0; v < m; v++) { z[v] = r[v] / Math.max(1e-30, diag[v]); rz2 += r[v] * z[v] }
    const beta = rz2 / Math.max(1e-30, rz); rz = rz2
    for (let v = 0; v < m; v++) d[v] = z[v] + beta * d[v]
  }
  return x
}

/** The four largest per joined vertex, normalised, onto every soup vertex; a vertex with none takes its `fallback` segment whole. */
export function topFour(g: Graph, W: Float64Array[], fallback: Int32Array): Skin {
  const { m, n, ids } = g
  const top = new Uint16Array(m * 4), topW = new Float32Array(m * 4)
  for (let v = 0; v < m; v++) {
    const order = W.map((w, s) => [Math.max(0, w[v]), s] as [number, number]).sort((a, b) => b[0] - a[0]).slice(0, 4)
    const sum = order.reduce((acc, [w]) => acc + w, 0)
    if (!(sum > 1e-12)) { top[v * 4] = fallback[v]; topW[v * 4] = 1; continue }
    order.forEach(([w, s], k) => { top[v * 4 + k] = s; topW[v * 4 + k] = w / sum })
  }
  const idx = new Uint16Array(n * 4), wts = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { idx[i * 4 + k] = top[ids[i] * 4 + k]; wts[i * 4 + k] = topW[ids[i] * 4 + k] }
  return { idx, wts }
}

const nearestSeg = (g: Graph, segs: Segment[]) => {
  const near = new Int32Array(g.m), dist = new Float64Array(g.m), p = new THREE.Vector3()
  for (let v = 0; v < g.m; v++) {
    p.set(g.xs[v * 3], g.xs[v * 3 + 1], g.xs[v * 3 + 2])
    let best = 0, d = Infinity
    segs.forEach((sg, k) => { const dk = toBone(p, sg); if (dk < d) { d = dk; best = k } })
    near[v] = best; dist[v] = d
  }
  return { near, dist }
}

/** E36 / D138: bone heat, each vertex warmed by its nearest segment. */
/** D234: the heat's core (metres): a bone's heat falls as 1 / (d² + core²) — 1 cm, what every bind before used. */
export const HEAT_CORE = 0.01
export function heatWeights(pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, segs: Segment[], maxIter = 600, core = HEAT_CORE): Skin {
  const g = surfaceGraph(pos)
  const { W, near } = heatField(g, segs, maxIter, core)
  return topFour(g, W, near)
}
export function heatField(g: Graph, segs: Segment[], maxIter = 600, core = HEAT_CORE): { W: Float64Array[]; near: Int32Array } {
  const { near, dist } = nearestSeg(g, segs)
  const H = new Float64Array(g.m); for (let v = 0; v < g.m; v++) H[v] = 1 / (dist[v] * dist[v] + core * core)
  const W = segs.map((_, s) => {
    const b = new Float64Array(g.m), x0 = new Float64Array(g.m)
    for (let v = 0; v < g.m; v++) if (near[v] === s) { b[v] = H[v]; x0[v] = 1 }
    return solve(g, H, b, x0, maxIter)
  })
  return { W, near }
}

/** The soup's triangles in a uniform grid, for segment–surface tests. */
export class TriGrid {
  private cells = new Map<number, number[]>()
  private stamp: Int32Array
  private tick = 0
  readonly h: number
  private o: THREE.Vector3
  private P: Float32Array | Float64Array
  constructor(P: Float32Array | Float64Array, cell?: number) {
    this.P = P
    const tris = P.length / 9
    this.stamp = new Int32Array(tris)
    const box = new THREE.Box3()
    for (let i = 0; i < P.length; i += 3) box.expandByPoint(new THREE.Vector3(P[i], P[i + 1], P[i + 2]))
    const size = box.getSize(new THREE.Vector3())
    this.h = cell ?? Math.max(0.01, Math.max(size.x, size.y, size.z) / 96)
    this.o = box.min.clone()
    for (let t = 0; t < tris; t++) {
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity
      for (let k = 0; k < 3; k++) { const i = t * 9 + k * 3; x0 = Math.min(x0, P[i]); x1 = Math.max(x1, P[i]); y0 = Math.min(y0, P[i + 1]); y1 = Math.max(y1, P[i + 1]); z0 = Math.min(z0, P[i + 2]); z1 = Math.max(z1, P[i + 2]) }
      const [a, b, c] = this.cell(x0, y0, z0), [d, e, f] = this.cell(x1, y1, z1)
      for (let i = a; i <= d; i++) for (let j = b; j <= e; j++) for (let k = c; k <= f; k++) { const key = this.key(i, j, k); let l = this.cells.get(key); if (!l) this.cells.set(key, (l = [])); l.push(t) }
    }
  }
  private cell(x: number, y: number, z: number): [number, number, number] { return [Math.floor((x - this.o.x) / this.h), Math.floor((y - this.o.y) / this.h), Math.floor((z - this.o.z) / this.h)] }
  private key(i: number, j: number, k: number) { return ((i + 512) * 1024 + (j + 512)) * 1024 + (k + 512) }
  /** Whether the open segment p–q crosses a triangle (its ends excluded by `skip` metres). */
  crosses(p: THREE.Vector3, q: THREE.Vector3, skip = 0.002): boolean {
    const dir = q.clone().sub(p), L = dir.length()
    if (L <= 2 * skip) return false
    dir.divideScalar(L)
    const tag = ++this.tick
    const steps = Math.ceil(L / (this.h * 0.5))
    const P = this.P
    const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), pv = new THREE.Vector3(), tv = new THREE.Vector3(), qv = new THREE.Vector3(), v0 = new THREE.Vector3()
    for (let s = 0; s <= steps; s++) {
      const at = p.clone().addScaledVector(dir, (L * s) / steps)
      const [i, j, k] = this.cell(at.x, at.y, at.z)
      const list = this.cells.get(this.key(i, j, k))
      if (!list) continue
      for (const t of list) {
        if (this.stamp[t] === tag) continue
        this.stamp[t] = tag
        const b = t * 9
        v0.set(P[b], P[b + 1], P[b + 2]); e1.set(P[b + 3], P[b + 4], P[b + 5]).sub(v0); e2.set(P[b + 6], P[b + 7], P[b + 8]).sub(v0)
        pv.crossVectors(dir, e2)
        const det = e1.dot(pv)
        if (Math.abs(det) < 1e-12) continue
        const inv = 1 / det
        tv.copy(p).sub(v0)
        const u = tv.dot(pv) * inv
        if (u < 0 || u > 1) continue
        qv.crossVectors(tv, e1)
        const w = dir.dot(qv) * inv
        if (w < 0 || u + w > 1) continue
        const d = e2.dot(qv) * inv
        if (d > skip && d < L - skip) return true
      }
    }
    return false
  }
}

/** D230: bone heat with the visibility test — a vertex warmed only by the nearest segment it can see (the first of its four nearest whose
 *  nearest point the line to it reaches without crossing the shell); one that sees none is left to the heat around it. */
export function visibleHeatWeights(pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, segs: Segment[], maxIter = 600, core = HEAT_CORE): Skin {
  const g = surfaceGraph(pos)
  const grid = new TriGrid(pos.array as Float32Array)
  const { near } = nearestSeg(g, segs)
  const seenNear = new Int32Array(g.m).fill(-1), H = new Float64Array(g.m)
  const p = new THREE.Vector3(), q = new THREE.Vector3()
  for (let v = 0; v < g.m; v++) {
    p.set(g.xs[v * 3], g.xs[v * 3 + 1], g.xs[v * 3 + 2])
    const order = segs.map((sg, k) => [nearestOnSegment(p, sg.a, sg.b), k] as [number, number]).sort((a, b) => a[0] - b[0]).slice(0, 4)
    for (const [d, k] of order) {
      nearestOnSegment(p, segs[k].a, segs[k].b, q)
      if (!grid.crosses(p, q)) { seenNear[v] = k; H[v] = 1 / (d * d + core * core); break }
    }
  }
  const W = segs.map((_, s) => {
    const b = new Float64Array(g.m), x0 = new Float64Array(g.m)
    for (let v = 0; v < g.m; v++) if (seenNear[v] === s) { b[v] = H[v]; x0[v] = 1 }
    return solve(g, H, b, x0, maxIter)
  })
  return topFour(g, W, near)
}

/** A body with good weights: its surface points (the figure's world, in the stance), their normals and their weights per segment
 *  (`segments` numbers a point, in the segments' order). */
export interface WeightSource { points: Float32Array; normals: Float32Array; weights: Float32Array; segments: number }

/** D230: weights transferred from `source` — a joined vertex within `maxDist` of its nearest source point and facing within `cosMin` of it
 *  copies that point's weights; the rest are inpainted by the surface's harmonic solve with the copied ones held. Without any copied, the
 *  heat. `copied` (when given) receives each joined vertex's copied flag, for the bench and the tests. */
export interface TransferOptions { maxDist?: number; cosMin?: number; legDist?: number; smooth?: number; maxIter?: number; copied?: (flags: Uint8Array) => void
  reach?: number; core?: number; hybridSmooth?: number }   // D234: maxDist as a share of the shell's size, the heat's core, the hybrid's smoothing
export function transferWeights(pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, segs: Segment[], source: WeightSource, opts: TransferOptions = {}): Skin {
  const g = surfaceGraph(pos)
  const t = transferField(g, pos, segs, source, opts)
  if (!t) return heatWeights(pos, segs, opts.maxIter, opts.core)
  return topFour(g, t.W, t.near)
}
function transferField(g: Graph, pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, segs: Segment[], source: WeightSource, opts: TransferOptions): { W: Float64Array[]; near: Int32Array } | null {
  const { near } = nearestSeg(g, segs)
  // the shell's normals per joined vertex, from its triangles (area-weighted)
  const nrm = new Float64Array(g.m * 3), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  for (let t = 0; t + 2 < g.n; t += 3) {
    a.fromBufferAttribute(pos, t); b.fromBufferAttribute(pos, t + 1); c.fromBufferAttribute(pos, t + 2)
    const f = b.clone().sub(a).cross(c.clone().sub(a))
    for (const i of [t, t + 1, t + 2]) { const v = g.ids[i]; nrm[v * 3] += f.x; nrm[v * 3 + 1] += f.y; nrm[v * 3 + 2] += f.z }
  }
  const box = new THREE.Box3()
  for (let v = 0; v < g.m; v++) box.expandByPoint(a.set(g.xs[v * 3], g.xs[v * 3 + 1], g.xs[v * 3 + 2]))
  const maxDist = opts.maxDist ?? (opts.reach ?? 0.05) * box.getSize(a).length(), cosMin = opts.cosMin ?? Math.cos(THREE.MathUtils.degToRad(35)), legDist = opts.legDist ?? 0.03
  const legSegs = segs.map((sg, k) => [sg.j, k] as [string, number]).filter(([j]) => /_(hip|knee)$/.test(j)).map(([, k]) => k).filter((k) => k < source.segments)
  // the source in a grid of maxDist cells
  const S = source.segments, K = source.points.length / 3, cell = maxDist
  const grid = new Map<string, number[]>()
  const keyOf = (x: number, y: number, z: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`
  for (let k = 0; k < K; k++) { const key = keyOf(source.points[k * 3], source.points[k * 3 + 1], source.points[k * 3 + 2]); let l = grid.get(key); if (!l) grid.set(key, (l = [])); l.push(k) }
  const held = new Uint8Array(g.m), Wk = segs.map(() => new Float64Array(g.m))
  for (let v = 0; v < g.m; v++) {
    const x = g.xs[v * 3], y = g.xs[v * 3 + 1], z = g.xs[v * 3 + 2]
    const ix = Math.floor(x / cell), iy = Math.floor(y / cell), iz = Math.floor(z / cell)
    let best = -1, bd = Infinity
    for (let i = ix - 1; i <= ix + 1; i++) for (let j = iy - 1; j <= iy + 1; j++) for (let k = iz - 1; k <= iz + 1; k++) {
      for (const s of grid.get(`${i},${j},${k}`) ?? []) {
        const d = (source.points[s * 3] - x) ** 2 + (source.points[s * 3 + 1] - y) ** 2 + (source.points[s * 3 + 2] - z) ** 2
        if (d < bd) { bd = d; best = s }
      }
    }
    if (best < 0 || Math.sqrt(bd) > maxDist) continue
    const nl = Math.hypot(nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2]) || 1
    const dot = (nrm[v * 3] * source.normals[best * 3] + nrm[v * 3 + 1] * source.normals[best * 3 + 1] + nrm[v * 3 + 2] * source.normals[best * 3 + 2]) / nl
    if (dot < cosMin) continue
    // E84: a leg's weights only where the shell is tight to it — a coat's or a skirt's loose hem copied the legs and split between them in a
    // walk; it is inpainted from the hips instead
    let legW = 0; for (const s of legSegs) legW += source.weights[best * S + s]
    if (legW > 0.5 && Math.sqrt(bd) > legDist) continue
    held[v] = 1
    for (let s = 0; s < Math.min(S, segs.length); s++) Wk[s][v] = source.weights[best * S + s]
  }
  opts.copied?.(held)
  if (!held.some((h) => h)) return null
  let meanDeg = 0; for (let v = 0; v < g.m; v++) meanDeg += g.deg[v]; meanDeg /= Math.max(1, g.m)
  const pull = 1e4 * meanDeg, D = new Float64Array(g.m)
  for (let v = 0; v < g.m; v++) if (held[v]) D[v] = pull
  const W = segs.map((_, s) => {
    const rhs = new Float64Array(g.m)
    for (let v = 0; v < g.m; v++) if (held[v]) rhs[v] = pull * Wk[s][v]
    return smoothOver(g, solve(g, D, rhs, Wk[s], opts.maxIter ?? 600), opts.smooth ?? 8)
  })
  return { W, near }
}

/** Per joined vertex, the weights normalised to one (negatives dropped). */
export function normalised(g: Graph, W: Float64Array[]): Float64Array[] {
  const out = W.map(() => new Float64Array(g.m))
  for (let v = 0; v < g.m; v++) {
    let sum = 0; for (const w of W) sum += Math.max(0, w[v])
    if (sum > 1e-12) W.forEach((w, s) => { out[s][v] = Math.max(0, w[v]) / sum })
  }
  return out
}

/** E84 (D230): the heat, its arms held to the sleeves — each side's arm (its shoulder's and elbow's segments) may pull a vertex no more than
 *  the transfer from the mannequin gives that arm there; what is taken goes to the vertex's other segments in the heat's proportions (the
 *  spine's, without any). The heat keeps its smooth hem and lap (the transfer tore char01's coat in a sit); the transfer keeps the chest
 *  off the arms (the heat had the upper arms over 72 % of it). */
export function sleeveWeights(pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, segs: Segment[], source: WeightSource, opts: TransferOptions = {}): Skin {
  const g = surfaceGraph(pos)
  const h = heatField(g, segs, opts.maxIter, opts.core)
  const t = transferField(g, pos, segs, source, { ...opts, smooth: opts.hybridSmooth ?? 24 })   // E84: the arms' share smoothed wider than a transfer's own
  if (!t) return topFour(g, h.W, h.near)
  const H = normalised(g, h.W), T = normalised(g, t.W)
  const sides = (['r', 'l'] as const).map((side) => segs.map((sg, k) => [sg.j, k] as [string, number]).filter(([j]) => j === `${side}_shoulder` || j === `${side}_elbow`).map(([, k]) => k))
  const spine = segs.findIndex((sg) => sg.j === 'spine')
  for (let v = 0; v < g.m; v++) {
    for (const arm of sides) {
      const hA = arm.reduce((a, k) => a + H[k][v], 0), tA = arm.reduce((a, k) => a + T[k][v], 0)
      if (hA <= tA + 1e-9) continue
      const keep = tA / hA, freed = hA - tA
      for (const k of arm) H[k][v] *= keep
      const armSet = new Set(sides.flat())
      let rest = 0; H.forEach((w, k) => { if (!armSet.has(k)) rest += w[v] })
      if (rest > 1e-9) H.forEach((w, k) => { if (!armSet.has(k)) w[v] += freed * (w[v] / rest) })
      else if (spine >= 0) H[spine][v] += freed
    }
  }
  return topFour(g, H, h.near)
}

/** D230: the Detailed mannequin as a weight source — its skinned surface as it stands now (the figure's world), its normals and its weights
 *  onto `segs` (a bone's weight goes to the segment of its joint, skinJoints; a rigged foot's segments take none: the shoe keeps the
 *  heat). `skin` is the Detailed's skinJoints(). */
export function mannequinSource(skin: { meshes: THREE.SkinnedMesh[]; jointOf: (bone: THREE.Object3D) => string | null }, segs: Segment[]): WeightSource {
  const S = segs.length
  const segOf = new Map<string, number>()
  segs.forEach((sg, k) => { if (!segOf.has(sg.j)) segOf.set(sg.j, k) })        // the joint's own segment: the first (a foot's follow after)
  const pts: number[] = [], nrms: number[] = [], wts: number[] = []
  const v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  for (const m of skin.meshes) {
    if (!m.visible) continue
    m.updateMatrixWorld(true); m.skeleton.update()
    const geo = m.geometry, pos = geo.attributes.position, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight
    if (!pos || !si || !sw) continue
    const n = pos.count, P = new Float32Array(n * 3), N = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) { m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld); P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z }
    const index = geo.index
    const tri = index ? index.count / 3 : n / 3
    for (let t = 0; t < tri; t++) {
      const i0 = index ? index.getX(t * 3) : t * 3, i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1, i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2
      a.fromArray(P, i0 * 3); b.fromArray(P, i1 * 3); c.fromArray(P, i2 * 3)
      const f = b.sub(a).cross(c.sub(a))
      for (const i of [i0, i1, i2]) { N[i * 3] += f.x; N[i * 3 + 1] += f.y; N[i * 3 + 2] += f.z }
    }
    for (let i = 0; i < n; i++) {
      const row = new Float32Array(S)
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k); if (!(w > 0)) continue
        const j = skin.jointOf(m.skeleton.bones[si.getComponent(i, k)]); const s = j ? segOf.get(j) : undefined
        if (s !== undefined) row[s] += w
      }
      const tot = row.reduce((x, y) => x + y, 0)
      if (!(tot > 0)) continue
      const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1
      pts.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); nrms.push(N[i * 3] / l, N[i * 3 + 1] / l, N[i * 3 + 2] / l)
      for (let s = 0; s < S; s++) wts.push(row[s] / tot)
    }
  }
  return { points: Float32Array.from(pts), normals: Float32Array.from(nrms), weights: Float32Array.from(wts), segments: S }
}

/** E84: a weight smoothed over the surface — `passes` times each vertex half-way to its neighbours' weighted mean (the transfer's shards,
 *  where neighbours copied the torso's and the arm's weights apart, closed). */
export function smoothOver(g: Graph, w: Float64Array, passes: number): Float64Array {
  let x = w
  for (let p = 0; p < passes; p++) {
    const acc = new Float64Array(g.m)
    for (let k = 0; k < g.ea.length; k++) { const a = g.ea[k], b = g.eb[k], e = g.ew[k]; acc[a] += e * x[b]; acc[b] += e * x[a] }
    const y = new Float64Array(g.m)
    for (let v = 0; v < g.m; v++) y[v] = g.deg[v] > 0 ? 0.5 * x[v] + 0.5 * (acc[v] / g.deg[v]) : x[v]
    x = y
  }
  return x
}

/** D231 (the Shell bench's brushes): One vertex's four slots as a map, changed, back as four slots (the largest, normalised; the freed weight to `fill` when none else). */
export function reweigh(slots: number[], seg: number, f: (w: number) => number, fill: number): number[] {
  const m = new Map<number, number>()
  for (let k = 0; k < 4; k++) if (slots[4 + k] > 0) m.set(slots[k], (m.get(slots[k]) ?? 0) + slots[4 + k])
  const was = m.get(seg) ?? 0, now = Math.max(0, Math.min(1, f(was)))
  m.delete(seg)
  let rest = 0; for (const w of m.values()) rest += w
  const out = new Map<number, number>()
  if (rest > 1e-9) for (const [s, w] of m) out.set(s, (w / rest) * (1 - now))
  else if (now < 1) out.set(fill, 1 - now)
  if (now > 0) out.set(seg, (out.get(seg) ?? 0) + now)
  const top = [...out].filter(([, w]) => w > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4)
  const sum = top.reduce((a, [, w]) => a + w, 0) || 1
  const res = [0, 0, 0, 0, 0, 0, 0, 0]
  top.forEach(([s, w], k) => { res[k] = s; res[4 + k] = Math.round((w / sum) * 1e4) / 1e4 })
  return res
}


/** SB4 (D231): a shell's weights tidied over the whole surface — smoothed `smooth` times over its graph, then weights under `clean` dropped
 *  (the rest normalised; four kept). `skin` is per soup vertex, as bindProxy has it. */
export function tidyWeights(pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, skin: Skin, segments: number, clean: number, smooth: number): Skin {
  if (!(clean > 0) && !(smooth > 0)) return skin
  const g = surfaceGraph(pos)
  let W: Float64Array[] = Array.from({ length: segments }, () => new Float64Array(g.m))
  const seen = new Uint8Array(g.m)
  for (let i = 0; i < g.n; i++) {
    const v = g.ids[i]
    if (seen[v]) continue
    seen[v] = 1
    for (let k = 0; k < 4; k++) { const s = skin.idx[i * 4 + k], x = skin.wts[i * 4 + k]; if (x > 0 && s < segments) W[s][v] += x }
  }
  if (smooth > 0) W = W.map((w) => smoothOver(g, w, smooth))
  if (clean > 0) for (let v = 0; v < g.m; v++) {
    let total = 0; for (const w of W) total += Math.max(0, w[v])
    if (!(total > 0)) continue
    let kept = 0; for (const w of W) { if (w[v] / total < clean) w[v] = 0; kept += Math.max(0, w[v]) }
    if (!(kept > 0)) { let best = 0; W.forEach((w, s) => { if (w[v] > W[best][v]) best = s }); W[best][v] = 1 }   // all under it: the largest kept
  }
  const fallback = new Int32Array(g.m)
  for (let v = 0; v < g.m; v++) { let best = 0; W.forEach((w, s) => { if (w[v] > W[best][v]) best = s }); fallback[v] = best }
  return topFour(g, W, fallback)
}
