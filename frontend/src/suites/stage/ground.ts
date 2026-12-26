// proto04_world PW4 (D276): a ground's shape — pure and seeded, so the ground drawn, the paths lying on it and the things standing on it all read
// one height: `groundHeight`, in metres over the ground's own middle, which is always 0 (what stands there stands level with the ground's
// place). By formula (hills, dunes, terraces) or by heights taken from a picture or from what stood there. No GPU, nothing stored but settings.
import * as THREE from 'three'
import type { StageObject } from '../../api/types'

export type GroundSpec = NonNullable<StageObject['ground']>
export type GroundPath = GroundSpec['paths'][number]
export type SkySpec = NonNullable<StageObject['sky']>

export const GROUND_START: GroundSpec = { shape: 'hills', strength: 1.5, size_m: 8, detail: 3, direction_deg: 0, steps: 5, seed: 1, level_m: 3, level_soft_m: 4, samples: 65, n: 0, heights: [], invert: false,
  smooth: 0, from_asset_id: null, from_name: '', paths: [] }
export const SKY_START: SkySpec = { kind: 'colours', top: '#4f7fb8', horizon_colour: '#cfdce6', below: '#8a8478', asset_id: null, span_deg: 120, horizon: 0.5, blend_deg: 6, brightness: 1, haze: false,
  haze_colour: '#cfdce6', haze_from: 20, haze_to: 120 }
