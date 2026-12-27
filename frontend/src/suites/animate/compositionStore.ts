// AP1 thin (proto01_animate 20 §2, D114): the Final level's viewer — a final's composition shown frame by frame from
// `GET /finals/{id}/composition/frame?t&side`: ½ size while scrubbing (T1: 25 fps measured in E27), the full frame once the playhead
// rests (T2 ≈ 60 ms); the frames it got are kept by (revision, frame, size), so playback after a first pass is real time (T3) and an
// idle fill walks the shot at ½ while nothing else is asked — paused while the queue runs a job (D97 / D113: the session renders on
// demand only then). The chip says what is shown ("½ · cached 62 %") and always matches the frame (T8). The full AP1 (a sidecar over
// EffectCraft's frame server, the disk cache, the resolution and Fast Previews menus) comes after AE2.
import { create } from 'zustand'
import { baseUrl, fetchRead, getBackend, http, unwrap } from '../../api/client'
import type { Composition, Final } from '../../api/types'
import type { components } from '../../api/schema'
import { useSession } from '../../store/session'
import { registerTransport } from './transport'
import { contextSlot } from '../../store/contexts'
import { passLabel, passStrength } from './passChoices'

export type Side = 'half' | 'full'
export const REST_MS = 300                 // the playhead still this long: the full frame
const FULL_KEEP = 12                       // full frames kept (≈ 1.2 MB each at 832×480); every ½ frame of the shot is kept (≈ 150 KB)

export interface Shown { url: string; frame: number; side: Side; revision: number }
/** AE2: a layer as the engine reports it (top to bottom). */
export interface CompLayer { id: number; index: number; name: string; type?: string; blendMode: string; trackMatte: { layer: number; kind: string } | null; parent: number | null; in: number; out: number; start: number; switches: Record<string, unknown> }
/** AE2: a property of the selected layer (its flat path) and its keyframes. */
export interface FlatProp { path: string; type: string; value: unknown; keys?: number }
export interface PropKey { time: number; value: unknown; in?: string; out?: string }
export const EDITABLE = ['transform/anchor', 'transform/position', 'transform/scale', 'transform/rotation', 'transform/opacity'] as const
export type Arrange = 'front' | 'forward' | 'backward' | 'back'
/** AE2c: a mask of the selected layer, as the engine's property tree reports it — its outline (vertices and tangents, in the layer's
 *  pixels) drawn on the frame, its vertices dragged there (UX9 U3). */
export interface MaskInfo { uid: number; name: string; path: string; feather: number; opacity: number; expansion: number; mode: string; inverted: boolean
  vertices: [number, number][]; inTangents: [number, number][]; outTangents: [number, number][]; closed: boolean; animated: boolean }
export type MaskTool = 'off' | 'rect' | 'ellipse' | 'poly' | 'object' | 'area' | 'pick'   // area: D207 Repair's box (no mask made); pick: D208 Face's person
export type MaskView = 'lines' | 'fill'
/** PO6a (F10): the name of the shot's grade layer. */
export const COLOUR_LAYER = 'Colour'
export interface MatchShot { shot_id: string; name: string; source: 'post' | 'clip' }
export type EditorTab = 'props' | 'masks' | 'effects' | 'passes'
/** D118 (AE4a): a pass on a layer — the preset and its strength; AE4c: Face and Lip-sync (the head as its own layer, E29b; no strength). */
export type PassPreset = 'cleanup' | 'creative' | 'face' | 'lipsync' | 'detail' | 'repair' | 'widen'   // D206 (PO3): detail; D207 (PO4a): repair; D224 (PO4b): widen
/** D224 (PO4b): Widen's room beyond the frame [left, top, right, bottom] in the Post's pixels. */
export type WidenSides = [number, number, number, number]
export { passLabel, passStrength }                         // FB4: in a module of their own (passChoices.ts — the Frames bench reads them too)
export type PassMouth = 'head' | 'model'
/** AE4e: a pass on the layer's own frames, or over the stack from the selected layer down — a processing layer above it. */
export type PassScope = 'layer' | 'below'
export type ProcessingRec = NonNullable<Final['processing']>[number]
/** PO5c (D218): the speaker a Lip-sync over everything below sends — the one picked while their lines are laid, else the only one laid
 *  (what the speaker select shows: display == reality), else none (the server answers which). */
export const speakerFor = (s: { passSpeaker: string | null; laidSpeakers: () => { id: string }[] }): string | null => {
  const sp = s.laidSpeakers()
  return s.passSpeaker && sp.some((x) => x.id === s.passSpeaker) ? s.passSpeaker : sp.length === 1 ? sp[0].id : null
}
/** PO2d (D204, S5): a snapshot of the composition (kept before a rebuild, or by hand). */
export type CompSnapshot = components['schemas']['CompositionSnapshot']
/** D206 (PO3): the Post's size — grown for Detail, else the draft's. */
export const postSize = (final: Pick<Final, 'size'>, comp: Pick<Composition, 'size'> | null | undefined): { w: number; h: number } =>
  (comp?.size ? { w: comp.size.w, h: comp.size.h } : { w: final.size.w, h: final.size.h })

/** D206 (PO3, E70): the size the Post grows to for Detail — the orchestrator's compositions.detail_size (≈ `px` pixels, multiples of 64, the
 *  draft covering it with the least cropped; a draft that large onto the grid). */
export function detailSize(w: number, h: number, px = 901120): [number, number] {
  if (w * h >= px) {
    const up: [number, number] = [Math.ceil(w / 64) * 64, Math.ceil(h / 64) * 64]
    return up[0] * up[1] <= px * 1.1 ? up : [Math.max(64, Math.floor(w / 64) * 64), Math.max(64, Math.floor(h / 64) * 64)]
  }
  const a = w / h
  const h0 = Math.floor(Math.floor(Math.sqrt(px / a)) / 64) * 64
  let best: [number, number, number, number] | null = null
  for (const H of [h0, h0 + 64]) {
    const w0 = Math.floor(Math.floor(H * a) / 64) * 64
    for (const W of [w0, w0 + 64]) {
      if (W < 64 || H < 64 || W * H > px * 1.02) continue
      const k = Math.max(W / w, H / h)
      const waste = Math.round(((w * k * h * k - W * H) / (W * H)) * 1e4) / 1e4
      const cand: [number, number, number, number] = [waste, -W * H, W, H]
      if (!best || cand[0] < best[0] || (cand[0] === best[0] && (cand[1] < best[1] || (cand[1] === best[1] && (cand[2] < best[2] || (cand[2] === best[2] && cand[3] < best[3])))))) best = cand
    }
  }
  return best ? [best[2], best[3]] : [w, h]
}

/** PO2c (D204, S4): how the picture is compared with the same frame without the picked layer. */
export type CompareMode = 'off' | 'wipe' | 'side' | 'diff'
/** PO2b (D204, S2): what a layer by hand is. */
export type LayerByHandKind = 'adjustment' | 'solid' | 'still' | 'clip' | 'duplicate'
export interface BinPick { id: string; kind: 'image' | 'video'; label: string }
export interface Take { id: string; preset: string; strength: number; model_id?: string; job_id?: string; frames?: number; seed?: number; made_at?: string; head?: boolean; mouth?: PassMouth; stale?: boolean; lines?: { layer: number | null; text: string | null; f0: number; f1: number }[] }
/** D118 (AE4b): a voiced line of the shot, as GET /finals/{fid}/lines reports it. */
export interface FinalLine { node_id: string; index: number; speaker: string | null; speaker_name: string | null; text: string; audio_asset_id: string; duration_s: number | null; layer_id: string | null }
export type AudioLayer = Composition['audio'][number]
export const MASK_MODES = ['Add', 'Subtract', 'Intersect', 'Lighten', 'Darken', 'Difference', 'None']
interface TreeNode { path?: string; name?: string; uid?: number; type?: string; value?: unknown; mask?: { inverted?: boolean; mode?: string }; children?: TreeNode[] }
/** The masks of a layer's property tree (`masks/mask`, `masks/mask#2` …): uid, name, feather (one number: the x), opacity, expansion, mode, inverted. */
export function masksOf(tree: TreeNode | undefined): MaskInfo[] {
  const group = tree?.children?.find((g) => g.path === 'masks')
  return (group?.children ?? []).filter((m) => m.uid !== undefined).map((m) => {
    const leaf = (k: string) => m.children?.find((c) => (c.path ?? '').endsWith(`/${k}`))?.value
    const feather = leaf('feather')
    const pathChild = m.children?.find((c) => (c.path ?? '').endsWith('/path')) as (TreeNode & { animated?: boolean; keys?: number }) | undefined
    const pv = ((pathChild?.value as { v?: Record<string, unknown> } | undefined)?.v ?? {}) as { closed?: boolean; vertices?: number[][]; in_tangents?: number[][]; out_tangents?: number[][] }
    const pts = (xs?: number[][]): [number, number][] => (xs ?? []).map((p) => [Number(p[0] ?? 0), Number(p[1] ?? 0)])
    return { uid: m.uid!, name: m.name ?? 'Mask', path: m.path ?? '', feather: Array.isArray(feather) ? Number(feather[0]) : Number(feather ?? 0),
      opacity: Number(leaf('opacity') ?? 100), expansion: Number(leaf('expansion') ?? 0), mode: m.mask?.mode ?? 'Add', inverted: !!m.mask?.inverted,
      vertices: pts(pv.vertices), inTangents: pts(pv.in_tangents), outTangents: pts(pv.out_tangents), closed: pv.closed !== false,
      animated: !!(pathChild?.animated || pathChild?.keys) }                                  // D116: keyed — from the layer, or tracked
  })
}
/** A mask's outline as an SVG path (the layer's pixels, moved by `dx, dy` into the composition's): cubic segments from the tangents. */
export function maskPathD(m: Pick<MaskInfo, 'vertices' | 'inTangents' | 'outTangents' | 'closed'>, dx = 0, dy = 0): string {
  const v = m.vertices
  if (!v.length) return ''
  const f = (n: number) => Math.round(n * 100) / 100
  let d = `M ${f(v[0][0] + dx)} ${f(v[0][1] + dy)}`
  const n = v.length
  for (let i = 0; i < (m.closed ? n : n - 1); i++) {
    const j = (i + 1) % n
    const o = m.outTangents[i] ?? [0, 0], t = m.inTangents[j] ?? [0, 0]
    d += ` C ${f(v[i][0] + o[0] + dx)} ${f(v[i][1] + o[1] + dy)} ${f(v[j][0] + t[0] + dx)} ${f(v[j][1] + t[1] + dy)} ${f(v[j][0] + dx)} ${f(v[j][1] + dy)}`
  }
  return m.closed ? `${d} Z` : d
}
/** Review K116: the selected layer's transform at the playhead — where its own pixels (the masks' space) sit in the composition:
 *  comp = position + rotate(rotation) · scale(scale %) · (layer − anchor). The overlay drew the masks at (position − anchor) of the
 *  layer's unsampled values: off on a keyed, scaled or turned layer. */
