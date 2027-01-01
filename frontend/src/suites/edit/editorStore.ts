// Edit suite state (10): the open document (stack + pixels), view, tools and options, selection, history,
// and persistence against /documents. Pixels live in LayerPixels (canvas + texture); the store holds references.
import { editPresence } from '../../frame/editPresence'
import { create } from 'zustand'
import { DEV_HOOKS } from '../../devHooks'
import { persist } from 'zustand/middleware'
import { ApiError, fetchRead, http, unwrap } from '../../api/client'
import type { DocSummary as ApiDocSummary, Document as ApiDocument, DocumentChangedData, DocumentRecipe, RefineEdgeParams } from '../../api/types'
import { messages, useSession } from '../../store/session'
import { LayerPixels, lumaOf, selectionAlphaCanvas, type TileSnapshot } from './layerPixels'
import { border, changedTiles, combine, contract, expand, feather, selectionValues, smooth, writeSelection, type SelectionMode } from './selectionOps'
import { maskAlphaCanvas } from './maskDerived'
import { layerPair, MASK_TINT, quickPair, quickStart, type MaskTint, type Pair } from './maskMode'
import { compositeOver, Homography, homographyOf, isIdentity, premultiply, rectCorners, splitSelected, toStraight8, warpGray, warpRaster, type Raster, type Xform } from './transform'
import { typeLabel } from './labels'
import { flattenBlocker, flattenCounts, flattenedStack } from './flatten'
import { navigate } from '../../frame/router'

export type NodeKind = 'raster' | 'group' | 'adjustment' | 'filter'
export interface MaskRef { enabled: boolean; linked: boolean; x: number; y: number; density?: number; feather?: number; default?: number }   // D52: density 0–1, feather σ px; D54: the value outside the extent
/** D54: how a new mask starts (PhotoCraft Reveal All / Hide All / Reveal Selection / Hide Selection). */
export type MaskInit = 'reveal' | 'hide' | 'revealSelection' | 'hideSelection'
export interface Node {
  kind: NodeKind; id: string; name: string; opacity: number; blend: string; visible: boolean; locked: boolean; clip: boolean; mask: MaskRef | null
  x?: number; y?: number; w?: number; h?: number; fill?: number; recipe?: Record<string, unknown> | null; lineage_asset_id?: string | null
  lock_alpha?: boolean            // D50: painting keeps the layer's transparency
  passthrough?: boolean; children?: Node[]
  type?: string; params?: Record<string, unknown>
  text?: TextBlock | null         // D154: a text layer — the pixels are the block's rasterisation
}
export interface DocumentStack {
  schema_version: number; id: string; name: string; w: number; h: number; background: string; source_asset_id: string | null
  created_at: string; saved_at: string | null; revision: number; layers: Node[]; has_selection: boolean; meta: Record<string, unknown>
}
export type DocSummary = ApiDocSummary
/** The editor works on a flat node model (every field optional, one `kind` tag) rather than the server's discriminated layer union;
 *  this is the one place a server document becomes that model (D38: the API side of the boundary is typed). */
const asStack = (d: ApiDocument): DocumentStack => d as unknown as DocumentStack
const asBody = (s: DocumentStack): { [key: string]: unknown } => s as unknown as { [key: string]: unknown }
import type { Tool } from './tools'
import { rasterizeText, TEXT_DEFAULTS, textLayerName, type TextBlock } from './textRaster'
import { ensureFont, fontString } from './textFonts'
export type { TextBlock, TextOutline } from './textRaster'
export type { Tool } from './tools'
export const BLEND_MODES = ['normal', 'dissolve', 'darken', 'multiply', 'color-burn', 'linear-burn', 'lighten', 'screen', 'color-dodge', 'linear-dodge', 'overlay', 'soft-light', 'hard-light',
  'vivid-light', 'linear-light', 'pin-light', 'hard-mix', 'difference', 'exclusion', 'subtract', 'divide', 'hue', 'saturation', 'color', 'luminosity']
/** Default parameters per adjustment / filter type; names and scales match orchestrator/loom2/compose.py. */
export const ADJUSTMENT_DEFAULTS: Record<string, Record<string, unknown>> = {
  levels: { in_black: 0, in_white: 255, gamma: 1, out_black: 0, out_white: 255 },
  curves: { interp: 'spline', rgb: [[0, 0], [255, 255]] },             // D57: new curves are splines; older documents keep 'linear'
  hue_saturation: { hue: 0, saturation: 0, lightness: 0 },
  color_balance: { shadows: [0, 0, 0], midtones: [0, 0, 0], highlights: [0, 0, 0] },
  brightness_contrast: { brightness: 0, contrast: 0 },
  exposure: { exposure: 0, offset: 0, gamma: 1 },
  black_white: { r: 40, g: 60, b: 20 },
  invert: {},
}
export const FILTER_DEFAULTS: Record<string, Record<string, unknown>> = {
  gaussian_blur: { radius: 2 }, sharpen: { amount: 100, radius: 1, threshold: 0 }, noise: { amount: 10, seed: 0, monochrome: true }, high_pass: { radius: 3 },
  color_to_alpha: { colour: '#ffffff', transparency_threshold: 0, opacity_threshold: 100 },      // D49
}

export interface CompareResult { mean: number; p99: number; max: number; rgb_mean: number; rgb_p99: number; rgb_max: number; w: number; h: number; at: string }
export interface BrushOptions { size: number; hardness: number; opacity: number; flow: number; spacing: number; smoothing: number; color: string; background: string }
export interface BrushPreset { name: string; size: number; hardness: number; opacity: number; flow: number; spacing: number; smoothing: number; builtin?: boolean }
export interface HistoryEntry {
  /** D58: `more` swaps further layers' canvases (a group transform), `selSwap` the selection canvas (it moved with the pixels). */
  more?: { layerId: string; lp: LayerPixels; mask: LayerPixels | null }[]; selSwap?: { lp: LayerPixels | null }
  /** F1: the mask canvas this step replaced in `masks` (null: there was none) — a new mask must not overwrite the canvas an earlier
   * Remove / Apply mask keeps for undo (B18); undo / redo swap it back like `swap`. */
  maskSwap?: { layerId: string; mask: LayerPixels | null }
  label: string; layerId: string; kind: 'image' | 'mask'; tiles: TileSnapshot[]; stack?: DocumentStack; at: number; swap?: { layerId: string; lp: LayerPixels; mask: LayerPixels | null }
  /** D43: a selection edit — whether a selection existed before and after it (undo / redo restore its presence too). */
  sel?: { had: boolean; has: boolean }
  /** D294: the step that left the quick mask with nothing in it — undo goes back into it, redo leaves again. */
  quick?: boolean
  /** D43: consecutive entries with the same key within a couple of seconds merge into one history row (one gesture). */
  coalesce?: string
  /** review K116: the active layer before the step, recorded where the step moved it — undo (and redo, the other way) put it back where
   *  it was instead of jumping to the top layer. */
  active?: string | null
}
/** review K67: history is capped by entry count and by the bytes its snapshots hold (tiles, swapped-out canvases) — full-layer snapshots
 *  of a 4K document are 33 MB each; past the budget the oldest entries go (the newest always stays). */
export const HISTORY_MAX_ENTRIES = 200
export const HISTORY_MAX_BYTES = 512 * 1024 * 1024
const canvasBytes = (lp: { width: number; height: number } | null | undefined) => (lp ? lp.width * lp.height * 4 : 0)
/** review K67: the bytes a history entry keeps alive: its tile snapshots and the canvases it swaps (a transform's, a merge's, a text edit's). */
export function historyBytes(e: HistoryEntry): number {
  let b = 0
  for (const t of e.tiles) b += t.data.width * t.data.height * 4
  for (const s of [...(e.swap ? [e.swap] : []), ...(e.more ?? [])]) b += canvasBytes(s.lp) + canvasBytes(s.mask)
  return b + canvasBytes(e.selSwap?.lp) + canvasBytes(e.maskSwap?.mask)
}
/** review K67: the entries kept (newest last) and the ones dropped — at most `maxEntries`, and the oldest dropped while the rest hold more
 *  than `maxBytes` (the newest is always kept). */
export function trimHistory(h: HistoryEntry[], maxEntries = HISTORY_MAX_ENTRIES, maxBytes = HISTORY_MAX_BYTES): { kept: HistoryEntry[]; dropped: HistoryEntry[] } {
  let start = Math.max(0, h.length - maxEntries)
  let total = 0
  for (let i = h.length - 1; i >= start; i--) {
    total += historyBytes(h[i])
    if (total > maxBytes && i < h.length - 1) { start = i + 1; break }
  }
  return { kept: h.slice(start), dropped: h.slice(0, start) }
}
export type SelectionModify = 'expand' | 'contract' | 'border' | 'smooth' | 'feather'
type ViewKeys = 'zoom' | 'pan' | 'overlay' | 'before' | 'pixelGrid' | 'quickMask' | 'marqueeShape' | 'selectionMode' | 'tolerance' | 'fillMode' | 'maskView' | 'maskTint'
  | 'latched' | 'blendPreview' | 'quickSize' | 'quickSampleAll' | 'magWidth' | 'magContrast' | 'magFrequency' | 'healSize' | 'healSampleAll'
  | 'marqueeFeather' | 'marqueeStyle' | 'marqueeW' | 'marqueeH' | 'lassoKind' | 'wandContiguous' | 'wandMerged' | 'wandAA' | 'selModifyPx' | 'brushLine' | 'pickOnce'

export interface EditorState {
  doc: DocumentStack | null; docDirty: boolean; loading: boolean; saving: boolean; error: string | null
  activeId: string | null; editingMask: boolean
  // D54 → D294: every target keeps its own colour pair — 'image', 'quick', and one per layer mask (`maskKey`); `pairKey` says whose is in the
  // brush now, `pairs` holds the others; `maskPairActive`: it is a mask's. maskView 'gray' shows the active layer's mask alone
  pairs: Record<string, Pair>; pairKey: string; maskPairActive: boolean; maskView: 'off' | 'gray'
  // D294: the colour over the picture while a mask is in hand; the tool the quick mask was opened from (back when it is left)
  maskTint: MaskTint; quickFrom: Tool | null
  // D55: latched modifiers (the strip's ⇧ / Ctrl / Alt; canvas tools read them OR'ed with the keyboard, until clicked off) and the
  // blend mode the dropdown is hovering (the canvas renders it; nothing is recorded)
  latched: { shift: boolean; ctrl: boolean; alt: boolean }; blendPreview: { id: string; mode: string } | null
  // D56: the layer selection (it counts only while it holds the active layer) and the Shift-click anchor
  selectedIds: string[]; anchorId: string | null
  tool: Tool; brush: BrushOptions; marqueeShape: 'rect' | 'ellipse'; selectionMode: SelectionMode; tolerance: number; fillMode: 'solid' | 'linear' | 'radial'
  // D44: selection tool options — marquee feather and style, lasso kind (and the open polygon), wand switches, the modify amount
  marqueeFeather: number; marqueeStyle: 'normal' | 'ratio' | 'size'; marqueeW: number; marqueeH: number
  lassoKind: 'freehand' | 'polygon' | 'magnetic'; lassoPoly: { x: number; y: number }[] | null
  // D59: Quick Selection (brush diameter, sample all layers) and Magnetic Lasso (width px, contrast %, frequency) options
  quickSize: number; quickSampleAll: boolean; magWidth: number; magContrast: number; magFrequency: number
  healSize: number; healSampleAll: boolean          // D62: Spot Healing (brush diameter; heal what is visible, or the active layer)
  wandContiguous: boolean; wandMerged: boolean; wandAA: boolean
  selModifyPx: number
  brushLine: boolean; pickOnce: boolean          // D51: straight-line strokes; the next click picks the colour
  /** D45: the user's Refine Edge settings over /capabilities.refine_edge.defaults (empty = the server's defaults, T8). */
  refineEdge: Partial<RefineEdgeParams>
  /** D46: the editor's clipboard — the copied pixels and where they came from (document coordinates). */
  clipboard: { canvas: HTMLCanvasElement; x: number; y: number } | null
  zoom: number; pan: { x: number; y: number }; fitRequested: number; overlay: boolean; before: boolean; pixelGrid: boolean; quickMask: boolean
  history: HistoryEntry[]; future: HistoryEntry[]
  renderer: string; cursor: { x: number; y: number } | null
  rendererPref: 'auto' | 'webgpu' | 'webgl'; rendererEpoch: number     // D3: auto = WebGPU with a pixel probe, WebGL2 if it draws nothing
  pixels: Map<string, LayerPixels>; masks: Map<string, LayerPixels>; selection: LayerPixels | null
  revision: number
  extractor: (() => HTMLCanvasElement | null) | null
  lastCompare: CompareResult | null
  compareWithExact: () => Promise<CompareResult | null>
  // AI (10 §4, M5): jobs run on the saved server document; results arrive as layers via document.changed
  aiBatch: string | null                      // batch id of the last AI run (its candidates form the strip)
  candidates: { group: string; ids: string[] } | null
  /** D90 (B18): the candidate the strip is hovering — the canvas shows it alone (`viewDoc`); never recorded, never dirties. */
  candPreview: string | null
  previewCandidate: (id: string | null) => void
  runAi: (recipe: DocumentRecipe, stage?: boolean) => Promise<void>
  /** Jobs that will bring layers to the open picture: several of one run come as a group to choose from. */
  awaitAi: (jobs: { id: string; batch_id?: string | null }[]) => void
  onDocumentChanged: (d: DocumentChangedData) => void
  mergeServerLayers: (added: string[], group?: string, shift?: { left: number; top: number }) => Promise<void>
  /** One of them alone, the others taken out; null closes the strip and leaves everything as it is. */
  pickCandidate: (keepId: string | null) => void
  /** D314: one of them shown, the others hidden in their group. */
  showCandidate: (id: string) => void
  /** D314: what was made with the active layer, or last, side by side again. */
  compareMade: () => void
  // AI Select (10 §4, A tool): the prompt collected on the canvas, and the selection the segment job writes on the server
  aiPrompt: { points: { x: number; y: number; label: 1 | 0 }[]; box: [number, number, number, number] | null }
  setAiPrompt: (p: Partial<EditorState['aiPrompt']>) => void
  loadSelectionFromServer: (label?: string) => Promise<void>
  /** proto05 (D295): an outline kept elsewhere (grey, the document's size) as the selection; false when it does not fit now. */
  takeSelection: (w: number, h: number, grey: Uint8Array, label: string) => boolean
  // free transform (10 §4): live numbers for the preview; applied by resampling the layer (and a linked mask)
  transform: Xform | null
  /** `patch`: the box's first settings (a mode) — applied once it opens (after a text layer's rasterising is answered, K64). */
  beginTransform: (patch?: Partial<Pick<Xform, 'mode' | 'interp'>>) => void
  setTransform: (patch: Partial<Xform>) => void
  applyTransform: () => void
  cancelTransform: () => void
  flipLayer: (axis: 'h' | 'v') => void
  rotateLayer: (deg: number) => void
  // documents
  openDocument: (id: string) => Promise<void>
  /** K6: the open document's unsaved work kept before it is left — saved quietly (the .ora, no Bin version); when that fails, the author
   *  is asked. True when it may be left. */
  leaveDocument: () => Promise<boolean>
  openFromAsset: (assetId: string) => Promise<void>
  addLayerFromAsset: (assetId: string) => Promise<void>
  newDocument: (w: number, h: number, name?: string) => Promise<void>
  closeDocument: () => void
  listDocuments: () => Promise<DocSummary[]>
  deleteDocument: (id: string) => Promise<void>
  /** D70: the stack and the dirty layers to the server's open document (what AI jobs, Refine Edge and the compare read) — no .ora
   * write, no toast; concurrent calls share one flight. */
  sync: () => Promise<boolean>
  /** sync, then write the .ora when it lags the open document; `quiet` (autosave) shows no "Saved" toast. */
  save: (opts?: { quiet?: boolean }) => Promise<boolean>
  resync: () => Promise<void>
  /** D95 (IM1, UX0 #4): Edit's one Save — the document and a new Catalogue version with lineage (the same one again while unchanged);
   *  `forShot`: then the version becomes that Shot version's frame (UX0 #23). The new (or kept) version's asset id, or null. */
  saveVersion: (o?: { forShot?: { shot_id: string; version: string; name: string } }) => Promise<string | null>
  exportPng: () => Promise<void>
  exportPsd: () => Promise<void>
  // tools / view
  setTool: (t: Tool) => void
  setBrush: (p: Partial<BrushOptions>) => void
  brushPresets: BrushPreset[]
  saveBrushPreset: (name: string) => void
  deleteBrushPreset: (name: string) => void
  applyBrushPreset: (p: BrushPreset) => void
  setView: (p: Partial<Pick<EditorState, ViewKeys>>) => void
  requestFit: () => void
  zoomTo: (z: number) => void
  setRenderer: (r: string) => void
  setRendererPref: (p: 'auto' | 'webgpu' | 'webgl') => void
  setCursor: (c: { x: number; y: number } | null) => void
  setExtractor: (f: EditorState['extractor']) => void
  // stack
  /** `mask` true / false targets the mask / the pixels (thumbnail clicks); left out (a row click) keeps the current target when the
   * layer has a mask — adjustment and filter rows target their mask (D54). */
  setActive: (id: string | null, mask?: boolean) => void
  updateNode: (id: string, patch: Partial<Node>, label?: string, coalesce?: string) => void
  addLayer: (kind?: NodeKind, extra?: Partial<Node>) => Node | null
  /** D295 (2g): adjustments on top of everything, the first one lowest, as one undo step; their ids begin with `prefix`. How many there are. */
  addOnTop: (steps: { type: string; name: string; params: Record<string, unknown>; opacity: number }[], label: string, prefix: string) => number
  deleteNode: (id: string) => void
  duplicateNode: (id: string) => void
  moveNode: (id: string, dir: 'up' | 'down') => void
  mergeDown: (id: string) => void
  groupActive: () => void
  solo: (id: string) => void
  addMask: (id: string, how?: MaskInit) => void
  /** D56 (PhotoCraft layer_multi_cmds): click replaces, Ctrl-click toggles (never empties), Shift-click selects the range from the anchor. */
  selectLayer: (id: string, how?: 'replace' | 'toggle' | 'range') => void
  /** The layers a layer command acts on: the selection when it holds the active layer, else the active layer — top-level only (a
   * selected layer inside a selected group goes with its group), in panel order (top first). */
  targetIds: () => string[]
  deleteNodes: (ids: string[]) => void
  duplicateNodes: (ids: string[]) => void
  groupNodes: (ids: string[]) => void
  /** D57 quick action: the group's children take its place (its opacity, blend and mask go, as in Photoshop). */
  ungroupNode: (id: string) => void
  mergeNodes: (ids: string[]) => void
  /** D90 (UI6): Flatten image — every layer into one raster layer holding the server's exact flatten (flatten.ts); one undo step. */
  flattenImage: () => Promise<void>
  setPropsFor: (ids: string[], patch: Partial<Node>, label: string) => void
  /** Reorder: the layers go above / below the target row, or into a group (at its top); `copy` drops duplicates. One history step. */
  moveNodesTo: (ids: string[], targetId: string, where: 'above' | 'below' | 'into', copy?: boolean) => void
  removeMask: (id: string) => void
  toggleMaskLink: (id: string) => void
  applyMask: (id: string) => void
  /** D294: the greys of a mask turned round (the quick mask's when it is in hand), inside the selection when there is one. */
  invertMask: (id: string) => void
  maskFromTransparency: (id: string) => void
  resizeCanvas: (w: number, h: number, ax?: number, ay?: number) => void
  cropToSelection: () => void
  clearSelected: () => void
  // history
  pushHistory: (e: HistoryEntry) => void
  undo: () => void
  redo: () => void
  touch: () => void
  bump: () => void
  // selection
  ensureSelection: () => LayerPixels
  clearSelection: () => void
  /** D43: run a selection change as one undoable step (tiles that changed, and whether a selection exists before / after). */
  editSelection: (label: string, fn: () => void, coalesce?: string) => void
  /** D44: combine a document-sized shape (values 0–255) into the selection by mode, feathered first when asked; one undo step. */
  applySelectionShape: (shape: Uint8Array, mode: SelectionMode, label: string, featherPx?: number) => void
  selectLayerAlpha: (id: string) => void
  setLassoPoly: (pts: { x: number; y: number }[] | null) => void
  setRefineEdge: (p: Partial<RefineEdgeParams> | null) => void
  // D46 clipboard: copy / cut the selected pixels of the active layer (or of the composite), paste as a new layer
  copySelection: (opts?: { merged?: boolean; cut?: boolean }) => boolean
  pasteClipboard: (inPlace?: boolean) => Promise<void>
  /** A DOM paste (Ctrl+V): an image from the OS clipboard, or the editor's own clipboard. */
  pasteFromEvent: (files: File[]) => Promise<void>
  layerVia: (cut: boolean) => void
  addImageLayer: (img: CanvasImageSource & { width: number; height: number }, name: string, at?: { x: number; y: number }, lineage?: string) => string | null
  // D154: text layers — the block on a raster node, rasterised by the editor; the inline editor's state; the next layer's look
  editingText: string | null; textDefaults: Pick<TextBlock, 'font' | 'size' | 'colour' | 'weight' | 'italic' | 'outline'>
  addTextLayer: (at: { x: number; y: number }, box?: [number, number] | null, text?: Partial<TextBlock>) => Node | null
  /** A field change: a `start` / `move` run is one gesture (one undo row at `end`); no gesture = a one-shot change with its own row. */
  setText: (id: string, patch: Partial<TextBlock>, gesture?: 'start' | 'move' | 'end', label?: string) => void
  refreshText: (id: string) => void
  cancelTextGesture: (id: string) => void
  rasterizeTextLayer: (id: string) => void
  /** review K64: a pixel operation on text layers rasterises them first, asking; `run` follows a yes (at once when none is text). */
  rasterizeFirst: (ids: string[], what: string, run: () => void) => void
  beginTextEdit: (id: string | null) => void
  endTextEdit: (apply: boolean) => void
  setTextDefaults: (p: Partial<EditorState['textDefaults']>) => void
  dropFiles: (paths: string[]) => Promise<void>
  /** D49: Colour to Alpha with white on the active raster layer, destructively (one undo step) — line art becomes ink. */
  inkFromWhite: () => void
  refineParams: () => RefineEdgeParams
  refineSelection: () => Promise<void>
  closeLassoPoly: (mode?: SelectionMode, label?: string) => void
  deselect: () => void
  modifySelection: (op: SelectionModify, px: number) => void
  selectAll: () => void
  invertSelection: () => void
  featherSelection: (px: number) => void
  loadSelectionFromMask: () => void
}

