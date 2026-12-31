// proto05 wave 1 (D288): where one is in the new version — the room, the view of the Storyboard room, the picture that is open — and
// whether the new version or today's loom2 is on the screen (`on`, remembered; `?next=1` and `?next=0` choose it in the address, and
// `scripts/dev.ps1` chooses it for a start).
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type Room = 'storyboard' | 'shot' | 'episode' | 'bin'
export type View = 'sketches' | 'board' | 'cast' | 'picture'
export type Home = Exclude<View, 'picture'>
/** … or the Shot room, from where a keyframe's picture is opened too (D304). */
export type From = Home | 'shot'
/** What the band at the foot makes: a whole picture, or one thing for it. */
export type Kind = 'picture' | 'place' | 'character' | 'prop'
/** The parts of the band's third column; each folds. `change`: the basis pictures of a change of the open picture (D301). */
export type Part = 'basis' | 'look' | 'clay' | 'change'
/** D300: what of an open keyframe shows — its picture, its clay, or the picture over the clay. */
export type Side = 'picture' | 'clay' | 'both'
/** What stands at the right of the clay; a shot's has motions too (D304). */
export type ClayTab = 'about' | 'picked' | 'in' | 'add' | 'motions'
/** `about`: the words of the thing itself; `info`: how its picture was made (D303). */
export type Column = 'about' | 'info' | 'layers' | 'cast'
/** An open picture, and what it was opened as: a keyframe's, a basis picture of somebody in the cast, or a picture of their clay. */
export interface Opened { picture: string; keyframe: string | null; basisOf?: { member: string; version: string } | null; clayOf?: ClayOf | null }
/** The place in somebody's clay a picture stands at (memberClay.ts `SLOTS`). */
export interface ClayOf { member: string; version: string; slot: string; label: string }

export interface StudioState {
  on: boolean
  room: Room
  view: View
  /** Where an open picture goes back to. */
  from: From
  opened: Opened | null
  drawer: boolean                                          // the Bin over the room
  kind: Kind                                               // D298: what the band makes
  band: Record<View, boolean>                              // … it is open there, else only its selector stands at the foot: at first only under the Sketches, the others need the room
  parts: Record<Part, boolean>                             // … which parts of its third column are unfolded
  making: 'new' | 'this'                                   // an open picture's right column: its *change* tab ('this'), or another
  beside: 'clay' | 'count' | 'lookRedo' | null             // 2f, 2g: a form of the making bar's at the right, in every view of the room, until it is closed
  column: Column                                           // what stands at the right: of an open picture, unless it is being changed; the board and the Cast know the first two
  framing: boolean                                         // the framing shown over an open picture
  reframing: boolean                                       // … and in hand
  side: Side                                               // D300: … and which side of the open keyframe shows
  both: { how: 'fade' | 'split'; at: number }              // … how the picture lies over the clay: faded by so much, or shown up to there
  clayTab: ClayTab
  beginning: boolean                                       // the ways to begin show although there is clay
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
  on: asked === '1', room: 'storyboard', view: 'sketches', from: 'sketches', opened: null, drawer: false, kind: 'picture', band: { sketches: true, board: false, cast: false, picture: false }, parts: { basis: true, look: false, clay: false, change: true }, making: 'new', side: 'picture', both: { how: 'fade', at: 0.5 }, clayTab: 'about', beginning: false, beside: null, column: 'about', framing: true, reframing: false, printing: false, grade: true,
  sketchesOnly: false, row: 220, unit: 150, cell: 240,
  set: (p) => set(p),
}), {
  name: 'loom2.studio',
  partialize: (s) => ({ on: s.on, framing: s.framing, sketchesOnly: s.sketchesOnly, row: s.row, unit: s.unit, cell: s.cell, grade: s.grade, kind: s.kind, band: s.band, parts: s.parts, both: s.both }) as never,
  merge: (kept, now) => ({ ...now, ...(kept as Partial<StudioState>), parts: { ...now.parts, ...(kept as Partial<StudioState> | undefined)?.parts }, ...(asked === '1' || asked === '0' ? { on: asked === '1' } : {}) }),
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

/** The side that shows: only a keyframe that is open has more than its picture. */
export const sideNow = (s: Pick<StudioState, 'room' | 'view' | 'opened' | 'side'> = useStudio.getState()): Side => (s.room === 'storyboard' && s.view === 'picture' && s.opened?.keyframe ? s.side : 'picture')
/** The band is open where one is now. */
export const bandOpen = (s: Pick<StudioState, 'view' | 'band'> = useStudio.getState()): boolean => s.band[s.view]
/** Open it (or fold it to its selector), with one of its parts unfolded when that is what was asked for. */
export function setBand(open: boolean, part?: Part): void {
  const s = useStudio.getState()
  useStudio.setState({ band: { ...s.band, [s.view]: open }, ...(part ? { parts: { ...s.parts, [part]: true } } : {}) })
}
export const ROW = { min: 100, max: 480, step: 40 }, UNIT = { min: 80, max: 320, step: 30 }, CELL = { min: 140, max: 480, step: 40 }

/** Show the Sketches, the board or the cast. */
export const show = (view: Home): void => { useStudio.setState({ room: 'storyboard', view, from: view, reframing: false, side: 'picture', beginning: false }) }
/** Another room, or the Bin. */
export const enter = (room: Room): void => { useStudio.setState({ room, drawer: false, reframing: false }) }
/** Where a picture opened now goes back to. */
export const homeNow = (): From => { const s = useStudio.getState(); return s.room === 'shot' ? 'shot' : s.view === 'picture' ? s.from : s.view }
/** Back there. */
export const goHome = (from: From): void => { if (from !== 'shot') { show(from); return } show('board'); enter('shot') }