export interface LayerXf { pos: [number, number]; anchor: [number, number]; scale: [number, number]; rot: number }
const XF_PATHS = ['transform/anchor', 'transform/position', 'transform/scale', 'transform/rotation']
const vec2 = (v: unknown, d: [number, number]): [number, number] => (Array.isArray(v) ? [Number(v[0] ?? d[0]), Number(v[1] ?? d[1])] : d)
export function layerXf(props: Pick<FlatProp, 'path' | 'value'>[]): LayerXf {
  const at = (k: string) => props.find((p) => p.path === `transform/${k}`)?.value
  const sc = vec2(at('scale'), [100, 100])
  return { pos: vec2(at('position'), [0, 0]), anchor: vec2(at('anchor'), [0, 0]), scale: [sc[0] / 100 || 1, sc[1] / 100 || 1], rot: Number(at('rotation') ?? 0) || 0 }
}
/** Review K116 (the parent): a layer's pixels → composition pixels as an affine map [a, b, c, d, e, f] (SVG's `matrix`: x' = a·x + c·y + e,
 *  y' = b·x + d·y + f). A parented layer's own transform is in its parent's pixels (a character's matte is parented to her, D111), so
 *  the masks' space is the parent chain's transforms composed — one layer's alone drew and edited them offset on the matte. */
export type Affine = [number, number, number, number, number, number]
export type Xf = LayerXf | Affine
export function affineOf(x: Xf): Affine {
  if (Array.isArray(x)) return x
  const r = (x.rot * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r)
  const a = cos * x.scale[0], b = sin * x.scale[0], c = -sin * x.scale[1], d = cos * x.scale[1]
  return [a, b, c, d, x.pos[0] - a * x.anchor[0] - c * x.anchor[1], x.pos[1] - b * x.anchor[0] - d * x.anchor[1]]
}
/** `m ∘ n`: n applied first. */
export function mulAffine([a1, b1, c1, d1, e1, f1]: Affine, [a2, b2, c2, d2, e2, f2]: Affine): Affine {
  return [a1 * a2 + c1 * b2, b1 * a2 + d1 * b2, a1 * c2 + c1 * d2, b1 * c2 + d1 * d2, a1 * e2 + c1 * f2 + e1, b1 * e2 + d1 * f2 + f1]
}
/** The layer's own transform under its parents' (nearest first): the layer's own when it has none. */
export function chainXf(own: LayerXf, parents: LayerXf[]): Xf {
  return parents.reduce<Affine | LayerXf>((m, p) => mulAffine(affineOf(p), affineOf(m)), own)
}
/** The ids of a layer's parents, nearest first (a loop or a missing layer ends the chain). */
export function parentChain(layers: Pick<CompLayer, 'id' | 'parent'>[], id: number): number[] {
  const out: number[] = []
  let at = layers.find((l) => l.id === id)?.parent ?? null
  while (at !== null && at !== id && !out.includes(at) && out.length < 32) {
    out.push(at)
    at = layers.find((l) => l.id === at)?.parent ?? null
  }
  return out
}
/** The transform's mean scale (a handle's size in the layer's pixels). */
export const xfScale = (x: Xf): number => { const [a, b, c, d] = affineOf(x); return Math.sqrt(Math.abs(a * d - b * c)) || 1 }
/** The transform as an SVG attribute (layer pixels → composition pixels). */
export const xfAttr = (x: Xf): string => Array.isArray(x) ? `matrix(${x.map((n) => Math.round(n * 1e6) / 1e6).join(' ')})`
  : `translate(${x.pos[0]} ${x.pos[1]}) rotate(${x.rot}) scale(${x.scale[0]} ${x.scale[1]}) translate(${-x.anchor[0]} ${-x.anchor[1]})`
/** A move on the frame (composition pixels) as a move in the layer's pixels. */
export function deltaToLayer(x: Xf, [dx, dy]: [number, number]): [number, number] {
  const [a, b, c, d] = affineOf(x)
  const det = a * d - b * c || 1
  return [(d * dx - c * dy) / det, (a * dy - b * dx) / det]
}
/** A composition point in the layer's pixels (the inverse of the transform). */
export function toLayerPx(x: Xf, [cx, cy]: [number, number]): [number, number] {
  const m = affineOf(x)
  return deltaToLayer(m, [cx - m[4], cy - m[5]])
}
/** AE2d: seconds snapped to the composition's frames. */
export const snapTime = (sec: number, rate: number): number => Math.round(sec * rate) / rate
/** AE3: an effect on the selected layer, as the engine's property tree reports it. */
export interface EffectInfo { uid: number; name: string; id: string; path: string; enabled: boolean }
export interface EffectParam { id: string; name: string; type: string; default?: unknown; min?: number; max?: number; decimals?: number; options?: { label: string; value: number }[] }
/** AE3: the engine's definition of an effect (`list_effects`). */
export interface EffectDef { id: string; name: string; category?: string; gpu?: boolean; params: EffectParam[] }
export function effectsOf(tree: TreeNode | undefined): EffectInfo[] {
  const group = tree?.children?.find((g) => g.path === 'effects')
  return (group?.children ?? []).filter((e) => e.uid !== undefined).map((e) => ({ uid: e.uid!, name: e.name ?? 'Effect', id: (e as { effect?: string }).effect ?? '', path: e.path ?? '', enabled: (e as { enabled?: boolean }).enabled !== false }))
}
const detail = (e: unknown): string => (e as { detail?: string }).detail ?? (e as Error).message ?? String(e)

