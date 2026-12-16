// FB0 (D221, D222; .docs/proto03_frames): the Frames bench's state — the sessions, the one open, the frame shown, the range picked, the
// onion skin, playback with the shot's sound. A session is opened from Post (the stack at a layer, or one layer's frames) and written
// back where it came from (a step of that Post, or a take of the layer). The pure helpers are tested on their own (frames.test.ts).
import { create } from 'zustand'
import { api, http, unwrap } from '../../api/client'
import type { components } from '../../api/schema'
import { useSession } from '../../store/session'

export type FrameSession = components['schemas']['FrameSession']

/** The range [a, b] (inclusive) between two picked frames, inside the sequence. */
export function rangeOf(a: number, b: number, n: number): [number, number] {
  const lo = Math.max(0, Math.min(a, b)), hi = Math.min(n - 1, Math.max(a, b))
  return [lo, Math.max(lo, hi)]
}

/** The frame after `f` while playing: inside the range it loops back to its start; with no range, the sequence loops. */
export function nextFrame(f: number, n: number, range: [number, number] | null): number {
  const [a, b] = range ?? [0, n - 1]
  return f < a || f >= b ? a : f + 1
}

/** The onion skin's frames around `f`: `depth` before and after, inside the sequence, nearest first. */
export function onionFrames(f: number, n: number, depth: number): { before: number[]; after: number[] } {
  const before: number[] = [], after: number[] = []
  for (let k = 1; k <= depth; k++) {
    if (f - k >= 0) before.push(f - k)
    if (f + k < n) after.push(f + k)
  }
  return { before, after }
}

/** The frame shown at a time `t` (seconds) of the sound, inside the sequence. */
export const frameAt = (t: number, rate: number, n: number): number => Math.max(0, Math.min(n - 1, Math.floor(t * rate + 1e-6)))

/** A session's frame as an <img> source — `out` (what the edit list makes) or `in` (as opened); a thumbnail for the strip with `size`.
 *  `v` changes when the session is written (its frames may have changed). */
export function frameUrl(s: FrameSession, n: number, which: 'in' | 'out' = 'out', size = 0): string {
  return api.fileUrl(`/frames/${s.id}/frame/${n}?which=${which}${size ? `&size=${size}` : ''}&v=${encodeURIComponent(s.updated_at)}`)
}

// ---- FB1: paint, clone, erase ----
export type Tool = 'look' | 'brush' | 'clone' | 'eraser' | 'region'
export interface ToolOptions {
  diameter: number; hardness: number; opacity: number
  color: string                                  // brush: #rrggbb
  source: { mode: 'shift' | 'frame'; value: number }   // clone: frames earlier / later, or one frame
  offset: [number, number]                       // clone: where it reads, from where it paints (source − destination, px)
}
export const DEFAULT_OPTIONS: ToolOptions = { diameter: 40, hardness: 80, opacity: 100, color: '#ffffff', source: { mode: 'shift', value: -1 }, offset: [0, 0] }

/** The frames a stroke lasts: the range when the frame shown is inside it, else the frame alone. */
export function strokeFrames(frame: number, range: [number, number] | null): [number, number] {
  return range && frame >= range[0] && frame <= range[1] ? range : [frame, frame]
}

/** A point of the shown frame's box in the frame's own pixels (the picture letterboxed inside the box, object-fit: contain); null outside. */
export function toFramePx(x: number, y: number, box: { left: number; top: number; width: number; height: number }, size: [number, number]): [number, number] | null {
  const k = Math.min(box.width / size[0], box.height / size[1])
  const ox = box.left + (box.width - size[0] * k) / 2, oy = box.top + (box.height - size[1] * k) / 2
  const px = (x - ox) / k, py = (y - oy) / k
  return px < 0 || py < 0 || px > size[0] || py > size[1] ? null : [px, py]
}

