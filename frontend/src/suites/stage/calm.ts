// S3c (D318, .docs/proto05/22): a joint's turn told in three calm values — how far its bone has gone from the middle of what the joint can reach, in
// two directions, and the bone's turn about itself — and back. Between two keys of a figure with calm curves the values go along their curves, so the
// joint does what its curves show. The keys keep their turns as they always did (degrees, YXZ); nothing that reads a pose knows of this. Pure.
import type { StageObject } from '../../api/types'
import { isJoint, type SkeletonJoint } from './jointNames'
import { quatOf } from './spline'

type V3 = [number, number, number]
type Q = [number, number, number, number]
export type Range = [number, number]
/** How a kind of joint is counted, for the right side; the left is its mirror. `rest`: where the bone points at rest, in the joint's own axes
 *  (the figure looks along +z, its right is −x); `middle`: the middle of what it reaches; `one`, `two`: which way the first and the second value count
 *  up; `limits`: how far it usually goes in a human, from rest. */
interface Kind { rest: V3; middle: V3; one: V3; two: V3; words: [string, string, string]; limits: [Range, Range, Range] }

// a shoulder's middle lies in the plane of the shoulder blade, a third of the way from the side to the front: an arm with two keys, hanging and over
// the head, goes up between the two
const DOWN: V3 = [0, -1, 0], UP: V3 = [0, 1, 0]
const at = (deg: number, to: V3): V3 => [Math.sin(deg * RAD) * to[0], -Math.cos(deg * RAD), Math.sin(deg * RAD) * to[2]]   // from hanging down, so far towards `to`
const RAD = Math.PI / 180
const KINDS = {
  shoulder: { rest: DOWN, middle: [-1, 0, 0.7], one: [0, 1, 0], two: [0, 0, 1], words: ['up and down', 'forward and back', 'twist'], limits: [[-10, 180], [-90, 105], [-130, 90]] },   // over the head with the palm inwards the twist reads −84 to −129
  hip: { rest: DOWN, middle: [-0.15, -0.7, 0.7], one: [0, 0, 1], two: [-1, 0, 0], words: ['forward and back', 'out and in', 'twist'], limits: [[-30, 120], [-30, 60], [-45, 45]] },
  elbow: { rest: DOWN, middle: at(70, [0, 0, 1]), one: [0, 1, 0], two: [-1, 0, 0], words: ['bend', 'sideways', 'twist'], limits: [[0, 150], [-10, 10], [-90, 90]] },
  knee: { rest: DOWN, middle: at(65, [0, 0, -1]), one: [0, 1, 0], two: [-1, 0, 0], words: ['bend', 'sideways', 'twist'], limits: [[0, 150], [-5, 5], [-30, 30]] },
  wrist: { rest: DOWN, middle: DOWN, one: [0, 0, 1], two: [-1, 0, 0], words: ['bend', 'sideways', 'twist'], limits: [[-80, 80], [-30, 30], [-20, 20]] },
  finger: { rest: DOWN, middle: at(45, [0, 0, -1]), one: [0, 1, 0], two: [-1, 0, 0], words: ['bend', 'spread', 'roll'], limits: [[-20, 110], [-25, 25], [-20, 20]] },
  ankle: { rest: DOWN, middle: DOWN, one: [0, 0, 1], two: [-1, 0, 0], words: ['up and down', 'tilt', 'turn'], limits: [[-50, 25], [-35, 20], [-30, 30]] },
  ball: { rest: DOWN, middle: DOWN, one: [0, 0, 1], two: [-1, 0, 0], words: ['up and down', 'tilt', 'turn'], limits: [[-40, 70], [-10, 10], [-10, 10]] },
  collar: { rest: [-1, 0, 0], middle: [-1, 0, 0], one: [0, 1, 0], two: [0, 0, 1], words: ['up and down', 'forward and back', 'twist'], limits: [[-10, 40], [-25, 30], [-30, 30]] },
  root: { rest: UP, middle: UP, one: [0, 0, 1], two: [1, 0, 0], words: ['forward and back', 'to the side', 'turn'], limits: [[-180, 180], [-180, 180], [-180, 180]] },
  back: { rest: UP, middle: UP, one: [0, 0, 1], two: [1, 0, 0], words: ['forward and back', 'to the side', 'turn'], limits: [[-15, 35], [-20, 20], [-25, 25]] },
  neck: { rest: UP, middle: UP, one: [0, 0, 1], two: [1, 0, 0], words: ['forward and back', 'to the side', 'turn'], limits: [[-35, 35], [-25, 25], [-45, 45]] },
} satisfies Record<string, Kind>

const kindOf = (j: SkeletonJoint): keyof typeof KINDS => {
  const n = j.replace(/^[rl]_/, '')
  return /^(thumb|index|middle|ring|pinky)/.test(n) ? 'finger' : n === 'root' ? 'root' : n === 'head' || n === 'neck' ? 'neck' : n in KINDS ? n as keyof typeof KINDS : 'back'
}

// ---- turns -----------------------------------------------------------------------------------------------------------------------------------------
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const scaled = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s]
const unit = (a: V3): V3 => scaled(a, 1 / Math.hypot(...a))
const off = (a: V3, n: V3): V3 => { const d = dot(a, n); return unit([a[0] - n[0] * d, a[1] - n[1] * d, a[2] - n[2] * d]) }   // what of `a` stands square to `n`
const mul = (a: Q, b: Q): Q => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]]
const inv = (a: Q): Q => [-a[0], -a[1], -a[2], a[3]]
const turned = (q: Q, v: V3): V3 => { const r = mul(mul(q, [v[0], v[1], v[2], 0]), inv(q)); return [r[0], r[1], r[2]] }
/** The turn about `w` by as much as it is long (radians). */
const by = (w: V3): Q => { const n = Math.hypot(...w); if (n < 1e-12) return [0, 0, 0, 1]; const s = Math.sin(n / 2) / n; return [w[0] * s, w[1] * s, w[2] * s, Math.cos(n / 2)] }
/** The plainest turn that takes one direction to another, as a vector (radians). */
const between = (a: V3, b: V3): V3 => { const c = cross(a, b), s = Math.hypot(...c); return s < 1e-12 ? [0, 0, 0] : scaled(c, Math.atan2(s, dot(a, b)) / s) }

