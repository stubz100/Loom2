// The shell's arms and hands (proxy.ts bindProxy; D295 2f, D296). The skeleton is read from a flat picture, so its arms lie in the picture's
// plane; the shell's reach forward as the figure held them (Walter's hands 22 cm). `armFits` finds each arm in the shell and gives the matrices
// that carry the skeleton's bones onto it for the bind. The shell keeps its own hands, each on its forearm alone (`holdHands`). With the shell
// rig's `own_hands` off the hand rig draws them: `cutHands` then takes the shell's own off, flat, just past the wrist. Before, every point of
// the hand was pulled into the skeleton's wrist: whatever hung on it was drawn into fans and shreds.
import * as THREE from 'three'
import type { Segment } from './proxy'

export type Side = 'r' | 'l'
/** One arm: where its elbow and wrist are in the shell, the way of the forearm, and what carries the skeleton's upper arm and forearm there. */
export interface ArmFit { side: Side; elbow: THREE.Vector3; wrist: THREE.Vector3; way: THREE.Vector3; upper: THREE.Matrix4; fore: THREE.Matrix4 }

const ARM_THICK_M = 0.16, SLEEVE_THICK_M = 0.26                                // a forearm, and an upper arm in its sleeve: thicker is the body
const SLEEVE_WIDE_M = 0.22                                                     // across a sleeve; wider is a coat
const CUFF_WIDE_M = 0.07                                                       // around the forearm's line, a sleeve's end
const ELBOW_SHARE = 0.4                                                        // where the body hides the elbow: this part of the wrist's way forward

/** Where a line along `way` through `p` is inside the shell: pairs of distances along it, nearest first. */
export function inside(geoms: THREE.BufferGeometry[], p: THREE.Vector3, way: THREE.Vector3): [number, number][] {
  const right = Math.abs(way.y) < 0.9 ? new THREE.Vector3(0, 1, 0).cross(way).normalize() : new THREE.Vector3(1, 0, 0), up = way.clone().cross(right)
  const px = p.dot(right), py = p.dot(up), pz = p.dot(way), at: number[] = []
  for (const g of geoms) {
    const a = g.attributes.position.array as Float32Array
    for (let i = 0; i + 8 < a.length; i += 9) {
      const x0 = a[i] * right.x + a[i + 1] * right.y + a[i + 2] * right.z - px, x1 = a[i + 3] * right.x + a[i + 4] * right.y + a[i + 5] * right.z - px, x2 = a[i + 6] * right.x + a[i + 7] * right.y + a[i + 8] * right.z - px
      if ((x0 > 0 && x1 > 0 && x2 > 0) || (x0 < 0 && x1 < 0 && x2 < 0)) continue
      const y0 = a[i] * up.x + a[i + 1] * up.y + a[i + 2] * up.z - py, y1 = a[i + 3] * up.x + a[i + 4] * up.y + a[i + 5] * up.z - py, y2 = a[i + 6] * up.x + a[i + 7] * up.y + a[i + 8] * up.z - py
      const w0 = x1 * y2 - x2 * y1, w1 = x2 * y0 - x0 * y2, w2 = x0 * y1 - x1 * y0, W = w0 + w1 + w2
      if (Math.abs(W) < 1e-14 || w0 / W < 0 || w1 / W < 0 || w2 / W < 0) continue
      at.push((w0 * (a[i] * way.x + a[i + 1] * way.y + a[i + 2] * way.z) + w1 * (a[i + 3] * way.x + a[i + 4] * way.y + a[i + 5] * way.z) + w2 * (a[i + 6] * way.x + a[i + 7] * way.y + a[i + 8] * way.z)) / W - pz)
    }
  }
  at.sort((x, y) => x - y)
  const one = at.filter((x, i) => i === 0 || x - at[i - 1] > 5e-4)
  const out: [number, number][] = []
  if (one.length % 2 === 0) for (let i = 0; i < one.length; i += 2) out.push([one[i], one[i + 1]])
  return out
}