interface CompState {
  finalId: string | null
  final: Final | null
  comp: Composition | null
  frame: number
  playing: boolean
  shown: Shown | null
  fetching: boolean
  filled: number                           // ½ frames cached at this revision
  error: string | null
  /** Show this final's composition at the Final level (its record and composition loaded, the first frame asked for); the level itself is
   *  the `final` suite (D121) — the caller switches to it. */
  open: (finalId: string) => Promise<void>
  /** C4 (P23): nothing open — a shot without a composition shows none, not the last shot's. */
  close: () => void
  /** Load the final and its composition again; a new revision drops the cached frames. */
  reload: () => Promise<void>
  setFrame: (n: number) => void
  step: (d: number) => void
  home: () => void
  end: () => void
  togglePlay: (on?: boolean) => void
  /** The playhead at rest: the full frame (what the rest timer calls). */
  settle: () => void
  /** The idle fill: the next ½ frame not cached, while nothing plays, nothing is in flight and no job runs. */
  tick: () => Promise<void>
  // ---- AE2: the editor ----
  layers: CompLayer[]
  selected: number | null
  props: FlatProp[]
  /** Review K116: the frame the properties' values were read at (read again when the playhead rests elsewhere). */
  propsAt: number | null
  /** Review K116: the selected layer's parents' transforms at the same frame, nearest first (the masks' space is the chain's). */
  parentXfs: LayerXf[]
  keysOf: Record<string, PropKey[]>
  uidOf: Record<string, number | string>
  busy: boolean
  loadLayers: () => Promise<void>
  select: (id: number | null) => void
  loadProps: () => Promise<void>
  /** One engine command on the composition, saved; then the viewer and the lists follow the new revision. */
  command: (id: string, params: Record<string, unknown>, what: string) => Promise<boolean>
  /** Several commands as one edit (one revision). */
  batch: (steps: { id: string; params?: Record<string, unknown> }[], what: string) => Promise<boolean>
  /** A property of the selected layer set, or keyed at `time`. */
  setProp: (path: string, value: unknown, time?: number) => Promise<boolean>
  nudge: (dx: number, dy: number) => Promise<boolean>
  undo: () => Promise<boolean>
  redo: () => Promise<boolean>
  layerSwitch: (id: number, name: string, value: boolean) => Promise<boolean>
  setBlend: (id: number, mode: string) => Promise<boolean>
  setMatte: (id: number, matte: number | null, kind: string) => Promise<boolean>
  setParent: (id: number, parent: number | null) => Promise<boolean>
  arrange: (id: number, to: Arrange) => Promise<boolean>
  /** PO2b (D204, S2): a layer by hand right above the selected one (the top when none) — an adjustment layer, a solid, a still or a clip
   *  of the Bin, a duplicate of the selected layer; selected once made. */
  addLayer: (kind: LayerByHandKind, opts?: { color?: string; asset_id?: string; name?: string }) => Promise<boolean>
  /** PO6a (F10): the shot's grade — the adjustment layer named Colour; null when the shot has none. */
  colourLayer: () => CompLayer | null
  /** PO6a: *Grade the shot* — the Colour layer picked where it is, else made at the top of the stack with Lumetri Color on it, picked. */
  gradeShot: () => Promise<boolean>
  /** PO6b: the shots *Match to* offers (every other shot with a Post, else a clip in use; read as the list opens). */
  matchShots: MatchShot[]
  loadMatchShots: () => Promise<void>
  /** PO6b: the Colour layer matched to that shot's middle frame — a Levels (Individual Controls) on it, added or updated. */
  matchTo: (shotId: string) => Promise<boolean>
  /** PO2b: the Bin's newest pictures and clips, for *Add layer ▸ From the Bin* (read when the menu opens; the next open shows what came). */
  binRecent: BinPick[]
  loadBinRecent: () => Promise<void>
  /** A keyframe on the selected layer's property at the playhead — added, or the one there removed. */
  keyToggle: (path: string) => Promise<boolean>
  keyEase: (path: string, time: number, how: 'ease' | 'hold' | 'linear') => Promise<boolean>
  keyDelete: (path: string, time: number) => Promise<boolean>
  // ---- AE2c: masks ----
  masks: MaskInfo[]
  maskTool: MaskTool
  selectedMask: number | null                       // the mask's uid: its outline brighter on the frame, its vertices draggable
  poly: [number, number][]                          // the points tool's points so far, in comp pixels (cleared with the tool)
  setPoly: (points: [number, number][]) => void
  editorTab: EditorTab                              // UX9 U1: the editor sits under the selected layer's row — which part of it is open
  setEditorTab: (tab: EditorTab) => void
  selectMask: (uid: number | null) => void
  setMaskTool: (tool: MaskTool) => void
  loadMasks: () => Promise<void>
  /** A rectangle or ellipse mask on the selected layer, `rect` in comp pixels [x, y, w, h]. */
  addMask: (rect: [number, number, number, number], shape: 'rect' | 'ellipse') => Promise<boolean>
  /** A mask from points clicked on the frame (`mask.new`), in the layer's pixels. */
  addPolyMask: (points: [number, number][]) => Promise<boolean>
  /** One vertex of a mask moved (`mask.setVertex`), in the layer's pixels. */
  moveVertex: (uid: number, index: number, point: [number, number]) => Promise<boolean>
  // ---- D116: more masks ----
  maskView: MaskView                                // the overlay: outlines, or the masks filled
  setMaskView: (view: MaskView) => void
  /** The selected layer's visible content at the playhead traced into a mask (the server reads the layer's footage); `follow` keys it on every frame. */
  maskFromLayer: (follow: boolean) => Promise<boolean>
  /** EffectCraft tracks what is inside the selected mask from the playhead to the end of the shot (`track.mask`, classical, one undo step). */
  trackMask: () => Promise<boolean>
  /** EffectCraft's Object Matte on the selected layer from a click (layer pixels): applied at the playhead, propagated over the whole shot. */
  objectMatte: (point: [number, number]) => Promise<boolean>
  // ---- D118 (AE4a): passes on the selected layer ----
  passPreset: PassPreset
  passStrength: number
  passMouth: PassMouth                                   // AE4d (lipsync): the talking head drives the mouth, or the lip-sync model redraws it
  passScope: PassScope                                   // AE4e: this layer, or the stack from it down
  passWords: string                                      // RS6f (B25): what the pass is told — blank: the pass's own sentence (/capabilities.stage.layer_passes)
  passHead: Record<string, number>                     // D238: the face and lip-sync passes' head rack (the session's; sent with the pass)
  setPassHead: (head: Record<string, number>) => void
  passSeed: number | null                                // RS6f: the run's seed — none: the layer's
  repairArea: [number, number, number, number] | null     // D207 (PO4a): Repair's box on the frame [x, y, w, h] in the Post's pixels
  setRepairArea: (area: [number, number, number, number] | null) => void
  widenSides: WidenSides | null                          // D224 (PO4b): Widen's room, dragged on the viewer's edges
  widenEven: boolean                                     // D224: one share on every side (the frame's shape kept)
  setWidenSides: (sides: WidenSides | null) => void
  setWidenEven: (even: boolean) => void
  facePick: [number, number, number] | null                // D208 (PO5b): Face over everything below — the head clicked [x, y, frame] in the Post's pixels
  setFacePick: (pick: [number, number, number] | null) => void
  faceRef: { id: string; label: string; thumb?: string } | null   // D208: … the character's picture from the Bin (none: the person's own face)
  setFaceRef: (ref: { id: string; label: string; thumb?: string } | null) => void
  passSpeaker: string | null                             // PO5c (D218): Lip-sync over everything below — whose laid lines move the mouth (none: the only speaker)
  setSpeaker: (speaker: string | null) => void
  /** PO5c: the speakers whose lines are laid on the lanes, each with their name (the line's layer is named for them). */
  laidSpeakers: () => { id: string; name: string; lines: number }[]
  setPassWords: (words: string) => void
  setPassSeed: (seed: number | null) => void
  setPass: (preset: PassPreset, strength?: number) => void
  setMouth: (mouth: PassMouth) => void
  setScope: (scope: PassScope) => void
  pointLayerId: () => string | null                      // AE4e: the final layer the selected engine layer stands for (any kind but a processing layer)
  processingOf: (layer: number) => ProcessingRec | null  // the final's record behind an engine layer (a stable reference: a selector's result)
  processingStale: (layer: number) => boolean
  runProcessingAgain: () => Promise<boolean>
  removeProcessing: (pid: string) => Promise<boolean>
  /** PO1a (D204): the shot's new take brought in as the draft — in place: the edits and the layers above kept, the steps on the old frames stale. */
  redraft: (clipId?: string | null) => Promise<boolean>
  /** The final's layer behind the selected composition layer (null for a matte or the shadows). */
  finalLayerId: () => string | null
  /** A pass queued on the selected layer's final layer (a GPU job); its take lands as the layer's source and the composition syncs. */
  runPass: (point?: string) => Promise<boolean>
  /** U6c (04 §5): the shot's voiced lines not on a lane yet, laid one after another after the last one there (a breath between), each bound
   *  to its speaker's layer; the count laid. */
  layLines: () => Promise<number>
  /** The take the layer shows (null: its original frames); the composition swaps the footage in the same call. */
  useTake: (take: string | null) => Promise<boolean>
  dropTake: (take: string) => Promise<boolean>
  /** Every layer whose source moved on the final swapped in the composition (called when a pass's job lands). */
  syncSources: () => Promise<void>
  // ---- D118 (AE4b): the line as an audio layer ----
  /** The audio layer behind an engine layer id, when it is one. */
  audioOf: (layer: number) => AudioLayer | null
  /** The shot's voiced lines (GET /finals/{fid}/lines). */
  loadLines: () => Promise<FinalLine[]>
  /** A line attached at the playhead as an audio layer bound to its speaker's layer. */
  attachLine: (line: FinalLine) => Promise<boolean>
  removeAudio: (layer: number) => Promise<boolean>
  setMaskField: (uid: number, field: 'feather' | 'opacity' | 'expansion', value: number) => Promise<boolean>
  setMaskMode: (uid: number, mode: string) => Promise<boolean>
  invertMask: (uid: number, value: boolean) => Promise<boolean>
  removeMask: (uid: number) => Promise<boolean>
  // ---- AE2d: timing ----
  /** A layer's in / out trimmed, or moved by `delta` seconds (`layer.timing`). */
  setTiming: (id: number, patch: { in?: number; out?: number; delta?: number }) => Promise<boolean>
  /** The layer's footage slid under its in / out (`layer.slip`). */
  slip: (id: number, delta: number) => Promise<boolean>
  // ---- AE3: effects ----
  effects: EffectInfo[]
  fxValues: Record<string, unknown>                 // the selected layer's effect parameters by path (`effects/#1/blurriness`)
  catalog: Record<string, EffectDef>                 // the engine's definitions of the curated effects, by name
  before: string | null                              // the Before frame (every effect off) while comparing
  loadCatalog: (names: string[]) => Promise<void>
  addEffect: (name: string) => Promise<boolean>
  toggleEffect: (uid: number, value: boolean) => Promise<boolean>
  resetEffect: (uid: number) => Promise<boolean>
  removeEffect: (uid: number) => Promise<boolean>
  /** The frame with every effect off (nothing saved), shown while on. */
  compareBefore: (on: boolean) => Promise<void>
  // ---- PO2c (D204, S4): the compare — the picture against the same frame without the picked layer ----
  compare: CompareMode
  compareUrl: string | null
  compareFor: string | null                          // the frame, size and layer the compare picture shows (fetched again when they move)
  wipe: number                                       // the wipe's line, 0–1 across the picture: the picture with the layer left of it, without right
  // ---- PO2d (D204, S5): snapshots of the composition ----
  snapshots: CompSnapshot[]
  loadSnapshots: () => Promise<void>
  keepSnapshot: () => Promise<boolean>
  restoreSnapshot: (id: string) => Promise<boolean>
  setCompare: (mode: CompareMode) => void
  setWipe: (x: number) => void
  loadCompare: () => Promise<void>
}