/** Degrees, YXZ, exact up to the place where two of them say the same (spline.ts gives up a little before it). */
const euler = ([x, y, z, w]: Q): V3 => {
  const m13 = 2 * (x * z + w * y), m33 = 1 - 2 * (x * x + y * y), m23 = 2 * (y * z - w * x), m21 = 2 * (x * y + w * z), m22 = 1 - 2 * (x * x + z * z), flat = Math.hypot(m13, m33)
  return flat > 1e-9 ? [Math.atan2(-m23, flat) / RAD, Math.atan2(m13, m33) / RAD, Math.atan2(m21, m22) / RAD] : [Math.atan2(-m23, flat) / RAD, Math.atan2(-2 * (x * z - w * y), 1 - 2 * (y * y + z * z)) / RAD, 0]
}

interface Count { rest: V3; middle: V3; x: V3; y: V3; lay: Q; zero: [number, number]; side: 1 | -1; kind: Kind }
const COUNTS = new Map<SkeletonJoint, Count>()
function countOf(j: SkeletonJoint): Count {
  const had = COUNTS.get(j)
  if (had) return had
  const kind: Kind = KINDS[kindOf(j)], left = j.startsWith('l_'), m = (v: V3): V3 => (left ? [-v[0], v[1], v[2]] : v)
  const rest = m(kind.rest), middle = unit(m(kind.middle)), one = off(m(kind.one), middle), two = m(kind.two), b = off(off(two, middle), one)
  const x = cross(middle, one), y = cross(middle, b), at0 = between(middle, rest)
  const c: Count = { rest, middle, x, y, lay: by(between(rest, middle)), zero: [dot(at0, x), dot(at0, y)], side: j.startsWith('r_') ? -1 : 1, kind }
  COUNTS.set(j, c)
  return c
}

/** A joint's turn (degrees, YXZ) told calmly: [first, second, about itself], each in degrees from rest. */
export function calmOf(j: SkeletonJoint, turn: number[]): V3 {
  const c = countOf(j), q = quatOf(turn, 'YXZ') as Q, w = between(c.middle, turned(q, c.rest)), t = mul(inv(c.lay), mul(inv(by(w)), q))
  let twist = 2 * Math.atan2(dot([t[0], t[1], t[2]], c.rest), t[3]) / RAD
  if (twist > 180) twist -= 360; else if (twist <= -180) twist += 360
  return [(dot(w, c.x) - c.zero[0]) / RAD, (dot(w, c.y) - c.zero[1]) / RAD, twist * c.side]
}
/** And back. Of the two ways to say a turn in three angles the one nearer to `like` (else the one that says least beside the first). */
export function turnOf(j: SkeletonJoint, v: number[], like?: number[]): V3 {
  const c = countOf(j), a = v[0] * RAD + c.zero[0], b = v[1] * RAD + c.zero[1]
  const w: V3 = [c.x[0] * a + c.y[0] * b, c.x[1] * a + c.y[1] * b, c.x[2] * a + c.y[2] * b]
  const e = euler(mul(by(w), mul(c.lay, by(scaled(c.rest, v[2] * RAD * c.side)))))
  const over = (x: number) => (x > 0 ? x - 180 : x + 180), f: V3 = [over(-e[0]), over(e[1]), over(e[2])]
  if (!like) return Math.abs(f[1]) + Math.abs(f[2]) < Math.abs(e[1]) + Math.abs(e[2]) ? f : e
  const near = (x: V3): V3 => x.map((n, i) => n + Math.round(((like[i] ?? 0) - n) / 360) * 360) as V3, far = (x: V3) => x.reduce((n, y, i) => n + Math.abs(y - (like[i] ?? 0)), 0)
  const p = near(e), q = near(f)
  return far(q) < far(p) - 1e-9 ? q : p
}
/** What the three curves of a joint are called. */
export const calmWords = (j: SkeletonJoint): [string, string, string] => KINDS[kindOf(j)].words

// ---- a figure's curves (StageObject.curves) ------------------------------------------------------------------------------------------------------------
export type JointCurves = NonNullable<StageObject['curves']>
export const CALM: JointCurves = { calm: true, stop: true, limits: {} }
type Of = Pick<StageObject, 'curves'> | null | undefined
export const isCalm = (o: Of): boolean => !!o?.curves?.calm
/** How far a human's joint usually goes, from rest. */
export const usualLimits = (j: SkeletonJoint): Range[] => KINDS[kindOf(j)].limits.map((r) => [r[0], r[1]])
/** How far a figure's joint goes: as the author set it, else as usual. */
export const limitsOf = (o: Of, j: string): Range[] | null => (o?.curves?.limits?.[j] as Range[] | undefined) ?? (isJoint(j) ? usualLimits(j) : null)
/** Where a handle that is pulled from `from` to `to` stops. One that lay beyond the line before may stay there, but goes no further. */
export const stopAt = (range: Range, from: number, to: number): number => Math.min(Math.max(range[1], from), Math.max(Math.min(range[0], from), to))
