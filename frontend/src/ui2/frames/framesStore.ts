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
  return api.fileUrl(`/frames/${s.id}/frame/${n}?which=${which}${size ? `&size=${size}` : ''}&v=${s.writes}`)
}
export const soundUrl = (s: FrameSession): string => api.fileUrl(`/frames/${s.id}/sound.wav?v=${encodeURIComponent(s.updated_at)}`)

interface FramesState {
  sessions: FrameSession[]
  current: FrameSession | null
  frame: number
  range: [number, number] | null
  onion: number                                  // frames each side (0: off)
  playing: boolean
  busy: boolean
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
  sessions: [], current: null, frame: 0, range: null, onion: 0, playing: false, busy: false,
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