const cache = new Map<string, string>()
const fullKeys: string[] = []
let wanted: { frame: number; side: Side } | null = null
let inflight: Promise<void> | null = null
let restTimer: number | null = null
let playTimer: number | null = null
let propsSeq = 0, masksSeq = 0

/** K10: a frame is the composition's — its final, the assembly and final revision it was made from, its edits — not its revision alone
 *  (every composition starts at 0: a remade one showed the old frames; a frame in flight while switching finals was the other final's). */
const ident = (c: Pick<Composition, 'final_id' | 'assembled_at' | 'final_revision' | 'revision'>) => `${c.final_id}:${c.assembled_at ?? ''}:${c.final_revision}:${c.revision}`
const key = (c: Pick<Composition, 'final_id' | 'assembled_at' | 'final_revision' | 'revision'>, frame: number, side: Side) => `${ident(c)}:${frame}:${side}`
/** The jobs the page knows: one running means the session renders on demand only (D97 / D113). */
export const queueBusy = (): boolean => Object.values(useSession.getState().jobs).some((j) => j.status === 'running')

const seenPasses = new Set<string>()                                           // D118: the pass jobs already synced into the composition

function clearCache(): void {
  for (const u of cache.values()) URL.revokeObjectURL(u)
  cache.clear()
  fullKeys.length = 0
}

async function fetchFrame(final: Final, comp: Composition, frame: number, side: Side): Promise<string | null> {
  const b = getBackend()
  if (!b) return null
  const ps = postSize(final, comp)
  const px = side === 'half' ? Math.round(Math.max(ps.w, ps.h) / 2) : 0
  const res = await fetchRead(`${baseUrl()}/finals/${final.id}/composition/frame?t=${frame / final.rate}&side=${px}`, { headers: { 'X-Loom-Token': b.token } })
  if (!res.ok) throw new Error(`frame ${frame}: ${res.status}`)
  const url = URL.createObjectURL(await res.blob())
  const k = key(comp, frame, side)
  const old = cache.get(k)
  if (old) URL.revokeObjectURL(old)
  cache.set(k, url)
  if (side === 'full') {
    fullKeys.push(k)
    while (fullKeys.length > FULL_KEEP) {
      const drop = fullKeys.shift()!
      const u = cache.get(drop)
      if (u) { URL.revokeObjectURL(u); cache.delete(drop) }
    }
  }
  return url
}

/** The chip's text: how much of the shot is cached, as a number alone (UX9 U2: the words flickered). The size shown and a running job
 *  are the chip's attributes, styled, not words. */
export function chipText(s: Pick<CompState, 'filled' | 'final'>): string {
  const n = s.final?.frames ?? 0
  return `${n ? Math.round((100 * s.filled) / n) : 0} %`
}