/** A drawn path thinned to points at least `gap` pixels apart (the last point kept). */
export function thin(points: [number, number][], gap = 2): [number, number][] {
  const out: [number, number][] = []
  for (const p of points) { const q = out[out.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) >= gap) out.push(p) }
  const last = points[points.length - 1]
  if (last && out[out.length - 1] !== last) out.push(last)
  return out
}

/** FB2: the frames an edit that is on acts on (marked on the strip). */
export function editedFrames(s: FrameSession): Set<number> {
  const out = new Set<number>()
  for (const e of s.edits) if (e.on && e.frames?.length) for (let f = e.frames[0]; f <= e.frames[e.frames.length - 1]; f++) out.add(f)
  return out
}

/** FB2: a slip of the range by `d` frames (later when positive) as the replace it is — the first frame read, or null when it reads past the
 *  sequence's ends. */
export function slipFrom(range: [number, number], d: number, n: number): number | null {
  const from = range[0] - d
  return from < 0 || from + (range[1] - range[0]) > n - 1 || d === 0 ? null : from
}

// ---- FB4: make again here ----
export type Box = [number, number, number, number]                 // x, y, w, h in the frame's pixels
export interface RegionKey { frame: number; box: Box }
export type RemakePreset = 'repair' | 'cleanup' | 'face' | 'lipsync'
export const REMAKE_PRESETS: RemakePreset[] = ['repair', 'cleanup', 'face', 'lipsync']
export interface RemakeOptions { preset: RemakePreset; strength: number; feather: number; words: string; seed: number
  ref: { id: string; label: string; thumb?: string } | null; speaker: string | null; mouth: 'head' | 'model' }
export const DEFAULT_REMAKE: RemakeOptions = { preset: 'repair', strength: 0.1, feather: 12, words: '', seed: 0, ref: null, speaker: null, mouth: 'head' }

/** The region's box at frame `f` — its keys eased evenly between, held before the first and after the last (frames_bench.region_box). */
export function regionAt(keys: RegionKey[], f: number): Box | null {
  const ks = [...keys].sort((a, b) => a.frame - b.frame)
  if (!ks.length) return null
  if (f <= ks[0].frame) return ks[0].box
  for (let i = 0; i + 1 < ks.length; i++) {
    const a = ks[i], b = ks[i + 1]
    if (f >= a.frame && f <= b.frame) { const t = (f - a.frame) / Math.max(1, b.frame - a.frame); return a.box.map((v, j) => v + (b.box[j] - v) * t) as Box }
  }
  return ks[ks.length - 1].box
}

/** A box dragged from one point to another, inside the frame. */
export function boxFrom(p: [number, number], q: [number, number], size: [number, number]): Box {
  const x0 = Math.max(0, Math.min(p[0], q[0])), y0 = Math.max(0, Math.min(p[1], q[1]))
  const x1 = Math.min(size[0], Math.max(p[0], q[0])), y1 = Math.min(size[1], Math.max(p[1], q[1]))
  return [Math.round(x0), Math.round(y0), Math.round(x1 - x0), Math.round(y1 - y0)]
}

/** The keys with the one at `frame` set (replacing a key already there). */
export const withKey = (keys: RegionKey[], frame: number, box: Box): RegionKey[] => [...keys.filter((k) => k.frame !== frame), { frame, box }].sort((a, b) => a.frame - b.frame)

/** A remake still with the model (queued or running). */
export const remaking = (s: FrameSession): boolean => s.edits.some((e) => e.kind === 'remake' && ['queued', 'running'].includes(String(e.data?.status)))

// ---- FB5: lip-sync frame by frame ----
export type LaidLine = components['schemas']['LaidLine']
export type LipWord = FrameSession['lip']['lines'][number]['words'][number]
export interface WordRef { layer: number; index: number; word: LipWord }