export const HEIGHTS_MAX = 97                                                // stages.py GROUND_SAMPLES_MAX

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const ease = (t: number) => t * t * (3 - 2 * t)
const mix = (a: number, b: number, t: number) => a + (b - a) * t
function hash(x: number, z: number, seed: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(z | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
/** Value noise, 0–1, one cell a unit. */
function noise(x: number, z: number, seed: number): number {
  const i = Math.floor(x), k = Math.floor(z), u = ease(x - i), v = ease(z - k)
  return mix(mix(hash(i, k, seed), hash(i + 1, k, seed), u), mix(hash(i, k + 1, seed), hash(i + 1, k + 1, seed), u), v)
}
function layered(x: number, z: number, seed: number, detail: number): number {
  let sum = 0, all = 0, amp = 1, f = 1
  for (let o = 0; o < detail; o++) { sum += amp * noise(x * f + o * 17.3, z * f - o * 9.1, seed + o * 101); all += amp; amp *= 0.5; f *= 2 }
  return sum / all
}

/** The kept heights evened out `smooth` times (each point with its eight neighbours). */
const evened = new WeakMap<number[], Map<number, number[]>>()
function heightsOf(s: GroundSpec): number[] {
  if (!s.smooth) return s.heights
  let by = evened.get(s.heights)
  if (!by) evened.set(s.heights, by = new Map())
  const hit = by.get(s.smooth)
  if (hit) return hit
  const n = s.n
  let a = s.heights
  for (let k = 0; k < s.smooth; k++) a = a.map((_, i) => {
    const r = Math.floor(i / n), c = i % n
    let sum = 0, w = 0
    for (let y = Math.max(0, r - 1); y <= Math.min(n - 1, r + 1); y++) for (let x = Math.max(0, c - 1); x <= Math.min(n - 1, c + 1); x++) { sum += a[y * n + x]; w++ }
    return sum / w
  })
  by.set(s.smooth, a)
  return a
}

/** The shape, 0–1, at `x`, `z` metres from the ground's middle (z towards the front), a ground `w` × `d` metres. */
function shapeAt(s: GroundSpec, x: number, z: number, w: number, d: number): number {
  const size = s.size_m
  switch (s.shape) {
    case 'hills': return layered(x / size, z / size, s.seed, s.detail)
    case 'terraces': { const h = layered(x / size, z / size, s.seed, s.detail) * s.steps, k = Math.floor(h); return clamp01((k + ease(clamp01((h - k - 0.82) / 0.18))) / s.steps) }
    case 'dunes': {
      const a = (s.direction_deg * Math.PI) / 180, u = x * Math.cos(a) + z * Math.sin(a)
      const t = (u + (layered(x / (size * 1.7), z / (size * 1.7), s.seed, Math.max(1, s.detail - 1)) - 0.5) * size * 1.6) / size
      const f = t - Math.floor(t)
      return (0.5 - 0.5 * Math.cos(Math.PI * (f < 0.72 ? f / 0.72 : (1 - f) / 0.28))) * (0.55 + 0.45 * noise(x / (size * 2.3), z / (size * 2.3), s.seed + 7))   // a long windward side, a short lee
    }
    case 'heights': {
      const n = s.n, h = heightsOf(s)
      if (n < 2) return 0
      const c = clamp01(x / w + 0.5) * (n - 1), r = clamp01(z / d + 0.5) * (n - 1), i = Math.min(n - 2, Math.floor(c)), k = Math.min(n - 2, Math.floor(r)), u = c - i, v = r - k
      const y = mix(mix(h[k * n + i], h[k * n + i + 1], u), mix(h[(k + 1) * n + i], h[(k + 1) * n + i + 1], u), v)
      return s.invert ? 1 - y : y
    }
    default: return 0
  }
}

/** The ground's height in metres at `x`, `z` metres from its middle: 0 in the middle, level as far as `level_m`, its full shape `level_soft_m` on. */
export function groundHeight(s: GroundSpec, x: number, z: number, w: number, d: number): number {
  if (s.shape === 'flat' || !s.strength) return 0
  const r = Math.hypot(x, z), k = s.level_m + s.level_soft_m <= 0 ? 1 : ease(clamp01((r - s.level_m) / Math.max(1e-6, s.level_soft_m)))
  return k ? (shapeAt(s, x, z, w, d) - shapeAt(s, 0, 0, w, d)) * k * s.strength : 0
}

/** Where a floor point is on a ground (metres in its own frame), null off it. */
export function onGround(o: Pick<StageObject, 'transform'>, x: number, z: number): [number, number] | null {
  const t = o.transform, a = (t.rot[1] * Math.PI) / 180, dx = x - t.pos[0], dz = z - t.pos[2]
  const lx = dx * Math.cos(a) - dz * Math.sin(a), lz = dx * Math.sin(a) + dz * Math.cos(a)
  return Math.abs(lx) <= t.scale[0] / 2 + 1e-6 && Math.abs(lz) <= t.scale[2] / 2 + 1e-6 ? [lx, lz] : null
}
export const isGround = (o: StageObject): boolean => !!o.ground && o.visible

/** The height (metres in the scene) of the grounds at a floor point and its slope's normal; the floor, level, where there is none. */
export function standAt(grounds: readonly StageObject[], x: number, z: number): { y: number; normal: [number, number, number] } {
  let best: { y: number; normal: [number, number, number] } | null = null
  for (const g of grounds) {
    const l = onGround(g, x, z), s = g.ground
    if (!l || !s) continue
    const [w, k, d] = g.transform.scale, h = (a: number, b: number) => groundHeight(s, a, b, w, d) * k
    const y = g.transform.pos[1] + h(l[0], l[1])
    if (best && best.y >= y) continue
    const e = 0.1, gx = (h(l[0] + e, l[1]) - h(l[0] - e, l[1])) / (2 * e), gz = (h(l[0], l[1] + e) - h(l[0], l[1] - e)) / (2 * e)
    const n = new THREE.Vector3(-gx, 1, -gz).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), (g.transform.rot[1] * Math.PI) / 180)
    best = { y, normal: [n.x, n.y, n.z] }
  }
  return best ?? { y: 0, normal: [0, 1, 0] }
}