export const useComposition = create<CompState>((set, get) => {
  const show = (frame: number, side: Side): boolean => {
    const { comp } = get()
    if (!comp) return false
    const url = cache.get(key(comp, frame, side))
    if (!url) return false
    if (get().frame === frame && (side === 'full' || get().shown?.frame !== frame || get().shown?.side !== 'full')) set({ shown: { url, frame, side, revision: comp.revision } })
    return true
  }
  const count = (): number => {
    const { comp, final } = get()
    if (!comp || !final) return 0
    let n = 0
    for (let i = 0; i < final.frames; i++) if (cache.has(key(comp, i, 'half'))) n++
    return n
  }
  const pump = (): void => {
    if (inflight) return
    inflight = (async () => {
      try {
        while (wanted) {
          const { final, comp } = get()
          const w = wanted
          if (!final || !comp) { wanted = null; break }
          if (cache.has(key(comp, w.frame, w.side))) { wanted = null; show(w.frame, w.side); break }
          set({ fetching: true })
          try {
            await fetchFrame(final, comp, w.frame, w.side)
            set({ error: null, filled: count() })
          } catch (e) { set({ error: (e as Error).message }) }
          if (wanted === w) wanted = null
          show(w.frame, w.side)
        }
      } finally { inflight = null; set({ fetching: false }) }
    })()
  }
  const request = (frame: number, side: Side): void => {
    if (show(frame, side)) return
    if (side === 'half' && show(frame, 'full')) return            // a full frame already here says more than a half one would
    wanted = { frame, side }
    pump()
  }
  const stopPlay = (): void => { if (playTimer !== null) { window.clearTimeout(playTimer); playTimer = null } }
  const armRest = (): void => {
    if (restTimer !== null) window.clearTimeout(restTimer)
    restTimer = window.setTimeout(() => { restTimer = null; get().settle() }, REST_MS)
  }
  /** Review K116: a layer's transform at `t` (a parent of the selected layer); a property that cannot be read stays at its default. */
  const transformAt = async (fid: string, lid: number, t: number): Promise<LayerXf> => layerXf(await Promise.all(XF_PATHS.map(async (path) => {
    try { return { path, value: (await unwrap(http.GET('/finals/{fid}/composition/layers/{lid}/property', { params: { path: { fid, lid: String(lid) }, query: { path, t } } })) as { value?: unknown }).value } }
    catch { return { path, value: undefined } }
  })))
  /** After an edit: the composition again (its revision moved: the cache dropped, the frame asked again), the lists, the properties. */
  const edited = async (): Promise<void> => {
    await get().reload()
    await Promise.all([get().loadProps(), get().loadMasks()])
  }
  const run = async <T,>(what: string, call: () => Promise<T>): Promise<boolean> => {
    if (!get().finalId) return false
    set({ busy: true })
    try { await call(); await edited(); return true } catch (e) { useSession.getState().toast(`${what}: ${detail(e)}`, 'error'); return false } finally { set({ busy: false }) }
  }
  return {
    finalId: null, final: null, comp: null, frame: 0, playing: false, shown: null, fetching: false, filled: 0, error: null,
    layers: [], selected: null, props: [], propsAt: null, parentXfs: [], keysOf: {}, uidOf: {}, busy: false, masks: [], maskTool: 'off', selectedMask: null, poly: [], maskView: 'lines', editorTab: 'props', passPreset: 'cleanup', passStrength: 0.1, passMouth: 'head', passScope: 'layer', passWords: '', passSeed: null, repairArea: null, facePick: null, faceRef: null, passSpeaker: null, effects: [], fxValues: {}, catalog: {}, before: null,
    binRecent: [],
    loadBinRecent: async () => {
      try {
        const [img, vid] = await Promise.all((['image', 'video'] as const).map((kind) => unwrap(http.GET('/assets', { params: { query: { folder: 'all', kind, sort: 'created_desc', limit: 10 } } }))))
        const pick = (items: unknown[], kind: 'image' | 'video'): BinPick[] => (items as { id: string; prompt_text?: string | null; name?: string | null }[])
          .map((a) => ({ id: a.id, kind, label: (a.prompt_text || a.name || a.id).slice(0, 48) }))
        set({ binRecent: [...pick(img.items, 'image'), ...pick(vid.items, 'video')] })
      } catch { /* the menu shows what it had */ }
    },
    addLayer: async (kind, opts = {}) => {
      const s = get()
      if (!s.finalId) return false
      set({ busy: true })
      try {
        const above = kind === 'duplicate' ? undefined : (s.selected ?? undefined)
        const r = await http.POST('/finals/{fid}/composition/layer', { params: { path: { fid: s.finalId } },
          body: { kind, ...(above !== undefined ? { above } : {}), ...(kind === 'duplicate' ? { layer: s.selected ?? undefined } : {}), ...opts } })
        if (r.error) { useSession.getState().toast(`Add layer: ${(r.error as { detail?: string }).detail ?? 'refused'}`, 'error'); return false }
        await edited()
        const lid = Number(r.data?.result)
        if (Number.isFinite(lid)) get().select(lid)
        return true
      } finally { set({ busy: false }) }
    },
    colourLayer: () => get().layers.find((l) => l.name === COLOUR_LAYER && !!l.switches.adjustment) ?? null,
    gradeShot: async () => {
      if (!get().comp) return false
      const have = get().colourLayer()
      if (have) { get().select(have.id); get().setEditorTab('effects'); return true }
      get().select(null)                                                                  // nothing picked: the new layer goes on top
      if (!(await get().addLayer('adjustment', { name: COLOUR_LAYER }))) return false
      const ok = await get().addEffect('Lumetri Color')
      get().setEditorTab('effects')
      return ok
    },
    matchShots: [],
    loadMatchShots: async () => {
      const fid = get().finalId
      if (!fid) { set({ matchShots: [] }); return }
      try {
        const r = await unwrap(http.GET('/finals/{fid}/composition/match', { params: { path: { fid } } }))
        if (get().finalId === fid) set({ matchShots: r.items as MatchShot[] })
      } catch { /* the list keeps what it had */ }
    },
    matchTo: async (shotId) => {
      const s = get(), l = s.colourLayer()
      if (!s.finalId || !l) return false
      set({ busy: true })
      try {
        const r = await http.POST('/finals/{fid}/composition/match', { params: { path: { fid: s.finalId } }, body: { layer: l.id, shot_id: shotId } })
        if (r.error) { useSession.getState().toast(`Match: ${(r.error as { detail?: string }).detail ?? 'refused'}`, 'error'); return false }
        await edited()
        const name = get().matchShots.find((m) => m.shot_id === shotId)?.name ?? 'the shot'
        useSession.getState().toast(`Matched to ${name}: Levels on the Colour layer`, 'info')
        return true
      } finally { set({ busy: false }) }
    },
    loadLayers: async () => {
      const fid = get().finalId
      if (!fid || !get().comp) { set({ layers: [] }); return }
      try {
        const r = await unwrap(http.GET('/finals/{fid}/composition/layers', { params: { path: { fid } } }))
        const layers = r.items as unknown as CompLayer[]
        const sel = get().selected, chainWas = sel === null ? '' : parentChain(get().layers, sel).join()
        set({ layers })
        // review K116: the list lands after the properties (reload does not wait for it) — a parent chain that changed reads its transforms again
        if (sel !== null && get().selected === sel && layers.some((l) => l.id === sel) && parentChain(layers, sel).join() !== chainWas) void get().loadProps()
        if (get().selected !== null && !layers.some((l) => l.id === get().selected)) set({ selected: null, props: [], propsAt: null, parentXfs: [], keysOf: {}, uidOf: {} })
      } catch (e) { set({ error: detail(e) }) }
    },
    select: (id) => { set({ selected: id, props: [], propsAt: null, parentXfs: [], keysOf: {}, uidOf: {}, masks: [], effects: [], fxValues: {}, selectedMask: null, maskTool: 'off', poly: [] }); if (id !== null) { void get().loadProps(); void get().loadMasks() } },
    loadProps: async () => {
      const fid = get().finalId, sel = get().selected
      if (!fid || sel === null) return
      const n = ++propsSeq
      const frame = get().frame, t = frame / (get().final?.rate ?? 16)
      const parents = Promise.all(parentChain(get().layers, sel).map((lid) => transformAt(fid, lid, t)))
      try {
        const r = await unwrap(http.GET('/finals/{fid}/composition/layers/{lid}', { params: { path: { fid, lid: String(sel) } } })) as { properties?: FlatProp[] }
        const listed = (r.properties ?? []).filter((p) => (EDITABLE as readonly string[]).includes(p.path))
        const fxValues = Object.fromEntries((r.properties ?? []).filter((p) => p.path.startsWith('effects/')).map((p) => [p.path, p.value]))   // AE3: the effects' dials
        if (get().selected === sel && n === propsSeq) set({ fxValues })
        const keysOf: Record<string, PropKey[]> = {}
        const uidOf: Record<string, number | string> = {}
        const value: Record<string, unknown> = {}
        await Promise.all(listed.map(async (p) => {
          // review K116: each value at the playhead — the layer's list says the engine's own time, so a keyed layer showed (and an edit
          // wrote back) another frame's position
          const k = await unwrap(http.GET('/finals/{fid}/composition/layers/{lid}/property', { params: { path: { fid, lid: String(sel) }, query: { path: p.path, t } } })) as { keys?: PropKey[]; uid?: number | string; value?: unknown }
          keysOf[p.path] = k.keys ?? []
          if (k.uid !== undefined) uidOf[p.path] = k.uid
          if (k.value !== undefined) value[p.path] = k.value
        }))
        const props = listed.map((p) => (p.path in value ? { ...p, value: value[p.path] } : p))
        const parentXfs = await parents                                                     // review K116: the parents' transforms at the same frame
        if (get().selected === sel && n === propsSeq) set({ props, keysOf, uidOf, propsAt: frame, parentXfs })      // a newer read (another frame) wins
      } catch (e) { set({ error: detail(e) }) }
    },
    command: (id, params, what) => run(what, () => unwrap(http.POST('/finals/{fid}/composition/command', { params: { path: { fid: get().finalId! } }, body: { id, params } }))),
    batch: (steps, what) => run(what, () => unwrap(http.POST('/finals/{fid}/composition/batch', { params: { path: { fid: get().finalId! } }, body: { steps: steps.map((s) => ({ id: s.id, params: s.params ?? {} })) } }))),
    setProp: (path, value, time) => {
      const sel = get().selected
      if (sel === null) return Promise.resolve(false)
      // review K116: a property with keys is set at the playhead (a key there), never as a static value under its keys
      const at = time ?? (get().keysOf[path]?.length ? get().frame / (get().final?.rate ?? 16) : null)
      return run('Set the property', () => unwrap(http.POST('/finals/{fid}/composition/property', { params: { path: { fid: get().finalId! } }, body: { layer: sel, path, value, time: at } })))
    },
    nudge: (dx, dy) => { const sel = get().selected; return sel === null ? Promise.resolve(false) : get().command('layer.nudge', { x: dx, y: dy, layers: [sel] }, 'Move the layer') },
    undo: () => get().command('edit.undo', {}, 'Undo'),
    redo: () => get().command('edit.redo', {}, 'Redo'),
    layerSwitch: (id, name, value) => get().command('layer.setSwitch', { layers: [id], switch: name, value }, 'Switch the layer'),
    setBlend: (id, mode) => get().command('layer.setBlendMode', { layers: [id], mode }, 'Blend mode'),
    setMatte: (id, matte, kind) => get().command('layer.setTrackMatte', { layer: id, matte, kind }, 'Track matte'),
    setParent: (id, parent) => get().command('layer.setParent', { layers: [id], parent }, 'Parent'),
    arrange: (id, to) => get().command('layer.arrange', { layers: [id], to }, 'Arrange the layers'),
    keyToggle: (path) => {
      const sel = get().selected, f = get().final
      if (sel === null || !f) return Promise.resolve(false)
      return get().batch([{ id: 'time.set', params: { time: get().frame / f.rate } }, { id: 'prop.toggleKey', params: { layer: sel, path } }], 'Keyframe')
    },
    keyEase: (path, time, how) => {
      const sel = get().selected
      if (sel === null) return Promise.resolve(false)
      const step = how === 'ease' ? { id: 'keys.easyEase' } : how === 'hold' ? { id: 'keys.toggleHold' } : { id: 'keys.interpolation', params: { interpolation: 'linear' } }
      return get().batch([{ id: 'keys.select', params: { keys: [{ layer: sel, prop: get().uidOf[path] ?? path, time }] } }, step], 'Keyframe')
    },
    keyDelete: (path, time) => {
      const sel = get().selected
      if (sel === null) return Promise.resolve(false)
      return get().batch([{ id: 'keys.select', params: { keys: [{ layer: sel, prop: get().uidOf[path] ?? path, time }] } }, { id: 'keys.delete' }], 'Delete the keyframe')
    },
    // ---- AE2c: masks ----
    setMaskTool: (maskTool) => set({ maskTool, poly: [] }),
    setPoly: (poly) => set({ poly }),
    setEditorTab: (editorTab) => set({ editorTab }),
    selectMask: (selectedMask) => set({ selectedMask }),
    addPolyMask: (points) => {
      const sel = get().selected
      if (sel === null || points.length < 3) return Promise.resolve(false)
      return get().command('mask.new', { layer: sel, vertices: points.map(([x, y]) => [Math.round(x), Math.round(y)]), closed: true }, 'Mask')
    },
    moveVertex: (uid, index, point) => get().command('mask.setVertex', { layer: get().selected, mask: uid, index, point: [Math.round(point[0]), Math.round(point[1])] }, 'Mask vertex'),
    // ---- D116: more masks ----
    setMaskView: (maskView) => set({ maskView }),
    maskFromLayer: async (follow) => {
      const s = get()
      if (s.selected === null || !s.finalId || !s.final || s.busy) return false
      set({ busy: true })
      try {
        const r = await http.POST('/finals/{fid}/composition/layers/{lid}/mask_from_content', { params: { path: { fid: s.finalId, lid: String(s.selected) } }, body: { t: s.frame / s.final.rate, follow, tolerance: 1.5, max_points: 160 } })
        if (r.error) { useSession.getState().toast(`Mask from the layer: ${(r.error as { detail?: string }).detail ?? 'refused'}`, 'error'); return false }
        const res = (r.data as { result?: { points?: number; frames?: number } }).result
        useSession.getState().toast(`Mask from the layer: ${res?.points ?? 0} points${follow ? `, following over ${res?.frames ?? 1} frames` : ''}`, 'success')
        await edited()
        return true
      } finally { set({ busy: false }) }
    },
    trackMask: async () => {
      const s = get()
      if (s.selected === null || s.selectedMask === null || !s.final) return false
      const t = s.frame / s.final.rate
      const ok = await get().batch([{ id: 'time.set', params: { time: t } }, { id: 'track.mask', params: { layer: s.selected, mask: s.selectedMask, method: 'positionScaleRotation', direction: 'forward', wait: true } }], 'Follow the motion')
      if (ok) useSession.getState().toast('The mask follows the motion from the playhead to the end', 'success')
      return ok
    },
    // ---- D118 (AE4a): passes ----
    setPass: (preset, strength) => set({ passPreset: preset, passStrength: strength ?? passStrength(preset), ...(preset !== get().passPreset ? { passWords: '' } : {}) }),   // another pass: its own words
    setPassWords: (passWords) => set({ passWords }),
    passHead: {},
    setPassHead: (passHead) => set({ passHead }),
    setPassSeed: (passSeed) => set({ passSeed }),
    setRepairArea: (repairArea) => set({ repairArea }),
    widenSides: null, widenEven: true,
    setWidenSides: (widenSides) => set({ widenSides }),
    setWidenEven: (widenEven) => set({ widenEven }),
    setFacePick: (facePick) => set({ facePick }),
    setFaceRef: (faceRef) => set({ faceRef }),
    setSpeaker: (passSpeaker) => set({ passSpeaker }),
    laidSpeakers: () => {
      const s = get()
      const out = new Map<string, { id: string; name: string; lines: number }>()
      for (const a of s.comp?.audio ?? []) {
        if (!a.speaker) continue
        const name = s.layers.find((l) => l.id === a.layer)?.name.split(' · ')[0] || a.speaker
        const e = out.get(a.speaker) ?? { id: a.speaker, name, lines: 0 }
        e.lines += 1
        out.set(a.speaker, e)
      }
      return [...out.values()]
    },
    setMouth: (mouth) => set({ passMouth: mouth }),
    setScope: (scope) => set({ passScope: scope }),
    pointLayerId: () => { const s = get(); const cl = s.comp?.layers.find((l) => l.layer === s.selected); return cl ? cl.id : null },   // PO2a (R3): a step is a point too
    processingOf: (layer) => {
      const s = get()
      const pid = Object.entries(s.comp?.processing ?? {}).find(([, eid]) => eid === layer)?.[0]
      return (pid ? (s.final?.processing ?? []).find((p) => p.id === pid) : undefined) ?? null
    },
    processingStale: (layer) => {
      const s = get()
      const pid = Object.entries(s.comp?.processing ?? {}).find(([, eid]) => eid === layer)?.[0]
      return !!pid && !!s.comp?.processing_stale?.[pid]
    },
    runProcessingAgain: async () => {
      const s = get()
      const proc = s.selected !== null ? s.processingOf(s.selected) : null
      if (!proc) return false
      set({ passScope: 'below', passPreset: proc.preset as PassPreset, passStrength: proc.strength,
        ...((proc.preset === 'face' || proc.preset === 'lipsync') && proc.pick?.length === 3 ? { facePick: proc.pick as [number, number, number], faceRef: proc.ref_asset ? { id: proc.ref_asset, label: 'the picture it was made from' } : null } : {}),   // D208
        ...(proc.preset === 'lipsync' ? { passSpeaker: proc.speaker ?? null, passMouth: (proc.mouth ?? 'head') as PassMouth } : {}),
        ...(proc.preset === 'widen' && proc.widen?.length === 4 ? { widenSides: proc.widen as WidenSides } : {}) })   // D224: the same room   // PO5c (D218): the same speaker's lines (where they are laid now), the same mouth
      return get().runPass(proc.above)
    },
    removeProcessing: async (pid) => {
      const s = get()
      if (!s.finalId) return false
      set({ busy: true })
      try {
        const r = await http.DELETE('/finals/{fid}/processing/{pid}', { params: { path: { fid: s.finalId, pid } } })
        if (r.error) { useSession.getState().toast(`Processing layer: ${(r.error as { detail?: string }).detail ?? 'refused'}`, 'error'); return false }
        await edited()
        return true
      } finally { set({ busy: false }) }
    },
    redraft: async (clipId) => {
      const s = get()
      if (!s.finalId) return false
      set({ busy: true })
      try {
        const r = await http.POST('/finals/{fid}/draft', { params: { path: { fid: s.finalId } }, body: clipId ? { clip_id: clipId } : {} })
        if (r.error) { useSession.getState().toast(`The new draft: ${(r.error as { detail?: string }).detail ?? 'refused'}`, 'error'); return false }
        set({ frame: Math.min(get().frame, Math.max(0, (r.data?.final.frames ?? 1) - 1)) })
        await edited()
        void import('../stage/finalShot').then((m) => m.useFinals.getState().load())
        useSession.getState().toast('The new take is the draft — the edits and the layers above it kept', 'success')
        return true
      } finally { set({ busy: false }) }
    },
    finalLayerId: () => { const s = get(); const cl = s.comp?.layers.find((l) => l.layer === s.selected); return cl && (cl.kind === 'figure' || cl.kind === 'plate') ? cl.id : null },
    layLines: async () => {
      const s = get()
      if (!s.finalId || !s.final || !s.comp) return 0
      const lines = await get().loadLines()
      const on = new Set((s.comp.audio ?? []).map((a) => `${a.node_id}:${a.index}`))
      const owed = lines.filter((l) => !on.has(`${l.node_id}:${l.index}`))
      if (!owed.length) return 0
      const ends = (s.comp.audio ?? []).map((a) => s.layers.find((l) => l.id === a.layer)?.out ?? 0)           // the lines already on the lanes end there
      let t = ends.length ? Math.max(...ends) + 0.25 : 0
      set({ busy: true })
      let laid = 0
      try {
        for (const line of owed) {
          const r = await http.POST('/finals/{fid}/composition/audio', { params: { path: { fid: s.finalId } },
            body: { asset_id: line.audio_asset_id, layer_id: line.layer_id, node_id: line.node_id, index: line.index, t } })
          if (r.error) { useSession.getState().toast(`Line: ${(r.error as { detail?: string }).detail ?? 'refused'}`, 'error'); break }
          laid += 1
          t += (line.duration_s ?? 2) + 0.25
        }
        if (laid) await edited()
        return laid
      } finally { set({ busy: false }) }
    },
    runPass: async (point) => {
      const s = get()
      const below = s.passScope === 'below' || (point === undefined && s.selected !== null && !!s.processingOf(s.selected))   // PO2a: from a step, over everything below
      const lid = point ?? (below ? s.pointLayerId() : s.finalLayerId())
      if (!s.finalId || !lid) { useSession.getState().toast(below ? 'Pick the layer the processing starts from' : 'A pass runs on a character layer or the plate', 'info'); return false }
      if (s.passPreset === 'repair' && !s.repairArea) { useSession.getState().toast('Draw the area to repair on the frame first (Repair › Draw the area)', 'info'); return false }
      const widen = s.passPreset === 'widen' && s.widenSides && s.widenSides.reduce((a, b) => a + b, 0) >= 16 ? s.widenSides.map(Math.round) : null
      if (s.passPreset === 'widen' && !widen) { useSession.getState().toast("Drag the frame's edges out first (Widen: the handles on the viewer)", 'info'); return false }
      const face = below && (s.passPreset === 'face' || s.passPreset === 'lipsync')   // D208 (PO5b): on the person picked; PO5c (D218): Lip-sync too
      const lips = below && s.passPreset === 'lipsync'
      if (face && !s.facePick) { useSession.getState().toast(`Pick the person first: ${passLabel(s.passPreset)} › Pick the person, then click their head on the frame`, 'info'); return false }
      const r = await http.POST('/finals/{fid}/layers/{lid}/pass', { params: { path: { fid: s.finalId, lid } }, body: { preset: s.passPreset, strength: s.passStrength, mouth: s.passMouth, scope: below ? 'below' : s.passScope, ...(s.passPreset === 'repair' && s.repairArea ? { area: s.repairArea } : {}), ...(widen ? { widen } : {}),
        ...(face && s.facePick ? { pick: s.facePick, ref_asset: s.faceRef?.id ?? null } : {}), ...(s.passPreset === 'face' || s.passPreset === 'lipsync' ? s.passHead : {}), ...(lips ? { speaker: speakerFor(s) } : {}), words: s.passWords.trim() || null, seed: s.passSeed } })
      if (r.error) { useSession.getState().toast(`Pass: ${(r.error as { detail?: string }).detail ?? 'refused'}`, 'error'); return false }
      useSession.getState().toast(lips ? 'Lip-sync queued over the stack from the layer down — the pose read, a talking head per line, then the head in batches; a new step lands above it'
        : face ? 'Face queued over the stack from the layer down — the pose read first, then the head in batches; a new step lands above it'
        : below ? `${passLabel(s.passPreset)} pass queued over the stack from the layer down — a new step lands above it`
        : `${passLabel(s.passPreset)} pass queued on the layer — its take lands as the layer's source`
        + (s.passPreset === 'face' || s.passPreset === 'lipsync' ? ' (several jobs: the head in batches, then the paste)' : ''), 'success')
      void get().reload()
      return true
    },
    useTake: async (take) => {
      const s = get()
      const lid = s.finalLayerId()
      if (!s.finalId || !lid) return false
      set({ busy: true })
      try {
        const r = await http.POST('/finals/{fid}/layers/{lid}/source', { params: { path: { fid: s.finalId, lid } }, body: { take } })
        if (r.error) { useSession.getState().toast(`Take: ${(r.error as { detail?: string }).detail ?? 'refused'}`, 'error'); return false }
        await edited()
        return true
      } finally { set({ busy: false }) }
    },
    dropTake: async (take) => {
      const s = get()
      const lid = s.finalLayerId()
      if (!s.finalId || !lid) return false
      set({ busy: true })
      try {
        const r = await http.DELETE('/finals/{fid}/layers/{lid}/takes/{take}', { params: { path: { fid: s.finalId, lid, take } } })
        if (r.error) { useSession.getState().toast(`Take: ${(r.error as { detail?: string }).detail ?? 'refused'}`, 'error'); return false }
        await edited()
        return true
      } finally { set({ busy: false }) }
    },
    // ---- D118 (AE4b): the line as an audio layer ----
    audioOf: (layer) => get().comp?.audio.find((a) => a.layer === layer) ?? null,
    loadLines: async () => {
      const fid = get().finalId
      if (!fid) return []
      const r = await http.GET('/finals/{fid}/lines', { params: { path: { fid } } })
      return r.error ? [] : ((r.data as { items: FinalLine[] }).items ?? [])
    },
    attachLine: async (line) => {
      const s = get()
      if (!s.finalId || !s.final) return false
      set({ busy: true })
      try {
        const r = await http.POST('/finals/{fid}/composition/audio', { params: { path: { fid: s.finalId } },
          body: { asset_id: line.audio_asset_id, layer_id: line.layer_id, node_id: line.node_id, index: line.index, t: s.frame / s.final.rate } })
        if (r.error) { useSession.getState().toast(`Line: ${(r.error as { detail?: string }).detail ?? 'refused'}`, 'error'); return false }
        useSession.getState().toast(`${line.speaker_name ?? 'The line'} attached at the playhead — move it on its lane`, 'success')
        await edited()
        return true
      } finally { set({ busy: false }) }
    },
    removeAudio: async (layer) => {
      const s = get()
      if (!s.finalId) return false
      set({ busy: true })
      try {
        const r = await http.DELETE('/finals/{fid}/composition/audio/{layer}', { params: { path: { fid: s.finalId, layer } } })
        if (r.error) { useSession.getState().toast(`Line: ${(r.error as { detail?: string }).detail ?? 'refused'}`, 'error'); return false }
        if (s.selected === layer) set({ selected: null })
        await edited()
        return true
      } finally { set({ busy: false }) }
    },
    syncSources: async () => {
      const s = get()
      if (!s.finalId || !s.comp) return
      const r = await http.POST('/finals/{fid}/composition/sync', { params: { path: { fid: s.finalId } } })
      if (!r.error) await edited()
    },
    objectMatte: async (point) => {
      const s = get()
      if (s.selected === null || !s.final) return false
      const frame = s.frame
      const ok = await get().batch([
        { id: 'objectMatte.apply', params: { layer: s.selected, point: [Math.round(point[0]), Math.round(point[1])], frame, before: frame, after: Math.max(0, s.final.frames - 1 - frame) } },
        { id: 'objectMatte.propagate', params: { layer: s.selected, wait: true } }], 'Object matte')
      if (ok) { useSession.getState().toast('Object Matte on the layer: an effect, listed under Effects; it follows the thing across the shot', 'success'); set({ maskTool: 'off' }) }
      return ok
    },
    loadMasks: async () => {
      const fid = get().finalId, sel = get().selected
      if (!fid || sel === null) return
      const n = ++masksSeq
      const t = get().frame / (get().final?.rate ?? 16)
      try {
        const r = await unwrap(http.GET('/finals/{fid}/composition/layers/{lid}', { params: { path: { fid, lid: String(sel) }, query: { tree: true } } })) as { properties?: TreeNode }
        // review K116: a keyed (following) mask's shape at the playhead, not at the engine's own time
        const masks = await Promise.all(masksOf(r.properties).map(async (m) => {
          if (!m.animated) return m
          const p = await unwrap(http.GET('/finals/{fid}/composition/layers/{lid}/property', { params: { path: { fid, lid: String(sel) }, query: { path: `${m.path}/path`, t } } })).catch(() => null) as { value?: unknown } | null
          if (p?.value === undefined) return m
          const at = masksOf({ children: [{ path: 'masks', children: [{ uid: m.uid, path: m.path, children: [{ path: `${m.path}/path`, value: p.value }] }] }] })[0]
          return { ...m, vertices: at.vertices, inTangents: at.inTangents, outTangents: at.outTangents, closed: at.closed }
        }))
        if (get().selected === sel && n === masksSeq) {
          set({ masks, effects: effectsOf(r.properties), selectedMask: masks.some((m) => m.uid === get().selectedMask) ? get().selectedMask : masks.length ? masks[masks.length - 1].uid : null })   // one tree read: the masks and the effects; the newest mask selected
        }
      } catch (e) { set({ error: detail(e) }) }
    },
    // ---- AE3: effects ----
    loadCatalog: async (names) => {
      const fid = get().finalId
      if (!fid || !names.length) return
      try {
        const r = await unwrap(http.GET('/finals/{fid}/composition/effects', { params: { path: { fid }, query: { names: names.join(',') } } }))
        const defs = r.items as unknown as EffectDef[]
        set({ catalog: Object.fromEntries(defs.map((d) => [d.name, d])) })
      } catch (e) { set({ error: detail(e) }) }
    },
    addEffect: (name) => { const sel = get().selected; return sel === null ? Promise.resolve(false) : get().command('effect.apply', { effect: name, layers: [sel] }, name) },
    toggleEffect: (uid, value) => get().command('effect.toggle', { layer: get().selected, effect: uid, value }, 'Effect'),
    resetEffect: (uid) => get().command('effect.reset', { layer: get().selected, effect: uid }, 'Reset the effect'),
    removeEffect: (uid) => get().command('effect.remove', { layer: get().selected, effect: uid }, 'Remove the effect'),
    snapshots: [],
    loadSnapshots: async () => {
      const fid = get().finalId
      if (!fid || !get().comp) { set({ snapshots: [] }); return }
      try { const r = await unwrap(http.GET('/finals/{fid}/composition/snapshots', { params: { path: { fid } } })); if (get().finalId === fid) set({ snapshots: r.items }) }
      catch { /* the list stays as it was */ }
    },
    keepSnapshot: async () => {
      const fid = get().finalId
      if (!fid) return false
      const r = await http.POST('/finals/{fid}/composition/snapshots', { params: { path: { fid } } })
      if (r.error) { useSession.getState().toast(`Snapshot: ${(r.error as { detail?: string }).detail ?? 'refused'}`, 'error'); return false }
      await get().loadSnapshots()
      useSession.getState().toast('The composition kept as a snapshot', 'success')
      return true
    },
    restoreSnapshot: async (id) => {
      const fid = get().finalId
      if (!fid) return false
      set({ busy: true })
      try {
        const r = await http.POST('/finals/{fid}/composition/snapshots/{sid}/restore', { params: { path: { fid, sid: id } } })
        if (r.error) { useSession.getState().toast(`Restore: ${(r.error as { detail?: string }).detail ?? 'refused'}`, 'error'); return false }
        await edited()
        await get().loadSnapshots()
        useSession.getState().toast('The composition as the snapshot kept it — the one before is a snapshot too', 'success')
        return true
      } finally { set({ busy: false }) }
    },
    compare: 'off', compareUrl: null, compareFor: null, wipe: 0.5,
    setCompare: (mode) => {
      const next = get().compare === mode ? 'off' : mode
      if (next === 'off') { const u = get().compareUrl; if (u) URL.revokeObjectURL(u); set({ compare: 'off', compareUrl: null, compareFor: null }); return }
      set({ compare: next })
      void get().loadCompare()
    },
    setWipe: (x) => set({ wipe: Math.max(0, Math.min(1, x)) }),
    loadCompare: async () => {
      const { final, comp, frame, shown, selected, compare } = get()
      const b = getBackend()
      if (compare === 'off' || !final || !comp || !b || selected === null) return
      const ps = postSize(final, comp), px = shown?.side === 'full' ? 0 : Math.round(Math.max(ps.w, ps.h) / 2)
      const want = `${ident(comp)}:${frame}:${px}:${selected}`
      if (get().compareFor === want) return
      set({ compareFor: want })
      try {
        const res = await fetchRead(`${baseUrl()}/finals/${final.id}/composition/frame?t=${frame / final.rate}&side=${px}&without=${selected}`, { headers: { 'X-Loom-Token': b.token } })
        if (!res.ok) throw new Error(`compare: ${res.status}`)
        const url = URL.createObjectURL(await res.blob())
        if (get().compareFor !== want || get().compare === 'off') { URL.revokeObjectURL(url); return }
        const old = get().compareUrl
        if (old) URL.revokeObjectURL(old)
        set({ compareUrl: url })
      } catch (e) { set({ error: (e as Error).message, compareFor: null }) }
    },
    compareBefore: async (on) => {
      const old = get().before
      if (old) { URL.revokeObjectURL(old); set({ before: null }) }
      if (!on) return
      const { final, comp, frame, shown } = get()
      const b = getBackend()
      if (!final || !comp || !b) return
      const ps = postSize(final, comp), px = shown?.side === 'full' ? 0 : Math.round(Math.max(ps.w, ps.h) / 2)
      try {
        const res = await fetchRead(`${baseUrl()}/finals/${final.id}/composition/frame?t=${frame / final.rate}&side=${px}&before=true`, { headers: { 'X-Loom-Token': b.token } })
        if (!res.ok) throw new Error(`before: ${res.status}`)
        const url = URL.createObjectURL(await res.blob())
        if (get().frame === frame && get().comp?.revision === comp.revision) set({ before: url }); else URL.revokeObjectURL(url)
      } catch (e) { set({ error: (e as Error).message }) }
    },
    addMask: (rect, shape) => {
      const sel = get().selected
      if (sel === null) return Promise.resolve(false)
      return get().command('layer.addMask', { layer: sel, shape, rect }, 'Mask')
    },
    setMaskField: (uid, field, value) => get().command('layer.mask.set', { layer: get().selected, mask: uid, field, value }, 'Mask'),
    setMaskMode: (uid, mode) => get().command('layer.mask.mode', { layer: get().selected, mask: uid, mode }, 'Mask mode'),
    invertMask: (uid, value) => get().command('layer.mask.invert', { layer: get().selected, mask: uid, value }, 'Mask'),
    removeMask: (uid) => get().command('layer.mask.remove', { layer: get().selected, mask: uid }, 'Remove the mask'),
    // ---- AE2d: timing ----
    setTiming: (id, patch) => get().command('layer.timing', { layers: [id], ...patch }, 'Timing'),
    slip: (id, delta) => get().command('layer.slip', { layers: [id], delta }, 'Slip'),
    close: () => set({ finalId: null, final: null, comp: null, frame: 0, playing: false, shown: null, fetching: false, filled: 0, error: null, layers: [], selected: null, propsAt: null, parentXfs: [] }),
    open: async (finalId) => {
      if (get().finalId !== finalId) { get().togglePlay(false); set({ finalId, frame: 0, shown: null, comp: null, final: null }) }
      await get().reload()
    },
    reload: async () => {
      const id = get().finalId
      if (!id) return
      try {
        const final = await unwrap(http.GET('/finals/{fid}', { params: { path: { fid: id } } }))
        let comp: Composition | null = null
        try { comp = await unwrap(http.GET('/finals/{fid}/composition', { params: { path: { fid: id } } })) } catch { comp = null }
        if (get().finalId !== id) return                                  // K10: another final was opened meanwhile — this reply is not its
        const was = get().comp
        if ((comp ? ident(comp) : null) !== (was ? ident(was) : null) || get().final?.id !== final.id) {
          clearCache(); wanted = null
          if (get().before) URL.revokeObjectURL(get().before!)
          // viewport check: an edit keeps the last frame on screen until the new one lands (it blanked behind "loading the first frame…"
          // after every move — the layer seemed to jump back, then vanish); another final's picture is never shown for this one
          set({ ...(get().final?.id !== final.id ? { shown: null } : {}), filled: 0, before: null })
        }
        set({ final, comp, error: null, frame: Math.min(get().frame, Math.max(0, final.frames - 1)) })
        if (comp) { request(get().frame, 'half'); armRest() }
        void get().loadLayers()
      } catch (e) { set({ error: (e as Error).message }) }
    },
    setFrame: (n) => {
      const f = get().final
      const frame = Math.max(0, Math.min(f ? f.frames - 1 : 0, Math.round(n)))
      if (get().before) { URL.revokeObjectURL(get().before!); set({ before: null }) }   // the Before frame was this frame's
      set({ frame })
      request(frame, 'half')
      if (!get().playing) armRest()
    },
    step: (d) => { get().togglePlay(false); get().setFrame(get().frame + d) },
    home: () => { get().togglePlay(false); get().setFrame(0) },
    end: () => { get().togglePlay(false); get().setFrame((get().final?.frames ?? 1) - 1) },
    togglePlay: (on) => {
      const next = on ?? !get().playing
      if (next === get().playing) return
      set({ playing: next })
      stopPlay()
      if (!next) { armRest(); return }
      const period = 1000 / (get().final?.rate ?? 16)
      const loop = async (): Promise<void> => {
        if (!get().playing) return
        const t0 = performance.now()
        const n = get().final?.frames ?? 0
        const frame = n ? (get().frame + 1) % n : 0
        set({ frame })
        if (!show(frame, 'half') && !show(frame, 'full')) {       // not here yet: the clock waits for it (a first pass runs as fast as the frames come)
          wanted = { frame, side: 'half' }
          pump()
          while (inflight && get().playing && get().frame === frame) await inflight
        }
        if (!get().playing) return
        playTimer = window.setTimeout(() => void loop(), Math.max(0, period - (performance.now() - t0)))
      }
      playTimer = window.setTimeout(() => void loop(), period)
    },
    settle: () => {
      if (get().playing || !get().comp) return
      request(get().frame, 'full')
      // review K116: the playhead rests on another frame than the properties were read at — their values (and a following mask's shape) there
      const s = get()
      if (s.selected !== null && s.propsAt !== null && s.propsAt !== s.frame && !s.busy) { void s.loadProps(); if (s.masks.some((m) => m.animated)) void s.loadMasks() }
    },
    tick: async () => {
      const { final, comp, playing, finalId } = get()
      if (finalId && comp) {                                                   // D118: a pass's job landed — the composition takes the layer's new source
        for (const j of Object.values(useSession.getState().jobs)) {
          if (j.kind === 'layer_pass' && j.origin?.ref === finalId && j.status === 'done' && !seenPasses.has(j.id)) { seenPasses.add(j.id); void get().syncSources() }
        }
      }
      if (!final || !comp || playing || inflight || wanted || queueBusy()) return
      for (let i = 0; i < final.frames; i++) {
        const frame = (get().frame + i) % final.frames
        if (!cache.has(key(comp, frame, 'half'))) {
          set({ fetching: true })
          inflight = fetchFrame(final, comp, frame, 'half').then(() => { set({ filled: count(), error: null }) }).catch((e: Error) => set({ error: e.message }))
            .finally(() => { inflight = null; set({ fetching: false }); if (wanted) pump() })   // V85: a seek asked during the idle fill is served now, not at the 300 ms settle
          await inflight
          return
        }
      }
    },
  }
})

// D121 (AW2): the Final level's transport — the composition's frames; the selected layer's keys as the marks (no work area at Final)
{
  const c = () => useComposition.getState()
  registerTransport('final', {
    ready: () => !!c().comp && !!c().final, playing: () => c().playing, play: (on) => c().togglePlay(on),
    frame: () => c().frame, seek: (f) => c().setFrame(f), step: (d) => c().step(d), home: () => c().home(), end: () => c().end(),
    marks: () => { const rate = c().final?.rate ?? 16; return Object.values(c().keysOf).flat().map((k) => Math.round(k.time * rate)) },
  })
}

/** U1 (D157, 06 §5.3): the composition per context (Shots: a shot version's final) — the final a context had open is opened again on returning. */
export const compositionContext = contextSlot<string | null>(() => useComposition.getState().finalId, (id) => { if (id && useComposition.getState().finalId !== id) void useComposition.getState().open(id) })
