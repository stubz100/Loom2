// D227 (proto01_rig 01 FD1, FD2): the skeleton bench's pictures zoom. A picture pane is an SVG in the picture's pixels; its viewBox is the
// view. The plain wheel zooms about the pointer (nothing scrolls in these panes), a drag on the picture — not on a point — pans, Fit
// returns to the pane's own framing. While a point is dragged, the loupe shows the picture under it at 4× beside the pointer.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

/** A view of a picture: x, y, width, height in its pixels (an SVG viewBox). */
export type Box = [number, number, number, number]
export type XY = [number, number]

/** The view's narrowest: 1 / 16 of the pane's own framing. */
export const MAX_ZOOM = 16

/** `view` scaled by `factor` (under 1 zooms in) about the picture point `at`, which stays where it is on screen; held between the base
 *  framing (no further out) and MAX_ZOOM. */
export function zoomAbout(view: Box, at: XY, factor: number, base: Box): Box {
  const minW = base[2] / MAX_ZOOM
  const f = Math.max(minW / view[2], Math.min(base[2] / view[2], factor))
  if (Math.abs(f - 1) < 1e-9) return view
  return [at[0] - (at[0] - view[0]) * f, at[1] - (at[1] - view[1]) * f, view[2] * f, view[3] * f]
}

/** `view` moved by `d` picture pixels (the drag's way: the picture follows the pointer). */
export const panBy = (view: Box, d: XY): Box => [view[0] - d[0], view[1] - d[1], view[2], view[3]]

/** How far in `view` is against `base` (1 = the pane's framing). */
export const zoomOf = (view: Box, base: Box): number => base[2] / Math.max(1e-9, view[2])

/** The box around the seen points (confidence ≥ 0.3), padded by `pad` of their extent and at least `min` pixels a side, square; null
 *  without any. */
export function frameAround(pts: (number[] | null | undefined)[], pad: number, min: number): Box | null {
  const ok = pts.filter((q): q is number[] => !!q && (q[2] ?? 0) >= 0.3)
  if (!ok.length) return null
  const xs = ok.map((q) => q[0]), ys = ok.map((q) => q[1])
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const s = Math.max(min, Math.max(x1 - x0, y1 - y0) * (1 + 2 * pad))
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  return [cx - s / 2, cy - s / 2, s, s]
}

/** A box held to MAX_ZOOM of `base` (a framed hand of a far figure can be smaller than the view allows). */
export function heldTo(b: Box, base: Box): Box {
  const minW = base[2] / MAX_ZOOM
  if (b[2] >= minW) return b
  const k = minW / b[2], cx = b[0] + b[2] / 2, cy = b[1] + b[3] / 2
  return [cx - (b[2] * k) / 2, cy - (b[3] * k) / 2, b[2] * k, b[3] * k]
}

/** The picture point under a client point of an SVG. */
export function toPicture(svg: SVGSVGElement, x: number, y: number): XY {
  const m = svg.getScreenCTM()
  if (!m) return [x, y]
  const q = new DOMPoint(x, y).matrixTransform(m.inverse())
  return [q.x, q.y]
}

/** The zoom of a picture pane. `base` is its own framing; a new `resetKey` (another picture, version or side) shows it again. `ref` goes
 *  on the SVG; `down` / `move` / `up` on its pointer events (`move` says whether it panned, so a point's drag can take the event). */
export function usePictureZoom(base: Box, resetKey: string) {
  const [state, setState] = useState<{ key: string; view: Box | null }>({ key: resetKey, view: null })
  const view: Box = state.key === resetKey && state.view ? state.view : base
  const live = useRef({ view, base, key: resetKey })
  useLayoutEffect(() => { live.current = { view, base, key: resetKey } })   // the handlers read the latest (not during render)
  const [node, setNode] = useState<SVGSVGElement | null>(null)
  const el = useRef<SVGSVGElement | null>(null)
  const ref = useCallback((n: SVGSVGElement | null) => { el.current = n; setNode(n) }, [])
  const set = useCallback((v: Box | null) => setState({ key: live.current.key, view: v }), [])
  useEffect(() => {                                                        // a native listener: React's wheel is passive and cannot stop a scroll
    if (!node) return
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const { view: v, base: b } = live.current
      const step = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY            // lines → pixels
      set(zoomAbout(v, toPicture(node, e.clientX, e.clientY), Math.exp(step * 0.0015), b))
    }
    node.addEventListener('wheel', wheel, { passive: false })
    return () => node.removeEventListener('wheel', wheel)
  }, [node, set])
  const pan = useRef<{ c0: XY; v0: Box; k: number } | null>(null)
  const down = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.button !== 0 && e.button !== 1) || (e.target as Element).tagName === 'circle' || !el.current) return   // a point's press is the point's
    const m = el.current.getScreenCTM()
    if (!m) return
    pan.current = { c0: [e.clientX, e.clientY], v0: live.current.view, k: 1 / m.a }
    el.current.setPointerCapture?.(e.pointerId)
  }
  const move = (e: React.PointerEvent<SVGSVGElement>): boolean => {
    const p = pan.current
    if (!p) return false
    set(panBy(p.v0, [(e.clientX - p.c0[0]) * p.k, (e.clientY - p.c0[1]) * p.k]))
    return true
  }
  const up = (): boolean => { const was = !!pan.current; pan.current = null; return was }
  /** The picture point under a client point; the screen pixels a picture pixel (for the loupe) — both for the handlers, not for render. */
  const toPic = (x: number, y: number): XY => (el.current ? toPicture(el.current, x, y) : [x, y])
  const perUnit = (): number => el.current?.getScreenCTM()?.a ?? 0
  return { view, zoom: zoomOf(view, base), ref, fit: () => set(null), frame: (b: Box) => set(heldTo(b, base)), down, move, up, toPic, perUnit }
}

/** The Hands view's colour of a hand point (DWPose's edge hues, as RigBench draws them): the colour of the edge that ends in it; the wrist white. */
export function handPointColour(k: number, edges: readonly [number, number][]): string {
  const e = edges.findIndex(([, b]) => b === k)
  return e < 0 ? '#ffffff' : handEdgeColour(e, edges.length)
}
export const handEdgeColour = (e: number, n: number): string => `hsl(${Math.round((e / n) * 360)} 95% 55%)`
