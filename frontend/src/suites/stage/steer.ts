// D300: a camera moved with the mouse while one looks through it — the moves of the free view, on the arrangement's own camera. Pure.
import type { StageCamera } from '../../api/types'
import { vfovFor } from './vfov'

/** `around`: about what it looks at; `slide`: sideways and up, with what it looks at; `look`: turned where it stands; `near`: closer or
 *  farther, by `dy` steps of the wheel. `dx`, `dy` in pixels of a picture `h` pixels high. */
export type Steer = 'around' | 'slide' | 'look' | 'near'
type V = [number, number, number]
const NEAREST = 0.1, POLE = (89 * Math.PI) / 180
const round = (v: number[]) => v.map((x) => +x.toFixed(4))

export function steered(c: StageCamera, how: Steer, dx: number, dy: number, h: number, aspect: number): Pick<StageCamera, 'pos' | 'target'> {
  const to = [0, 1, 2].map((i) => c.pos[i] - c.target[i]) as V, d = Math.max(NEAREST, Math.hypot(...to)), px = Math.max(1, h)
  if (how === 'near') { const r = Math.max(NEAREST, d * 1.1 ** dy) / d; return { pos: round(c.target.map((t, i) => t + to[i] * r)), target: [...c.target] } }
  const turn = Math.atan2(to[0], to[2]), up = Math.asin(Math.max(-1, Math.min(1, to[1] / d)))
  if (how === 'slide') {
    const m = (2 * d * Math.tan((vfovFor(c.focal_mm, c.sensor_mm, aspect) * Math.PI) / 360)) / px           // metres a pixel at what it looks at
    const right: V = [Math.cos(turn), 0, -Math.sin(turn)], over: V = [-Math.sin(up) * Math.sin(turn), Math.cos(up), -Math.sin(up) * Math.cos(turn)]
    const by = [0, 1, 2].map((i) => (-dx * right[i] + dy * over[i]) * m)
    return { pos: round(c.pos.map((x, i) => x + by[i])), target: round(c.target.map((x, i) => x + by[i])) }
  }
  const s = how === 'look' ? (vfovFor(c.focal_mm, c.sensor_mm, aspect) * Math.PI) / 180 / px : Math.PI / px
  const t = turn + (how === 'look' ? dx : -dx) * s, e = Math.max(-POLE, Math.min(POLE, up + (how === 'look' ? -dy : dy) * s))
  const off: V = [d * Math.cos(e) * Math.sin(t), d * Math.sin(e), d * Math.cos(e) * Math.cos(t)]
  return how === 'look' ? { pos: [...c.pos], target: round(c.pos.map((x, i) => x - off[i])) } : { pos: round(c.target.map((x, i) => x + off[i])), target: [...c.target] }
}
