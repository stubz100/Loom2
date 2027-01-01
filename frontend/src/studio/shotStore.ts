// proto05 wave 4 (D304): the shots made from keyframes, and the one that is open — over `/board/shots`. A change of its moments is seen at
// once and sent after a moment, naming the revision it was made on; every reply is all the shots. What the open shot was before each change
// is kept for Undo as long as the window is open. The keyframes themselves are the board's (boardStore.ts).
import { create } from 'zustand'
import { ApiError, http, unwrap } from '../api/client'
import type { components } from '../api/schema'
import { onRecords } from '../store/records'
import { askConfirm, askText, useSession } from '../store/session'
import type { StageDoc } from '../api/types'
import { useStage } from '../suites/stage/stageStore'
import { keyframeOf, numberOf, useBoard, type Keyframe } from './boardStore'
import { atFrame, runsOnBoard, sameTime, type InShot, type Pace, type ShotTime } from './shotTime'
import { useStudio } from './studioStore'

type S = components['schemas']
export type ShotsView = S['ShotsView']
export type BoardShot = S['BoardShot']
export type ShotTab = 'shot' | 'keyframe' | 'clip' | 'takes' | 'info'
export type Shows = 'keyframes' | 'clay' | 'clip'
/** What a step of the shot's Undo gives back: its times; and of its clay, while it is open, how it stood and which of its own steps was the last then. */
export interface Was { time: ShotTime; clay?: { doc: StageDoc; top: StageDoc | undefined } }

interface ShotState {
  view: ShotsView | null
  error: string | null
  id: string | null                                        // the open one
  frame: number                                            // where the playhead stands
  playing: boolean
  way: 1 | -1                                              // it plays forwards, or backwards (D315)
  pace: Pace                                               // … as fast as it is, at half or a quarter of that
  loop: boolean
  tab: ShotTab
  shows: Shows                                             // what the middle shows; a shot without a clip shows its keyframes
  beginning: boolean                                       // the ways to begin its clay show although it has one
  graph: boolean                                           // its steps stand in the middle, in the place of what it shows (4f)
  was: Record<string, { back: Was[]; on: Was[] }>          // Undo and Redo of its times, for each shot; those of its clay are the scene's own
  load: () => Promise<void>
}