/** The word on frame `f` (the first line's that covers it), and whether `f` is its first frame. */
export function wordAt(s: Pick<FrameSession, 'lip'>, f: number): (WordRef & { start: boolean }) | null {
  for (const ln of s.lip.lines) for (let i = 0; i < ln.words.length; i++) {
    const w = ln.words[i]
    if (f >= w.f0 && f < w.f1) return { layer: ln.layer, index: i, word: w, start: f === w.f0 }
  }
  return null
}

/** A word dragged `d` frames: its start alone (`start`, the end kept, at least one frame long) or the whole word (`move`), inside the
 *  session's frames. */
export function dragWord(w: Pick<LipWord, 'f0' | 'f1'>, mode: 'start' | 'move', d: number, frames: number): [number, number] {
  if (mode === 'start') { const f0 = Math.max(0, Math.min(w.f1 - 1, w.f0 + d)); return [f0, w.f1] }
  const len = w.f1 - w.f0, f0 = Math.max(0, Math.min(frames - len, w.f0 + d))
  return [f0, f0 + len]
}

/** The sound's loudest sample per frame (0–1), for the strip's waveform. */
export function peaksPerFrame(samples: Float32Array, sampleRate: number, rate: number, frames: number): number[] {
  const out: number[] = [], per = sampleRate / rate
  let top = 1e-6
  for (let f = 0; f < frames; f++) {
    let m = 0
    for (let i = Math.floor(f * per), e = Math.min(samples.length, Math.floor((f + 1) * per)); i < e; i++) { const v = Math.abs(samples[i]); if (v > m) m = v }
    out.push(m); top = Math.max(top, m)
  }
  return out.map((v) => v / top)
}

/** FB5 (D223): the three ways from the mouth lane to the picture. */
export type MouthWay = '2d' | 'lane' | 'model'
export const MOUTH_WAYS: { way: MouthWay; label: string }[] = [
  { way: '2d', label: 'paste the chart’s mouths (2D)' }, { way: 'lane', label: 'the head made again following the lane' }, { way: 'model', label: 'LatentSync from the sound' }]
/** The shape on frame `f` of the mouth lane (null: none set). */
export const shapeAt = (s: Pick<FrameSession, 'lip'>, f: number): string | null => s.lip.shapes[f] ?? null

/** #rrggbb → [r, g, b] in 0–1. */
export const rgb01 = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
export const soundUrl = (s: FrameSession): string => api.fileUrl(`/frames/${s.id}/sound.wav?v=${encodeURIComponent(s.updated_at)}`)

