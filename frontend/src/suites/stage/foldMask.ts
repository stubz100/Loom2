// FD3 (D228; proto01_rig 01): the fold the skeleton bench draws over the A-pose's hands — the part of the shell bindProxy folds into the
// wrists for the hand rig's hands (proxy.ts handRegion: each hand's points' outline, grown 3 cm around the wrist and 7 cm toward the
// fingers), as a mask on the picture's pixels. The same predicate the shell is folded by, so what is tinted is what is folded.
import type * as THREE from 'three'
import { handRegion } from './proxy'

/** The picture's pixels in the figure's own frame (proxy.ts shellPictureFrame) and the metres a pixel. */
export interface PictureFrameLite { k: number; toFigure: (px: number, py: number) => THREE.Vector3 }
export interface FoldCells { x: number; y: number; w: number; h: number; step: number; cells: Uint8Array }

/** One hand's fold over the picture: the box around its seen points (and the fold's reach past them), `step` pixels a cell; each cell 1
 *  when its centre is folded. Null without a frame or the hand's points (handRegion wants five seen). */
export function foldCells(frame: PictureFrameLite | null, hand: number[][] | null | undefined, step = 1, far = 0.07): FoldCells | null {
  if (!frame || !hand) return null
  const region = handRegion([hand], frame.toFigure)
  if (!region) return null
  const seen = hand.filter((q) => (q[2] ?? 0) >= 0.3)
  const pad = far / frame.k + 2 * step
  const x0 = Math.floor(Math.min(...seen.map((q) => q[0])) - pad), x1 = Math.ceil(Math.max(...seen.map((q) => q[0])) + pad)
  const y0 = Math.floor(Math.min(...seen.map((q) => q[1])) - pad), y1 = Math.ceil(Math.max(...seen.map((q) => q[1])) + pad)
  const w = Math.max(1, Math.ceil((x1 - x0) / step)), h = Math.max(1, Math.ceil((y1 - y0) / step))
  const cells = new Uint8Array(w * h)
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (region(frame.toFigure(x0 + (i + 0.5) * step, y0 + (j + 0.5) * step))) cells[j * w + i] = 1
  return { x: x0, y: y0, w, h, step, cells }
}

/** The cells as a picture to lay over the reference: the folded part tinted, its edge drawn. */
export function foldImage(f: FoldCells): string | null {
  const c = document.createElement('canvas'); c.width = f.w; c.height = f.h
  const g = c.getContext('2d')
  if (!g) return null
  const img = g.createImageData(f.w, f.h)
  const on = (i: number, j: number) => i >= 0 && j >= 0 && i < f.w && j < f.h && f.cells[j * f.w + i] === 1
  for (let j = 0; j < f.h; j++) for (let i = 0; i < f.w; i++) {
    if (!on(i, j)) continue
    const edge = !on(i - 1, j) || !on(i + 1, j) || !on(i, j - 1) || !on(i, j + 1)
    const o = (j * f.w + i) * 4
    img.data[o] = 255; img.data[o + 1] = edge ? 170 : 140; img.data[o + 2] = 40; img.data[o + 3] = edge ? 235 : 70
  }
  g.putImageData(img, 0, 0)
  return c.toDataURL('image/png')
}
