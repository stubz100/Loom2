// proto05 wave 1 (D288): where one is in the new version — the room, the view of the Storyboard room, the picture that is open — and
// whether the new version or today's loom2 is on the screen (`on`, remembered; `?next=1` and `?next=0` choose it in the address).
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type Room = 'storyboard' | 'shot' | 'episode' | 'bin'
export type View = 'sketches' | 'board' | 'picture'
export interface Opened { picture: string; keyframe: string | null }

export interface StudioState {
  on: boolean
  room: Room
  view: View
  /** Where an open picture goes back to. */
  from: 'sketches' | 'board'
  opened: Opened | null
  drawer: boolean                                          // the Bin over the room
  settings: boolean                                        // the making bar's settings are open
  making: 'new' | 'this'                                   // an open picture's bar: a new picture, or this one changed
  framing: boolean                                         // the framing shown over an open picture
  reframing: boolean                                       // … and in hand
  printing: boolean                                        // the sheet with the board on paper
  sketchesOnly: boolean                                    // the wall leaves out the kept ones
  row: number                                              // the wall's row height
  unit: number                                             // a small keyframe's width on the board
  set: (p: Partial<Omit<StudioState, 'set'>>) => void
}

const asked = new URLSearchParams(location.search).get('next')

export const useStudio = create<StudioState>()(persist((set) => ({
  on: asked === '1', room: 'storyboard', view: 'sketches', from: 'sketches', opened: null, drawer: false, settings: false, making: 'new', framing: true, reframing: false, printing: false,
  sketchesOnly: false, row: 220, unit: 150,
  set: (p) => set(p),
}), {
  name: 'loom2.studio',
  partialize: (s) => ({ on: s.on, framing: s.framing, sketchesOnly: s.sketchesOnly, row: s.row, unit: s.unit }) as never,
  merge: (kept, now) => ({ ...now, ...(kept as Partial<StudioState>), ...(asked === '1' || asked === '0' ? { on: asked === '1' } : {}) }),
}))

export const ROW = { min: 100, max: 480, step: 40 }, UNIT = { min: 80, max: 320, step: 30 }

/** Show the Sketches or the board. */
export const show = (view: 'sketches' | 'board'): void => { useStudio.setState({ room: 'storyboard', view, from: view, reframing: false }) }
/** Another room, or the Bin. */
export const enter = (room: Room): void => { useStudio.setState({ room, drawer: false, reframing: false }) }
