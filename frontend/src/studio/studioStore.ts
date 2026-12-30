// proto05 wave 1 (D288): where one is in the new version — the room, the view of the Storyboard room, the picture that is open — and
// whether the new version or today's loom2 is on the screen (`on`, remembered; `?next=1` and `?next=0` choose it in the address, and
// `scripts/dev.ps1` chooses it for a start).
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type Room = 'storyboard' | 'shot' | 'episode' | 'bin'
export type View = 'sketches' | 'board' | 'cast' | 'picture'
export type Home = Exclude<View, 'picture'>
/** An open picture, and what it was opened as: a keyframe's, or a basis picture of somebody in the cast. */
export interface Opened { picture: string; keyframe: string | null; basisOf?: { member: string; version: string } | null }

export interface StudioState {
  on: boolean
  room: Room
  view: View
  /** Where an open picture goes back to. */
  from: Home
  opened: Opened | null
  drawer: boolean                                          // the Bin over the room
  settings: boolean                                        // the making bar's settings are open
  making: 'new' | 'this'                                   // an open picture's bar: a new picture, or this one changed
  beside: 'clay' | 'count' | 'look' | 'lookRedo' | null    // 2f, 2g: a form of the making bar's at the right, in every view of the room, until it is closed
  column: 'about' | 'layers' | 'cast'                      // what stands at an open picture's right, unless it is being changed
  framing: boolean                                         // the framing shown over an open picture
  reframing: boolean                                       // … and in hand
  printing: boolean                                        // the sheet with the board on paper
  grade: boolean                                           // 2g: the looks' grades lie over the board
  sketchesOnly: boolean                                    // the wall leaves out the kept ones
  row: number                                              // the wall's row height
  unit: number                                             // a small keyframe's width on the board
  cell: number                                             // the height of a picture in the Cast
  set: (p: Partial<Omit<StudioState, 'set'>>) => void
}

const asked = new URLSearchParams(location.search).get('next')

export const useStudio = create<StudioState>()(persist((set) => ({
  on: asked === '1', room: 'storyboard', view: 'sketches', from: 'sketches', opened: null, drawer: false, settings: false, making: 'new', beside: null, column: 'about', framing: true, reframing: false, printing: false, grade: true,
  sketchesOnly: false, row: 220, unit: 150, cell: 240,
  set: (p) => set(p),
}), {
  name: 'loom2.studio',
  partialize: (s) => ({ on: s.on, framing: s.framing, sketchesOnly: s.sketchesOnly, row: s.row, unit: s.unit, cell: s.cell, grade: s.grade }) as never,
  merge: (kept, now) => ({ ...now, ...(kept as Partial<StudioState>), ...(asked === '1' || asked === '0' ? { on: asked === '1' } : {}) }),
}))

/** What the start script asks for (`new@<stamp>` or `today@<stamp>`), once for each start: after a reload the author's own choice stands.
 *  Nothing when the address chooses, or in a window of its own (the loupe). */
export function startWish(start: string | undefined, address: string, kept: Pick<Storage, 'getItem' | 'setItem'>): boolean | null {
  const q = new URLSearchParams(address), which = start?.split('@')[0]
  if (!start || (which !== 'new' && which !== 'today') || q.has('next') || q.has('view') || kept.getItem('loom2.start') === start) return null
  kept.setItem('loom2.start', start)
  return which === 'new'
}
const wish = import.meta.env.DEV ? startWish(import.meta.env.VITE_LOOM2_START as string | undefined, location.search, sessionStorage) : null
if (wish !== null) useStudio.setState({ on: wish })

export const ROW = { min: 100, max: 480, step: 40 }, UNIT = { min: 80, max: 320, step: 30 }, CELL = { min: 140, max: 480, step: 40 }

/** Show the Sketches, the board or the cast. */
export const show = (view: Home): void => { useStudio.setState({ room: 'storyboard', view, from: view, reframing: false }) }
/** Another room, or the Bin. */
export const enter = (room: Room): void => { useStudio.setState({ room, drawer: false, reframing: false }) }
/** Where a picture opened now goes back to. */
export const homeNow = (): Home => { const s = useStudio.getState(); return s.view === 'picture' ? s.from : s.view }