const DEFAULT_BRUSH: BrushOptions = { size: 48, hardness: 0.8, opacity: 1, flow: 0.6, spacing: 0.15, smoothing: 0.4, color: '#f0a63a', background: '#111111' }

/** D58: the free transform's preview canvases, per raster (the moving pixels; with a selection, what stays behind). Read by EditorCanvas. */
export const transformPreview = new Map<string, { moving: HTMLCanvasElement; rest?: HTMLCanvasElement; x: number; y: number; maskBaked: boolean }>()
/** F10: the selection values captured at beginTransform (the preview's lift) — apply bakes with these, not with a later selection. */
let transformSel: { nodeId: string; vals: Uint8Array } | null = null
/** F16: everything a transform holds besides the store's `transform` — dropped wherever the transform ends. */
const endTransformState = () => { transformPreview.clear(); transformSel = null }
const TRANSFORM_OPEN = 'Apply or cancel the free transform first (Enter / Esc)'
/** A premultiplied raster as layer pixels, trimmed to its visible pixels (a warp pads its bounds; transparency adds nothing). */
function rasterToPixels(r: Raster): { lp: LayerPixels; x: number; y: number } {
  const d = toStraight8(r)
  let x0 = r.w, y0 = r.h, x1 = -1, y1 = -1
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (d[(y * r.w + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
  if (x1 < 0) { x0 = y0 = 0; x1 = y1 = 0 }
  const w = x1 - x0 + 1, h = y1 - y0 + 1
  const lp = new LayerPixels(w, h)
  const img = lp.ctx.createImageData(w, h)
  for (let y = 0; y < h; y++) img.data.set(d.subarray(((y + y0) * r.w + x0) * 4, ((y + y0) * r.w + x0 + w) * 4), y * w * 4)
  lp.ctx.putImageData(img, 0, 0); lp.refresh(); lp.dirty = true
  return { lp, x: r.x + x0, y: r.y + y0 }
}
function greyToPixels(v: Uint8Array, w: number, h: number): LayerPixels {
  const lp = new LayerPixels(w, h, true)
  const img = lp.ctx.createImageData(w, h)
  for (let i = 0, j = 0; i < v.length; i++, j += 4) { img.data[j] = img.data[j + 1] = img.data[j + 2] = v[i]; img.data[j + 3] = 255 }
  lp.ctx.putImageData(img, 0, 0); lp.refresh(); lp.dirty = true
  return lp
}

/** D56 helpers: ids in panel order (top first, a group before its children), each id's parent group, the top-level subset of ids. */
function walkOrder(doc: DocumentStack): string[] { const out: string[] = []; walk(doc.layers, (n) => { out.push(n.id) }); return out }
function parentMap(doc: DocumentStack): Map<string, string | null> {
  const m = new Map<string, string | null>()
  const rec = (ns: Node[], p: string | null) => ns.forEach((n) => { m.set(n.id, p); if (n.children) rec(n.children, n.id) })
  rec(doc.layers, null)
  return m
}
function topLevel(doc: DocumentStack, ids: string[]): string[] {
  const pm = parentMap(doc), set = new Set(ids)
  return ids.filter((id) => { for (let p = pm.get(id) ?? null; p; p = pm.get(p) ?? null) if (set.has(p)) return false; return true })
}
/** A deep copy of a node with fresh ids, its pixels and masks copied too (`named`: "… copy"). */
function copyNode(n: Node, pixels: Map<string, LayerPixels>, masks: Map<string, LayerPixels>, named: boolean): Node {
  const c: Node = { ...JSON.parse(JSON.stringify(n)), id: newId(n.kind === 'group' ? 'grp' : 'lyr'), name: named ? `${n.name} copy` : n.name }
  const dup = (src: LayerPixels | undefined, grey: boolean) => { if (!src) return null; const lp = new LayerPixels(src.width, src.height, grey); lp.ctx.drawImage(src.canvas, 0, 0); lp.refresh(); lp.dirty = true; return lp }
  if (n.kind === 'raster') { const lp = dup(pixels.get(n.id), false); if (lp) pixels.set(c.id, lp) }
  if (n.mask) { const m = dup(masks.get(n.id), true); if (m) masks.set(c.id, m) }
  if (n.children) c.children = n.children.map((k) => copyNode(k, pixels, masks, false))
  return c
}

function walk(nodes: Node[], fn: (n: Node, parent: Node[] | null, index: number) => boolean | void, parent: Node[] | null = null): boolean {
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    if (fn(n, parent ?? nodes, i)) return true
    if (n.children && walk(n.children, fn, n.children)) return true
  }
  return false
}
export function findNode(doc: DocumentStack | null, id: string | null): Node | null {
  if (!doc || !id) return null
  let out: Node | null = null
  walk(doc.layers, (n) => { if (n.id === id) { out = n; return true } })
  return out
}
function findParent(doc: DocumentStack, id: string): { list: Node[]; index: number } | null {
  let out: { list: Node[]; index: number } | null = null
  walk(doc.layers, (n, parent, i) => { if (n.id === id) { out = { list: parent ?? doc.layers, index: i }; return true } })
  return out
}
export function countRasters(doc: DocumentStack): number { let n = 0; walk(doc.layers, (x) => { if (x.kind === 'raster') n++ }); return n }
/** A group the server made, put into the stack as it is here: candidates on top; the parts of a picture taken apart (D306) over the layer they stand
 *  over there, so what was added above meanwhile stays above. */
function landGroup(next: DocumentStack, server: DocumentStack, group: Node): void {
  const there = group.name.startsWith('AI ') ? null : findParent(server, group.id)
  const under = there?.list[there.index + 1], here = under ? findParent(next, under.id) : null
  if (here) here.list.splice(here.index, 0, group); else next.layers.unshift(group)
}
/** An AI candidate group left unpicked: an "AI …" group of several layers, at most one of them visible. */
const unpickedGroup = (n: Node | null | undefined): n is Node => !!n && n.kind === 'group' && n.name.startsWith('AI ') && (n.children?.length ?? 0) > 1 && n.children!.filter((c) => c.visible).length <= 1
/** D314: what was made in one go with this layer, or under this group: several results of an AI run, whatever of them shows. */
export function madeWith(doc: DocumentStack | null, id: string | null): { group: string; ids: string[] } | null {
  const out: { g: Node | null } = { g: null }
  if (doc && id) walk(doc.layers, (n) => { if (n.kind === 'group' && n.name.startsWith('AI ') && (n.children?.length ?? 0) > 1 && (n.id === id || n.children!.some((c) => c.id === id))) { out.g = n; return true } })
  return out.g ? { group: out.g.id, ids: out.g.children!.map((c) => c.id) } : null
}
/** What *Side by side* shows: those of the active layer, else the ones on top. */
export const madeNow = (doc: DocumentStack | null, id: string | null): EditorState['candidates'] => madeWith(doc, id) ?? (doc?.layers.map((n) => madeWith(doc, n.id)).find(Boolean) ?? null)
/** review K116: the candidate strip for a stack undo / redo put back — the shown one while its group (or its loose layers) still holds
 *  several; else the unpicked AI group holding `hint` (the step's layer: an undone pick, a redone arrival), when it holds more now than in
 *  `was`, the stack before (D314: a closed strip stays closed); else none (a strip naming layers the stack lacks stayed up after an undo). */
export function candidatesIn(doc: DocumentStack, cur: EditorState['candidates'], hint?: string | null, was?: DocumentStack | null): EditorState['candidates'] {
  if (cur) {
    const ids = cur.group ? findNode(doc, cur.group)?.children?.map((c) => c.id) ?? [] : cur.ids.filter((id) => findNode(doc, id))
    if (ids.length > 1) return { group: cur.group, ids }
  }
  const found: { g: Node | null } = { g: null }
  if (hint) walk(doc.layers, (n) => { if (n.children?.some((c) => c.id === hint)) { found.g = n; return true } })
  const g = found.g
  return unpickedGroup(g) && g.children!.length > (findNode(was ?? null, g.id)?.children?.length ?? 0) ? { group: g.id, ids: g.children!.map((c) => c.id) } : null
}
/** The stack the canvas renders: the document with the view-only previews applied — the blend dropdown's hovered mode (D55) and the
 * hovered AI candidate shown alone among its siblings (D90 B18). The document itself is never touched; the same object when no
 * preview applies. */
export function viewDoc(doc: DocumentStack | null, blendPreview: EditorState['blendPreview'], candPreview: string | null, candidates: EditorState['candidates']): DocumentStack | null {
  const cand = candPreview && candidates?.ids.includes(candPreview) ? candidates.ids : null
  if (!doc || (!blendPreview && !cand)) return doc
  const patch = (ns: Node[]): Node[] => ns.map((n) => {
    let m = n.id === blendPreview?.id ? { ...n, blend: blendPreview.mode } : n
    if (cand?.includes(n.id) && m.visible !== (n.id === candPreview)) m = { ...m, visible: n.id === candPreview }
    return m.children ? { ...m, children: patch(m.children) } : m
  })
  return { ...doc, layers: patch(doc.layers) }
}
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))
/** A layer and its mask stand on whole pixels: a place between two goes to the nearest, and one that is no number is left as it was. */
export function wholePixels(patch: Partial<Node>): Partial<Node> {
  const out = { ...patch } as Record<string, unknown>
  for (const k of ['x', 'y', 'w', 'h']) {
    if (!(k in out) || Number.isInteger(out[k])) continue
    if (typeof out[k] === 'number' && Number.isFinite(out[k])) out[k] = Math.round(out[k] as number); else delete out[k]
  }
  return out as Partial<Node>
}
const newId = (p: string) => `${p}_${Math.random().toString(16).slice(2, 10)}`
/** D154: the open text gesture — the stack and the canvas before its first touch, kept until `end` pushes one history row. */
let textGesture: { id: string; before: DocumentStack; lp0: LayerPixels | null } | null = null
/** D154: the block's face loaded (the bundled TTFs load on first use); `then` runs only when it was not ready at the draw. */
const fontReady = async (t: TextBlock, then: () => void): Promise<void> => {
  const fonts = (globalThis as { document?: { fonts?: FontFaceSet } }).document?.fonts
  if (!fonts || fonts.check(fontString(t.font, 32, t.weight, t.italic))) return
  await ensureFont(t.font, t.weight, t.italic)
  then()
}
// 10 §6: entering mask editing from a tool that cannot paint or select (Move, Crop, Zoom, Hand, Eyedropper) switches to the
// brush, so the first click paints the mask instead of dragging the layer. D294: a mask taken in hand on purpose (added, its thumbnail
// clicked, the quick mask) always takes the brush; the bar on the picture says what it does (it was a toast that passed).
const PAINTS: Tool[] = ['brush', 'eraser', 'fill']
const PAINTS_MASK: Tool[] = [...PAINTS, 'marquee', 'lasso', 'wand', 'quick', 'ai']
const maskTool = (tool: Tool, meant: boolean): { tool?: Tool } => ((meant ? PAINTS : PAINTS_MASK).includes(tool) ? {} : { tool: 'brush' })
/** D294: whose colour pair a layer's mask uses. */
const maskKey = (docId: string, id: string) => `mask:${docId}:${id}`
let openSeq = 0                                                   // C31: the latest openDocument() wins; a superseded load frees what it fetched
/** review K116: the active layer when the last AI job was sent — its first result takes the active layer only while that is still the
 *  active one (a result arriving while another layer is being painted no longer takes the brush away); later results never do. */
let aiFollow: { docId: string; activeId: string | null } | null = null
// D70 idle pre-save: one flush in flight at a time; `fileDirty` — the server's open document has changes its .ora does not (synced, not
// saved); the selection is uploaded only when its LayerPixels version (app-wide monotonic, F7) moved; strokes are never flushed half-way.
let flushing: Promise<boolean> | null = null
let fileDirty = false
let selectionUploaded: string | null = null
let interacting = false
/** The canvas says when a pointer gesture is under way: the idle flush waits for it to end (a half-painted layer is never uploaded). */
export const setInteracting = (on: boolean) => { interacting = on }
const selectionKey = (sel: LayerPixels | null) => (sel ? `${sel.width}x${sel.height}:${sel.version}` : 'none')
const download = (blob: Blob, name: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000) }
const maskOffset = (n: Node) => ({ x: (n.mask?.linked ? (n.x ?? 0) : 0) + (n.mask?.x ?? 0), y: (n.mask?.linked ? (n.y ?? 0) : 0) + (n.mask?.y ?? 0) })

async function fetchRaw(docId: string, lid: string, kind: 'image' | 'mask'): Promise<LayerPixels | null> {
  const b = useSession.getState().backend!
  const res = await fetchRead(`http://${b.host}:${b.port}/documents/${docId}/layers/${lid}/pixels?kind=${kind}&raw=1`, { headers: { 'X-Loom-Token': b.token } })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`pixels ${lid}: ${res.status}`)
  const w = Number(res.headers.get('x-loom-width')), h = Number(res.headers.get('x-loom-height')), ch = Number(res.headers.get('x-loom-channels')) as 1 | 4
  return LayerPixels.fromRaw(w, h, new Uint8Array(await res.arrayBuffer()), ch)
}

async function putRaw(docId: string, lid: string, kind: 'image' | 'mask', lp: LayerPixels): Promise<void> {
  const b = useSession.getState().backend!
  const res = await fetchRead(`http://${b.host}:${b.port}/documents/${docId}/layers/${lid}/pixels?kind=${kind}&w=${lp.width}&h=${lp.height}`,
    { method: 'PUT', headers: { 'X-Loom-Token': b.token, 'Content-Type': 'application/octet-stream' }, body: lp.toRaw() as BodyInit })
  if (!res.ok) throw new Error(`upload ${lid}: ${res.status} ${await res.text()}`)
}

/** A stack snapshot restored by undo / redo keeps the server bookkeeping of the current stack: its old `revision` would make
 * the next save a 409, and the resync that follows merges back server layers the snapshot lacks — re-adding an undone layer. */
function keepServerState(stack: DocumentStack, cur: DocumentStack | null): DocumentStack {
  return cur ? { ...stack, revision: cur.revision, saved_at: cur.saved_at } : stack
}

/** D49 Colour to Alpha with white as the key, in place on straight RGBA bytes (compose.py `_color_to_alpha`): a = max over the
 * channels of (255 − P) / 255, Q = 255 − (255 − P) / a, alpha × a — black ink at 50 % over paper becomes black at alpha 50 %. */
function unmixWhite(d: Uint8ClampedArray): void {
  for (let i = 0; i < d.length; i += 4) {
    const a = Math.max(255 - d[i], 255 - d[i + 1], 255 - d[i + 2]) / 255
    if (a <= 0) { d[i + 3] = 0; continue }
    for (let c = 0; c < 3; c++) d[i + c] = Math.round(255 - (255 - d[i + c]) / a)
    d[i + 3] = Math.round(d[i + 3] * a)
  }
}

/** D46: the PNG size last written to the OS clipboard — a paste of the same size is our own copy (and keeps its position). */
let osClipboardSize = -1

