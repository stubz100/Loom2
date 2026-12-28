// D287: a stretch of an imported film as a clip of the project — what the sheet (FilmClipSheet) holds and queues. A store of its own, so the
// menus that open the sheet do not bring its form with them.
import { create } from 'zustand'

/** What the clip is for: the open shot's clip, a new shot of its own, or only a clip in the Bin beside the film. */
export type FilmUse = 'shot' | 'new' | 'bin'
export type FilmValues = Record<string, number | string | boolean>

interface FilmClipState {
  asset: string | null                 // the film (the sheet is open while set)
  use: FilmUse
  stretch: { start_s: number; end_s: number }   // this film's own; the rest of the values are kept for the next film
  values: FilmValues                   // what the author set this session (the rate, the frame, the sound); the rest the form's defaults
  busy: boolean
  open: (asset: string, use: FilmUse) => void
  close: () => void
  set: (key: string, value: number | string | boolean) => void
}

export const useFilmClip = create<FilmClipState>((set, get) => ({
  asset: null, use: 'bin', stretch: { start_s: 0, end_s: 0 }, values: {}, busy: false,
  open: (asset, use) => set({ asset, use, stretch: { start_s: 0, end_s: 0 }, busy: false }),
  close: () => { if (!get().busy) set({ asset: null }) },
  set: (key, value) => set((s) => (key === 'start_s' || key === 'end_s' ? { stretch: { ...s.stretch, [key]: Number(value) } } : { values: { ...s.values, [key]: value } })),
}))