interface FramesState {
  sessions: FrameSession[]
  current: FrameSession | null
  frame: number
  range: [number, number] | null
  onion: number                                  // frames each side (0: off)
  playing: boolean
  busy: boolean
  tool: Tool
  opts: ToolOptions
  /** Clone: the source point picked on the frame, waiting for the next stroke to set the offset from its start. */
  pickSource: 'off' | 'waiting' | [number, number]
  setTool: (t: Tool) => void
  setOpts: (o: Partial<ToolOptions>) => void
  setPickSource: (p: 'off' | 'waiting' | [number, number]) => void
  /** A stroke drawn on the frame shown (its points in the frame's pixels), lasting the range or the frame. */
  stroke: (points: [number, number][]) => Promise<boolean>
  switchEdit: (eid: string, on: boolean) => Promise<void>
  /** FB2: the frames themselves — over the range picked (or the frame shown). */
  opHold: number                                 // the frame held
  opFrom: number                                 // replace: the first frame read
  opSlip: number                                 // slip: frames later (+) or earlier (−)
  setOp: (o: Partial<{ opHold: number; opFrom: number; opSlip: number }>) => void
  frameOp: (kind: 'hold' | 'replace' | 'drop', arg?: number) => Promise<boolean>
  /** FB3: the frame as the list makes it now, opened in Edit (its neighbours beside it, hidden). */
  openInEdit: (n: number) => Promise<boolean>
  /** FB3: back from Edit — the session shown again on the frame put back. */
  back: (sid: string, n: number) => Promise<void>
  removeEdit: (eid: string) => Promise<void>
  /** FB4: the region (a box at some frames) and the model's settings; the region made again over the range picked (else the frame shown). */
  regionKeys: RegionKey[]
  remakeOpts: RemakeOptions
  speakers: { id: string; name: string; lines: number }[]
  setKey: (frame: number, box: Box) => void
  removeKey: (frame: number) => void
  clearRegion: () => void
  setRemake: (o: Partial<RemakeOptions>) => void
  loadSpeakers: () => Promise<void>
  remake: () => Promise<boolean>
  /** FB5: the lines laid over the session, the line picked, the words job running; place a line's words, move a word by hand. */
  lines: LaidLine[]
  aligner: string | null
  lipLine: number | null
  wordsJob: string | null
  loadLines: () => Promise<void>
  setLipLine: (layer: number | null) => void
  wordsBias: number | null                                  // D238: the aligner's rack (ms earlier; null: the declared 65)
  setWordsBias: (ms: number | null) => void
  placeWords: () => Promise<boolean>
  moveWord: (layer: number, index: number, f0: number, f1: number) => Promise<void>
  /** FB5: the mouth lane — proposed from the picked line's words, a shape set on the range picked (or the frame shown), slipped by frames;
   *  then the mouth made over the range, inside the head's region (the Region tool's), one of three ways (D223). */
  mouthWay: MouthWay
  setMouthWay: (w: MouthWay) => void
  /** The paste's size (1: as the close-up was cut) and nudge (px right, down) — the hand's say over where the mouth lands. */
  mouthScale: number
  mouthOffset: [number, number]
  setMouthFit: (o: Partial<{ mouthScale: number; mouthOffset: [number, number] }>) => void
  proposeShapes: () => Promise<void>
  setShape: (shape: string | null) => Promise<void>
  slipShapes: (by: number) => Promise<void>
  makeMouth: () => Promise<boolean>
  load: () => Promise<void>
  /** FB4: while a remake is with the model, the session looked at again every two seconds (its frames come back by themselves). */
  watch: () => void
  openSession: (id: string) => Promise<void>
  /** From Post: the stack from a layer down (`below`) or the layer's own frames (`layer`); the bench shows it when it is ready. */
  openFrom: (finalId: string, layerId: string, scope: 'below' | 'layer') => Promise<FrameSession | null>
  /** FB6: a Post-graph node's frames, or a clip of the Bin (a shot's take opens as that take). */
  openOther: (body: { source: 'graph_node'; graph_id: string; node_id: string } | { source: 'bin_clip'; asset_id: string }) => Promise<FrameSession | null>
  setFrame: (f: number) => void
  step: (d: number) => void
  setRange: (r: [number, number] | null) => void
  setOnion: (depth: number) => void
  setPlaying: (on: boolean) => void
  write: () => Promise<boolean>
  remove: () => Promise<boolean>
}

/** What Write back made, as its toast says it (02 §5). */
const WRITTEN: Record<string, string> = { step: 'Written back as a step of the Post, over the layer it was opened from', take: 'Written back as a take of the layer, now its source',
  shot: 'Written back as a new take of the shot, beside the one opened',
  clip: 'Written back as a clip beside the one opened, in the Bin', node: 'Written back as a Frames bench node after the node, in the graph' }

let poll: number | null = null
let watcher: number | null = null
const seenFailed = new Set<string>()