/** The middle of the arm at `p`, along `way`: the median of a few lines close together; null where only the body is. `near`: of several, the one
 *  closest to it (null: the one furthest forward, as hands are held). */
function middle(geoms: THREE.BufferGeometry[], p: THREE.Vector3, way: THREE.Vector3, thick: number, near: number | null): number | null {
  const got: number[] = []
  for (const [dx, dy] of [[0, 0], [0.008, 0.003], [-0.008, -0.003], [0.003, -0.008], [-0.003, 0.008]]) {
    const q = p.clone().add(new THREE.Vector3(dx, dy, 0)), all = inside(geoms, q, way).filter(([a, b]) => b - a <= thick && b - a > 0.004).map(([a, b]) => (a + b) / 2)
    if (all.length) got.push(near === null ? Math.max(...all) : all.reduce((x, y) => (Math.abs(y - near) < Math.abs(x - near) ? y : x)))
  }
  got.sort((a, b) => a - b)
  return got.length >= 2 ? got[Math.floor((got.length - 1) / 2)] : null
}

/** Carries the bone from `a` to `b` onto the one from `a2` to `b2`: turned the short way and made as long along itself. */
function carry(a: THREE.Vector3, b: THREE.Vector3, a2: THREE.Vector3, b2: THREE.Vector3): THREE.Matrix4 {
  const was = b.clone().sub(a), now = b2.clone().sub(a2), L = was.length(), s = now.length() / Math.max(1e-6, L), d = was.divideScalar(Math.max(1e-6, L)), k = s - 1
  const long = new THREE.Matrix4().set(1 + k * d.x * d.x, k * d.x * d.y, k * d.x * d.z, 0, k * d.y * d.x, 1 + k * d.y * d.y, k * d.y * d.z, 0, k * d.z * d.x, k * d.z * d.y, 1 + k * d.z * d.z, 0, 0, 0, 0, 1)
  const turn = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(d, now.normalize()))
  return new THREE.Matrix4().makeTranslation(a2.x, a2.y, a2.z).multiply(turn).multiply(long).multiply(new THREE.Matrix4().makeTranslation(-a.x, -a.y, -a.z))
}

/** The outline of the arm across `way` at `p`, in the plane's own two directions with `p` at 0, 0: the largest closed line no wider than an arm in
 *  its sleeve, beside `p` or around it. Empty where there is none (only the coat). */
