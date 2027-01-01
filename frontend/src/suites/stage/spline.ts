// CV1 (D242, proto04_keys 06 §2): a key reached "smooth" — the motion passes through it without stopping. Positions follow a Catmull-Rom
// spline through the neighbouring keys, timed by the keys' frames (a cubic Hermite whose tangents are the neighbours' differences over
// their time); turns follow a squad of quaternions through the neighbours, and the Euler angles that come back are the ones nearest the
// plain blend, so a value read at a frame (the Pose section, a correction's diff) does not flip to an equal turn written another way.
// A neighbour of null is a stop: the tangent there is flat (the motion leaves or arrives at rest), as an `ease` key does today.
// Pure: no three.js (anim.ts stays importable everywhere), the few quaternion steps written out.

export interface Near<T> { v: T; f: number }

/** One number on a smooth gap: `a` at frame `fa` to `b` at `fb`, `s` the share of the gap (0..1); `p0` the key before `a` (null: a stop
 *  at `a`), `p3` the key after `b` (null: a stop at `b`). */
export function hermite(a: number, b: number, fa: number, fb: number, p0: Near<number> | null, p3: Near<number> | null, s: number, wa = 1, wb = 1): number {
  const span = Math.max(1e-6, fb - fa)
  const ma = p0 ? ((b - p0.v) / Math.max(1e-6, fb - p0.f)) * span * wa : 0                 // CV3: `wa` / `wb` the keys' tangent weights (1: Catmull-Rom)
  const mb = p3 ? ((p3.v - a) / Math.max(1e-6, p3.f - fa)) * span * wb : 0
  const s2 = s * s, s3 = s2 * s
  return (2 * s3 - 3 * s2 + 1) * a + (s3 - 2 * s2 + s) * ma + (-2 * s3 + 3 * s2) * b + (s3 - s2) * mb
}

/** `hermite` on each component of a vector. */
export function hermiteV(a: number[], b: number[], fa: number, fb: number, p0: Near<number[]> | null, p3: Near<number[]> | null, s: number, wa = 1, wb = 1): number[] {
  return a.map((x, i) => hermite(x, b[i] ?? x, fa, fb, p0 ? { v: p0.v[i] ?? x, f: p0.f } : null, p3 ? { v: p3.v[i] ?? x, f: p3.f } : null, s, wa, wb))
}

// ---- quaternions as [x, y, z, w] ----------------------------------------------------------------------------------------------------
type Q = [number, number, number, number]
const RAD = Math.PI / 180

/** Euler degrees in the given order (three.js's convention: 'XYZ' for an object's turn, 'YXZ' for a joint's) to a quaternion. */
export function quatOf(e: number[], order: 'XYZ' | 'YXZ'): Q {
  const [x, y, z] = [(e[0] ?? 0) * RAD / 2, (e[1] ?? 0) * RAD / 2, (e[2] ?? 0) * RAD / 2]
  const c1 = Math.cos(x), c2 = Math.cos(y), c3 = Math.cos(z), s1 = Math.sin(x), s2 = Math.sin(y), s3 = Math.sin(z)
  if (order === 'XYZ') return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3]
  return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 - s1 * s2 * c3, c1 * c2 * c3 + s1 * s2 * s3]
}

/** A quaternion back to Euler degrees in the given order (three.js's Euler.setFromRotationMatrix, written for the two orders used). */
export function eulerOf(q: Q, order: 'XYZ' | 'YXZ'): number[] {
  const [x, y, z, w] = q
  const x2 = x + x, y2 = y + y, z2 = z + z
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2
  const m11 = 1 - (yy + zz), m12 = xy - wz, m13 = xz + wy, m21 = xy + wz, m22 = 1 - (xx + zz), m23 = yz - wx, m31 = xz - wy, m32 = yz + wx, m33 = 1 - (xx + yy)
  const clamp = (v: number) => Math.min(1, Math.max(-1, v))
  let ex: number, ey: number, ez: number
  if (order === 'XYZ') {
    ey = Math.asin(clamp(m13))
    if (Math.abs(m13) < 0.9999999) { ex = Math.atan2(-m23, m33); ez = Math.atan2(-m12, m11) } else { ex = Math.atan2(m32, m22); ez = 0 }
  } else {
    ex = Math.asin(-clamp(m23))
    if (Math.abs(m23) < 0.9999999) { ey = Math.atan2(m13, m33); ez = Math.atan2(m21, m22) } else { ey = Math.atan2(-m31, m11); ez = 0 }
  }
  return [ex / RAD, ey / RAD, ez / RAD]
}

