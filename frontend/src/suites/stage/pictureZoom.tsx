// D227 (proto01_rig 01 FD1, FD2): the skeleton bench's zoom line under a picture pane, and the loupe — the picture under a dragged point at
// 4× beside the pointer. The view's arithmetic and the zoom hook are pictureView.ts's.
import { say } from '../../frame/say'
import type { ReactNode } from 'react'
import { Help } from '../../frame/Help'
import type { XY } from './pictureView'

/** The pane's zoom line: Fit, how far in, what the wheel does (behind a ?), and the pane's own controls. */
export function ZoomBar({ zoom, fit, children, testId }: { zoom: number; fit: () => void; children?: ReactNode; testId?: string }) {
  return (
    <div className="skel-zoom" data-testid={testId}>
      <button type="button" className={zoom <= 1.001 ? 'active' : ''} onClick={fit} title={say('The picture whole, as the pane frames it', 'The whole picture')}>Fit</button>
      <span className="mono zoom-of" data-testid="zoom-of">×{zoom.toFixed(1)}</span>
      <Help text="The wheel zooms about the pointer; drag the picture (not a point) to move it; Fit shows it whole. Rings keep their size on screen. While a point is dragged, the loupe beside the pointer shows the picture under it at 4×." />
      {children}
    </div>
  )
}

/** The loupe's deepest: screen pixels a picture pixel (beyond it a picture's pixels are only blocks). */
const MAX_PX = 10

/** FD2: the picture under a dragged point at `mag`× its size on screen (at most MAX_PX screen pixels a picture pixel; none past 1.5×), in a circle beside the pointer, its cross on the point. `anchor`
 *  is the pointer (client); `rect` the box of the element it is placed in (position: relative), measured as the drag moved; `perUnit` the screen pixels a picture pixel. */
export function Loupe({ src, w, h, at, anchor, rect, perUnit, mag = 4, size = 150 }: { src: string; w: number; h: number; at: XY; anchor: XY; rect: { left: number; top: number; width: number } | null; perUnit: number; mag?: number; size?: number }) {
  const k = Math.min(mag, MAX_PX / Math.max(1e-6, perUnit))                 // no further than MAX_PX screen pixels a picture pixel
  if (!rect || !(perUnit > 0) || k < 1.5) return null                       // zoomed in that far already: no loupe
  const r = rect
  const rel: XY = [anchor[0] - r.left, anchor[1] - r.top]
  let left = rel[0] + 28, top = rel[1] - size - 20
  if (left + size > r.width) left = rel[0] - 28 - size
  if (top < 0) top = rel[1] + 28
  const span = size / (perUnit * k)                                        // picture pixels across the loupe
  return (
    <div className="skel-loupe" data-testid="skel-loupe" style={{ left: Math.max(0, left), top: Math.max(0, top), width: size, height: size }}>
      <svg viewBox={`${at[0] - span / 2} ${at[1] - span / 2} ${span} ${span}`} width={size} height={size}>
        <image href={src} x={0} y={0} width={w} height={h} />
        <line x1={at[0] - span / 2} x2={at[0] + span / 2} y1={at[1]} y2={at[1]} className="cross" />
        <line x1={at[0]} x2={at[0]} y1={at[1] - span / 2} y2={at[1] + span / 2} className="cross" />
        <circle cx={at[0]} cy={at[1]} r={span / 22} className="ring" />
      </svg>
    </div>
  )
}