function outline(geoms: THREE.BufferGeometry[], p: THREE.Vector3, way: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3): [number, number, number, number][] {
  const lines: [number, number, number, number][] = [], q = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], t = [0, 0, 0]
  for (const g of geoms) {
    const a = g.attributes.position
    for (let i = 0; i + 2 < a.count; i += 3) {
      for (let k = 0; k < 3; k++) t[k] = q[k].fromBufferAttribute(a, i + k).sub(p).dot(way)
      if ((t[0] > 0 && t[1] > 0 && t[2] > 0) || (t[0] <= 0 && t[1] <= 0 && t[2] <= 0) || q[0].lengthSq() > 0.09) continue
      const ends: number[] = []
      for (let k = 0; k < 3; k++) { const j = (k + 1) % 3; if (t[k] > 0 === t[j] > 0) continue; const s = t[k] / (t[k] - t[j]); ends.push(q[k].dot(right) * (1 - s) + q[j].dot(right) * s, q[k].dot(up) * (1 - s) + q[j].dot(up) * s) }
      if (ends.length === 4) lines.push(ends as [number, number, number, number])
    }
  }
  const parent = new Map<string, string>(), key = (x: number, y: number) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)}`
  const root = (k: string): string => { let r = k; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(k, r); return r }
  for (const l of lines) { const a = key(l[0], l[1]), b = key(l[2], l[3]); if (!parent.has(a)) parent.set(a, a); if (!parent.has(b)) parent.set(b, b); parent.set(root(a), root(b)) }
  const by = new Map<string, [number, number, number, number][]>()
  for (const l of lines) { const r = root(key(l[0], l[1])); const got = by.get(r); if (got) got.push(l); else by.set(r, [l]) }
  let best: [number, number, number, number][] = [], size = 0
  for (const l of by.values()) {
    const b = boxOf(l), w = b[2] - b[0], h = b[3] - b[1]
    if (w > SLEEVE_WIDE_M || h > SLEEVE_WIDE_M || b[0] > 0.03 || b[1] > 0.03 || b[2] < -0.03 || b[3] < -0.03 || w * h <= size) continue
    best = l; size = w * h
  }
  return best
}
const boxOf = (l: [number, number, number, number][]) => [Math.min(...l.map((x) => Math.min(x[0], x[2]))), Math.min(...l.map((x) => Math.min(x[1], x[3]))), Math.max(...l.map((x) => Math.max(x[0], x[2]))), Math.max(...l.map((x) => Math.max(x[1], x[3])))]

/** From the picture's wrist toward the middle of the sleeve, only as far as the hand's wrist has `inset` of sleeve all around it (or the middle):
 *  a wide sleeve hangs to one side of the arm in it, and the hand stood on its edge (Walter 4 cm, char01 5 cm; D295 2f). */
export function intoSleeve(geoms: THREE.BufferGeometry[], wrist: THREE.Vector3, way: THREE.Vector3, inset: number): THREE.Vector3 {
  const right = Math.abs(way.y) < 0.9 ? new THREE.Vector3(0, 1, 0).cross(way).normalize() : new THREE.Vector3(1, 0, 0).addScaledVector(way, -way.x).normalize(), up = way.clone().cross(right)
  const l = outline(geoms, wrist, way, right, up)
  if (l.length < 3) return wrist.clone()
  const b = boxOf(l), mx = (b[0] + b[2]) / 2, my = (b[1] + b[3]) / 2
  const room = (x: number, y: number) => {                                     // how far inside the outline; outside: less than 0
    let near = Infinity, odd = false
    for (const [x0, y0, x1, y1] of l) {
      const dx = x1 - x0, dy = y1 - y0, s = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / Math.max(1e-12, dx * dx + dy * dy)))
      near = Math.min(near, Math.hypot(x - x0 - dx * s, y - y0 - dy * s))
      if (y0 > y !== y1 > y && x < x0 + ((y - y0) / (y1 - y0)) * dx) odd = !odd
    }
    return odd ? near : -near
  }
  for (let s = 0; s <= 1; s += 0.05) if (s >= 1 - 1e-9 || room(mx * s, my * s) >= inset) return wrist.clone().addScaledVector(right, mx * s).addScaledVector(up, my * s)
  return wrist.clone().addScaledVector(right, mx).addScaledVector(up, my)
}

/** The arms in the shell. `joints`: the skeleton's shoulder, elbow and wrist in the bind stance (world); `seen`: the elbow and wrist where the
 *  shell's picture has them (same plane; absent or placed by hand: the skeleton's own). An arm whose wrist is not found keeps the skeleton's.
 *  `inset`: how much sleeve is around the hand's wrist (intoSleeve); not for a wrist placed by hand (`placed`). */
export function armFits(geoms: THREE.BufferGeometry[], joints: Record<Side, { shoulder: THREE.Vector3; elbow: THREE.Vector3; wrist: THREE.Vector3 }>, facing: THREE.Vector3,
                        seen: Partial<Record<Side, { elbow?: THREE.Vector3 | null; wrist?: THREE.Vector3 | null; placed?: boolean }>> = {}, inset = 0): ArmFit[] {
  return (['r', 'l'] as const).flatMap((side) => {
    const { shoulder, elbow, wrist } = joints[side]
    const flat = (p: THREE.Vector3 | null | undefined, own: THREE.Vector3) => (p ? p.clone().addScaledVector(facing, own.clone().sub(p).dot(facing)) : own.clone())
    const w = flat(seen[side]?.wrist, wrist), e = flat(seen[side]?.elbow, elbow)
    const wz = middle(geoms, w, facing, ARM_THICK_M, null)
    if (wz === null) return []
    const ahead = wz + w.clone().sub(e).dot(facing)                            // the wrist's way forward, from the elbow's plane
    const ez = middle(geoms, e, facing, SLEEVE_THICK_M, ahead * ELBOW_SHARE) ?? ahead * ELBOW_SHARE
    let wrist2 = w.addScaledVector(facing, wz)
    const elbow2 = e.addScaledVector(facing, ez)
    if (inset > 0 && !seen[side]?.placed && wrist2.distanceTo(elbow2) >= 0.05) wrist2 = intoSleeve(geoms, wrist2, wrist2.clone().sub(elbow2).normalize(), inset)
    const way = wrist2.clone().sub(elbow2)
    if (way.length() < 0.05) return []
    return [{ side, elbow: elbow2, wrist: wrist2, way: way.normalize(), upper: carry(shoulder, elbow, shoulder, elbow2), fore: carry(elbow, wrist, elbow2, wrist2) }]
  })
}

function toSegment(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z, t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / Math.max(1e-9, abx * abx + aby * aby + abz * abz)))
  return Math.hypot(p.x - a.x - abx * t, p.y - a.y - aby * t, p.z - a.z - abz * t)
}

export interface CutOptions {
  /** How far past the wrist, along the forearm. */ past: number
  /** The hands of the shell's own picture (proxy.handRegion); without: 50° around the forearm's way, and 7 cm around its line
   *  (a wide cuff right behind the wrist is outside the cone). */ inHand?: ((world: THREE.Vector3) => boolean) | null
  /** Further from the wrist than this is no hand. */ reach: number
  /** The end of the sleeve: from this far up the arm the shell goes over to the forearm alone, which carries the hand. */ cuff?: number
}
/** How much of each vertex is the forearm's alone (`share`, 0 to 1), and whose (`seg`: its segment). */
export interface Hold { share: Float32Array; seg: Uint8Array }
/** The shell without its own hands: every triangle past the cut is taken away, the ones across it are trimmed to it, and the open end is closed
 *  in the colour of its edge. `orig`: which vertex of the shell each one is (a new one: of the one it was trimmed towards). `uvs`: where on the
 *  picture the hands were. */
export function cutHands(geo: THREE.BufferGeometry, orig: Int32Array, arms: Pick<ArmFit, 'side' | 'wrist' | 'way'>[], segs: Segment[], c: CutOptions): { geo: THREE.BufferGeometry; orig: Int32Array; uvs: number[]; cut: number; hold: Hold | null } {
  const pos = geo.attributes.position, n = pos.count, uv = geo.attributes.uv, uvs: number[] = [], whose = new Int8Array(n)
  const v = new THREE.Vector3(), d = new THREE.Vector3(), cos = Math.cos(THREE.MathUtils.degToRad(50))
  const fore = arms.map((a) => segs.findIndex((s) => s.j === `${a.side}_elbow`))
  /** Which arm's hand a point is of; -1: none, it stays. */
  const of = (p: THREE.Vector3): number => {
    for (let k = 0; k < arms.length; k++) {
      d.copy(p).sub(arms[k].wrist)
      const t = d.dot(arms[k].way), far = d.length()
      if (t <= c.past || far > c.reach || (c.inHand ? !c.inHand(p) : t < cos * far && far * far - t * t > CUFF_WIDE_M ** 2)) continue
      const own = toSegment(p, segs[fore[k]].a, segs[fore[k]].b)
      if (!segs.some((s, q) => q !== fore[k] && toSegment(p, s.a, s.b) < own)) return k        // else: the coat beside a hanging hand
    }
    return -1
  }
  let cut = 0
  for (let i = 0; i < n; i++) {
    whose[i] = of(v.fromBufferAttribute(pos, i))
    if (whose[i] < 0) continue
    cut++
    if (uv) uvs.push(uv.getX(i), uv.getY(i))
  }
  if (!cut) return { geo, orig, uvs, cut, hold: null }
  const names = Object.keys(geo.attributes), src = names.map((k) => geo.attributes[k] as THREE.BufferAttribute), out: number[][] = names.map(() => []), from: number[] = []
  const put = (i: number) => { src.forEach((a, q) => { for (let e = 0; e < a.itemSize; e++) out[q].push(a.array[i * a.itemSize + e]) }); from.push(orig[i]) }
  const P0 = new THREE.Vector3(), P1 = new THREE.Vector3()
  /** From the kept `i` to where the hand begins on the way to `j`: the same point from both triangles of an edge. */
  const mix = (i: number, j: number) => {
    P0.fromBufferAttribute(pos, i); P1.fromBufferAttribute(pos, j)
    let lo = 0, hi = 1
    for (let q = 0; q < 20; q++) { const m = (lo + hi) / 2; if (of(v.copy(P0).lerp(P1, m)) < 0) lo = m; else hi = m }
    src.forEach((a, q) => { for (let e = 0; e < a.itemSize; e++) out[q].push(a.array[i * a.itemSize + e] + lo * (a.array[j * a.itemSize + e] - a.array[i * a.itemSize + e])) })
    from.push(orig[i])
  }
  const ends: { arm: number; at: number; to: number }[] = []                    // the edges of the opening: two new vertices each
  const flat = (q: number, k: number) => Math.abs(v.fromArray(out[names.indexOf('position')], q * 3).sub(arms[k].wrist).dot(arms[k].way) - c.past) < 1e-3
  for (let t = 0; t + 2 < n; t += 3) {
    const off = [t, t + 1, t + 2].filter((i) => whose[i] >= 0)
    if (!off.length) { put(t); put(t + 1); put(t + 2); continue }
    if (off.length === 3) continue
    const one = off.length === 2 ? [t, t + 1, t + 2].find((i) => whose[i] < 0)! - t : (off[0] - t + 1) % 3
    const A = t + one, B = t + ((one + 1) % 3), C = t + ((one + 2) % 3), arm = whose[off[0]]     // in the triangle's own order, from a kept one
    if (off.length === 2) { put(A); mix(A, B); mix(A, C) } else { put(A); put(B); mix(B, C); put(A); mix(B, C); mix(A, C) }
    const e = { arm, at: from.length - 2, to: from.length - 1 }
    if (flat(e.at, arm) && flat(e.to, arm)) ends.push(e)                        // only the flat cut across the arm is closed
  }
  const P = names.indexOf('position'), N = names.indexOf('normal'), caps: number[] = [], body = from.length
  arms.forEach((a, k) => {                                                     // each opening closed from its middle, the inner ones a hair further out
    const mine = ends.filter((e) => e.arm === k)
    for (const [depth, loop] of rings(mine, out[P]).entries()) {
      const mid = new THREE.Vector3()
      for (const e of loop) for (const q of [e.at, e.to]) mid.add(v.fromArray(out[P], q * 3))
      mid.divideScalar(loop.length * 2)
      const lift = a.way.clone().multiplyScalar(0.0005 * depth)
      let turn = 0                                                             // a sleeve is two layers, the inner one's ring runs the other way: each end faces out
      for (const e of loop) turn += P0.fromArray(out[P], e.at * 3).sub(mid).cross(P1.fromArray(out[P], e.to * 3).sub(mid)).dot(a.way)
      for (const e of loop) {
        for (const q of turn > 0 ? [e.at, e.to, -1] : [e.to, e.at, -1]) {
          const s = q < 0 ? e.at : q
          src.forEach((x, i) => {
            const at = i === P ? (q < 0 ? mid.clone() : v.fromArray(out[P], q * 3).clone()).add(lift) : i === N ? a.way : null
            if (at) out[i].push(at.x, at.y, at.z)
            else for (let j = 0; j < x.itemSize; j++) out[i].push(out[i][e.at * x.itemSize + j])      // one colour a triangle: the picture's patches do not meet here
          })
          from.push(from[s]); caps.push(k)
        }
      }
    }
  })
  const g = new THREE.BufferGeometry()
  names.forEach((k, q) => g.setAttribute(k, new THREE.BufferAttribute(new (src[q].array.constructor as Float32ArrayConstructor)(out[q]), src[q].itemSize, src[q].normalized)))
  geo.dispose()
  return { geo: g, orig: Int32Array.from(from), uvs, cut, hold: c.cuff ? cuffs(g.attributes.position as THREE.BufferAttribute, arms, fore, ends, { from: body, arm: caps }, c.past, c.cuff) : null }
}

/** The end of each sleeve: what hangs together with the cut within `long` of it — not the coat beside it. Without it the stump inside a wide
 *  sleeve was weighed to the coat it hangs before, and stayed behind in the air when the arm was raised (char01, D295 2f). */
function cuffs(pos: THREE.BufferAttribute, arms: Pick<ArmFit, 'wrist' | 'way'>[], fore: number[], edges: { arm: number; at: number; to: number }[], caps: { from: number; arm: number[] }, past: number, long: number): Hold {
  const n = pos.count, share = new Float32Array(n), seg = new Uint8Array(n), v = new THREE.Vector3(), d = new THREE.Vector3()
  arms.forEach((a, k) => {
    const up = new Map<string, string>(), key = new Map<number, string>(), at = new Map<number, number>(), root = (x: string): string => { let r = x; while (up.get(r) !== r) r = up.get(r)!; up.set(x, r); return r }
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, i); d.copy(v).sub(a.wrist)
      const t = d.dot(a.way)
      if (t < past - long || t > past + 0.003 || d.addScaledVector(a.way, -t).length() > ARM_THICK_M) continue
      const s = `${Math.round(v.x * 1e4)},${Math.round(v.y * 1e4)},${Math.round(v.z * 1e4)}`
      key.set(i, s); at.set(i, t); if (!up.has(s)) up.set(s, s)
    }
    for (const i of key.keys()) { const q = i % 3 === 2 ? i - 2 : i + 1; if (key.has(q)) up.set(root(key.get(i)!), root(key.get(q)!)) }
    const cut = new Set(edges.flatMap((e) => (e.arm === k && key.has(e.at) ? [root(key.get(e.at)!)] : [])))
    for (const [i, s] of key) if (cut.has(root(s))) { const x = Math.min(1, Math.max(0, (at.get(i)! - past + long) / (long * 0.6))); share[i] = x * x * (3 - 2 * x); seg[i] = fore[k] }
  })
  caps.arm.forEach((k, j) => { share[caps.from + j] = 1; seg[caps.from + j] = fore[k] })   // the closing faces: a hair off their rings, so not joined to them
  return { share, seg }
}

/** The shell's own hands kept (D296): each goes with its forearm, whatever else is near it, from `cuff` up the sleeve on. */
export function holdHands(pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, arms: Pick<ArmFit, 'side' | 'wrist' | 'way'>[], segs: Segment[], c: { reach: number; cuff: number }): Hold {
  const n = pos.count, share = new Float32Array(n), seg = new Uint8Array(n), v = new THREE.Vector3(), d = new THREE.Vector3()
  for (const a of arms) {
    const own = segs.findIndex((s) => s.j === `${a.side}_elbow`), up = new Map<string, string>(), key = new Map<number, string>(), at = new Map<number, number>(), seeds: string[] = []
    const root = (x: string): string => { let r = x; while (up.get(r) !== r) r = up.get(r)!; up.set(x, r); return r }
    for (let i = 0; i < n; i++) {
      d.copy(v.fromBufferAttribute(pos, i)).sub(a.wrist)
      const t = d.dot(a.way), far = d.length()
      if (t < -c.cuff || far > c.reach || (t < 0 && Math.sqrt(Math.max(0, far * far - t * t)) > ARM_THICK_M)) continue
      const mine = toSegment(v, segs[own].a, segs[own].b)
      if (segs.some((s, q) => q !== own && toSegment(v, s.a, s.b) < mine)) continue                                 // the coat beside a hanging hand
      const s = `${Math.round(v.x * 1e4)},${Math.round(v.y * 1e4)},${Math.round(v.z * 1e4)}`
      key.set(i, s); at.set(i, t); if (!up.has(s)) up.set(s, s)
      if (t > 0 && mine < CUFF_WIDE_M) seeds.push(s)
    }
    for (const i of key.keys()) { const q = i % 3 === 2 ? i - 2 : i + 1; if (key.has(q)) up.set(root(key.get(i)!), root(key.get(q)!)) }
    const hand = new Set(seeds.map(root))
    for (const [i, s] of key) if (hand.has(root(s))) { const x = Math.min(1, Math.max(0, (at.get(i)! + c.cuff) / c.cuff)); share[i] = x * x * (3 - 2 * x); seg[i] = own }
  }
  return { share, seg }
}

/** The weights with the sleeves' ends given to their forearms. */
export function holdCuffs(skin: { idx: Uint16Array; wts: Float32Array }, hold: Hold): void {
  for (let i = 0; i < hold.share.length; i++) {
    const s = hold.share[i]
    if (!(s > 0)) continue
    let to = -1, least = 0
    for (let k = 0; k < 4; k++) { const at = i * 4 + k; if (skin.wts[at] > 0 && skin.idx[at] === hold.seg[i]) to = k; if (skin.wts[at] < skin.wts[i * 4 + least]) least = k }
    if (to < 0) { to = least; skin.idx[i * 4 + to] = hold.seg[i]; skin.wts[i * 4 + to] = 0 }
    let sum = 0
    for (let k = 0; k < 4; k++) { skin.wts[i * 4 + k] = skin.wts[i * 4 + k] * (1 - s) + (k === to ? s : 0); sum += skin.wts[i * 4 + k] }
    for (let k = 0; k < 4; k++) skin.wts[i * 4 + k] /= sum
  }
}

/** The opening's edges as the rings they form, the widest first. */
function rings(edges: { at: number; to: number }[], pos: number[]): { at: number; to: number }[][] {
  const key = (i: number) => `${Math.round(pos[i * 3] * 1e4)},${Math.round(pos[i * 3 + 1] * 1e4)},${Math.round(pos[i * 3 + 2] * 1e4)}`
  const up = new Map<string, string>(), root = (k: string): string => { let r = k; while (up.get(r) !== r) r = up.get(r)!; up.set(k, r); return r }
  for (const e of edges) { const a = key(e.at), b = key(e.to); if (!up.has(a)) up.set(a, a); if (!up.has(b)) up.set(b, b); up.set(root(a), root(b)) }
  const by = new Map<string, { at: number; to: number }[]>()
  for (const e of edges) { const r = root(key(e.at)); const l = by.get(r); if (l) l.push(e); else by.set(r, [e]) }
  const wide = (l: { at: number; to: number }[]) => { let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (const e of l) { const p = pos.slice(e.at * 3, e.at * 3 + 3); lo = lo.map((x, i) => Math.min(x, p[i])); hi = hi.map((x, i) => Math.max(x, p[i])) } return Math.hypot(...hi.map((x, i) => x - lo[i])) }
  return [...by.values()].filter((l) => l.length > 2).sort((a, b) => wide(b) - wide(a))
}