/** proto05 (D288): told after Save made (or kept) a version of the open picture — the keyframe it belongs to shows it. */
export const versionSaved = new Set<(assetId: string, layers: Node[]) => void>()
export const useEditor = create<EditorState>()(
  persist(
    (set, get) => {
      /** Put the history entry's canvases back and return the ones they replaced (so redo is the same operation). */
      const swapPixels = (s: NonNullable<HistoryEntry['swap']>): NonNullable<HistoryEntry['swap']> => {
        const cur = get().pixels.get(s.layerId) ?? null
        get().pixels.set(s.layerId, s.lp); s.lp.dirty = true
        let curMask: LayerPixels | null = null
        if (s.mask) { curMask = get().masks.get(s.layerId) ?? null; get().masks.set(s.layerId, s.mask); s.mask.dirty = true }
        return { layerId: s.layerId, lp: cur ?? s.lp, mask: curMask }
      }
      /** F1: put the entry's mask canvas back (none: the layer's entry leaves the map) and return the one it replaced. */
      const swapMask = (s: NonNullable<HistoryEntry['maskSwap']>): NonNullable<HistoryEntry['maskSwap']> => {
        const cur = get().masks.get(s.layerId) ?? null
        if (s.mask) { get().masks.set(s.layerId, s.mask); s.mask.dirty = true } else get().masks.delete(s.layerId)
        return { layerId: s.layerId, mask: cur }
      }
      /** F5 / D58: put the entry's selection canvas back (null: no selection) and return the one it replaced. */
      const swapSelection = (s: NonNullable<HistoryEntry['selSwap']>): NonNullable<HistoryEntry['selSwap']> => {
        const cur = get().selection
        set({ selection: s.lp })                                       // D294: a quick mask with nothing selected is one just opened, not one left
        return { lp: cur }
      }
      /** Destroy the canvases that only these (dropped) history entries referenced: swapped-out transform sources. */
      const releaseEntries = (entries: HistoryEntry[]) => {
        const live = new Set<LayerPixels>([...get().pixels.values(), ...get().masks.values()])
        if (get().selection) live.add(get().selection!)
        for (const e of entries) {
          for (const sw of [...(e.swap ? [e.swap] : []), ...(e.more ?? [])]) {
            if (!live.has(sw.lp)) sw.lp.destroy()
            if (sw.mask && !live.has(sw.mask)) sw.mask.destroy()
          }
          if (e.selSwap?.lp && !live.has(e.selSwap.lp)) e.selSwap.lp.destroy()
          if (e.maskSwap?.mask && !live.has(e.maskSwap.mask)) e.maskSwap.mask.destroy()
        }
      }
      /** Drop pixel / mask canvases no stack (current, undo or redo) refers to any more — deleted layers, picked-over candidates, removed masks. */
      const gcPixels = () => {
        const nodes = new Set<string>(), maskIds = new Set<string>()
        const add = (d: DocumentStack | undefined) => { if (d) walk(d.layers, (n) => { nodes.add(n.id); if (n.mask) maskIds.add(n.id) }) }
        add(get().doc ?? undefined); get().history.forEach((e) => add(e.stack)); get().future.forEach((e) => add(e.stack))
        for (const [id, lp] of get().pixels) if (!nodes.has(id)) { lp.destroy(); get().pixels.delete(id) }
        for (const [id, lp] of get().masks) if (!maskIds.has(id)) { lp.destroy(); get().masks.delete(id) }
      }
      /** The editor's selection → the server document (raw grey bytes; an empty body clears it). Jobs and Refine Edge read it there. */
      const uploadSelection = async () => {
        const { doc, selection } = get()
        const b = useSession.getState().backend!
        if (!doc) return
        const key = `${doc.id}:${selectionKey(selection)}`
        if (key === selectionUploaded) return                              // D70: the server has this selection already
        const body = selection ? (selection.toRaw() as BodyInit) : new Uint8Array(0)
        const r0 = await fetchRead(`http://${b.host}:${b.port}/documents/${doc.id}/selection?w=${selection?.width ?? 0}&h=${selection?.height ?? 0}`,
          { method: 'PUT', headers: { 'X-Loom-Token': b.token, 'Content-Type': 'application/octet-stream' }, body })
        if (!r0.ok) throw new Error(`selection upload ${r0.status}`)
        selectionUploaded = key
      }
      /** D43: the selection canvas an undo / redo restores into — a blank one when there is none (no selection = all zero). */
      const selectionFor = (e: HistoryEntry): LayerPixels | null => {
        const doc = get().doc
        if (get().selection || !e.sel || !doc) return get().selection
        const sel = new LayerPixels(doc.w, doc.h, true)
        set({ selection: sel })
        return sel
      }
      const setSelectionPresence = (present: boolean) => {
        if (present || !get().selection) return
        get().selection!.destroy()
        set({ selection: null })
      }
      /** review K116: `{ active: was }` when the step moved the active layer away from `was` (undo puts it back), else nothing. */
      const movedFrom = (was: string | null): Partial<HistoryEntry> => (get().activeId !== was ? { active: was } : {})
      /** review K116: undo / redo put a stack back — the active layer goes where the step had moved it from, else stays, else (it is not in
       *  the stack put back: an undone new layer) its nearest neighbour below, then above — never the top layer for no reason; the entry
       *  for the other way records where it was. The candidate strip follows the stack put back (a stale strip named layers it lacked). */
      const restoreStack = (stack: DocumentStack, e: HistoryEntry, other: HistoryEntry) => {
        const cur = get().activeId, curDoc = get().doc
        let act: string | null
        if (e.active !== undefined && (e.active === null || findNode(stack, e.active))) act = e.active
        else if (findNode(stack, cur)) act = cur
        else {
          const order = curDoc ? walkOrder(curDoc) : [], i = cur ? order.indexOf(cur) : -1
          const near = i < 0 ? undefined : [...order.slice(i + 1), ...order.slice(0, i).reverse()].find((id) => findNode(stack, id))
          act = near ?? stack.layers[0]?.id ?? null
        }
        if (act !== cur) other.active = cur
        set({ doc: keepServerState(stack, curDoc), activeId: act, candidates: candidatesIn(stack, get().candidates, e.layerId, curDoc), candPreview: null })
      }
      /** Replace the stack, mark dirty, and record the previous stack as one undoable step. */
      const commit = (next: DocumentStack, before: DocumentStack, label: string, layerId: string, extra: Partial<EditorState> = {}, coalesce?: string, entry: Partial<HistoryEntry> = {}) => {
        const was = get().activeId
        set({ doc: next, docDirty: true, revision: get().revision + 1, ...extra })
        get().pushHistory({ label, layerId, kind: 'image', tiles: [], stack: before, at: Date.now(), coalesce, ...movedFrom(was), ...entry })
      }
      /** D294: a new mask starts with its own colours, not with those of the one that was removed from this layer. */
      const freshPair = (id: string): Pick<EditorState, 'pairs'> => { const pairs = { ...get().pairs }; delete pairs[maskKey(get().doc?.id ?? '', id)]; return { pairs } }
      const transformOpen = (): boolean => { if (!get().transform) return false; useSession.getState().toast(TRANSFORM_OPEN, 'info'); return true }
      /** review K64: a pixel operation on text layers (a transform, a flip, Clear, Cut, Ink from white, Apply mask, a brush) left their
       *  block describing pixels it no longer makes — the next Edit text… re-rasterised the change away. They are rasterised first, asked
       *  once (the rasterising its own undo step); `run` follows a yes, or runs at once when no text layer is touched. */
      const rasterizeFirst = (ids: string[], what: string, run: () => void): void => {
        const doc = get().doc
        const texts = ids.map((id) => findNode(doc, id)).filter((n): n is Node => !!n && n.kind === 'raster' && !!n.text)
        if (!doc || !texts.length) { run(); return }
        const one = texts.length === 1
        void useSession.getState().askConfirm({ title: 'Rasterize the text?', okLabel: one ? 'Rasterize' : `Rasterize ${texts.length}`,
          text: `${what} changes the pixels of ${one ? `the text layer “${texts[0].name}”` : `${texts.length} text layers`}: ${one ? 'it is' : 'they are'} rasterized first — the pixels stay, the text is no longer editable.` })
          .then((ok) => {
            if (!ok || get().doc?.id !== doc.id) return
            dropText(texts.map((n) => n.id), one ? 'rasterize text' : `rasterize ${texts.length} text layers`)
            run()
          })
      }
      /** The text blocks of these layers dropped, one undo step (Rasterize text; K64). */
      const dropText = (ids: string[], label: string): void => {
        const doc = get().doc
        if (!doc || !ids.some((id) => findNode(doc, id)?.text)) return
        const next = clone(doc)
        for (const id of ids) { const n = findNode(next, id); if (n?.text) n.text = null }
        commit(next, clone(doc), label, ids[0])
      }
      /** D58: bake a transform into its layers once, from their current (original) pixels — the active raster, or every raster of a
       * group with one homography; with `t.selection` only the selected pixels move (lifted, warped, composited back) and the selection
       * moves with them; linked masks follow, flattened onto their default. One history step; the old canvases ride along for undo. */
      const bakeTransform = (t: Xform, label: string): boolean => {
        const doc = get().doc
        const root = findNode(doc, t.nodeId)
        const H = homographyOf(t)
        if (!doc || !root) return false
        if (!H || !H.inverse()) { useSession.getState().toast('The transform collapses the layer', 'info'); return false }
        const targets: Node[] = []
        walk([root], (n) => { if (n.kind === 'raster' && !n.locked) targets.push(n) })        // F13: a group's locked children stay put
        // F10: the selection the preview lifted (captured at beginTransform), not whatever the selection is now
        const cur = get().selection
        const selVals = !t.selection ? null : transformSel?.nodeId === t.nodeId ? transformSel.vals : cur ? selectionValues(cur) : null
        if (selVals && selVals.length !== doc.w * doc.h) { useSession.getState().toast('The selection no longer matches the document', 'info'); return false }
        const k = selVals ? (x: number, y: number) => (x >= 0 && y >= 0 && x < doc.w && y < doc.h ? selVals[y * doc.w + x] / 255 : 0) : undefined
        const before = clone(doc)
        const next = clone(doc)
        const swaps: NonNullable<HistoryEntry['swap']>[] = []
        for (const n of targets) {
          const lp = get().pixels.get(n.id)
          if (!lp) continue
          const src = premultiply(lp.ctx.getImageData(0, 0, lp.width, lp.height).data, lp.width, lp.height, n.x ?? 0, n.y ?? 0)
          let out: Raster | null
          if (k) { const parts = splitSelected(src, k); const moved = warpRaster(parts.lifted, H, t.interp); out = moved ? compositeOver(parts.rest, moved) : parts.rest }
          else out = warpRaster(src, H, t.interp)
          if (!out) continue
          const nlp = rasterToPixels(out)
          let maskPatch: Partial<Node> = {}
          const oldMask = get().masks.get(n.id) ?? null
          let newMask: LayerPixels | null = null
          if (n.mask?.linked && oldMask) {
            const off = maskOffset(n)
            const g = warpGray(oldMask.greyValues(0, 0, oldMask.width, oldMask.height), oldMask.width, oldMask.height, off.x, off.y, H, t.interp, n.mask.default ?? 0, k)
            newMask = greyToPixels(g.vals, g.w, g.h)
            maskPatch = { mask: { ...n.mask, x: g.x - nlp.x, y: g.y - nlp.y } }
            get().masks.set(n.id, newMask)
          }
          get().pixels.set(n.id, nlp.lp)
          // review K64: resampled pixels are no longer the block's rasterisation (the callers ask first; this keeps a bake honest anyway)
          walk(next.layers, (m) => { if (m.id === n.id) { Object.assign(m, { x: nlp.x, y: nlp.y, w: nlp.lp.width, h: nlp.lp.height }, maskPatch, m.text ? { text: null } : {}); return true } })
          swaps.push({ layerId: n.id, lp, mask: newMask ? oldMask : null })
        }
        if (!swaps.length) return false
        let selSwap: HistoryEntry['selSwap']
        if (selVals) {                                                // the selection travels with the pixels
          const g = warpGray(selVals, doc.w, doc.h, 0, 0, H, 'bilinear', 0)
          const v = new Uint8Array(doc.w * doc.h)
          for (let y = 0; y < doc.h; y++) for (let x = 0; x < doc.w; x++) { const sx = x - g.x, sy = y - g.y; if (sx >= 0 && sy >= 0 && sx < g.w && sy < g.h) v[y * doc.w + x] = g.vals[sy * g.w + sx] }
          const ns = new LayerPixels(doc.w, doc.h, true)
          writeSelection(ns, v)
          selSwap = { lp: cur }
          set({ selection: ns })
        }
        set({ doc: next, docDirty: true, revision: get().revision + 1 })
        get().pushHistory({ label, layerId: t.nodeId, kind: 'image', tiles: [], stack: before, at: Date.now(), swap: swaps[0], more: swaps.slice(1), selSwap })
        return true
      }
      /** PhotoCraft's rotate / flip presets: exact pixel permutations (nearest, integer offsets about the layer's rounded centre). */
      const preset = (kind: 'flipH' | 'flipV' | 'rot180' | 'rot90cw' | 'rot90ccw') => {
        if (transformOpen()) return                                   // F10: it would bake under the open transform's preview
        const n0 = findNode(get().doc, get().activeId)
        if (n0?.text && !n0.locked) { rasterizeFirst([n0.id], { flipH: 'Flip horizontal', flipV: 'Flip vertical', rot180: 'Rotate 180°', rot90cw: 'Rotate 90°', rot90ccw: 'Rotate 270°' }[kind], () => preset(kind)); return }   // review K64
        const n = n0
        const lp = n?.kind === 'raster' ? get().pixels.get(n.id) : undefined
        if (!n || !lp || n.locked) return
        const rect: [number, number, number, number] = [n.x ?? 0, n.y ?? 0, (n.x ?? 0) + lp.width, (n.y ?? 0) + lp.height]
        const sx = rect[0] + rect[2], sy = rect[1] + rect[3], cx = sx / 2, cy = sy / 2
        const m = { flipH: [-1, 0, 0, 1, sx, 0], flipV: [1, 0, 0, -1, 0, sy], rot180: [-1, 0, 0, -1, sx, sy], rot90cw: [0, 1, -1, 0, Math.round(cx + cy), Math.round(cy - cx)], rot90ccw: [0, -1, 1, 0, Math.round(cx - cy), Math.round(cx + cy)] }[kind]
        const H = Homography.affine(m[0], m[1], m[2], m[3], m[4], m[5])
        const quad = rectCorners(rect).map((c) => H.apply(c.x, c.y)) as Xform['quad']
        bakeTransform({ nodeId: n.id, rect, quad, pivot: { x: cx, y: cy }, interp: 'nearest', mode: 'free', selection: false },
          { flipH: 'flip horizontal', flipV: 'flip vertical', rot180: 'rotate 180°', rot90cw: 'rotate 90°', rot90ccw: 'rotate 270°' }[kind])
      }
      /** F5: the old selection rides in the same history step (`selSwap`), so undo / redo restore one that matches the document size;
       * `dropSelection` (crop) ends with no selection. */
      const setCanvas = (w: number, h: number, dx: number, dy: number, label: string, dropSelection = false) => {
        const doc = get().doc
        if (!doc || w < 1 || h < 1) return
        if (transformOpen()) return
        const before = clone(doc)
        const next = clone(doc)
        next.w = w; next.h = h
        walk(next.layers, (n) => { if (n.kind === 'raster') { n.x = (n.x ?? 0) + dx; n.y = (n.y ?? 0) + dy } if (n.mask && !n.mask.linked) { n.mask.x += dx; n.mask.y += dy } })   // unlinked masks on every kind (as queue.py shifts them)
        const sel = get().selection
        let selection: LayerPixels | null = null
        if (sel && !dropSelection) { selection = new LayerPixels(w, h, true); selection.ctx.drawImage(sel.canvas, dx, dy); selection.refresh() }
        commit(next, before, label, doc.id, { selection, ...(selection ? {} : { quickMask: false }) }, undefined, sel ? { selSwap: { lp: sel } } : {})
        get().requestFit()
      }
      /** Clear the selected part (all of it without a selection) of a node's pixels or mask, one history step. Pixels go transparent —
       * with lock transparency (D50, F15) they take the background colour where they have alpha instead (source-atop: transparent
       * stays transparent, as Photoshop's Delete does); a mask takes the mask background's grey (D54). */
      const clearTarget = (n: Node, target: 'image' | 'mask', label: string): boolean => {
        const { selection, brush, pairs, pairKey, doc } = get()
        const lp = target === 'mask' ? get().masks.get(n.id) : get().pixels.get(n.id)
        if (!lp) return false
        const off = target === 'mask' ? maskOffset(n) : { x: n.x ?? 0, y: n.y ?? 0 }
        // the target's own colour pair, whichever is in the brush (D54, D294)
        const key = target === 'mask' ? maskKey(doc?.id ?? '', n.id) : 'image'
        const bgHex = key === pairKey ? brush.background : (pairs[key] ?? (target === 'mask' ? layerPair(n.mask?.default) : brush)).background
        const g = lumaOf(bgHex), fill = target === 'mask' ? `rgb(${g}, ${g}, ${g})` : bgHex
        const lockAlpha = target === 'image' && !!n.lock_alpha
        lp.beginStroke(); lp.touch(0, 0, lp.width, lp.height)
        const ctx = lp.ctx
        ctx.save()
        if (target === 'image' && !lockAlpha) {
          if (selection) { ctx.globalCompositeOperation = 'destination-out'; ctx.drawImage(selectionAlphaCanvas(selection), -off.x, -off.y) }   // alpha = selected amount
          else ctx.clearRect(0, 0, lp.width, lp.height)
        } else {
          ctx.globalCompositeOperation = lockAlpha ? 'source-atop' : 'source-over'
          if (selection) {
            const a = selectionAlphaCanvas(selection), tc = a.getContext('2d')!
            tc.globalCompositeOperation = 'source-in'; tc.fillStyle = fill; tc.fillRect(0, 0, a.width, a.height)
            ctx.drawImage(a, -off.x, -off.y)
          } else { ctx.fillStyle = fill; ctx.fillRect(0, 0, lp.width, lp.height) }
        }
        ctx.restore()
        lp.refresh(); lp.dirty = true
        get().pushHistory({ label, layerId: n.id, kind: target, tiles: lp.endStroke(), at: Date.now() })
        set({ docDirty: true, revision: get().revision + 1 })
        return true
      }
      return {
        doc: null, docDirty: false, loading: false, saving: false, error: null, activeId: null, editingMask: false,
        pairs: {}, pairKey: 'image', maskPairActive: false, maskView: 'off', maskTint: MASK_TINT, quickFrom: null,
        latched: { shift: false, ctrl: false, alt: false }, blendPreview: null, selectedIds: [], anchorId: null,
        tool: 'brush', brush: DEFAULT_BRUSH, marqueeShape: 'rect', selectionMode: 'replace', tolerance: 32, fillMode: 'solid',
        marqueeFeather: 0, marqueeStyle: 'normal', marqueeW: 16, marqueeH: 9, lassoKind: 'freehand', lassoPoly: null, quickSize: 30, quickSampleAll: false, magWidth: 10, magContrast: 10, magFrequency: 57, healSize: 40, healSampleAll: true, wandContiguous: true, wandMerged: false, wandAA: true, selModifyPx: 4, refineEdge: {}, clipboard: null, brushLine: false, pickOnce: false, editingText: null, textDefaults: { font: 'Inter', size: 48, colour: '#ffffff', weight: 'normal', italic: false, outline: null },
        zoom: 1, pan: { x: 0, y: 0 }, fitRequested: 0, overlay: true, before: false, pixelGrid: false, quickMask: false,
        history: [], future: [], renderer: '', rendererPref: 'auto', rendererEpoch: 0, cursor: null, pixels: new Map(), masks: new Map(), selection: null, revision: 0, extractor: null, lastCompare: null,
        transform: null,
        aiBatch: null, candidates: null, candPreview: null, aiPrompt: { points: [], box: null },
        previewCandidate: (id) => { if (get().candPreview !== id) set({ candPreview: id && get().candidates?.ids.includes(id) ? id : null }) },

        runAi: async (recipe, stage = false) => {
          const { doc } = get()
          const s = useSession.getState()
          if (!doc) return
          try {
            if (!(await get().sync())) return                               // D70: the job reads the open document — no .ora write, no toast
            await uploadSelection()
            // no frame yield before the post (08 planned one): fetch does not block painting, so the busy state paints while the request
            // is in flight — a yield only waited behind a busy frame (≈ 50 ms on the headed aiclick run)
            const r = await unwrap(http.POST('/documents/{doc_id}/ai', { params: { path: { doc_id: doc.id } }, body: { recipe, stage } }))
            const jobs = r.jobs
            get().awaitAi(jobs)
            s.toast(stage ? `Queued ${jobs.length} AI job${jobs.length > 1 ? 's' : ''} for later — Run now in the Dock` : `Queued ${jobs.length} AI job${jobs.length > 1 ? 's' : ''} — results arrive as layers`, 'info')
            void s.refreshAll()
          } catch (e) { s.toast(`AI job failed to start: ${(e as ApiError).detail ?? (e as Error).message}`, 'error') }
        },
        awaitAi: (jobs) => {
          const doc = get().doc
          if (!doc) return
          aiFollow = { docId: doc.id, activeId: get().activeId }          // review K116
          set({ aiBatch: jobs[0]?.batch_id ?? jobs[0]?.id ?? null, candidates: null, candPreview: null })
        },
        onDocumentChanged: (d) => {
          const doc = get().doc
          if (!doc || d.id !== doc.id) return
          if (d.selection) { void get().loadSelectionFromServer(); return }
          if (d.added?.length) void get().mergeServerLayers(d.added, d.group ?? undefined, d.shift ?? undefined)
        },
        setAiPrompt: (p) => set({ aiPrompt: { ...get().aiPrompt, ...p }, revision: get().revision + 1 }),
        loadSelectionFromServer: async (label = 'AI select') => {
          const doc = get().doc
          if (!doc) return
          try {
            const b = useSession.getState().backend!
            const res = await fetchRead(`http://${b.host}:${b.port}/documents/${doc.id}/selection`, { headers: { 'X-Loom-Token': b.token } })
            if (res.status === 404) { if (get().doc?.id === doc.id) get().deselect(); return }
            if (!res.ok) throw new Error(`selection ${res.status}`)
            const w = Number(res.headers.get('x-loom-width')), h = Number(res.headers.get('x-loom-height'))
            const bytes = new Uint8Array(await res.arrayBuffer())
            const now = get().doc                                         // F18: another document (or size) since the request
            if (!now || now.id !== doc.id || now.w !== w || now.h !== h) return
            if (transformOpen()) return                                   // F10
            const sel = LayerPixels.fromRaw(w, h, bytes, 1)
            get().editSelection(label, () => { get().selection?.destroy(); set({ selection: sel, quickMask: false }) })
            if (get().selection === sel) selectionUploaded = `${doc.id}:${selectionKey(sel)}`   // D70: it came from the server
            if (label === 'AI select' && !messages.plain) useSession.getState().toast('AI Select: selection updated', 'success')
          } catch (e) { useSession.getState().toast(`Could not load the selection: ${(e as Error).message}`, 'error') }
        },
        takeSelection: (w, h, grey, label) => {
          const doc = get().doc
          if (!doc || doc.w !== w || doc.h !== h || transformOpen()) return false
          const sel = LayerPixels.fromRaw(w, h, grey as Uint8Array<ArrayBuffer>, 1)
          get().editSelection(label, () => { get().selection?.destroy(); set({ selection: sel, quickMask: false }) })
          return true
        },
        mergeServerLayers: async (added, group, shift) => {
          const doc = get().doc
          if (!doc) return
          try {
            const server = asStack(await unwrap(http.GET('/documents/{doc_id}', { params: { path: { doc_id: doc.id } } })))
            const got = new Map<string, LayerPixels>(), gotMasks = new Map<string, LayerPixels>()        // V96: fetched aside, written into the maps of the document that is open *after* the awaits
            await Promise.all(added.map(async (lid) => {
              const lp = await fetchRaw(doc.id, lid, 'image')
              if (lp) got.set(lid, lp)
              const n = findNode(server, lid)
              if (n?.mask) { const m = await fetchRaw(doc.id, lid, 'mask'); if (m) gotMasks.set(lid, m) }
            }))
            const cur = get().doc
            if (!cur || cur.id !== doc.id) { for (const lp of [...got.values(), ...gotMasks.values()]) lp.destroy(); return }   // another document meanwhile: nothing orphaned
            const pixels = get().pixels, masks = get().masks
            for (const [lid, lp] of got) pixels.set(lid, lp)
            for (const [lid, m] of gotMasks) masks.set(lid, m)
            const before = clone(cur)
            // C20: merge the server's additions into the *local* stack instead of adopting the server's — layers added, moved or
            // renamed while the job ran survive. When outpaint grew the canvas, shift local layers like the server shifted its own.
            const next = clone(cur)
            const grown = server.w !== cur.w || server.h !== cur.h
            let dx = shift?.left ?? 0, dy = shift?.top ?? 0
            if (grown && !shift) {                                           // resync path: infer the shift from a layer both sides have
              const pair: { s: Node; l: Node }[] = []
              walk(server.layers, (s) => { const l = findNode(cur, s.id); if (s.kind === 'raster' && l?.kind === 'raster') { pair.push({ s, l }); return true } })
              if (pair[0]) { dx = (pair[0].s.x ?? 0) - (pair[0].l.x ?? 0); dy = (pair[0].s.y ?? 0) - (pair[0].l.y ?? 0) }
            }
            if (grown) {
              next.w = server.w; next.h = server.h
              if (dx || dy) walk(next.layers, (n) => { if (n.kind === 'raster') { n.x = (n.x ?? 0) + dx; n.y = (n.y ?? 0) + dy } if (n.mask && !n.mask.linked) { n.mask.x += dx; n.mask.y += dy } })   // unlinked masks on every kind (as queue.py shifts them)
            }
            const gnode = group ? findNode(server, group) : null
            const fresh = new Set(added)                                       // review K94: only what arrived — a candidate picked away (or deleted) here stays gone
            if (gnode) {
              const local = findNode(next, gnode.id)
              if (local?.children) {                                           // later candidates join the group that is already here
                const have = new Set(local.children.map((c) => c.id))
                gnode.children?.forEach((c, i) => { if (!have.has(c.id) && fresh.has(c.id)) local.children!.splice(Math.min(i, local.children!.length), 0, clone(c)) })
              } else landGroup(next, server, { ...clone(gnode), children: (gnode.children ?? []).filter((c) => fresh.has(c.id)).map((c) => clone(c)) })
            } else for (const lid of [...added].reverse()) { const n = findNode(server, lid); if (n && !findNode(next, lid)) next.layers.unshift(clone(n)) }
            next.revision = server.revision; next.saved_at = server.saved_at
            // F5: a grown canvas resamples the selection inside the same history step (the old one rides in `selSwap` for undo)
            const old = get().selection
            let selection = old, selSwap: HistoryEntry['selSwap']
            if (grown && old) { selection = new LayerPixels(server.w, server.h, true); selection.ctx.drawImage(old.canvas, dx, dy); selection.refresh(); selSwap = { lp: old } }
            if (grown && get().transform) { endTransformState(); set({ transform: null }); useSession.getState().toast('The canvas grew: the free transform was cancelled', 'info') }   // F10
            const strip = !gnode || gnode.name.startsWith('AI ')                   // D306: a picture taken apart is a group of layers to keep, not of candidates to pick from
            const ids = !strip ? [] : gnode ? findNode(next, gnode.id)?.children?.map((c) => c.id) ?? [] : added   // review K94: the group as it is here
            // review K116: the result takes the active layer only when nothing else was chosen since the job was sent (or the active one is gone)
            const was = get().activeId
            const take = !findNode(next, was) || (aiFollow?.docId === doc.id && aiFollow.activeId === was)
            if (take) aiFollow = null
            set({ doc: next, selection, candidates: ids.length > 1 ? { group: group ?? '', ids } : null, candPreview: null, ...(take ? { activeId: added[0], editingMask: false } : {}), revision: get().revision + 1 })
            get().pushHistory({ label: strip ? 'AI result' : 'take apart', layerId: added[0], kind: 'image', tiles: [], stack: before, at: Date.now(), selSwap, ...movedFrom(was) })
            if (grown) get().requestFit()
            if (ids.length < 2) useSession.getState().toast(strip ? 'AI layer added' : `${gnode.name}: ${added.length} layer${added.length === 1 ? '' : 's'}${gnode.visible ? '' : ', hidden for now'}`, 'success')   // D314: the later ones show in the strip
          } catch (e) { useSession.getState().toast(`Could not load the AI result: ${(e as Error).message}`, 'error') }
        },
        showCandidate: (id) => {
          const c = get().candidates, doc = get().doc
          if (!c?.ids.includes(id) || !doc) return
          const before = clone(doc), next = clone(doc)
          for (const x of c.ids) { const n = findNode(next, x); if (n) n.visible = x === id }
          commit(next, before, 'show another', id, { activeId: id, editingMask: false, candPreview: null })
        },
        compareMade: () => set({ candidates: madeNow(get().doc, get().activeId), candPreview: null }),
        pickCandidate: (keepId) => {
          const c = get().candidates
          const doc = get().doc
          if (!c || !doc) return
          if (keepId === null) {                                            // keep all (hidden except the visible one)
            set({ candidates: null, candPreview: null })
            return
          }
          const before = clone(doc)
          const next = clone(doc)
          const g = findNode(next, c.group)
          if (g?.children) {
            for (const ch of g.children) ch.visible = ch.id === keepId
            g.children = g.children.filter((ch) => ch.id === keepId)
            // B18: the other candidates' canvases stay in the maps for undo; gc drops them when the history entry goes
          }
          const was = get().activeId
          set({ doc: next, candidates: null, candPreview: null, activeId: keepId, docDirty: true, revision: get().revision + 1 })
          get().pushHistory({ label: 'pick candidate', layerId: keepId, kind: 'image', tiles: [], stack: before, at: Date.now(), ...movedFrom(was) })
        },

        beginTransform: (patch) => {
          const { doc, activeId, selection } = get()
          const n = findNode(doc, activeId)
          if (!doc || !n || n.locked || (n.kind !== 'raster' && n.kind !== 'group')) { useSession.getState().toast(n?.locked ? 'Layer is locked' : 'Free transform works on a pixel layer or a group', 'info'); return }
          const rasters: Node[] = []
          let locked = 0
          walk([n], (m) => { if (m.kind === 'raster' && get().pixels.has(m.id)) { if (m.locked) locked++; else rasters.push(m) } })   // F13: locked children stay put
          if (!rasters.length) { useSession.getState().toast(locked ? 'The group\'s pixel layers are all locked' : 'The group holds no pixel layers to transform', 'info'); return }
          if (rasters.some((m) => m.text)) { rasterizeFirst(rasters.map((m) => m.id), 'Free transform', () => get().beginTransform(patch)); return }   // review K64
          // the frame: the layer (the group's rasters together), cut to the selection's bounds when only selected pixels move (D58)
          let r = [Infinity, Infinity, -Infinity, -Infinity]
          for (const m of rasters) { const lp = get().pixels.get(m.id)!; r = [Math.min(r[0], m.x ?? 0), Math.min(r[1], m.y ?? 0), Math.max(r[2], (m.x ?? 0) + lp.width), Math.max(r[3], (m.y ?? 0) + lp.height)] }
          const lift = n.kind === 'raster' && !!selection
          let k: ((x: number, y: number) => number) | null = null
          endTransformState()
          if (lift) {
            const v = selectionValues(selection!)
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
            for (let y = 0; y < doc.h; y++) for (let x = 0; x < doc.w; x++) if (v[y * doc.w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
            r = [Math.max(r[0], x0), Math.max(r[1], y0), Math.min(r[2], x1 + 1), Math.min(r[3], y1 + 1)]
            if (r[2] <= r[0] || r[3] <= r[1]) { useSession.getState().toast('The selection does not cover this layer', 'info'); return }
            k = (x, y) => (x >= 0 && y >= 0 && x < doc.w && y < doc.h ? v[y * doc.w + x] / 255 : 0)
            transformSel = { nodeId: n.id, vals: v }                   // F10: apply bakes the selection the preview lifts
          }
          if (locked) useSession.getState().toast(`${locked} locked layer${locked > 1 ? 's stay' : ' stays'} in place`, 'info')
          // preview canvases (PhotoCraft transform_tex): the moving pixels with a linked mask baked in; with a selection, what stays behind
          transformPreview.clear()
          for (const m of rasters) {
            const lp = get().pixels.get(m.id)!
            const mx = m.x ?? 0, my = m.y ?? 0
            const moving = document.createElement('canvas'); moving.width = lp.width; moving.height = lp.height
            const mc = moving.getContext('2d')!
            mc.drawImage(lp.canvas, 0, 0)
            const mask = m.mask?.linked && m.mask.enabled ? get().masks.get(m.id) : undefined
            if (mask && m.mask) { const off = maskOffset(m); mc.globalCompositeOperation = 'destination-in'; mc.drawImage(maskAlphaCanvas(mask, m.mask, off.x, off.y, mx, my, lp.width, lp.height), 0, 0); mc.globalCompositeOperation = 'source-over' }
            let rest: HTMLCanvasElement | undefined
            if (k) {
              rest = document.createElement('canvas'); rest.width = lp.width; rest.height = lp.height
              const rc = rest.getContext('2d')!; rc.drawImage(moving, 0, 0)
              const a = mc.getImageData(0, 0, lp.width, lp.height), b = rc.getImageData(0, 0, lp.width, lp.height)
              for (let y = 0; y < lp.height; y++) for (let x = 0; x < lp.width; x++) { const f = k(mx + x, my + y), i = (y * lp.width + x) * 4 + 3; a.data[i] = Math.round(a.data[i] * f); b.data[i] = Math.round(b.data[i] * (1 - f)) }
              mc.putImageData(a, 0, 0); rc.putImageData(b, 0, 0)
            }
            transformPreview.set(m.id, { moving, rest, x: mx, y: my, maskBaked: !!mask })
          }
          const rect: [number, number, number, number] = [Math.round(r[0]), Math.round(r[1]), Math.round(r[2]), Math.round(r[3])]
          set({ transform: { nodeId: n.id, rect, quad: rectCorners(rect), pivot: { x: (rect[0] + rect[2]) / 2, y: (rect[1] + rect[3]) / 2 }, interp: 'bicubic', mode: 'free', selection: lift, ...patch }, tool: 'move' })
        },
        setTransform: (patch) => { const t = get().transform; if (t) set({ transform: { ...t, ...patch } }) },
        cancelTransform: () => { endTransformState(); set({ transform: null, revision: get().revision + 1 }) },
        applyTransform: () => {
          const t = get().transform
          if (!t || !findNode(get().doc, t.nodeId)) { get().cancelTransform(); return }
          if (isIdentity(t)) { get().cancelTransform(); return }
          const ok = bakeTransform(t, 'free transform')
          endTransformState()
          set({ transform: null, revision: get().revision + 1 })
          if (!ok) set({ revision: get().revision + 1 })
        },
        flipLayer: (axis) => preset(axis === 'h' ? 'flipH' : 'flipV'),
        rotateLayer: (deg) => preset(deg === 180 ? 'rot180' : deg === 90 ? 'rot90cw' : 'rot90ccw'),

        /** GPU composite vs the orchestrator's exact flatten (10 §14 item 1); the extractor hands back straight alpha on both renderers. */
        compareWithExact: async () => {
          if (!(await get().sync())) return null                          // D70: the exact flatten reads the open document
          const { doc, extractor } = get()
          const c = doc && extractor ? extractor() : null
          if (!doc || !c) return null
          try {
            const img = c.getContext('2d')!.getImageData(0, 0, doc.w, doc.h)
            const b = useSession.getState().backend!
            const res = await fetchRead(`http://${b.host}:${b.port}/documents/${doc.id}/compare?w=${doc.w}&h=${doc.h}`,
              { method: 'POST', headers: { 'X-Loom-Token': b.token, 'Content-Type': 'application/octet-stream' }, body: img.data as BodyInit })
            if (!res.ok) throw new Error(`${res.status} ${await res.text()}`)
            const r = await res.json() as CompareResult
            set({ lastCompare: r })
            useSession.getState().toast(`Preview vs exact: mean ${r.rgb_mean.toFixed(2)} · p99 ${r.rgb_p99} · max ${r.rgb_max} (0–255)`, r.rgb_p99 <= 2 ? 'success' : 'info')
            return r
          } catch (e) { useSession.getState().toast(`Compare failed: ${(e as Error).message}`, 'error'); return null }
        },

        // ---- documents -----------------------------------------------------------------------------
        leaveDocument: async () => {
          const st = get()
          if (!st.doc || (!st.docDirty && !fileDirty)) return true
          if (await st.save({ quiet: true })) return true
          return useSession.getState().askConfirm({ title: 'Leave without saving?', text: `“${st.doc.name}” could not be saved — leaving it loses the latest changes.`,
            okLabel: 'Leave without saving', danger: true })
        },
        openDocument: async (id) => {
          if (get().doc && get().doc!.id !== id && !(await get().leaveDocument())) return   // K6: never dropped without being saved or asked
          get().closeDocument()
          const seq = ++openSeq
          set({ loading: true, error: null })
          try {
            const doc = asStack(await unwrap(http.GET('/documents/{doc_id}', { params: { path: { doc_id: id } } })))
            const listed = (await unwrap(http.GET('/documents'))).items.find((d) => d.id === id)   // K6: the server's open copy may be ahead of its .ora
            const pixels = new Map<string, LayerPixels>(); const masks = new Map<string, LayerPixels>()
            const rasters: Node[] = []; const masked: Node[] = []
            walk(doc.layers, (n) => { if (n.kind === 'raster') rasters.push(n); if (n.mask) masked.push(n) })   // masks sit on any node kind
            await Promise.all([
              ...rasters.map(async (n) => { const lp = await fetchRaw(id, n.id, 'image'); if (lp) pixels.set(n.id, lp) }),
              ...masked.map(async (n) => { const m = await fetchRaw(id, n.id, 'mask'); if (m) masks.set(n.id, m) }),
            ])
            if (seq !== openSeq) { pixels.forEach((p) => p.destroy()); masks.forEach((p) => p.destroy()); return }   // C31: another document was opened meanwhile
            const first = rasters[0]?.id ?? null
            endTransformState()
            fileDirty = !!listed?.dirty; selectionUploaded = `${doc.id}:none`   // D70 / K6: in sync with its .ora unless the server's open copy is ahead
            set({ doc, pixels, masks, activeId: first, editingMask: false, docDirty: false, history: [], future: [], selection: null, quickMask: false, candidates: null, candPreview: null, transform: null, revision: get().revision + 1,
              lassoPoly: null, aiPrompt: { points: [], box: null }, selectedIds: first ? [first] : [], anchorId: first, blendPreview: null })   // F17: nothing of the last document's gestures
            get().requestFit()
          } catch (e) { if (seq === openSeq) set({ error: (e as ApiError).detail ?? (e as Error).message }) }
          finally { if (seq === openSeq) set({ loading: false }) }
        },
        openFromAsset: async (assetId) => {
          const s = useSession.getState()
          try {
            const existing = (await unwrap(http.GET('/documents'))).items.find((d) => d.source_asset_id === assetId)
            const doc = existing ?? asStack(await unwrap(http.POST('/documents', { body: { from_asset: assetId } })))
            navigate({ suite: 'edit' })
            await get().openDocument(doc.id)
            if (!messages.plain) s.toast(existing ? 'Opened the asset\'s document' : 'Document created from the asset', 'success')
          } catch (e) { s.toast(`Open in Edit failed: ${(e as ApiError).detail ?? e}`, 'error') }
        },
        /** A Catalogue asset dropped on an open document becomes a new raster layer above the active one (10 §7 import). */
        addLayerFromAsset: async (assetId) => {
          const doc = get().doc
          if (!doc) { await get().openFromAsset(assetId); return }
          try {
            const b = useSession.getState().backend!
            const res = await fetchRead(`http://${b.host}:${b.port}/assets/${assetId}/file`, { headers: { 'X-Loom-Token': b.token } })
            if (!res.ok) throw new Error(`asset ${res.status}`)
            const bmp = await createImageBitmap(await res.blob())
            const node = get().addLayer('raster', { name: `import ${assetId.slice(-6)}`, lineage_asset_id: assetId, x: 0, y: 0, w: bmp.width, h: bmp.height })
            if (!node) return
            const lp = LayerPixels.fromImage(bmp); lp.dirty = true
            get().pixels.get(node.id)?.destroy(); get().pixels.set(node.id, lp)
            set({ revision: get().revision + 1 })
            useSession.getState().toast('Asset added as a layer', 'success')
          } catch (e) { useSession.getState().toast(`Could not add the asset: ${(e as Error).message}`, 'error') }
        },
        newDocument: async (w, h, name) => {
          if (!(await get().leaveDocument())) return                       // K6
          try {
            const doc = asStack(await unwrap(http.POST('/documents', { body: { w, h, name: name ?? 'Untitled', background: 'transparent' } })))
            await get().openDocument(doc.id)
            get().addLayer('raster', { name: 'Layer 1' })
            set({ history: [], future: [] })
          } catch (e) { useSession.getState().toast(`New document failed: ${(e as ApiError).detail ?? e}`, 'error') }
        },
        closeDocument: () => {
          releaseEntries([...get().history, ...get().future])              // B19: swapped-out transform canvases
          get().pixels.forEach((p) => p.destroy()); get().masks.forEach((p) => p.destroy()); get().selection?.destroy()
          endTransformState()                                              // F16
          // F17: an open polygon, the AI prompt and the layer selection belong to the closed document (the magnetic lasso resets
          // itself on a document change: smartselect/magnetic.ts subscribes)
          set({ doc: null, pixels: new Map(), masks: new Map(), selection: null, quickMask: false, activeId: null, history: [], future: [], docDirty: false, error: null, candidates: null, candPreview: null, transform: null,
            lassoPoly: null, aiPrompt: { points: [], box: null }, selectedIds: [], anchorId: null, blendPreview: null })
        },
        listDocuments: async () => (await unwrap(http.GET('/documents'))).items,
        deleteDocument: async (id) => {
          if (get().doc?.id === id) get().closeDocument()
          await unwrap(http.DELETE('/documents/{doc_id}', { params: { path: { doc_id: id } } }))
          useSession.getState().toast('Document deleted', 'info')
        },

        sync: async () => {
          while (flushing) await flushing.catch(() => false)               // one flight at a time; a later call syncs what came after (and retries a failed one)
          const run = async (): Promise<boolean> => {
          const { doc, pixels, masks } = get()
          if (!doc) return false
          const layerDirty = [...pixels.values(), ...masks.values()].some((lp) => lp.dirty)
          if (!get().docDirty && !layerDirty) { await uploadSelection(); return true }   // D70 fast path: at most a changed selection
          // B14: clear the flags *before* the uploads — a stroke that lands meanwhile re-dirties the document and its
          // layer and rides the next sync; a failure below puts the document flag back
          set({ docDirty: false })
          try {
            type Reply = DocumentStack & { missing_pixels: string[]; missing_masks: string[] }
            const put = async (s: DocumentStack): Promise<Reply> => {
              const r = await unwrap(http.PUT('/documents/{doc_id}', { params: { path: { doc_id: doc.id } }, body: asBody(s) }))
              return { ...asStack(r), missing_pixels: r.missing_pixels, missing_masks: r.missing_masks }
            }
            let stack = doc
            let server: Reply
            try { server = await put(stack) }
            catch (e) {
              if (!(e instanceof ApiError) || e.status !== 409) throw e
              await get().resync()                                 // C1: an AI result landed since this stack's revision — merge it, then save the merged stack
              const merged = get().doc
              if (!merged || merged.id !== doc.id) return false
              stack = merged
              server = await put(stack)
            }
            const rasters = new Set<string>(), masked = new Set<string>()
            walk(stack.layers, (n) => { if (n.kind === 'raster') rasters.add(n.id); if (n.mask) masked.add(n.id) })
            const cur0 = get().doc                                 // the server is at the PUT's revision now: the next PUT builds on it
            if (cur0 && cur0.id === doc.id) set({ doc: { ...cur0, revision: server.revision } })
            const jobs: (() => Promise<void>)[] = []
            const queue = (map: Map<string, LayerPixels>, kind: 'image' | 'mask', inStack: Set<string>, missing: string[] | undefined) => {
              const need = new Set(missing ?? [])
              for (const [lid, lp] of map) {
                if (!inStack.has(lid)) continue                      // B12: deleted here (kept for undo) and dropped by the server
                if (!lp.dirty && !need.has(lid)) continue            // B15: the server has no bytes for it → upload even when clean
                lp.dirty = false
                jobs.push(async () => { try { await putRaw(doc.id, lid, kind, lp) } catch (e) { lp.dirty = true; throw e } })
              }
            }
            queue(pixels, 'image', rasters, server.missing_pixels)
            queue(masks, 'mask', masked, server.missing_masks)
            const lanes = Array.from({ length: Math.min(2, jobs.length) }, async () => { for (let j = jobs.shift(); j; j = jobs.shift()) await j() })   // D70: two at a time
            await Promise.all(lanes)
            fileDirty = true
            await uploadSelection()                                // D70: the selection rides the flush (versioned: skipped when unchanged)
            return true
          } catch (e) {
            set({ docDirty: true })
            throw e
          }
          }
          flushing = run()
          try { return await flushing } finally { flushing = null }
        },
        save: async (opts = {}) => {
          const { doc } = get()
          if (!doc) return false
          set({ saving: true })
          try {
            if (!(await get().sync())) return false
            if (fileDirty) {                                         // D70: the .ora is written only when it lags the open document
              const saved = asStack(await unwrap(http.POST('/documents/{doc_id}/save', { params: { path: { doc_id: doc.id } } })))
              fileDirty = false
              const cur = get().doc
              if (cur && cur.id === doc.id) set({ doc: { ...cur, saved_at: saved.saved_at, revision: saved.revision } })
            }
            if (!opts.quiet) useSession.getState().toast('Saved', 'success')
            return true
          } catch (e) {
            useSession.getState().toast(`Save failed: ${(e as ApiError).detail ?? (e as Error).message}`, 'error')
            return false
          } finally { set({ saving: false }) }
        },
        resync: async () => {
          // B21: after a WebSocket reconnect, layers an AI job added while we were offline are merged like a live event
          const doc = get().doc
          if (!doc) return
          try {
            const server = asStack(await unwrap(http.GET('/documents/{doc_id}', { params: { path: { doc_id: doc.id } } })))
            const local = new Set<string>(); walk(doc.layers, (n) => { local.add(n.id) })
            const added: string[] = []
            walk(server.layers, (n) => { if (n.kind === 'raster' && !local.has(n.id)) added.push(n.id) })
            if (!added.length) {                                   // nothing new: just take the server's revision so the next save is accepted
              const cur = get().doc
              if (cur && cur.id === doc.id && cur.revision !== server.revision) set({ doc: { ...cur, revision: server.revision } })
              return
            }
            const found: { id?: string } = {}
            walk(server.layers, (t) => { if (t.kind === 'group' && t.children?.some((c) => added.includes(c.id))) { found.id = t.id; return true } })   // D306: the parts of a layer in a group stand in that group
            const group = found.id
            await get().mergeServerLayers(added, group)
          } catch { /* the next event or save reconciles */ }
        },
        saveVersion: async (o = {}) => {
          const { doc } = get()
          if (!doc) return null
          if (!(await get().save({ quiet: true }))) return null       // the flatten runs on the saved document
          try {
            const r = await unwrap(http.POST('/documents/{doc_id}/flatten', { params: { path: { doc_id: doc.id } }, body: { to_catalogue: true, reuse_unchanged: true } }))
            if (!('asset' in r)) return null
            const id = r.asset.id
            for (const fn of versionSaved) fn(id, doc.layers)
            if (o.forShot) {
              const f = o.forShot
              await unwrap(http.POST('/story/shots/{sid}/versions/{vid}/take', { params: { path: { sid: f.shot_id, vid: f.version } }, body: { kind: 'image', id, use: true } }))
              useSession.getState().toast(`Saved · ${r.reused ? 'unchanged, the same version' : 'a new version'} is ${f.name}'s frame now`, 'success')
            } else useSession.getState().toast(r.reused ? 'Saved · unchanged since the last version (no new one in the Bin)' : 'Saved · a new version in the Bin', 'success')
            return id
          } catch (e) { useSession.getState().toast(`Save failed: ${(e as ApiError).detail ?? e}`, 'error'); return null }
        },
        exportPng: async () => {
          const { doc } = get()
          if (!doc) return
          if (!(await get().save())) return
          const b = useSession.getState().backend!
          const res = await fetchRead(`http://${b.host}:${b.port}/documents/${doc.id}/export`, { method: 'POST', headers: { 'X-Loom-Token': b.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ format: 'png' }) })
          if (!res.ok) { useSession.getState().toast(`Export failed: ${res.status}`, 'error'); return }
          download(await res.blob(), `${doc.name}.png`)
        },
        exportPsd: async () => {
          const { doc, pixels, masks, extractor } = get()
          if (!doc) return
          try {
            const { buildPsd } = await import('./psdExport')
            const merged = extractor?.() ?? undefined
            const { bytes, skipped, approximate } = buildPsd(doc, pixels, masks, merged)
            download(new Blob([bytes], { type: 'image/vnd.adobe.photoshop' }), `${doc.name}.psd`)
            const notes = [
              skipped.length ? `${skipped.length} filter layer${skipped.length > 1 ? 's' : ''} skipped (Photoshop has no filter layers; the merged image includes them): ${skipped.join(', ')}` : '',
              approximate.length ? `Photoshop renders ${approximate.join(', ')} with its own maths, slightly differently` : '',
            ].filter(Boolean)
            useSession.getState().toast(notes.length ? `PSD written. ${notes.join('. ')}` : 'PSD written', notes.length ? 'info' : 'success')
          } catch (e) { useSession.getState().toast(`PSD export failed: ${(e as Error).message}`, 'error') }
        },

        // ---- tools / view ------------------------------------------------------------------------
        setTool: (tool) => set({ tool }),
        setBrush: (p) => set({ brush: { ...get().brush, ...p } }),
        brushPresets: [],
        saveBrushPreset: (name) => { const b = get().brush; const p: BrushPreset = { name, size: b.size, hardness: b.hardness, opacity: b.opacity, flow: b.flow, spacing: b.spacing, smoothing: b.smoothing }
          set({ brushPresets: [...get().brushPresets.filter((x) => x.name !== name), p] }) },
        deleteBrushPreset: (name) => set({ brushPresets: get().brushPresets.filter((x) => x.name !== name) }),
        applyBrushPreset: (p) => set({ brush: { ...get().brush, size: p.size, hardness: p.hardness, opacity: p.opacity, flow: p.flow, spacing: p.spacing, smoothing: p.smoothing } }),
        setView: (p) => {
          const { quickMask, selection } = get()
          set(p)
          if (!quickMask || p.quickMask !== false || !selection) return
          // V90, D294: leaving the quick mask with nothing in it leaves no selection — an undo step, for the strokes before it are steps too
          const v = selectionValues(selection), full = quickStart(get().maskTint) === 255
          if (v.some((x) => x) && !(full && v.every((x) => x === 255))) return
          set({ selection: null })
          get().pushHistory({ label: 'leave quick mask', layerId: 'selection', kind: 'image', tiles: [], at: Date.now(), selSwap: { lp: selection }, quick: true })
        },
        requestFit: () => set({ fitRequested: get().fitRequested + 1 }),
        zoomTo: (z) => {
          const { doc, zoom, pan } = get()
          z = Math.max(0.02, Math.min(64, z))
          if (!doc) { set({ zoom: z }); return }
          const cx = pan.x + (doc.w / 2) * zoom, cy = pan.y + (doc.h / 2) * zoom
          set({ zoom: z, pan: { x: cx - (doc.w / 2) * z, y: cy - (doc.h / 2) * z } })
        },
        setRenderer: (renderer) => set({ renderer }),
        setRendererPref: (p) => set({ rendererPref: p, rendererEpoch: get().rendererEpoch + 1 }),   // the canvas remounts on the epoch
        setCursor: (cursor) => set({ cursor }),
        setExtractor: (extractor) => set({ extractor }),

        // ---- stack -----------------------------------------------------------------------------------
        setActive: (id, mask) => {
          if (mask && get().quickMask) get().setView({ quickMask: false })   // D294: one mask in hand at a time
          const n = findNode(get().doc, id)
          const editing = !!n?.mask && (mask ?? (n.kind === 'adjustment' || n.kind === 'filter' ? true : get().editingMask))
          set({ activeId: id, editingMask: editing, ...(editing && (mask || !get().editingMask) ? maskTool(get().tool, !!mask) : {}),
            ...(id && get().selectedIds.includes(id) ? {} : { selectedIds: id ? [id] : [], anchorId: id }) })
        },
        selectLayer: (id, how = 'replace') => {
          const { doc, activeId } = get()
          if (!doc || !findNode(doc, id)) return
          const cur = activeId && get().selectedIds.includes(activeId) ? get().selectedIds : activeId ? [activeId] : []
          if (how === 'toggle' && cur.includes(id)) {
            if (cur.length < 2) return                                   // the selection keeps at least the clicked layer
            const next = cur.filter((x) => x !== id)
            set({ selectedIds: next, anchorId: id })
            if (activeId === id) get().setActive(next[next.length - 1])
            return
          }
          if (how === 'toggle') { set({ selectedIds: [...cur, id], anchorId: id }); get().setActive(id); return }
          if (how === 'range') {
            const order = walkOrder(doc), a = order.indexOf(get().anchorId ?? activeId ?? id), b = order.indexOf(id)
            const [i, j] = a < 0 ? [b, b] : [Math.min(a, b), Math.max(a, b)]
            set({ selectedIds: order.slice(i, j + 1) })
            get().setActive(id)
            return
          }
          set({ selectedIds: [id], anchorId: id })
          get().setActive(id)
        },
        targetIds: () => {
          const { doc, activeId, selectedIds } = get()
          if (!doc || !activeId) return []
          const sel = selectedIds.filter((x) => findNode(doc, x))
          const ids = sel.length > 1 && sel.includes(activeId) ? sel : [activeId]
          const order = walkOrder(doc)
          return topLevel(doc, ids).sort((p, q) => order.indexOf(p) - order.indexOf(q))
        },
        deleteNodes: (ids) => {
          const doc = get().doc
          if (!doc || !ids.length) return
          if (ids.length === 1) { get().deleteNode(ids[0]); return }
          const before = clone(doc)
          const next = clone(doc)
          const order = walkOrder(doc), gone = new Set(ids)
          const firstAt = Math.min(...ids.map((x) => order.indexOf(x)))
          for (const id of ids) { const p = findParent(next, id); if (p) p.list.splice(p.index, 1) }
          const left = walkOrder(next)
          const nextActive = order.slice(firstAt).find((x) => !gone.has(x) && left.includes(x)) ?? left[0] ?? null
          commit(next, before, `delete ${ids.length} layers`, ids[0], { activeId: nextActive, editingMask: false, selectedIds: nextActive ? [nextActive] : [], anchorId: nextActive })
        },
        duplicateNodes: (ids) => {
          const doc = get().doc
          if (!doc || !ids.length) return
          const before = clone(doc)
          const next = clone(doc)
          const copies: string[] = []
          for (const id of ids) {
            const p = findParent(next, id)
            if (!p) continue
            const c = copyNode(p.list[p.index], get().pixels, get().masks, ids.length === 1)
            p.list.splice(p.index, 0, c)                               // above its original
            copies.push(c.id)
          }
          const act = copies[ids.indexOf(get().activeId ?? '')] ?? copies[0]
          commit(next, before, ids.length > 1 ? `duplicate ${ids.length} layers` : 'duplicate layer', act, { activeId: act, selectedIds: copies, anchorId: act, editingMask: false })
        },
        groupNodes: (idsIn) => {
          const doc = get().doc
          if (!doc || !idsIn.length) return
          const order = walkOrder(doc)
          const ids = topLevel(doc, idsIn).sort((p, q) => order.indexOf(p) - order.indexOf(q))
          const before = clone(doc)
          const next = clone(doc)
          const nodes = ids.map((x) => findNode(next, x)).filter(Boolean) as Node[]
          const group: Node = { kind: 'group', id: newId('grp'), name: 'Group', opacity: 1, blend: 'normal', visible: true, locked: false, clip: false, mask: null, passthrough: true, children: nodes }
          const top = findParent(next, ids[0])!
          top.list.splice(top.index, 1, group)                           // the group takes the topmost layer's place
          // the others leave their old places (the walk skips the new group, which now holds them)
          const strip = (list: Node[]) => { for (let i = list.length - 1; i >= 0; i--) { const n = list[i]; if (n === group) continue; if (ids.includes(n.id)) list.splice(i, 1); else if (n.children) strip(n.children) } }
          strip(next.layers)
          commit(next, before, ids.length > 1 ? `group ${ids.length} layers` : 'group', group.id, { activeId: group.id, selectedIds: [group.id], anchorId: group.id, editingMask: false })
        },
        ungroupNode: (id) => {
          const doc = get().doc
          const g = findNode(doc, id)
          if (!doc || !g || g.kind !== 'group') return
          const before = clone(doc)
          const next = clone(doc)
          const p = findParent(next, id)!
          const kids = p.list[p.index].children ?? []
          p.list.splice(p.index, 1, ...kids)
          const ids = kids.map((k) => k.id)
          commit(next, before, 'ungroup', id, { activeId: ids[0] ?? null, selectedIds: ids, anchorId: ids[0] ?? null, editingMask: false })
        },
        mergeNodes: (ids) => {
          const doc = get().doc
          if (!doc || !ids.length) return
          if (ids.length === 1) { get().mergeDown(ids[0]); return }
          const nodes = ids.map((x) => findNode(doc, x)).filter(Boolean) as Node[]
          if (nodes.some((n) => n.kind !== 'raster')) { useSession.getState().toast('Merge layers merges raster layers only — rasterise or deselect the others', 'info'); return }
          const shown = nodes.filter((n) => n.visible)                   // hidden layers are discarded (Photoshop, PhotoCraft)
          if (!shown.length) { useSession.getState().toast('All the selected layers are hidden', 'info'); return }
          const base = shown[shown.length - 1]                            // the bottom visible layer keeps its place and id
          const x0 = Math.min(...shown.map((n) => n.x ?? 0)), y0 = Math.min(...shown.map((n) => n.y ?? 0))
          const x1 = Math.max(...shown.map((n) => (n.x ?? 0) + (n.w ?? 0))), y1 = Math.max(...shown.map((n) => (n.y ?? 0) + (n.h ?? 0)))
          const out = new LayerPixels(x1 - x0, y1 - y0)
          for (const n of [...shown].reverse()) {                        // bottom to top, isolated (like merge down: canvas blends)
            const lp = get().pixels.get(n.id)
            if (!lp) continue
            let src: HTMLCanvasElement = lp.canvas
            const m = n.mask?.enabled ? get().masks.get(n.id) : undefined
            if (m && n.mask) {
              const tmp = document.createElement('canvas'); tmp.width = lp.width; tmp.height = lp.height
              const tc = tmp.getContext('2d')!
              tc.drawImage(lp.canvas, 0, 0); tc.globalCompositeOperation = 'destination-in'
              const off = maskOffset(n)
              tc.drawImage(maskAlphaCanvas(m, n.mask, off.x, off.y, n.x ?? 0, n.y ?? 0, lp.width, lp.height), 0, 0)
              src = tmp
            }
            out.ctx.save()
            out.ctx.globalAlpha = n.opacity * (n.fill ?? 1)
            out.ctx.globalCompositeOperation = n === base ? 'source-over' : canvasBlend(n.blend)
            out.ctx.drawImage(src, (n.x ?? 0) - x0, (n.y ?? 0) - y0)
            out.ctx.restore()
          }
          out.refresh(); out.dirty = true
          const before = clone(doc)
          const next = clone(doc)
          for (const n of nodes) if (n.id !== base.id) { const p = findParent(next, n.id); if (p) p.list.splice(p.index, 1) }
          // review K64: the merged pixels are no text — the base's block goes (a later Edit text… re-rasterised the merge away)
          walk(next.layers, (n) => { if (n.id === base.id) { Object.assign(n, { x: x0, y: y0, w: x1 - x0, h: y1 - y0, opacity: 1, fill: 1, blend: 'normal', mask: null, clip: false, name: nodes[0].name, text: null }); return true } })
          const old = get().pixels.get(base.id)!, oldMask = base.mask ? get().masks.get(base.id) ?? null : null
          get().pixels.set(base.id, out)
          const was = get().activeId
          set({ doc: next, activeId: base.id, selectedIds: [base.id], anchorId: base.id, editingMask: false, docDirty: true, revision: get().revision + 1 })
          get().pushHistory({ label: `merge ${nodes.length} layers`, layerId: base.id, kind: 'image', tiles: [], stack: before, at: Date.now(), swap: { layerId: base.id, lp: old, mask: oldMask }, ...movedFrom(was) })
        },
        flattenImage: async () => {
          const doc0 = get().doc
          const why = flattenBlocker(doc0)
          if (!doc0 || why) { if (doc0) useSession.getState().toast(`Nothing to flatten: ${why}`, 'info'); return }
          if (transformOpen()) return
          const head = () => get().history[get().history.length - 1]
          try {
            if (!(await get().sync())) return                          // D70: the server's open document = what is on screen
            const mark = head()
            const b = useSession.getState().backend!
            const res = await fetchRead(`http://${b.host}:${b.port}/documents/${doc0.id}/export`, { method: 'POST', headers: { 'X-Loom-Token': b.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ format: 'raw' }) })
            if (!res.ok) throw new Error(`${res.status} ${await res.text()}`)
            const w = Number(res.headers.get('x-loom-width')), h = Number(res.headers.get('x-loom-height'))
            const bytes = new Uint8Array(await res.arrayBuffer())
            const doc = get().doc
            // an edit (or another document) while the flatten was fetched: what came back is not what is on screen now
            if (!doc || doc.id !== doc0.id || head() !== mark || get().docDirty || w !== doc.w || h !== doc.h) { useSession.getState().toast('The document changed while flattening — try again', 'info'); return }
            const next = flattenedStack(doc, newId('lyr'))
            const lp = LayerPixels.fromRaw(w, h, bytes, 4); lp.dirty = true
            const id = next.layers[0].id
            get().pixels.set(id, lp)                                   // the old layers' canvases stay in the maps for undo (gcPixels keeps what a stack names)
            const { layers, hidden } = flattenCounts(doc)
            commit(next, clone(doc), 'flatten image', id, { activeId: id, selectedIds: [id], anchorId: id, editingMask: false, candidates: null, candPreview: null, blendPreview: null })
            useSession.getState().toast(`Flattened ${layers} layer${layers === 1 ? '' : 's'} into "${next.layers[0].name}"${hidden ? ` (${hidden} hidden discarded)` : ''}`, 'success', () => get().undo())
          } catch (e) { useSession.getState().toast(`Flatten failed: ${(e as ApiError).detail ?? (e as Error).message}`, 'error') }
        },
        setPropsFor: (ids, patch, label) => {
          const doc = get().doc
          if (!doc || !ids.length) return
          const before = clone(doc)
          const next = clone(doc)
          const set1 = new Set(ids)
          walk(next.layers, (n) => { if (set1.has(n.id)) Object.assign(n, patch) })
          commit(next, before, label, ids[0])
        },
        moveNodesTo: (ids, targetId, where, copy = false) => {
          const doc = get().doc
          if (!doc || !ids.length) return
          const moving = topLevel(doc, ids)
          if (moving.includes(targetId) && (!copy || where === 'into')) return     // dropped on itself
          // the destination (the group for 'into', else the target's parent) and its ancestors must not be among the moved layers
          const pm = parentMap(doc)
          for (let p = where === 'into' ? targetId : pm.get(targetId) ?? null; p; p = pm.get(p) ?? null) {
            if (moving.includes(p)) { useSession.getState().toast('A group cannot go inside itself', 'info'); return }
          }
          const before = clone(doc)
          const next = clone(doc)
          let nodes = moving.map((x) => findNode(next, x)!).filter(Boolean)
          if (copy) nodes = nodes.map((n) => copyNode(n, get().pixels, get().masks, false))
          else for (const id of moving) { const p = findParent(next, id); if (p) p.list.splice(p.index, 1) }
          const t = findNode(next, targetId), tp = findParent(next, targetId)
          if (!t || !tp) return
          if (where === 'into' && t.kind === 'group') t.children = [...nodes, ...(t.children ?? [])]
          else tp.list.splice(where === 'above' ? tp.index : tp.index + 1, 0, ...nodes)
          const ids2 = nodes.map((n) => n.id)
          commit(next, before, copy ? (ids2.length > 1 ? `duplicate ${ids2.length} layers` : 'duplicate layer') : 'reorder layers', ids2[0],
            copy ? { activeId: ids2[0], selectedIds: ids2, anchorId: ids2[0] } : {})
        },
        updateNode: (id, patch, label, coalesce) => {
          const doc = get().doc
          if (!doc) return
          const t = get().transform
          if (t && ('x' in patch || 'y' in patch)) {                       // review K116: a layer under an open free transform moves with the box only
            let inside = false
            const root = findNode(doc, t.nodeId)
            if (root) walk([root], (m) => { if (m.id === id) { inside = true; return true } })
            if (inside) { transformOpen(); return }
          }
          const before = clone(doc)
          const next = clone(doc)
          walk(next.layers, (n) => { if (n.id === id) { Object.assign(n, wholePixels(patch)); return true } })
          if (label) commit(next, before, label, id, {}, coalesce)
          else set({ doc: next, docDirty: true, revision: get().revision + 1 })
        },
        addLayer: (kind = 'raster', extra = {}) => {
          const doc = get().doc
          if (!doc) return null
          const before = clone(doc)
          const type = extra.type ?? (kind === 'adjustment' ? 'levels' : 'gaussian_blur')
          const node: Node = { kind, id: newId('lyr'), name: extra.name ?? (kind === 'raster' ? `Layer ${countRasters(doc) + 1}` : kind === 'group' ? 'Group' : typeLabel(type)),
            opacity: 1, blend: 'normal', visible: true, locked: false, clip: false, mask: null, ...(kind === 'raster' ? { x: 0, y: 0, w: doc.w, h: doc.h, fill: 1 } : {}),
            ...(kind === 'group' ? { passthrough: true, children: [] } : {}), ...(kind === 'adjustment' ? { type, params: extra.params ?? clone(ADJUSTMENT_DEFAULTS[type] ?? {}) } : {}),
            ...(kind === 'filter' ? { type, params: extra.params ?? clone(FILTER_DEFAULTS[type] ?? {}) } : {}), ...extra }
          const next = clone(doc)
          const at = get().activeId ? findParent(next, get().activeId!) : null
          if (at) at.list.splice(at.index, 0, node); else next.layers.unshift(node)
          if (kind === 'raster') { const lp = new LayerPixels(doc.w, doc.h); lp.dirty = true; get().pixels.set(node.id, lp) }
          commit(next, before, `add ${node.name}`, node.id, { activeId: node.id, editingMask: false })
          return node
        },
        addOnTop: (steps, label, prefix) => {
          const doc = get().doc
          if (!doc || !steps.length || transformOpen()) return 0
          const before = clone(doc), next = clone(doc)
          const nodes = steps.map((s): Node => ({ kind: 'adjustment', id: `${prefix}${newId('lyr')}`, name: s.name, type: s.type, params: clone(s.params), opacity: s.opacity, blend: 'normal', visible: true, locked: false, clip: false, mask: null }))
          next.layers.unshift(...nodes.reverse())
          commit(next, before, label, next.layers[0].id, { activeId: next.layers[0].id, editingMask: false })
          return nodes.length
        },
        deleteNode: (id) => {
          const doc = get().doc
          if (!doc) return
          const before = clone(doc)
          const next = clone(doc)
          const p = findParent(next, id)
          if (!p) return
          p.list.splice(p.index, 1)
          const nextActive = p.list[p.index]?.id ?? p.list[p.index - 1]?.id ?? next.layers[0]?.id ?? null
          commit(next, before, 'delete layer', id, { activeId: nextActive, editingMask: false })
        },
        duplicateNode: (id) => {
          const doc = get().doc
          const n = findNode(doc, id)
          if (!doc || !n) return
          const before = clone(doc)
          const copy: Node = { ...clone(n), id: newId('lyr'), name: `${n.name} copy` }
          if (n.kind === 'raster') { const src = get().pixels.get(id); if (src) { const lp = new LayerPixels(src.width, src.height); lp.ctx.drawImage(src.canvas, 0, 0); lp.refresh(); lp.dirty = true; get().pixels.set(copy.id, lp) } }
          if (n.mask) { const m = get().masks.get(id); if (m) { const lp = new LayerPixels(m.width, m.height, true); lp.ctx.drawImage(m.canvas, 0, 0); lp.refresh(); lp.dirty = true; get().masks.set(copy.id, lp) } }
          const next = clone(doc)
          const p = findParent(next, id)!
          p.list.splice(p.index, 0, copy)
          commit(next, before, 'duplicate layer', copy.id, { activeId: copy.id })
        },
        moveNode: (id, dir) => {
          const doc = get().doc
          if (!doc) return
          const before = clone(doc)
          const next = clone(doc)
          const p = findParent(next, id)
          if (!p) return
          const j = dir === 'up' ? p.index - 1 : p.index + 1
          if (j < 0 || j >= p.list.length) return
          const [n] = p.list.splice(p.index, 1); p.list.splice(j, 0, n)
          commit(next, before, `move layer ${dir}`, id)
        },
        mergeDown: (id) => {
          const doc = get().doc
          if (!doc) return
          const p = findParent(doc, id)
          if (!p || p.index + 1 >= p.list.length) return
          const top = p.list[p.index], below = p.list[p.index + 1]
          if (top.kind !== 'raster' || below.kind !== 'raster') { useSession.getState().toast('Merge down needs two raster layers', 'info'); return }
          if (below.locked) { useSession.getState().toast(`“${below.name}” is locked — unlock it to merge into it`, 'info'); return }   // K7
          if (!top.visible) { useSession.getState().toast(`“${top.name}” is hidden — show it to merge it down`, 'info'); return }
          const a = get().pixels.get(top.id), b = get().pixels.get(below.id)
          if (!a || !b) return
          // K7: the result covers both layers (it was drawn into the lower layer's own canvas, cropping the top to it); the lower layer
          // keeps its own opacity, blend and mask — the top is drawn into it with its own
          const ax = top.x ?? 0, ay = top.y ?? 0, bx = below.x ?? 0, by = below.y ?? 0
          const x0 = Math.min(ax, bx), y0 = Math.min(ay, by)
          const x1 = Math.max(ax + a.width, bx + b.width), y1 = Math.max(ay + a.height, by + b.height)
          const out = new LayerPixels(x1 - x0, y1 - y0)
          out.ctx.drawImage(b.canvas, bx - x0, by - y0)
          out.ctx.save()
          out.ctx.globalAlpha = top.opacity * (top.fill ?? 1)
          out.ctx.globalCompositeOperation = canvasBlend(top.blend)
          const m = top.mask?.enabled ? get().masks.get(top.id) : undefined
          if (m) {
            // apply the mask to a copy of the top layer first
            const tmp = document.createElement('canvas'); tmp.width = a.width; tmp.height = a.height
            const tc = tmp.getContext('2d')!
            tc.drawImage(a.canvas, 0, 0)
            tc.globalCompositeOperation = 'destination-in'
            const off = maskOffset(top)
            tc.drawImage(maskAlphaCanvas(m, top.mask!, off.x, off.y, ax, ay, a.width, a.height), 0, 0)   // D52 / D54: as it renders
            out.ctx.drawImage(tmp, ax - x0, ay - y0)
          } else out.ctx.drawImage(a.canvas, ax - x0, ay - y0)
          out.ctx.restore()
          out.refresh(); out.dirty = true
          const before = clone(doc)
          const next = clone(doc)
          findParent(next, id)!.list.splice(p.index, 1)
          walk(next.layers, (n) => {
            if (n.id !== below.id) return
            n.x = x0; n.y = y0; n.w = x1 - x0; n.h = y1 - y0
            if (n.mask?.linked) { n.mask.x += bx - x0; n.mask.y += by - y0 }   // a linked mask stays where it was on the canvas
            if (n.text) n.text = null                                    // pixels now: a later Edit text… must not re-rasterise them away (K63)
            return true
          })
          const old = get().pixels.get(below.id)!
          get().pixels.set(below.id, out)
          const was = get().activeId
          set({ doc: next, activeId: below.id, selectedIds: [below.id], anchorId: below.id, editingMask: false, docDirty: true, revision: get().revision + 1 })
          get().pushHistory({ label: 'merge down', layerId: below.id, kind: 'image', tiles: [], stack: before, at: Date.now(), swap: { layerId: below.id, lp: old, mask: null }, ...movedFrom(was) })
        },
        groupActive: () => {
          const doc = get().doc
          const id = get().activeId
          if (!doc || !id) return
          const before = clone(doc)
          const next = clone(doc)
          const p = findParent(next, id)
          if (!p) return
          const [n] = p.list.splice(p.index, 1)
          const group: Node = { kind: 'group', id: newId('grp'), name: 'Group', opacity: 1, blend: 'normal', visible: true, locked: false, clip: false, mask: null, passthrough: true, children: [n] }
          p.list.splice(p.index, 0, group)
          commit(next, before, 'group', group.id, { activeId: group.id, editingMask: false })
        },
        solo: (id) => {
          const doc = get().doc
          if (!doc || !findParent(doc, id)) return
          const before = clone(doc)
          const next = clone(doc)
          const list = findParent(next, id)!.list
          const othersHidden = list.every((n) => n.id === id || !n.visible)
          for (const n of list) n.visible = othersHidden ? true : n.id === id
          commit(next, before, othersHidden ? 'show all' : 'solo', id)
        },
        addMask: (id, how = 'reveal') => {
          const doc = get().doc
          const n = findNode(doc, id)
          if (!doc || !n || n.mask) return
          if (get().quickMask) get().setView({ quickMask: false })     // D294: the new mask is the one in hand
          const sel = get().selection
          if ((how === 'revealSelection' || how === 'hideSelection') && !sel) how = how === 'revealSelection' ? 'reveal' : 'hide'
          const before = clone(doc)
          // D52: a raster layer's mask is layer-sized and linked (it moves and transforms with the layer, Photoshop's default);
          // groups, adjustments and filters get a document-sized mask, unlinked at the document origin
          const px = n.kind === 'raster' ? get().pixels.get(id) : undefined
          const w = px?.width ?? doc.w, h = px?.height ?? doc.h
          const ox = px ? (n.x ?? 0) : 0, oy = px ? (n.y ?? 0) : 0
          const lp = new LayerPixels(w, h, true)
          // D54 (PhotoCraft): reveal all = white with default 255; hide all = black, default 0; reveal selection = the selection over
          // black, default 0; hide selection = white with the selection black, default 255. B16: the selection canvas is
          // transparent where nothing is selected, so its *alpha* (white = selected) is drawn
          const white = how === 'reveal' || how === 'hideSelection'
          lp.ctx.fillStyle = white ? '#ffffff' : '#000000'; lp.ctx.fillRect(0, 0, w, h)
          if (sel && how === 'revealSelection') lp.ctx.drawImage(selectionAlphaCanvas(sel), -ox, -oy)
          if (sel && how === 'hideSelection') {
            const a = selectionAlphaCanvas(sel), ac = a.getContext('2d')!
            ac.globalCompositeOperation = 'source-in'; ac.fillStyle = '#000000'; ac.fillRect(0, 0, a.width, a.height)
            lp.ctx.drawImage(a, -ox, -oy)
          }
          lp.refresh(); lp.dirty = true
          // F1: a removed / applied mask's canvas may still sit under this id for undo (B18) — it rides in the entry, not overwritten
          const replaced = get().masks.get(id) ?? null
          get().masks.set(id, lp)
          const next = clone(doc)
          walk(next.layers, (m) => { if (m.id === id) { m.mask = { enabled: true, linked: !!px, x: 0, y: 0, density: 1, feather: 0, default: white ? 255 : 0 }; return true } })
          const label = { reveal: 'add mask', hide: 'add mask (hide all)', revealSelection: 'mask from selection', hideSelection: 'mask hiding the selection' }[how]
          // D294: the selection went into the mask and goes with it, in the same undo step — left standing it cut off every stroke outside it
          const used = sel && (how === 'revealSelection' || how === 'hideSelection') ? sel : null
          commit(next, before, label, id, { activeId: id, editingMask: true, ...maskTool(get().tool, true), ...freshPair(id), ...(used ? { selection: null } : {}) }, undefined,
            { maskSwap: { layerId: id, mask: replaced }, ...(used ? { selSwap: { lp: used } } : {}) })
        },
        invertMask: (id) => {
          const doc = get().doc
          if (!doc) return
          if (get().quickMask) { get().invertSelection(); return }
          const n = findNode(doc, id), m = n?.mask ? get().masks.get(id) : undefined
          if (!n?.mask || !m) { useSession.getState().toast('The active layer has no mask', 'info'); return }
          if (n.locked) { useSession.getState().toast('Layer is locked', 'info'); return }
          if (transformOpen()) return
          const before = clone(doc), off = maskOffset(n)
          const sel = get().selection ? selectionValues(get().selection!) : null    // with a selection only its part, as a stroke would
          m.beginStroke(); m.touch(0, 0, m.width, m.height)
          const img = m.ctx.getImageData(0, 0, m.width, m.height), d = img.data
          for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
            const i = (y * m.width + x) * 4, dx = x + off.x, dy = y + off.y
            const a = !sel ? 255 : dx >= 0 && dy >= 0 && dx < doc.w && dy < doc.h ? sel[dy * doc.w + dx] : 0
            const v = d[i]
            d[i] = d[i + 1] = d[i + 2] = Math.round(v + ((255 - 2 * v) * a) / 255)
          }
          m.ctx.putImageData(img, 0, 0); m.refresh(); m.dirty = true
          const tiles = m.endStroke()
          const next = clone(doc)
          if (!sel) walk(next.layers, (x) => { if (x.id === id) { x.mask = { ...x.mask!, default: 255 - (x.mask!.default ?? 0) }; return true } })   // what it says outside its extent turns too
          set({ doc: next, docDirty: true, revision: get().revision + 1 })
          get().pushHistory({ label: 'invert mask', layerId: id, kind: 'mask', tiles, stack: before, at: Date.now() })
        },
        removeMask: (id) => {
          const doc = get().doc
          if (!doc) return
          const before = clone(doc)
          const next = clone(doc)                                   // B18: the mask canvas stays for undo (gc drops it later)
          walk(next.layers, (m) => { if (m.id === id) { m.mask = null; return true } })
          commit(next, before, 'remove mask', id, { editingMask: false })
        },
        toggleMaskLink: (id) => {
          const doc = get().doc
          const n = findNode(doc, id)
          if (!doc || !n?.mask) return
          const before = clone(doc)
          const next = clone(doc)
          // D52: the mask stays where it is on the canvas; its offset converts between layer-relative (linked) and document coordinates
          walk(next.layers, (m) => {
            if (m.id !== id || !m.mask) return false
            const lx = m.x ?? 0, ly = m.y ?? 0
            m.mask = m.mask.linked ? { ...m.mask, linked: false, x: m.mask.x + lx, y: m.mask.y + ly } : { ...m.mask, linked: true, x: m.mask.x - lx, y: m.mask.y - ly }
            return true
          })
          commit(next, before, n.mask.linked ? 'unlink mask' : 'link mask', id)
        },
        applyMask: (id) => {
          const doc = get().doc
          const n = findNode(doc, id)
          const lp = n?.kind === 'raster' ? get().pixels.get(id) : undefined
          const m = n?.mask ? get().masks.get(id) : undefined
          if (!doc || !n?.mask || !lp || !m) { useSession.getState().toast('Apply mask needs a raster layer with a mask', 'info'); return }
          if (n.locked) { useSession.getState().toast('Layer is locked', 'info'); return }
          if (n.text) { rasterizeFirst([id], 'Apply mask', () => get().applyMask(id)); return }   // review K64
          const before = clone(doc)
          const tiles = lp.snapshotAll()
          // D52: the layer's alpha × the mask as it renders (density, feather); outside the mask's extent nothing shows, as in compose.py
          const off = maskOffset(n)
          const a = maskAlphaCanvas(m, n.mask, off.x, off.y, n.x ?? 0, n.y ?? 0, lp.width, lp.height)   // D54: the default outside the extent
          lp.ctx.save(); lp.ctx.globalCompositeOperation = 'destination-in'; lp.ctx.drawImage(a, 0, 0); lp.ctx.restore()
          lp.refresh(); lp.dirty = true
          const next = clone(doc)
          walk(next.layers, (x) => { if (x.id === id) { x.mask = null; return true } })
          set({ doc: next, editingMask: false, docDirty: true, revision: get().revision + 1 })
          get().pushHistory({ label: 'apply mask', layerId: id, kind: 'image', tiles, stack: before, at: Date.now() })
        },
        maskFromTransparency: (id) => {
          const doc = get().doc
          const n = findNode(doc, id)
          const lp = n?.kind === 'raster' ? get().pixels.get(id) : undefined
          if (!doc || !n || !lp || n.mask) { useSession.getState().toast('Mask from transparency needs a raster layer without a mask', 'info'); return }
          if (n.locked) { useSession.getState().toast('Layer is locked', 'info'); return }
          if (n.text) { rasterizeFirst([id], 'Mask from transparency', () => get().maskFromTransparency(id)); return }   // review K64: the layer turns opaque
          const before = clone(doc)
          const tiles = lp.snapshotAll()
          // D52 (Photoshop Layer › Layer Mask › From Transparency): the alpha becomes a linked layer-sized mask, the layer turns opaque
          const img = lp.ctx.getImageData(0, 0, lp.width, lp.height)
          const mask = new LayerPixels(lp.width, lp.height, true)
          const mi = mask.ctx.createImageData(lp.width, lp.height)
          for (let j = 0; j < img.data.length; j += 4) { const a = img.data[j + 3]; mi.data[j] = mi.data[j + 1] = mi.data[j + 2] = a; mi.data[j + 3] = 255; img.data[j + 3] = 255 }
          mask.ctx.putImageData(mi, 0, 0); mask.refresh(); mask.dirty = true
          lp.ctx.putImageData(img, 0, 0); lp.refresh(); lp.dirty = true
          const replaced = get().masks.get(id) ?? null                 // F1: kept for undo, as in addMask
          get().masks.set(id, mask)
          const next = clone(doc)
          walk(next.layers, (x) => { if (x.id === id) { x.mask = { enabled: true, linked: true, x: 0, y: 0, density: 1, feather: 0, default: 0 }; return true } })
          set({ doc: next, activeId: id, editingMask: true, ...maskTool(get().tool, true), ...freshPair(id), docDirty: true, revision: get().revision + 1 })
          get().pushHistory({ label: 'mask from transparency', layerId: id, kind: 'image', tiles, stack: before, at: Date.now(), maskSwap: { layerId: id, mask: replaced } })
        },
        resizeCanvas: (w, h, ax = 0.5, ay = 0.5) => {
          const doc = get().doc
          if (!doc) return
          setCanvas(Math.round(w), Math.round(h), Math.round((w - doc.w) * ax), Math.round((h - doc.h) * ay), 'canvas size')
        },
        cropToSelection: () => {
          const sel = get().selection
          if (!sel) return
          const d = selectionValues(sel)
          let x0 = sel.width, y0 = sel.height, x1 = -1, y1 = -1
          for (let y = 0; y < sel.height; y++) for (let x = 0; x < sel.width; x++) if (d[y * sel.width + x] > 127) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
          if (x1 < 0) return
          setCanvas(x1 - x0 + 1, y1 - y0 + 1, -x0, -y0, 'crop', true)   // F5: the selection goes in the same undo step
        },
        clearSelected: () => {
          const { doc, activeId, editingMask, quickMask, selection } = get()
          if (quickMask) {                                              // D294: Delete starts the quick mask again; the pixels under it stay
            if (!doc || !selection || transformOpen()) return
            set({ selection: null, revision: get().revision + 1 })
            get().pushHistory({ label: 'start quick mask again', layerId: 'selection', kind: 'image', tiles: [], at: Date.now(), selSwap: { lp: selection } })
            return
          }
          const n = findNode(doc, activeId)
          if (!doc || !n || n.locked || (n.kind !== 'raster' && !(editingMask && n.mask))) return
          if (transformOpen()) return                                   // F10: the transform bakes from the pixels as they are at apply
          if (!editingMask && n.text) { rasterizeFirst([n.id], 'Clear', () => get().clearSelected()); return }   // review K64 (a mask is no text)
          clearTarget(n, editingMask ? 'mask' : 'image', 'clear')
        },

        // ---- history ---------------------------------------------------------------------------------
        pushHistory: (e) => {
          const h = get().history, f = get().future
          const last = h[h.length - 1]
          // D56: stack-only entries of one gesture merge across layers too (an eye sweep) — the oldest stack is the whole before-state
          const sameRow = last && (last.layerId === e.layerId || (!e.tiles.length && !last.tiles.length && !!e.stack && !!last.stack))
          if (e.coalesce && last && last.coalesce === e.coalesce && sameRow && e.at - last.at < 2000 && !e.swap && !last.swap && !e.selSwap && !last.selSwap && !e.maskSwap && !last.maskSwap) {
            // D43: one gesture, one row — the older entry already holds the before-state of its tiles; add the tiles it lacks
            const have = new Set(last.tiles.map((t) => `${t.x},${t.y}`))
            const merged: HistoryEntry = { ...last, at: e.at, tiles: [...last.tiles, ...e.tiles.filter((t) => !have.has(`${t.x},${t.y}`))], stack: last.stack ?? e.stack,
              sel: last.sel && e.sel ? { had: last.sel.had, has: e.sel.has } : last.sel ?? e.sel }
            const t = trimHistory([...h.slice(0, -1), merged])                 // review K67: a long merged gesture counts against the budget too
            set({ history: t.kept, future: [] })
            if (f.length || t.dropped.length) { releaseEntries([...t.dropped, ...f]); gcPixels() }
            return
          }
          const t = trimHistory([...h, e])                                  // review K67: 200 entries, and the byte budget (oldest first)
          const dropped = [...t.dropped, ...f]
          set({ history: t.kept, future: [] })
          if (dropped.length) { releaseEntries(dropped); gcPixels() }      // B19: canvases only history referenced go with it
        },
        undo: () => {
          const h = get().history
          if (!h.length) return
          const e = h[h.length - 1]
          const redoEntry: HistoryEntry = { ...e, tiles: [], stack: e.stack && get().doc ? clone(get().doc!) : undefined, swap: undefined, more: undefined, selSwap: undefined, maskSwap: undefined }
          if (e.tiles.length) {
            const target = e.layerId === 'selection' ? selectionFor(e) : e.kind === 'mask' ? get().masks.get(e.layerId) : get().pixels.get(e.layerId)
            if (target) redoEntry.tiles = target.restore(e.tiles)
          }
          if (e.sel) setSelectionPresence(e.sel.had)
          if (e.swap) redoEntry.swap = swapPixels(e.swap)
          if (e.more) redoEntry.more = e.more.map(swapPixels)
          if (e.maskSwap) redoEntry.maskSwap = swapMask(e.maskSwap)
          if (e.selSwap) redoEntry.selSwap = swapSelection(e.selSwap)
          if (e.quick) set({ quickMask: true })
          redoEntry.active = undefined
          if (e.stack) restoreStack(e.stack, e, redoEntry)
          endTransformState()                                             // F16: undo ends an open transform
          set({ history: h.slice(0, -1), future: [...get().future, redoEntry], docDirty: true, transform: null, revision: get().revision + 1 })
        },
        redo: () => {
          const f = get().future
          if (!f.length) return
          const e = f[f.length - 1]
          const undoEntry: HistoryEntry = { ...e, tiles: [], stack: e.stack && get().doc ? clone(get().doc!) : undefined, swap: undefined, more: undefined, selSwap: undefined, maskSwap: undefined }
          if (e.tiles.length) {
            const target = e.layerId === 'selection' ? selectionFor(e) : e.kind === 'mask' ? get().masks.get(e.layerId) : get().pixels.get(e.layerId)
            if (target) undoEntry.tiles = target.restore(e.tiles)
          }
          if (e.sel) setSelectionPresence(e.sel.has)
          if (e.swap) undoEntry.swap = swapPixels(e.swap)
          if (e.more) undoEntry.more = e.more.map(swapPixels)
          if (e.maskSwap) undoEntry.maskSwap = swapMask(e.maskSwap)
          if (e.selSwap) undoEntry.selSwap = swapSelection(e.selSwap)
          if (e.quick) set({ quickMask: false })
          undoEntry.active = undefined
          if (e.stack) restoreStack(e.stack, e, undoEntry)
          endTransformState()
          set({ future: f.slice(0, -1), history: [...get().history, undoEntry], docDirty: true, transform: null, revision: get().revision + 1 })
        },
        touch: () => set({ docDirty: true }),
        bump: () => set({ revision: get().revision + 1 }),

        // ---- selection (a document-sized grey canvas; white = selected) --------------------------------
        ensureSelection: () => {
          const doc = get().doc!
          let sel = get().selection
          if (!sel) {
            sel = new LayerPixels(doc.w, doc.h, true)
            if (get().quickMask && quickStart(get().maskTint) === 255) { sel.ctx.fillStyle = '#ffffff'; sel.ctx.fillRect(0, 0, doc.w, doc.h); sel.refresh() }   // D294: a quick mask whose colour marks what is not selected starts with everything selected
            set({ selection: sel })
          }
          return sel
        },
        clearSelection: () => { get().selection?.destroy(); set({ selection: null, quickMask: false, revision: get().revision + 1 }) },
        editSelection: (label, fn, coalesce) => {
          const doc = get().doc
          if (!doc) return
          if (transformOpen()) return                                   // F10: the open transform lifts the selection it began with
          const prev = get().selection
          const beforeImg = prev ? prev.ctx.getImageData(0, 0, prev.width, prev.height) : null
          const before = prev ? selectionValues(prev) : null
          fn()
          // V90: an all-zero selection is no selection (ants showed nothing, every verb did nothing until Esc) — but for a quick mask that starts full (D294)
          { const s = get().selection; if (s && !(get().quickMask && quickStart(get().maskTint) === 255) && !selectionValues(s).some((v) => v)) { s.destroy(); set({ selection: null }) } }
          const cur = get().selection
          const after = cur ? selectionValues(cur) : null
          const sameSize = (!prev || (prev.width === doc.w && prev.height === doc.h)) && (!cur || (cur.width === doc.w && cur.height === doc.h))
          const tiles = sameSize ? changedTiles(doc.w, doc.h, before, after, beforeImg) : []
          if (sameSize && (tiles.length || !!prev !== !!cur)) get().pushHistory({ label, layerId: 'selection', kind: 'image', tiles, at: Date.now(), sel: { had: !!prev, has: !!cur }, coalesce })
          set({ revision: get().revision + 1 })
        },
        applySelectionShape: (shape, mode, label, featherPx = 0) => {
          const doc = get().doc
          if (!doc || shape.length !== doc.w * doc.h) return
          const s = featherPx > 0 ? feather(shape, doc.w, doc.h, featherPx) : shape
          get().editSelection(label, () => {
            const had = !!get().selection || get().quickMask, sel = get().ensureSelection()
            writeSelection(sel, combine(had ? selectionValues(sel) : null, s, mode))
          })
        },
        selectLayerAlpha: (id) => {
          const doc = get().doc
          const n = findNode(doc, id)
          const lp = n?.kind === 'raster' ? get().pixels.get(n.id) : null
          if (!doc || !n || !lp) { useSession.getState().toast('Layer transparency needs a raster layer', 'info'); return }
          const c = document.createElement('canvas'); c.width = doc.w; c.height = doc.h
          const cx = c.getContext('2d', { willReadFrequently: true })!
          cx.drawImage(lp.canvas, n.x ?? 0, n.y ?? 0)
          const d = cx.getImageData(0, 0, doc.w, doc.h).data
          const shape = new Uint8Array(doc.w * doc.h)
          for (let i = 0, j = 3; i < shape.length; i++, j += 4) shape[i] = d[j]
          get().applySelectionShape(shape, 'replace', `select "${n.name}" transparency`)
        },
        setLassoPoly: (pts) => set({ lassoPoly: pts, revision: get().revision + 1 }),
        setRefineEdge: (p) => set({ refineEdge: p === null ? {} : { ...get().refineEdge, ...p } }),
        copySelection: (opts = {}) => {
          const { doc, selection } = get()
          const s = useSession.getState()
          if (!doc) return false
          const n = findNode(doc, get().activeId)
          if (opts.cut) {                                               // F2: refuse before copying — a cut that cannot clear is a copy
            if (opts.merged || n?.kind !== 'raster') { s.toast('Cut needs a raster layer', 'info'); return false }
            if (n.locked) { s.toast(`"${n.name}" is locked — unlock it to cut (Copy works)`, 'info'); return false }
            if (transformOpen()) return false
            if (n.text) { rasterizeFirst([n.id], 'Cut', () => { get().copySelection(opts) }); return false }   // review K64
          }
          let src: HTMLCanvasElement | null = null, ox = 0, oy = 0
          if (opts.merged) src = get().extractor?.() ?? null
          else if (n?.kind === 'raster') { src = get().pixels.get(n.id)?.canvas ?? null; ox = n.x ?? 0; oy = n.y ?? 0 }
          if (!src) { s.toast(opts.merged ? 'The composite is not available yet' : 'Copy needs a raster layer (or Copy merged)', 'info'); return false }
          // the region: the selection's bounding box (or the whole source) within the source
          let x0 = ox, y0 = oy, x1 = ox + src.width, y1 = oy + src.height
          const v = selection ? selectionValues(selection) : null
          if (v) {
            let bx0 = doc.w, by0 = doc.h, bx1 = -1, by1 = -1
            for (let y = 0; y < doc.h; y++) for (let x = 0; x < doc.w; x++) if (v[y * doc.w + x]) { if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y }
            if (bx1 < 0) { s.toast('The selection is empty', 'info'); return false }
            x0 = Math.max(x0, bx0); y0 = Math.max(y0, by0); x1 = Math.min(x1, bx1 + 1); y1 = Math.min(y1, by1 + 1)
          }
          if (x1 <= x0 || y1 <= y0) { s.toast('Nothing selected on this layer', 'info'); return false }
          const out = document.createElement('canvas'); out.width = x1 - x0; out.height = y1 - y0
          const cx = out.getContext('2d')!
          cx.drawImage(src, ox - x0, oy - y0)
          if (selection) { cx.globalCompositeOperation = 'destination-in'; cx.drawImage(selectionAlphaCanvas(selection), -x0, -y0) }  // soft selections copy soft
          set({ clipboard: { canvas: out, x: x0, y: y0 } })
          // mirrored to the OS clipboard as PNG (best effort: WebView2 may refuse); its size tells a later paste whether it is ours
          out.toBlob((blob) => {
            if (!blob) return
            osClipboardSize = blob.size
            try { void navigator.clipboard?.write?.([new ClipboardItem({ 'image/png': blob })]).catch(() => undefined) } catch { /* no async clipboard */ }
          }, 'image/png')
          if (opts.cut && n) clearTarget(n, 'image', 'cut')            // F2: the pixels, even while the layer's mask is the target
          s.toast(`${opts.cut ? 'Cut' : 'Copied'} ${out.width}×${out.height} px${opts.merged ? ' (merged)' : ''}`, 'info')
          return true
        },
        addImageLayer: (img, name, at, lineage) => {
          const doc = get().doc
          if (!doc) return null
          const x = at ? Math.round(at.x) : Math.round((doc.w - img.width) / 2), y = at ? Math.round(at.y) : Math.round((doc.h - img.height) / 2)
          const node = get().addLayer('raster', { name, x, y, w: img.width, h: img.height, ...(lineage ? { lineage_asset_id: lineage } : {}) })
          if (!node) return null
          const lp = new LayerPixels(img.width, img.height)
          lp.ctx.drawImage(img, 0, 0); lp.refresh(); lp.dirty = true
          get().pixels.get(node.id)?.destroy(); get().pixels.set(node.id, lp)
          set({ revision: get().revision + 1 })
          return node.id
        },
        // ---- D154: text layers — a raster node with a `text` block, its pixels the block's rasterisation ---------------------------
        addTextLayer: (at, box = null, text = {}) => {
          const doc = get().doc
          if (!doc) return null
          const block: TextBlock = { ...TEXT_DEFAULTS, ...get().textDefaults, ...text, box }
          const r = rasterizeText(block)
          const node = get().addLayer('raster', { name: textLayerName(block.content), x: Math.round(at.x), y: Math.round(at.y), w: r.w, h: r.h, text: block })
          if (!node) return null
          const lp = new LayerPixels(r.w, r.h)
          lp.ctx.drawImage(r.canvas, 0, 0); lp.refresh(); lp.dirty = true
          get().pixels.get(node.id)?.destroy(); get().pixels.set(node.id, lp)
          set({ revision: get().revision + 1 })
          void fontReady(block, () => get().refreshText(node.id))
          return node
        },
        setText: (id, patch, gesture, label = 'edit text') => {
          const doc = get().doc
          const n = findNode(doc, id)
          if (!doc || !n || n.kind !== 'raster' || !n.text) return
          if (gesture === 'end' && (!textGesture || textGesture.id !== id) && !Object.keys(patch).length) return   // nothing changed: no row
          const cur = get().pixels.get(id) ?? null
          if (textGesture && textGesture.id !== id) get().cancelTextGesture(textGesture.id)
          if (!textGesture) textGesture = { id, before: clone(doc), lp0: cur }                 // the first touch keeps the before-state
          const g = textGesture
          const block: TextBlock = { ...n.text, ...patch }
          const r = rasterizeText(block)
          const lp = new LayerPixels(r.w, r.h)
          lp.ctx.drawImage(r.canvas, 0, 0); lp.refresh(); lp.dirty = true
          if (cur && cur !== g.lp0) cur.destroy()                                               // an intermediate canvas of this gesture
          get().pixels.set(id, lp)
          const next = clone(doc)
          const m = findNode(next, id)!
          if (m.name === textLayerName(n.text.content)) m.name = textLayerName(block.content)   // the auto name follows the words; a given name stays
          m.text = block; m.w = r.w; m.h = r.h
          set({ doc: next, docDirty: true, revision: get().revision + 1 })
          void fontReady(block, () => get().refreshText(id))
          if (gesture === 'start' || gesture === 'move') return
          get().pushHistory({ label, layerId: id, kind: 'image', tiles: [], stack: g.before, at: Date.now(), ...(g.lp0 ? { swap: { layerId: id, lp: g.lp0, mask: null } } : {}) })
          textGesture = null
        },
        refreshText: (id) => {                                                                  // the same block drawn again (the font arrived): no history
          const n = findNode(get().doc, id)
          if (!n?.text) return
          const cur = get().pixels.get(id) ?? null
          const r = rasterizeText(n.text)
          const lp = new LayerPixels(r.w, r.h)
          lp.ctx.drawImage(r.canvas, 0, 0); lp.refresh(); lp.dirty = true
          if (cur && cur !== textGesture?.lp0 && !get().history.some((e) => e.swap?.lp === cur || e.more?.some((m) => m.lp === cur))) cur.destroy()
          get().pixels.set(id, lp)
          set({ revision: get().revision + 1 })
        },
        cancelTextGesture: (id) => {
          const g = textGesture
          if (!g || g.id !== id) return
          textGesture = null
          const cur = get().pixels.get(id) ?? null
          if (g.lp0) { get().pixels.set(id, g.lp0); g.lp0.dirty = true }
          if (cur && cur !== g.lp0) cur.destroy()
          set({ doc: keepServerState(g.before, get().doc), docDirty: true, revision: get().revision + 1 })
        },
        rasterizeTextLayer: (id) => {
          const doc = get().doc
          const n = findNode(doc, id)
          if (!doc || !n?.text) return
          dropText([id], 'rasterize text')
        },
        rasterizeFirst: (ids, what, run) => rasterizeFirst(ids, what, run),
        beginTextEdit: (id) => set({ editingText: id, revision: get().revision + 1 }),
        endTextEdit: (apply) => {
          const id = get().editingText
          if (!id) return
          if (apply) get().setText(id, {}, 'end', 'edit text'); else get().cancelTextGesture(id)
          set({ editingText: null, revision: get().revision + 1 })
          const n = findNode(get().doc, id)
          if (n?.text && !n.text.content.trim()) get().deleteNode(id)                           // nothing written: the layer goes
        },
        setTextDefaults: (p) => set({ textDefaults: { ...get().textDefaults, ...p } }),
        pasteClipboard: async (inPlace = false) => {
          const s = useSession.getState()
          if (!get().doc) return
          if (!inPlace) {
            try {                                                         // an image copied in another app wins over our own clipboard
              for (const item of (await navigator.clipboard.read())) {
                const type = item.types.find((t) => t.startsWith('image/'))
                if (!type) continue
                const blob = await item.getType(type)
                if (blob.size === osClipboardSize && get().clipboard) break   // our own copy: paste it with what we know
                get().addImageLayer(await createImageBitmap(blob), 'Pasted image')
                return
              }
            } catch { /* permission refused or no async clipboard: the editor's own clipboard */ }
          }
          const c = get().clipboard
          if (!c) { s.toast('Nothing to paste: copy a selection first (Ctrl+C), or paste an image with Ctrl+V', 'info'); return }
          get().addImageLayer(c.canvas, inPlace ? 'Pasted in place' : 'Pasted', inPlace ? { x: c.x, y: c.y } : undefined)
        },
        pasteFromEvent: async (files) => {
          if (!get().doc) return
          const img = files.find((f) => f.type.startsWith('image/'))
          if (img && !(img.size === osClipboardSize && get().clipboard)) { get().addImageLayer(await createImageBitmap(img), 'Pasted image'); return }
          await get().pasteClipboard(false)
        },
        layerVia: (cut) => {
          const n = findNode(get().doc, get().activeId)
          if (n?.kind !== 'raster' || !get().selection) { useSession.getState().toast(`Layer via ${cut ? 'cut' : 'copy'} needs a selection on a raster layer`, 'info'); return }
          if (cut && n.text && !n.locked) { rasterizeFirst([n.id], 'Layer via cut', () => get().layerVia(cut)); return }   // review K64
          if (!get().copySelection({ cut })) return
          const c = get().clipboard!
          get().addImageLayer(c.canvas, `${n.name} (${cut ? 'cut' : 'copy'})`, { x: c.x, y: c.y })
        },
        inkFromWhite: () => {
          const n = findNode(get().doc, get().activeId)
          const lp = n?.kind === 'raster' && !n.locked ? get().pixels.get(n.id) : null
          if (!n || !lp) { useSession.getState().toast('Ink from white needs an unlocked raster layer', 'info'); return }
          if (n.text) { rasterizeFirst([n.id], 'Ink from white', () => get().inkFromWhite()); return }   // review K64
          lp.beginStroke(); lp.touch(0, 0, lp.width, lp.height)
          const img = lp.ctx.getImageData(0, 0, lp.width, lp.height)
          unmixWhite(img.data)
          lp.ctx.putImageData(img, 0, 0); lp.refresh(); lp.dirty = true
          get().pushHistory({ label: 'ink from white', layerId: n.id, kind: 'image', tiles: lp.endStroke(), at: Date.now() })
          set({ docDirty: true, revision: get().revision + 1 })
        },
        dropFiles: async (paths) => {
          const s = useSession.getState()
          if (!get().doc || !paths.length) return
          try {                                                           // D46: through the Catalogue first, so the layer has lineage
            const r = await unwrap(http.POST('/assets/import', { body: { paths } }))
            for (const a of r.items) await get().addLayerFromAsset(a.id)
            void s.refreshAll()
          } catch (e) { s.toast(`Could not import: ${(e as ApiError).detail ?? (e as Error).message}`, 'error') }
        },
        refineParams: () => {
          const d = useSession.getState().capabilities?.refine_edge?.defaults
          return { radius: 10, smart_radius: true, smooth: 0, feather: 0, contrast: 0, shift_edge: 0, ...(d ?? {}), ...get().refineEdge } as RefineEdgeParams
        },
        refineSelection: async () => {
          const { doc, selection } = get()
          const s = useSession.getState()
          if (!doc || !selection) { s.toast('Refine Edge needs a selection', 'info'); return }
          try {
            if (!(await get().sync())) return                               // the guide is the server's exact composite (open document, D70)
            await uploadSelection()
            const r = await unwrap(http.POST('/documents/{doc_id}/selection/refine', { params: { path: { doc_id: doc.id } }, body: get().refineParams() }))
            await get().loadSelectionFromServer('refine edge')
            s.toast(`Edge refined in ${(r.ms / 1000).toFixed(1)} s`, 'success')
          } catch (e) { s.toast(`Refine Edge failed: ${(e as ApiError).detail ?? (e as Error).message}`, 'error') }
        },
        closeLassoPoly: (mode, label = 'polygonal lasso') => {
          const doc = get().doc, pts = get().lassoPoly
          set({ lassoPoly: null })
          if (!doc || !pts || pts.length < 3) { set({ revision: get().revision + 1 }); return }
          const c = document.createElement('canvas'); c.width = doc.w; c.height = doc.h
          const cx = c.getContext('2d', { willReadFrequently: true })!
          cx.fillStyle = '#ffffff'; cx.beginPath(); cx.moveTo(pts[0].x, pts[0].y); for (const q of pts.slice(1)) cx.lineTo(q.x, q.y); cx.closePath(); cx.fill()
          const d = cx.getImageData(0, 0, doc.w, doc.h).data
          const shape = new Uint8Array(doc.w * doc.h)
          for (let i = 0, j = 3; i < shape.length; i++, j += 4) shape[i] = d[j]
          get().applySelectionShape(shape, mode ?? get().selectionMode, label, get().marqueeFeather)
        },
        deselect: () => { if (get().selection) get().editSelection('deselect', () => get().clearSelection()) },
        selectAll: () => get().editSelection('select all', () => { const sel = get().ensureSelection(); sel.ctx.fillStyle = '#ffffff'; sel.ctx.fillRect(0, 0, sel.width, sel.height); sel.refresh() }),
        invertSelection: () => get().editSelection('invert selection', () => {
          const sel = get().ensureSelection()
          const v = selectionValues(sel)
          for (let i = 0; i < v.length; i++) v[i] = 255 - v[i]
          writeSelection(sel, v)
        }),
        featherSelection: (px) => get().modifySelection('feather', px),
        modifySelection: (op, px) => {
          const sel = get().selection
          if (!sel || !(px > 0)) return
          get().editSelection(`${op} selection ${px} px`, () => {
            const v = selectionValues(sel)
            const fn = { expand, contract, border, smooth, feather }[op]
            writeSelection(sel, fn(v, sel.width, sel.height, px))
          })
        },
        loadSelectionFromMask: () => {
          const n = findNode(get().doc, get().activeId)
          const m = n?.mask ? get().masks.get(n.id) : null
          if (!n || !m) { useSession.getState().toast('The active layer has no mask', 'info'); return }
          get().editSelection('load mask as selection', () => {
            const sel = get().ensureSelection()
            const off = maskOffset(n)
            // F14 / D54: the mask as it renders over the whole document — its pixels at their offset, its default outside the extent
            // (maskAlphaCanvas: alpha = value, through density and feather as everywhere a mask is baked, D52)
            sel.ctx.save(); sel.ctx.globalCompositeOperation = 'copy'; sel.ctx.fillStyle = '#000000'; sel.ctx.fillRect(0, 0, sel.width, sel.height); sel.ctx.restore()
            sel.ctx.drawImage(maskAlphaCanvas(m, n.mask!, off.x, off.y, 0, 0, sel.width, sel.height), 0, 0)
            sel.refresh()
          })
        },
      }
    },
    { name: 'loom2.edit',
      // D54, D294: the image pair is stored, whichever is in the brush; the masks' pairs live as long as the app
      merge: (p, c) => { const { maskColours: _old, ...q } = (p ?? {}) as Partial<EditorState> & { maskColours?: unknown }; return { ...c, ...q, maskTint: { ...c.maskTint, ...q.maskTint } } },
      partialize: (s) => ({ tool: s.quickFrom ?? s.tool, brush: s.maskPairActive ? { ...s.brush, ...s.pairs.image } : s.brush, maskTint: s.maskTint, overlay: s.overlay, pixelGrid: s.pixelGrid, tolerance: s.tolerance, fillMode: s.fillMode, rendererPref: s.rendererPref, brushPresets: s.brushPresets,
      marqueeFeather: s.marqueeFeather, marqueeStyle: s.marqueeStyle, marqueeW: s.marqueeW, marqueeH: s.marqueeH, lassoKind: s.lassoKind, quickSize: s.quickSize, quickSampleAll: s.quickSampleAll, magWidth: s.magWidth, magContrast: s.magContrast, magFrequency: s.magFrequency, healSize: s.healSize, healSampleAll: s.healSampleAll, wandContiguous: s.wandContiguous, wandMerged: s.wandMerged, wandAA: s.wandAA, selModifyPx: s.selModifyPx, refineEdge: s.refineEdge }) as never },
  ),
)

