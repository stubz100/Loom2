// proto05 (D288, D289): the framing — the part of a keyframe's picture the film shows, always in the project's format. The same sums as
// orchestrator/loom2/storyboard.py: `x`, `y` (its top left) and `width` are parts of the picture's own width and height.
import type { components } from '../api/schema'

export type Framing = components['schemas']['Framing']
export const FRAMING_MIN = 0.02, FRAMING_MAX = 8

/** Its height, a part of the picture's height. */
export const framingHeight = (width: number, w: number, h: number, aspect: number): number => width * w / aspect / h

/** The largest framing inside the picture, centred — or (`around`) the smallest that holds all of it. */
export function wholeFraming(w: number, h: number, aspect: number, fit: 'inside' | 'around' = 'inside', bars = '#000000'): Framing {
  const wide = w / h >= aspect
  const width = Math.min(FRAMING_MAX, Math.max(FRAMING_MIN, wide === (fit === 'inside') ? h * aspect / w : 1))
  return { width, x: (1 - width) / 2, y: (1 - framingHeight(width, w, h, aspect)) / 2, bars }
}

/** Where the picture lies in a box that shows its framing: the <img>'s style, in per cent of the box. */
export function framedStyle(f: Framing, w: number, h: number, aspect: number): { left: string; top: string; width: string; height: string } {
  const tall = framingHeight(f.width, w, h, aspect)
  const pc = (n: number) => `${+(n * 100).toFixed(4)}%`
  return { width: pc(1 / f.width), left: pc(-f.x / f.width), height: pc(1 / tall), top: pc(-f.y / tall) }
}

export type Grip = 'move' | 'nw' | 'ne' | 'sw' | 'se'
/** The framing after its inside or a corner was dragged by (dx, dy), parts of the picture's width and height. A corner keeps the opposite
 *  one where it is, and the format; the larger of the two movements counts. */
export function dragFraming(f: Framing, grip: Grip, dx: number, dy: number, w: number, h: number, aspect: number): Framing {
  if (grip === 'move') return { ...f, x: f.x + dx, y: f.y + dy }
  const right = grip === 'ne' || grip === 'se', down = grip === 'sw' || grip === 'se'
  const byX = right ? dx : -dx, byY = (down ? dy : -dy) * h * aspect / w
  const width = Math.min(FRAMING_MAX, Math.max(FRAMING_MIN, f.width + (Math.abs(byX) >= Math.abs(byY) ? byX : byY)))
  const grown = framingHeight(width, w, h, aspect) - framingHeight(f.width, w, h, aspect)
  return { ...f, width, x: right ? f.x : f.x - (width - f.width), y: down ? f.y : f.y - grown }
}

/** Whether the film sees past the picture's edge somewhere (there it shows the bars). A thousandth is a rounding. */
export function pastEdge(f: Framing, w: number, h: number, aspect: number): boolean {
  const e = 0.001
  return f.x < -e || f.y < -e || f.x + f.width > 1 + e || f.y + framingHeight(f.width, w, h, aspect) > 1 + e
}