const dot = (a: Q, b: Q) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
const neg = (a: Q): Q => [-a[0], -a[1], -a[2], -a[3]]
const mul = (a: Q, b: Q): Q => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]]
const inv = (a: Q): Q => [-a[0], -a[1], -a[2], a[3]]                               // unit quaternions
function log(a: Q): [number, number, number] {
  const n = Math.hypot(a[0], a[1], a[2])
  if (n < 1e-9) return [0, 0, 0]
  const t = Math.atan2(n, a[3]) / n
  return [a[0] * t, a[1] * t, a[2] * t]
}
function exp(v: [number, number, number]): Q {
  const n = Math.hypot(v[0], v[1], v[2])
  if (n < 1e-9) return [0, 0, 0, 1]
  const s = Math.sin(n) / n
  return [v[0] * s, v[1] * s, v[2] * s, Math.cos(n)]
}
/** The shortest-way blend of two unit quaternions. */
export function slerp(a: Q, b: Q, t: number): Q {
  let c = dot(a, b)
  const bb = c < 0 ? neg(b) : b
  c = Math.abs(c)
  if (c > 0.9995) { const r: Q = [a[0] + (bb[0] - a[0]) * t, a[1] + (bb[1] - a[1]) * t, a[2] + (bb[2] - a[2]) * t, a[3] + (bb[3] - a[3]) * t]; const n = Math.hypot(...r); return [r[0] / n, r[1] / n, r[2] / n, r[3] / n] }
  const th = Math.acos(c), sa = Math.sin((1 - t) * th) / Math.sin(th), sb = Math.sin(t * th) / Math.sin(th)
  return [a[0] * sa + bb[0] * sb, a[1] * sa + bb[1] * sb, a[2] * sa + bb[2] * sb, a[3] * sa + bb[3] * sb]
}
/** squad's inner control point of `q` between `before` and `after` (all on one hemisphere). */
function inner(before: Q, q: Q, after: Q): Q {
  const qi = inv(q), la = log(mul(qi, after)), lb = log(mul(qi, before))
  return mul(q, exp([-(la[0] + lb[0]) / 4, -(la[1] + lb[1]) / 4, -(la[2] + lb[2]) / 4]))
}
const near = (ref: Q, q: Q): Q => (dot(ref, q) < 0 ? neg(q) : q)
const half = (v: [number, number, number], t: number): [number, number, number] => [v[0] * t, v[1] * t, v[2] * t]
/** From one control point to the other, by way of `m`, the middle of the turn they shape. Where they are more than half a turn apart (an arm
 *  raised over the head and let down again: 260°) the shortest way is the wrong one, and the turn jumped to the other side. */
const across = (sa: Q, m: Q, sb: Q, s: number): Q => {
  if (dot(sa, sb) >= 0) return slerp(sa, sb, s)
  const mi = inv(m), la = log(mul(mi, sa)), lb = log(mul(mi, sb))
  return mul(m, exp([la[0] * (1 - s) + lb[0] * s, la[1] * (1 - s) + lb[1] * s, la[2] * (1 - s) + lb[2] * s]))
}
/** A blend that stays on the side it is on, for two turns that belong together. */
const along = (a: Q, b: Q, t: number): Q => (dot(a, b) >= 0 ? slerp(a, b, t) : mul(a, exp(half(log(mul(inv(a), b)), t))))

/** A turn on a smooth gap, in Euler degrees: `a` to `b` through the neighbours `p0` (before `a`) and `p3` (after `b`), null a stop. With
 *  no neighbour on either side the gap eases as an `ease` key does (a slerp on smoothstep). The angles returned are unwrapped to lie
 *  within half a turn of the plain per-angle blend. */
export function squadDeg(a: number[], b: number[], p0: number[] | null, p3: number[] | null, s: number, order: 'XYZ' | 'YXZ', wa = 1, wb = 1): number[] {
  const qa = quatOf(a, order), qb = near(qa, quatOf(b, order))
  let q: Q
  if (!p0 && !p3) q = slerp(qa, qb, s * s * (3 - 2 * s))
  else {
    const q0 = p0 ? near(qa, quatOf(p0, order)) : qa, q3 = p3 ? near(qb, quatOf(p3, order)) : qb
    const sa = slerp(qa, inner(q0, qa, qb), wa), sb = slerp(qb, inner(qa, qb, q3), wb)   // CV3: a weight pulls the control toward its key (0: flat)
    q = along(slerp(qa, qb, s), across(sa, slerp(qa, qb, 0.5), sb, s), 2 * s * (1 - s))
  }
  const plain = [0, 1, 2].map((i) => {
    const ai = a[i] ?? 0, bi = b[i] ?? 0
    let d = (bi - ai) % 360; if (d > 180) d -= 360; if (d < -180) d += 360
    return ai + d * s
  })
  // an Euler turn has two solutions (the middle angle mirrored through 90°); both unwrapped to the plain blend, the nearer one kept
  const e = eulerOf(q, order)
  const other = order === 'XYZ' ? [e[0] + 180, 180 - e[1], e[2] + 180] : [180 - e[0], e[1] + 180, e[2] + 180]
  const unwrap = (v: number[]) => v.map((x, i) => x + Math.round((plain[i] - x) / 360) * 360)
  const off = (v: number[]) => v.reduce((n, x, i) => n + Math.abs(x - plain[i]), 0)
  const u = unwrap(e), w = unwrap(other)
  return off(w) < off(u) - 1e-9 ? w : u
}