/** D54 (PhotoCraft sync_mask_targets / ToolState::target_mask): the mask target needs a mask (undo, delete, another layer clear it);
 * the grey view forces it; and the colour pairs swap whenever the live target changes between pixels, a layer's mask and the quick mask.
 * D294: a quick mask opens with its colour shown, the brush in hand and the grey that lays the colour down; left, it gives the tool back. */
useEditor.subscribe((s, prev) => {
  const n = findNode(s.doc, s.activeId)
  const patch: Partial<EditorState> = {}
  if (s.editingMask && !n?.mask) patch.editingMask = false
  if (s.maskView !== 'off' && !n?.mask) patch.maskView = 'off'
  if (s.maskView === 'gray' && n?.mask && !s.editingMask) patch.editingMask = true
  const editing = patch.editingMask ?? s.editingMask
  const key = s.quickMask ? 'quick' : editing && n?.mask ? maskKey(s.doc!.id, n.id) : 'image'
  if (key !== s.pairKey) {
    const own = { color: s.brush.color, background: s.brush.background }
    patch.brush = { ...s.brush, ...(key === 'quick' ? quickPair(s.maskTint) : s.pairs[key] ?? (key === 'image' ? own : layerPair(n!.mask!.default))) }
    patch.pairs = { ...s.pairs, [s.pairKey]: own }
    patch.pairKey = key; patch.maskPairActive = key !== 'image'
  }
  if (s.quickMask && !prev.quickMask) {
    if (!s.overlay) patch.overlay = true
    if (!PAINTS.includes(s.tool)) { patch.tool = 'brush'; patch.quickFrom = s.tool }
  } else if (!s.quickMask && s.quickFrom) { if (s.tool === 'brush') patch.tool = s.quickFrom; patch.quickFrom = null }
  if (Object.keys(patch).length) useEditor.setState(patch)
})

