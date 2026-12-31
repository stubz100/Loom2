// 2f (D295): the pure parts of a clay picture — a camera that goes round one thing, and which side of a figure a camera sees. No three.js, so
// the tests and the forms read them without a canvas.
import type { StageCamera } from '../../api/types'
import type { components } from '../../api/schema'
import { vfovFor } from './vfov'

export type Box = { min: number[]; max: number[] }
/** What stands behind the clay: a plain colour, and with `behind` the arrangement's own background over it. */
/** `shows` (4e): without the lines drawn over the clay by hand, with them, or they alone, black on white; those that hold at `frame`. For a picture that
 *  is held (D307): how far everything is from the camera, near white and far black, or how everybody stands, as coloured limbs on black. */
export interface ClayLook { ground: string; behind: boolean; shows?: 'clay' | 'both' | 'lines' | 'depth' | 'pose' | null; frame?: number }
export type Turned = components['schemas']['ClayWho']['turned']
/** Somebody or something in the picture, by the arrangement's own id. */
export interface Seen { id: string; turned: Turned; turn?: number; tilt?: number }

/** How one looks at a thing: `turn` in degrees from its front (90: its left side, 180: from behind), `tilt` in degrees above it, and `reach`,
 *  how far away: 1 has all of it in the picture. */
export interface Around { turn: number; tilt: number; reach: number }
export const FRONT: Around = { turn: 0, tilt: 5, reach: 1 }
export const REACH = { min: 0.2, max: 4, step: 1.25 }
const LENS = 70, SENSOR = 36, FILLS = 0.88
const rad = (d: number) => (d * Math.PI) / 180, deg = (r: number) => (r * 180) / Math.PI
const round = (n: number) => +n.toFixed(4)

const middle = (b: Box) => [0, 1, 2].map((i) => (b.min[i] + b.max[i]) / 2)
/** From how far all of it is in the picture, whichever way it is turned. */
function whole(b: Box, aspect: number): number {
  const [w, h, d] = [0, 1, 2].map((i) => b.max[i] - b.min[i]), r = Math.hypot(w, d) / 2, v = rad(vfovFor(LENS, SENSOR, aspect)) / 2, side = Math.atan(Math.tan(v) * aspect)
  return Math.max(0.05, Math.max(h / 2 / Math.tan(v), r / Math.tan(side)) / FILLS + r)
}
/** The camera that looks at the thing this way. */
export function cameraAround(b: Box, a: Around, aspect: number): StageCamera {
  const c = middle(b), d = whole(b, aspect) * a.reach, t = rad(a.turn), e = rad(Math.max(-89, Math.min(89, a.tilt)))
  return { id: 'around', name: 'around', pos: [c[0] + d * Math.cos(e) * Math.sin(t), c[1] + d * Math.sin(e), c[2] + d * Math.cos(e) * Math.cos(t)].map(round), target: c.map(round), roll: 0, focal_mm: LENS, sensor_mm: SENSOR }
}
/** … and back: how a camera that was dragged looks at it. */
export function aroundOf(b: Box, pos: number[], target: number[], aspect: number): Around {
  const [x, y, z] = [0, 1, 2].map((i) => pos[i] - target[i]), d = Math.hypot(x, y, z) || 1
  return { turn: Math.round(deg(Math.atan2(x, z)) * 10) / 10, tilt: Math.round(deg(Math.asin(y / d)) * 10) / 10, reach: +(d / whole(b, aspect)).toFixed(3) }
}

/** Which side of a figure the camera sees, from where its shoulders are (its own left and right): null when they say nothing, looked at from
 *  straight above. */
export function turnedTo(left: number[], right: number[], camera: number[]): Turned {
  const ax = right[0] - left[0], az = right[2] - left[2], fx = az, fz = -ax                                        // the way the chest faces: up × (left → right)
  const cx = camera[0] - (left[0] + right[0]) / 2, cz = camera[2] - (left[2] + right[2]) / 2, cy = camera[1] - (left[1] + right[1]) / 2
  const f = Math.hypot(fx, fz), c = Math.hypot(cx, cz)
  if (f < 1e-4 || c < 1e-4 || Math.abs(cy) > 2 * c) return null
  const a = deg(Math.acos(Math.max(-1, Math.min(1, (fx * cx + fz * cz) / (f * c)))))
  return a < 60 ? 'front' : a > 120 ? 'behind' : 'side'
}
/** From where the camera sees them, as `Around` says it: how far round from the way their chest faces, and how far above their middle. */
export function seenAt(left: number[], right: number[], middle: number, camera: number[]): { turn: number; tilt: number } | null {
  const ax = right[0] - left[0], az = right[2] - left[2], f = Math.hypot(ax, az), cx = camera[0] - (left[0] + right[0]) / 2, cz = camera[2] - (left[2] + right[2]) / 2
  if (f < 1e-4 || Math.hypot(cx, cz) < 1e-4) return null
  const whole = (r: number) => Math.round(deg(r)) + 0                                                              // never −0
  return { turn: whole(Math.atan2(-(cx * ax + cz * az) / f, (cx * az - cz * ax) / f)), tilt: whole(Math.atan2(camera[1] - middle, Math.hypot(cx, cz))) }
}
/** What a picture of them from there shows, as the basis names it; null: say it yourself. */
export function showsOf(a: Around): 'front' | 'side' | 'back' | null {
  const t = Math.abs(((a.turn % 360) + 540) % 360 - 180)
  return Math.abs(a.tilt) > 50 ? null : t < 40 ? 'front' : t > 140 ? 'back' : t > 60 && t < 120 ? 'side' : null
}
