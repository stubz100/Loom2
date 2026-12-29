// D294: what a mask in hand means — the pair of greys its brush starts with, the colour that lies over the picture, and the words for what
// the next stroke does. Nothing here touches a canvas: the store, the renderer and the bar on the picture (MaskBar) read it.
import { lumaOf } from './layerPixels'

export interface Pair { color: string; background: string }
/** The colour over the picture while a mask is in hand: its colour and strength, and which part it marks. */
export interface MaskTint { colour: string; strength: number; quick: 'selected' | 'unselected'; layer: 'hidden' | 'shown' }
export const MASK_TINT: MaskTint = { colour: '#ff2020', strength: 0.5, quick: 'selected', layer: 'hidden' }

export type MaskKind = 'quick' | 'layer'
const WHITE_FIRST: Pair = { color: '#ffffff', background: '#000000' }
const BLACK_FIRST: Pair = { color: '#000000', background: '#ffffff' }

/** A quick mask's brush starts with the grey that lays the colour down, so the first stroke is always seen: white (select) where the colour
 *  marks what is selected, black (unselect) where it marks what is not. */
export const quickPair = (tint: MaskTint): Pair => (tint.quick === 'selected' ? WHITE_FIRST : BLACK_FIRST)
/** A layer mask's brush starts with what the mask can still do: hide on one that shows everything outside its strokes, show on one that hides it. */
export const layerPair = (outside: number | undefined): Pair => ((outside ?? 0) >= 128 ? BLACK_FIRST : WHITE_FIRST)
/** The value a quick mask starts with where nothing is selected: the one the colour does not mark, so the picture starts clear. */
export const quickStart = (tint: MaskTint): 0 | 255 => (tint.quick === 'selected' ? 0 : 255)
/** Whether the colour marks the white part (selected / shown) of the mask. */
export const marksWhite = (kind: MaskKind, tint: MaskTint): boolean => (kind === 'quick' ? tint.quick === 'selected' : tint.layer === 'shown')

/** Pixi's 5 × 4 colour matrix turning an opaque grey into the colour over the picture: the same colour everywhere, its alpha the strength where
 *  the marked part is and nothing where it is not — nor where there is no grey at all (the half pixel at the picture's edge). It lies over the picture (normal blending), so it shows on white as on black. */
export function tintMatrix(kind: MaskKind, tint: MaskTint): number[] {
  const n = parseInt(/^#([0-9a-f]{6})$/i.exec(tint.colour)?.[1] ?? 'ff2020', 16), s = Math.max(0, Math.min(1, tint.strength))
  const flat = (v: number) => [0, 0, 0, 0, v / 255]
  return [...flat(n >> 16), ...flat((n >> 8) & 255), ...flat(n & 255), ...(marksWhite(kind, tint) ? [s, 0, 0, 0, 0] : [-s, 0, 0, s, 0])]
}

/** What the next stroke paints, 0–255: the eraser paints the background, every other tool the foreground. */
export const strokeValue = (tool: string, brush: Pair): number => lumaOf(tool === 'eraser' ? brush.background : brush.color)
/** The pair with which this tool paints white (select / show) or black. */
export const pairFor = (tool: string, white: boolean): Pair => (white === (tool !== 'eraser') ? WHITE_FIRST : BLACK_FIRST)
export const WORDS: Record<MaskKind, { black: string; white: string }> = { quick: { white: 'Select', black: 'Unselect' }, layer: { black: 'Hide', white: 'Show' } }