export const useFrames = create<FramesState>()((set, get) => ({
  sessions: [], current: null, frame: 0, range: null, onion: 0, playing: false, busy: false, tool: 'look', opts: DEFAULT_OPTIONS, pickSource: 'off',
  opHold: 0, opFrom: 0, opSlip: 1,
  regionKeys: [], remakeOpts: DEFAULT_REMAKE, speakers: [],
  lines: [], aligner: null, lipLine: null, wordsJob: null, mouthWay: '2d', mouthScale: 1, mouthOffset: [0, 0],
  setMouthFit: (o) => set(o),
  setMouthWay: (mouthWay) => set({ mouthWay }),
  proposeShapes: async () => {
    const s = get().current, layer = get().lipLine
    if (!s || layer === null) return
    try { set({ current: await unwrap(http.POST('/frames/{sid}/mouth/propose', { params: { path: { sid: s.id } }, body: { layer } })) }) }
    catch (e) { useSession.getState().toast(`Frames: ${(e as { detail?: string }).detail ?? String(e)}`, 'error') }
  },
  setShape: async (shape) => {
    const st = get(), s = st.current
    if (!s) return
    const frames = st.range ?? [st.frame, st.frame]
    try { set({ current: await unwrap(http.PATCH('/frames/{sid}/mouth', { params: { path: { sid: s.id } }, body: { frames, shape: shape as never } })) }) }
    catch (e) { useSession.getState().toast(`Frames: ${(e as { detail?: string }).detail ?? String(e)}`, 'error') }
  },
  slipShapes: async (by) => {
    const s = get().current
    if (!s) return
    try { set({ current: await unwrap(http.POST('/frames/{sid}/mouth/slip', { params: { path: { sid: s.id } }, body: { by } })) }) }
    catch (e) { useSession.getState().toast(`Frames: ${(e as { detail?: string }).detail ?? String(e)}`, 'error') }
  },
  makeMouth: async () => {
    const st = get(), s = st.current
    const line = st.lines.find((x) => x.layer === st.lipLine)
    if (!s || !line || !st.regionKeys.length) return false
    const frames = st.range ?? [st.frame, st.frame]
    const keys = st.regionKeys.map((k) => ({ frame: k.frame, box: k.box }))
    const chart = line.chart as { profile: string; version: string } | null
    set({ busy: true })
    try {
      if (st.mouthWay === '2d') {
        if (!chart) throw { detail: 'the speaker has no mouth chart yet — make it in World' }
        set({ current: await unwrap(http.POST('/frames/{sid}/mouths', { params: { path: { sid: s.id } }, body: { frames, keys, profile: chart.profile, version: chart.version, scale: st.mouthScale, offset: st.mouthOffset } })) })
      } else {
        const o = st.remakeOpts
        const body = { preset: 'lipsync' as const, frames, keys, feather: o.feather, strength: o.strength, seed: o.seed, words: o.words.trim() || null,
          ...(st.mouthWay === 'lane' ? { lane: true, profile: chart?.profile ?? null, version: chart?.version ?? null } : { mouth: 'model' as const, speaker: line.speaker ?? null, ref_asset: o.ref?.id ?? null }) }
        if (st.mouthWay === 'lane' && !chart) throw { detail: 'the speaker has no mouth chart yet — make it in World' }
        set({ current: await unwrap(http.POST('/frames/{sid}/remakes', { params: { path: { sid: s.id } }, body })) })
        get().watch()
      }
      return true
    } catch (e) {
      useSession.getState().toast(`Frames: ${(e as { detail?: string }).detail ?? String(e)}`, 'error')
      return false
    } finally { set({ busy: false }) }
  },
  loadLines: async () => {
    const s = get().current
    if (!s) return
    try {
      const r = await unwrap(http.GET('/frames/{sid}/lines', { params: { path: { sid: s.id } } }))
      const pick = get().lipLine
      set({ lines: r.items, aligner: r.aligner ?? null, lipLine: pick !== null && r.items.some((x) => x.layer === pick) ? pick : r.items[0]?.layer ?? null })
    } catch { set({ lines: [], lipLine: null }) }
  },
  setLipLine: (lipLine) => set({ lipLine }),
  wordsBias: null,
  setWordsBias: (wordsBias) => set({ wordsBias }),
  placeWords: async () => {
    const s = get().current, layer = get().lipLine
    if (!s || layer === null) return false
    set({ busy: true })
    try {
      const r = await unwrap(http.POST('/frames/{sid}/words', { params: { path: { sid: s.id } }, body: { layer, ...(get().wordsBias != null ? { bias_ms: get().wordsBias! } : {}) } }))
      set({ wordsJob: r.job_id })
      return true
    } catch (e) {
      useSession.getState().toast(`Frames: ${(e as { detail?: string }).detail ?? String(e)}`, 'error')
      return false
    } finally { set({ busy: false }) }
  },
  moveWord: async (layer, index, f0, f1) => {
    const s = get().current
    if (!s) return
    try { set({ current: await unwrap(http.PATCH('/frames/{sid}/words', { params: { path: { sid: s.id } }, body: { layer, index, f0, f1 } })) }) }
    catch (e) { useSession.getState().toast(`Frames: ${(e as { detail?: string }).detail ?? String(e)}`, 'error') }
  },
  setKey: (frame, box) => set({ regionKeys: withKey(get().regionKeys, frame, box) }),
  removeKey: (frame) => set({ regionKeys: get().regionKeys.filter((k) => k.frame !== frame) }),
  clearRegion: () => set({ regionKeys: [] }),
  setRemake: (o) => set({ remakeOpts: { ...get().remakeOpts, ...o } }),
  loadSpeakers: async () => {
    const s = get().current
    if (!s) return
    try { set({ speakers: (await unwrap(http.GET('/frames/{sid}/speakers', { params: { path: { sid: s.id } } }))).items }) } catch { set({ speakers: [] }) }
  },
  remake: async () => {
    const st = get(), s = st.current, o = st.remakeOpts
    if (!s || !st.regionKeys.length) return false
    const frames = st.range ?? [st.frame, st.frame]
    set({ busy: true })
    try {
      const lips = o.preset === 'lipsync', face = o.preset === 'face' || lips
      const body = { preset: o.preset, frames, keys: st.regionKeys.map((k) => ({ frame: k.frame, box: k.box })), feather: o.feather, strength: o.strength, seed: o.seed,
        words: o.words.trim() || null, ...(face ? { ref_asset: o.ref?.id ?? null } : {}), ...(lips ? { speaker: o.speaker, mouth: o.mouth } : {}) }
      set({ current: await unwrap(http.POST('/frames/{sid}/remakes', { params: { path: { sid: s.id } }, body })) })
      get().watch()
      return true
    } catch (e) {
      useSession.getState().toast(`Frames: ${(e as { detail?: string }).detail ?? String(e)}`, 'error')
      return false
    } finally { set({ busy: false }) }
  },
  setOp: (o) => set(o),
  frameOp: async (kind, arg) => {
    const st = get(), s = st.current
    if (!s) return false
    const frames = st.range ?? [st.frame, st.frame]
    set({ busy: true })
    try {
      const body = { kind, frames, ...(kind === 'hold' ? { source: arg ?? st.opHold } : kind === 'replace' ? { from: arg ?? st.opFrom } : {}) }
      set({ current: await unwrap(http.POST('/frames/{sid}/frame-ops', { params: { path: { sid: s.id } }, body })) })
      return true
    } catch (e) {
      useSession.getState().toast(`Frames: ${(e as { detail?: string }).detail ?? String(e)}`, 'error')
      return false
    } finally { set({ busy: false }) }
  },
  openInEdit: async (n) => {
    const s = get().current
    if (!s) return false
    set({ busy: true, playing: false })
    try {
      const r = await unwrap(http.POST('/frames/{sid}/edit-frame', { params: { path: { sid: s.id } }, body: { frame: n } }))
      set({ current: r.session })
      const [{ useEditor }, { navigate }, { useWorld }] = await Promise.all([import('../../suites/edit/editorStore'), import('../../frame/router'), import('../world/worldStore')])
      navigate({ suite: 'generate' })                                          // World's Edit, as a free edit (editAnywhere's way): the frame is no entity's picture
      useWorld.getState().setRail('sketches')
      useWorld.setState({ mode: 'edit', free: { id: '', home: null, name: `frames · ${s.name} · frame ${n}` } })
      navigate({ suite: 'edit' })
      await useEditor.getState().openDocument(r.document_id)
      return true
    } catch (e) {
      useSession.getState().toast(`Frames: ${(e as { detail?: string }).detail ?? String(e)}`, 'error')
      return false
    } finally { set({ busy: false }) }
  },
  back: async (sid, n) => {
    await get().load()
    await get().openSession(sid)
    get().setFrame(n)
    const { navigate } = await import('../../frame/router')
    navigate({ suite: 'frames' })
  },
  setTool: (tool) => set({ tool, playing: false, pickSource: tool === 'clone' ? get().pickSource : 'off' }),
  setOpts: (o) => set({ opts: { ...get().opts, ...o } }),
  setPickSource: (pickSource) => set({ pickSource }),
  stroke: async (points) => {
    const st = get(), s = st.current
    if (!s || st.tool === 'look' || st.tool === 'region' || !points.length) return false
    const kind = st.tool
    let offset = st.opts.offset
    if (st.tool === 'clone' && Array.isArray(st.pickSource)) {                 // the source picked: the offset from this stroke's start
      offset = [st.pickSource[0] - points[0][0], st.pickSource[1] - points[0][1]]
      set({ opts: { ...st.opts, offset }, pickSource: 'off' })
    }
    const o = get().opts
    set({ busy: true })
    try {
      const body = { kind, frames: strokeFrames(st.frame, st.range), points: thin(points).map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]),
        diameter: o.diameter, hardness: o.hardness, opacity: o.opacity, ...(st.tool === 'brush' ? { color: rgb01(o.color) } : {}),
        ...(st.tool === 'clone' ? { source: o.source, offset } : {}) }
      const r = await unwrap(http.POST('/frames/{sid}/strokes', { params: { path: { sid: s.id } }, body }))
      set({ current: r })
      return true
    } catch (e) {
      useSession.getState().toast(`Frames: ${(e as { detail?: string }).detail ?? String(e)}`, 'error')
      return false
    } finally { set({ busy: false }) }
  },
  switchEdit: async (eid, on) => {
    const s = get().current
    if (!s) return
    set({ busy: true })
    try { set({ current: await unwrap(http.PATCH('/frames/{sid}/edits/{eid}', { params: { path: { sid: s.id, eid } }, body: { on } })) }) }
    catch (e) { useSession.getState().toast(`Frames: ${(e as { detail?: string }).detail ?? String(e)}`, 'error') }
    finally { set({ busy: false }) }
  },
  removeEdit: async (eid) => {
    const s = get().current
    if (!s) return
    set({ busy: true })
    try { set({ current: await unwrap(http.DELETE('/frames/{sid}/edits/{eid}', { params: { path: { sid: s.id, eid } } })) }) }
    catch (e) { useSession.getState().toast(`Frames: ${(e as { detail?: string }).detail ?? String(e)}`, 'error') }
    finally { set({ busy: false }) }
  },
  watch: () => {
    if (watcher !== null) return
    const tick = () => {
      watcher = null
      const s = get().current
      if (!s || !remaking(s)) return
      void unwrap(http.GET('/frames/{sid}', { params: { path: { sid: s.id } } })).then((x) => {
        if (get().current?.id !== x.id) return
        set({ current: x })
        if (remaking(x)) watcher = window.setTimeout(tick, 2000)
        else if (x.edits.some((e) => e.kind === 'remake' && e.data?.status === 'failed' && !seenFailed.has(e.id))) {
          for (const e of x.edits) if (e.kind === 'remake' && e.data?.status === 'failed' && !seenFailed.has(e.id)) { seenFailed.add(e.id); useSession.getState().toast(`Make again failed: ${String(e.data?.error ?? '')}`, 'error') }
        }
      }).catch(() => { watcher = window.setTimeout(tick, 4000) })
    }
    watcher = window.setTimeout(tick, 2000)
  },
  load: async () => {
    const before = get().current?.id ?? null
    const r = await unwrap(http.GET('/frames'))
    const cur = get().current
    // a session opened while the list was read is not in that list yet: it stays open (dropping it reopened it at frame 0, the pick lost —
    // the e2e race of FB2); one that was open before and is gone from the list was dropped elsewhere
    const kept = cur ? r.items.find((s) => s.id === cur.id) ?? (cur.id !== before ? cur : null) : null
    set({ sessions: r.items, current: kept })
  },
  openSession: async (id) => {
    const s = await unwrap(http.GET('/frames/{sid}', { params: { path: { sid: id } } }))
    const same = get().current?.id === id
    set({ current: s, frame: Math.min(same ? get().frame : 0, Math.max(0, s.frames - 1)), range: same ? get().range : null, playing: false, ...(same ? {} : { regionKeys: [], speakers: [], lines: [], lipLine: null, wordsJob: null }) })
    if (s.state === 'ready') void get().loadLines()
    if (poll !== null) { window.clearTimeout(poll); poll = null }
    if (remaking(s)) get().watch()
    if (s.state === 'opening') poll = window.setTimeout(() => { poll = null; if (get().current?.id === id) void get().openSession(id).then(() => get().load()) }, 1000)   // the render job runs: look again
  },
  openFrom: async (finalId, layerId, scope) => {
    set({ busy: true })
    try {
      const s = await unwrap(http.POST('/frames', { body: { final_id: finalId, layer_id: layerId, scope } }))
      await get().load()
      await get().openSession(s.id)
      return s
    } catch (e) {
      useSession.getState().toast(`Frames: ${(e as { detail?: string }).detail ?? String(e)}`, 'error')
      return null
    } finally { set({ busy: false }) }
  },
  openOther: async (body) => {
    set({ busy: true })
    try {
      const s = await unwrap(http.POST('/frames', { body }))
      await get().load()
      await get().openSession(s.id)
      return s
    } catch (e) {
      useSession.getState().toast(`Frames: ${(e as { detail?: string }).detail ?? String(e)}`, 'error')
      return null
    } finally { set({ busy: false }) }
  },
  setFrame: (f) => { const s = get().current; if (s) set({ frame: Math.max(0, Math.min(s.frames - 1, Math.round(f))) }) },
  step: (d) => get().setFrame(get().frame + d),
  setRange: (range) => set({ range }),
  setOnion: (onion) => set({ onion: Math.max(0, Math.min(3, onion)) }),
  setPlaying: (playing) => set({ playing: playing && !!get().current && get().current!.state === 'ready' }),
  write: async () => {
    const s = get().current
    if (!s) return false
    set({ busy: true })
    try {
      const r = await unwrap(http.POST('/frames/{sid}/write', { params: { path: { sid: s.id } } }))
      set({ current: r.session })
      await get().load()
      void import('../../suites/animate/compositionStore').then(({ useComposition }) => {   // Post, open on that final: it shows the step now
        const c = useComposition.getState()
        if (c.finalId === s.source.final_id) void c.reload()
      })
      useSession.getState().toast(WRITTEN[r.kind === 'take' && s.source.kind === 'clay_take' ? 'shot' : r.kind] ?? 'Written back', 'success')
      return true
    } catch (e) {
      useSession.getState().toast(`Frames: ${(e as { detail?: string }).detail ?? String(e)}`, 'error')
      return false
    } finally { set({ busy: false }) }
  },
  remove: async () => {
    const s = get().current
    if (!s) return false
    await unwrap(http.DELETE('/frames/{sid}', { params: { path: { sid: s.id } } }))
    set({ current: null, frame: 0, range: null, playing: false })
    await get().load()
    return true
  },
}))