export const failed = (what: string, e: unknown) => useSession.getState().toast(`${what}: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error')
let line: Promise<unknown> = Promise.resolve()
export function inLine<T>(fn: () => Promise<T>): Promise<T> { const p = line.then(fn, fn); line = p.catch(() => undefined); return p }
/** Moments changed here and not sent yet, by shot. */
const waiting = new Map<string, ShotTime>()
let timer: ReturnType<typeof setTimeout> | null = null

export const useShots = create<ShotState>()(() => ({
  view: null, error: null, id: null, frame: 0, playing: false, way: 1, pace: 1, loop: false, tab: 'shot', shows: 'keyframes', beginning: false, graph: false, was: {},
  load: async () => { try { takeShots(await inLine(() => unwrap(http.GET('/board/shots')))) } catch (e) { useShots.setState({ error: (e as ApiError).detail ?? String(e) }) } },
}))
/** Every reply is all the shots; what was changed here and is not sent yet stays. */
export function takeShots(v: ShotsView): void {
  useShots.setState((s) => ({ view: { ...v, shots: v.shots.map((b) => (waiting.has(b.id) ? { ...b, time: waiting.get(b.id)! } : b)) }, error: null, ...(s.id && !v.shots.some((b) => b.id === s.id) ? { id: null, playing: false } : {}) }))
}
export const forgetShots = (): void => { waiting.clear(); useShots.setState({ view: null, error: null, id: null, frame: 0, playing: false, tab: 'shot', shows: 'keyframes', beginning: false, graph: false, was: {} }) }

// ---- reading ----------------------------------------------------------------------------------------------------------------------------
export const shotOf = (id: string | null | undefined, v = useShots.getState().view): BoardShot | null => v?.shots.find((b) => b.id === id) ?? null
export const openShot = (): BoardShot | null => (useStudio.getState().room === 'shot' ? shotOf(useShots.getState().id) : null)
/** Where the keyframes of the board stand: in which shot. */
export const within = (): Record<string, InShot> => runsOnBoard(useBoard.getState().view?.board.order ?? [], useShots.getState().view?.shots ?? [])
export const shotWith = (keyframe: string | null | undefined): BoardShot | null => useShots.getState().view?.shots.find((b) => b.time.moments.some((m) => m.keyframe === keyframe)) ?? null
/** A keyframe of a shot: from the board, or one that was taken off it and still stands in the shot. */
export const keyframeIn = (id: string): Keyframe | null => keyframeOf(id) ?? useShots.getState().view?.off.find((k) => k.id === id) ?? null
/** Its clay, while it is the scene that is open. */
export const clayOf = (b: BoardShot | null = openShot()): StageDoc | null => { const c = useStage.getState().current; return b?.scene && c?.id === b.scene ? c : null }
/** The middle shows its clay, not the ways to begin one. */
export const clayOpen = (b: BoardShot | null = openShot(), s: Pick<ShotState, 'shows' | 'beginning'> & { graph?: boolean } = useShots.getState()): boolean => !!b?.scene && s.shows === 'clay' && !s.beginning && !(s.graph && b.graph)
/** The middle shows its steps; a shot has some once a way to a clip was begun. */
export const graphOpen = (b: BoardShot | null = openShot(), s: Pick<ShotState, 'graph'> = useShots.getState()): boolean => s.graph && !!b?.graph
/** What shows at the playhead. */
export function keyframeNow(b: BoardShot | null = openShot()): Keyframe | null { return b ? keyframeIn(b.time.moments[atFrame(b.time, useShots.getState().frame)].keyframe) : null }
/** `Keyframes 1–2`, `Keyframe 4`, as the board numbers them. */
export function numbersOf(b: BoardShot): string {
  const n = b.time.moments.map((m) => numberOf(m.keyframe)).filter((x) => x > 0)
  if (!n.length) return 'Not on the board'
  const together = n.every((x, i) => !i || x === n[i - 1] + 1)
  return n.length === 1 ? `Keyframe ${n[0]}` : `Keyframes ${together ? `${n[0]}–${n[n.length - 1]}` : n.join(', ')}`
}

// ---- going there ------------------------------------------------------------------------------------------------------------------------
export function seek(frame: number): void { const b = openShot(); if (b) useShots.setState({ frame: Math.max(0, Math.min(b.time.frames - 1, Math.round(frame))) }) }
/** A shot in the middle; at one of its keyframes when that was clicked. */
export function goToShot(id: string, keyframe: string | null = null): void {
  const b = shotOf(id), same = useShots.getState().id === id
  if (!b) return
  useStudio.setState({ room: 'shot', drawer: false, reframing: false })
  useShots.setState({ id, playing: false, ...(same ? {} : { beginning: false }), frame: b.time.moments.find((m) => m.keyframe === keyframe)?.frame ?? (same ? Math.min(useShots.getState().frame, b.time.frames - 1) : 0) })
}
/** The Shot room shows the shot it showed last; else the one of the picked keyframe, else the first. */
export function settleShot(): void {
  const s = useShots.getState(), own = shotWith(useBoard.getState().picked.at(-1))
  if (!s.view || shotOf(s.id)) return
  const b = own ?? s.view.shots[0]
  if (b) useShots.setState({ id: b.id, frame: 0, playing: false })
}

// ---- changing ---------------------------------------------------------------------------------------------------------------------------
const put = (id: string, time: ShotTime) => useShots.setState((s) => ({ view: s.view && { ...s.view, shots: s.view.shots.map((b) => (b.id === id ? { ...b, time } : b)) }, frame: s.id === id ? Math.min(s.frame, time.frames - 1) : s.frame }))
/** What the server does with the times of a shot moves its clay too: an open one is saved before and read again after. */
async function withClay<T>(b: BoardShot, fn: () => Promise<T>): Promise<T> {
  if (!clayOf(b)) return fn()
  let r: T | undefined
  await useStage.getState().changedBy(async () => { r = await fn() })
  return r as T
}
/** The clay an Undo gives back, once the times are sent. */
const backTo = new Map<string, StageDoc>()
let going = 0, under: Promise<void> = Promise.resolve()
export function sendTimes(): Promise<void> { going++; return (under = send().finally(() => { going-- })) }
async function send(): Promise<void> {
  if (timer) { clearTimeout(timer); timer = null }
  for (const id of [...waiting.keys()]) {
    try {
      const r = await inLine(async () => {
        const b = shotOf(id)
        if (!b) { waiting.delete(id); return null }
        return withClay(b, async () => {
          const time = waiting.get(id), revision = shotOf(id)?.revision
          if (!time) return null
          waiting.delete(id)
          const done = await unwrap(http.PATCH('/board/shots/{sid}', { params: { path: { sid: id } }, body: { time, revision } }))
          takeShots(done.view)
          return done
        })
      })
      const doc = backTo.get(id)
      if (r && doc) { backTo.delete(id); useStage.getState().putBack(doc) }
    } catch (e) { waiting.delete(id); backTo.delete(id); failed('The shot was not changed', e); await useShots.getState().load() }
  }
}
/** How the shot stands, for a step back (`undo`) or forth (`redo`) to it. */
const standing = (b: BoardShot, own: 'undo' | 'redo'): Was => { const doc = clayOf(b); return { time: b.time, ...(doc ? { clay: { doc, top: useStage.getState()[own].at(-1) } } : {}) } }
/** The open shot's moments, length or rate. `now`: sent at once (a drag that ended); else after a moment (a number being typed). */
export function setTime(b: BoardShot, time: ShotTime, now = false, kept = true): void {
  if (sameTime(b.time, time)) { backTo.delete(b.id); return }
  if (b.fixed) { useSession.getState().toast('This one is finished in today’s loom2: a new version there takes it further', 'info'); return }
  if (kept) { if (!waiting.has(b.id) || now) keepWas(b); else forgetRedo(b) }                                              // a number being typed is one step
  waiting.set(b.id, time); put(b.id, time)
  if (timer) clearTimeout(timer)
  if (now) void sendTimes(); else timer = setTimeout(() => void sendTimes(), 500)
}
/** What was undone is over once something else is changed. */
function forgetRedo(b: BoardShot): void {
  if (clayOf(b) && useStage.getState().redo.length) useStage.setState({ redo: [] })
  if (useShots.getState().was[b.id]?.on.length) useShots.setState((s) => ({ was: { ...s.was, [b.id]: { ...s.was[b.id], on: [] } } }))
}
/** Before its times are changed, how it stands is kept here. */
function keepWas(b: BoardShot): void {
  const now = standing(b, 'undo')
  forgetRedo(b)
  useShots.setState((s) => ({ was: { ...s.was, [b.id]: { back: [...(s.was[b.id]?.back ?? []), now].slice(-100), on: [] } } }))
}
/** Whose turn it is: what was done last goes first, be it to the clay or to the times. */
function turn(b: BoardShot, way: 'back' | 'on'): 'clay' | 'time' | null {
  const last = useShots.getState().was[b.id]?.[way].at(-1), own = clayOf(b) ? useStage.getState()[way === 'back' ? 'undo' : 'redo'] : []
  return own.length && !(last?.clay && own.at(-1) === last.clay.top) ? 'clay' : last ? 'time' : null
}
export const canStep = (way: 'back' | 'on'): boolean => { const b = openShot(); return !!b && !b.fixed && !!turn(b, way) }
/** One step back, or forth again. One asked for while the times are on their way comes after them: what the server makes of the clay would take its place. */
let later: Promise<void> | null = null
export function step(way: 'back' | 'on'): void {
  if (!later && !(going && clayOf())) { stepNow(way); return }
  const p = (later ?? Promise.resolve()).then(async () => { while (going) await under; stepNow(way) }).finally(() => { if (later === p) later = null })
  later = p
}
/** A keyframe that stands in another shot by now makes the server say no. */
function stepNow(way: 'back' | 'on'): void {
  const b = openShot(), what = b && turn(b, way)
  if (!b || !what) return
  if (what === 'clay') { const s = useStage.getState(); if (way === 'back') s.undoEdit(); else s.redoEdit(); return }
  const had = useShots.getState().was[b.id], t = had[way].at(-1)!, now = standing(b, way === 'back' ? 'redo' : 'undo')
  useShots.setState((s) => ({ was: { ...s.was, [b.id]: way === 'back' ? { back: had.back.slice(0, -1), on: [...had.on, now] } : { back: [...had.back, now], on: had.on.slice(0, -1) } } }))
  if (t.clay && clayOf(b)?.id === t.clay.doc.id) backTo.set(b.id, t.clay.doc)
  setTime(b, t.time, true, false)
}
/** The clay is not open any more: its own steps are gone, so the times' steps do not carry it either. */
export function forgetClay(): void { useShots.setState((s) => ({ was: Object.fromEntries(Object.entries(s.was).map(([id, w]) => [id, { back: w.back.map(({ time }) => ({ time })), on: w.on.map(({ time }) => ({ time })) }])) })) }
useStage.subscribe((s, was) => {                                                                                         // an edit of the clay ends the Redo of the times
  if (s.edits === was.edits || !s.current) return
  const b = useShots.getState().view?.shots.find((x) => x.scene === s.current!.id)
  if (b && useShots.getState().was[b.id]?.on.length) useShots.setState((x) => ({ was: { ...x.was, [b.id]: { ...x.was[b.id], on: [] } } }))
})

export async function makeShot(keyframes: string[]): Promise<void> {
  try {
    await useBoard.getState().flush()                                                                                     // the seconds just typed count
    const r = await inLine(() => unwrap(http.POST('/board/shots', { body: { keyframes, name: '' } })))
    takeShots(r.view); goToShot(r.shot.id)
  } catch (e) { failed('No shot was made', e) }
}
export async function addTo(id: string, keyframes: string[]): Promise<void> {
  const b = shotOf(id)
  if (!b || !keyframes.length) return
  try {
    await useBoard.getState().flush(); await sendTimes()
    await inLine(() => withClay(b, async () => { const done = await unwrap(http.POST('/board/shots/{sid}/add', { params: { path: { sid: id } }, body: { ids: keyframes } })); keepWas(b); takeShots(done.view) }))
    if (useStudio.getState().room === 'shot') goToShot(id, keyframes[0])
    else useSession.getState().toast(`${keyframes.length === 1 ? 'It stands' : 'They stand'} in ${b.name}`, 'success', { label: 'Open it', run: () => goToShot(id, keyframes[0]) })
  } catch (e) { failed('Not added', e) }
}
export async function takeOut(b: BoardShot, keyframe: string): Promise<void> {
  try {
    await sendTimes()
    await inLine(() => withClay(b, async () => { const done = await unwrap(http.POST('/board/shots/{sid}/remove', { params: { path: { sid: b.id } }, body: { ids: [keyframe] } })); keepWas(b); takeShots(done.view) }))
    seek(useShots.getState().frame)
    useSession.getState().toast('It is out of the shot; on the board it stays', 'info', { label: 'Undo', run: () => { const now = shotOf(b.id); if (now) { goToShot(b.id); step('back') } } })
  } catch (e) { failed('Not taken out', e) }
}
export async function renameShot(b: BoardShot, given?: string): Promise<void> {
  const name = (given ?? (await askText({ title: 'Rename the shot', initial: b.name, okLabel: 'Rename' })) ?? '').trim()
  if (!name || name === b.name) return
  try { takeShots((await inLine(() => unwrap(http.PATCH('/board/shots/{sid}', { params: { path: { sid: b.id } }, body: { name } })))).view) } catch (e) { failed('Not renamed', e) }
}
/** The shot goes, its keyframes stay. What was made in it is asked about first; without that, Undo makes it again as it was. */
export async function takeApart(b: BoardShot): Promise<void> {
  if (b.scene && !(await askConfirm({ title: `Take ${b.name} apart?`, text: `Its keyframes stay on the board${b.takes ? ', its clips in the Bin' : ''}. Its clay goes.`, okLabel: 'Take apart', danger: true }))) return
  try {
    await sendTimes()
    const r = await inLine(() => unwrap(http.DELETE('/board/shots/{sid}', { params: { path: { sid: b.id } } })))
    takeShots(r.view); settleShot()
    useSession.getState().toast(`${b.name} is taken apart; its keyframes are on the board${b.takes ? ', its clips in the Bin' : ''}`, 'info', b.scene ? undefined : { label: 'Undo', run: () => void again(r.shot) })
  } catch (e) { failed('Not taken apart', e) }
}
async function again(b: BoardShot): Promise<void> {
  try { const r = await inLine(() => unwrap(http.POST('/board/shots', { body: { keyframes: [], name: b.name, time: b.time, graph: b.graph, clip: b.clip } }))); takeShots(r.view); goToShot(r.shot.id) } catch (e) { failed('Not made again', e) }
}

/** Shots changed elsewhere: read again, at most every 300 ms. */
export function followShots(): () => void {
  let t: ReturnType<typeof setTimeout> | null = null
  const soon = () => { t ??= setTimeout(() => { t = null; void useShots.getState().load() }, 300) }
  const off = onRecords('studio.shots', ['story.changed', 'resync'], (f) => {
    const d = f.data as { kind?: string; id?: string; revision?: number; deleted?: boolean } | undefined
    if (f.type === 'resync') { soon(); return }
    if (d?.kind === 'shot') { const b = shotOf(d.id); if (d.deleted ? !!b : !b || b.revision < (d.revision ?? Infinity)) soon() }
    else if (d?.kind === 'keyframe' && useShots.getState().view?.off.some((k) => k.id === d.id)) soon()
  })
  // a keyframe that leaves the board is still in its shot: the server hands it over with the shots
  const board = useBoard.subscribe((s, was) => { const v = useShots.getState().view, on = s.view?.board.order
    if (v && on && on !== was.view?.board.order && v.shots.some((b) => b.time.moments.some((m) => !on.includes(m.keyframe) && !v.off.some((k) => k.id === m.keyframe)))) soon() })
  const leave = () => void sendTimes()
  window.addEventListener('pagehide', leave)
  return () => { off(); board(); if (t) clearTimeout(t); window.removeEventListener('pagehide', leave); leave() }
}
