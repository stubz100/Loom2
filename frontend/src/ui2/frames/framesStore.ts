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
export type Tool = 'look' | 'brush' | 'clone' | 'eraser'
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
  load: () => Promise<void>
  openSession: (id: string) => Promise<void>
  /** From Post: the stack from a layer down (`below`) or the layer's own frames (`layer`); the bench shows it when it is ready. */
  openFrom: (finalId: string, layerId: string, scope: 'below' | 'layer') => Promise<FrameSession | null>
  setFrame: (f: number) => void
  step: (d: number) => void
  setRange: (r: [number, number] | null) => void
  setOnion: (depth: number) => void
  setPlaying: (on: boolean) => void
  write: () => Promise<boolean>
  remove: () => Promise<boolean>
}

let poll: number | null = null

export const useFrames = create<FramesState>()((set, get) => ({
  sessions: [], current: null, frame: 0, range: null, onion: 0, playing: false, busy: false, tool: 'look', opts: DEFAULT_OPTIONS, pickSource: 'off',
  opHold: 0, opFrom: 0, opSlip: 1,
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
    if (!s || st.tool === 'look' || !points.length) return false
    let offset = st.opts.offset
    if (st.tool === 'clone' && Array.isArray(st.pickSource)) {                 // the source picked: the offset from this stroke's start
      offset = [st.pickSource[0] - points[0][0], st.pickSource[1] - points[0][1]]
      set({ opts: { ...st.opts, offset }, pickSource: 'off' })
    }
    const o = get().opts
    set({ busy: true })
    try {
      const body = { kind: st.tool, frames: strokeFrames(st.frame, st.range), points: thin(points).map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]),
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
  load: async () => {
    const r = await unwrap(http.GET('/frames'))
    const cur = get().current
    set({ sessions: r.items, current: cur ? r.items.find((s) => s.id === cur.id) ?? null : null })
  },
  openSession: async (id) => {
    const s = await unwrap(http.GET('/frames/{sid}', { params: { path: { sid: id } } }))
    set({ current: s, frame: Math.min(get().current?.id === id ? get().frame : 0, Math.max(0, s.frames - 1)), range: get().current?.id === id ? get().range : null, playing: false })
    if (poll !== null) { window.clearTimeout(poll); poll = null }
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
      useSession.getState().toast(r.kind === 'step' ? 'Written back as a step of the Post, over the layer it was opened from' : 'Written back as a take of the layer, now its source', 'success')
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