/** The ground's mesh in the unit frame its object's scale opens out (x, z within ±0.5; y metres), its UVs as a block's top. */
export function groundGeometry(s: GroundSpec, w: number, d: number): THREE.BufferGeometry {
  const n = s.shape === 'flat' ? 2 : s.samples
  const pos = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), index: number[] = []
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const i = r * n + c, x = c / (n - 1) - 0.5, z = r / (n - 1) - 0.5
    pos.set([x, groundHeight(s, x * w, z * d, w, d), z], i * 3)
    uv.set([x + 0.5, 0.5 - z], i * 2)
    if (r < n - 1 && c < n - 1) index.push(i, i + n, i + 1, i + 1, i + n, i + n + 1)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(index)
  g.computeVertexNormals()
  return g
}

/** A path's middle line, about every 0.25 m (metres in the ground's frame), and its length. */
export function pathLine(p: Pick<GroundPath, 'points' | 'smooth'>): { at: [number, number][]; length: number } {
  const pts = p.points.map((q) => new THREE.Vector3(q[0], 0, q[1])).filter((q, i, a) => !i || q.distanceTo(a[i - 1]) > 1e-3)
  if (pts.length < 2) return { at: [], length: 0 }
  const curve: THREE.Curve<THREE.Vector3> = p.smooth && pts.length > 2 ? new THREE.CatmullRomCurve3(pts, false, 'centripetal') : (() => {
    const c = new THREE.CurvePath<THREE.Vector3>(); for (let i = 1; i < pts.length; i++) c.add(new THREE.LineCurve3(pts[i - 1], pts[i])); return c })()
  const length = curve.getLength(), n = Math.min(1600, Math.max(2, Math.ceil(length / 0.25)))
  return { at: Array.from({ length: n + 1 }, (_, i) => { const q = curve.getPointAt(i / n); return [q.x, q.z] as [number, number] }), length }
}

const ACROSS = 6
/** A path as a strip lying on the ground's shape, in the ground's unit frame; its UVs run 0–1 across and along. Null while it is being drawn. */
export function pathGeometry(s: GroundSpec, p: GroundPath, w: number, k: number, d: number): { geometry: THREE.BufferGeometry; length: number } | null {
  const { at, length } = pathLine(p)
  if (!length) return null
  const pos: number[] = [], uv: number[] = [], index: number[] = [], m = ACROSS + 1
  at.forEach(([x, z], i) => {
    const a = at[Math.max(0, i - 1)], b = at[Math.min(at.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l
    for (let j = 0; j < m; j++) {
      const off = (0.5 - j / ACROSS) * p.width, px = x - nx * off, pz = z - nz * off
      pos.push(px / w, groundHeight(s, px, pz, w, d) + p.lift / (k || 1), pz / d)
      uv.push(j / ACROSS, i / (at.length - 1))
      if (i < at.length - 1 && j < ACROSS) { const q = i * m + j; index.push(q, q + 1, q + m, q + 1, q + m + 1, q + m) }
    }
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index)
  g.computeVertexNormals()
  return { geometry: g, length }
}

/** Heights 0–1 from any numbers (a gap — null — takes the nearest found in its row, else the lowest): the settings a ground keeps, and the
 *  metres between its lowest and highest. */
export function normalised(raw: readonly (number | null)[], n: number): { heights: number[]; low: number; range: number } {
  const known = raw.filter((v): v is number => v !== null && Number.isFinite(v))
  const low = known.length ? Math.min(...known) : 0, high = known.length ? Math.max(...known) : 0, range = high - low
  const heights = raw.map((v, i) => {
    if (v === null || !Number.isFinite(v)) {
      const r = Math.floor(i / n), c = i % n
      v = null
      for (let k = 1; k < n && v === null; k++) for (const x of [c - k, c + k]) if (x >= 0 && x < n && raw[r * n + x] !== null) { v = raw[r * n + x]; break }
    }
    return range > 1e-6 ? +clamp01(((v ?? low) - low) / range).toFixed(3) : 0
  })
  return { heights, low, range }
}