/** B20: autosave (10 §7) and the unsaved-changes toast (10 §12) run for the app's lifetime, not only while the Edit strip is mounted. */
let autosaveStarted = false
export function ensureEditorAutosave(): void {
  if (autosaveStarted) return
  autosaveStarted = true
  setInterval(() => { const st = useEditor.getState(); if (st.doc && (st.docDirty || fileDirty) && !st.saving && !interacting) void st.save({ quiet: true }) }, 120_000)   // V95: never a half-painted stroke
  // D70 idle pre-save: 1.5 s after the last change, with no gesture under way and nothing in flight, the open document catches up (an AI
  // click then only waits for what changed since). Failures stay quiet here — the next explicit save reports them.
  let timer = 0
  const idle = () => {
    const st = useEditor.getState()
    if (!st.doc) return
    if (interacting || st.saving || flushing) { timer = window.setTimeout(idle, 500); return }
    void st.sync().catch(() => { /* re-dirtied; the next sync or save retries */ })
  }
  useEditor.subscribe((s, p) => { if (s.revision !== p.revision && s.doc) { window.clearTimeout(timer); timer = window.setTimeout(idle, 1500) } })
  useSession.subscribe((s, prev) => { if (prev.ui.suite === 'edit' && s.ui.suite !== 'edit' && useEditor.getState().docDirty) s.toast('Unsaved changes in Edit — autosave runs every 2 min, Ctrl+S saves now', 'info') })
}

/** Canvas2D composite op for merge-down (the exact set lives in Python; this covers the common modes). */
export function canvasBlend(mode: string): GlobalCompositeOperation {
  const map: Record<string, GlobalCompositeOperation> = { normal: 'source-over', multiply: 'multiply', screen: 'screen', overlay: 'overlay', darken: 'darken', lighten: 'lighten',
    'color-dodge': 'color-dodge', 'color-burn': 'color-burn', 'hard-light': 'hard-light', 'soft-light': 'soft-light', difference: 'difference', exclusion: 'exclusion',
    hue: 'hue', saturation: 'saturation', color: 'color', luminosity: 'luminosity' }
  return map[mode] ?? 'source-over'
}

export { walk }

// dev: DevTools, the headed check and the e2e smoke read the store before any canvas exists (the canvas sets __loom2App too)
if (DEV_HOOKS) (window as unknown as { __loom2Editor?: typeof useEditor }).__loom2Editor = useEditor
useEditor.subscribe((st) => { editPresence.hasDoc = !!st.doc })                        // D95 (IM1): the Image tab drops layers into an open document
