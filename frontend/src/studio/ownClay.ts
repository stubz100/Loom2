// proto05 wave 3 (D300): a keyframe's own clay — its arrangement: one camera, and who and what stands where. Which side of an open keyframe
// shows (the picture, the clay, or the one over the other), the ways to begin, and *Draw over it*. The view is ClayView.tsx, loaded with the
// first clay that is shown; the record is today's scene record, of the purpose `keyframe`.
import { create } from 'zustand'
import { http, unwrap, type ApiError } from '../api/client'
import type { components } from '../api/schema'
import type { StageDoc } from '../api/types'
import { useSession } from '../store/session'
import { drawingAt } from '../suites/stage/sketch'
import { sketchOf, useStage } from '../suites/stage/stageStore'
import { keyframeOf, numberOf, useBoard, type Keyframe } from './boardStore'
import { behind, clayNow, onBeforeDrawing, showOf } from './clay'
import { clayOf, clayOpen } from './shotStore'
import { setBand, sideNow, useStudio, type Side } from './studioStore'

type S = components['schemas']
export type Start = S['Empty'] | S['Like'] | S['InPlace'] | S['FromScene'] | S['WhereTheyStand'] | S['FromPicture']
export type Begun = S['Begun']

interface OwnState {
  /** What to look at in the arrangement just made: who was guessed, who is missing and why. */
  note: ({ keyframe: string } & Begun) | null
  busy: boolean
  steer: boolean                                           // the camera is in hand: a drag moves it while one looks through it
  poses: boolean                                           // everybody's openpose shows, live (D315) …
  posesHow: PosesHow                                       // … over the clay, on black as a model gets it, over the keyframe's picture, or over the shot's clip (S3b)
}
export type PosesHow = 'clay' | 'alone' | 'picture' | 'clip'
/** What the openpose lies on: in a menu, and in one word beside its button. */
export const POSES: [PosesHow, string, string][] = [['clay', 'over the clay', 'clay'], ['alone', 'on black', 'black'], ['picture', 'over the picture', 'picture'], ['clip', 'over the clip', 'clip']]
/** Those that lie over something the camera has made: looked at from anywhere else the two would not meet. */
const THROUGH: PosesHow[] = ['picture', 'clip']
/** Where it lies now: over the clip only while there is one. */
export const posesOn = (how: PosesHow, clip: boolean): PosesHow => (how === 'clip' && !clip ? 'clay' : how)
export const useOwnClay = create<OwnState>()(() => ({ note: null, busy: false, steer: false, poses: false, posesHow: 'clay' }))
/** The openpose as the 3D view draws it. */
export const posesNow = (s: Pick<OwnState, 'poses' | 'posesHow'>): 'over' | 'alone' | null => (!s.poses ? null : s.posesHow === 'alone' ? 'alone' : 'over')
/** Over the picture one looks through the camera: from anywhere else the two would not meet. */
export function showPoses(on: boolean, how: PosesHow = useOwnClay.getState().posesHow): void {
  useOwnClay.setState({ poses: on, posesHow: how })
  if (on && THROUGH.includes(how)) stage().setView('camera')
}
useStage.subscribe((s, was) => { if (s.view === 'free' && was.view !== 'free' && THROUGH.includes(useOwnClay.getState().posesHow)) useOwnClay.setState({ posesHow: 'clay' }) })

const toast = useSession.getState().toast
const says = (e: unknown) => String((e as ApiError).detail ?? (e as Error).message ?? e)
const stage = () => useStage.getState()
const path = () => useSession.getState().project?.path ?? ''

/** The open keyframe, whose clay it is about. */
export const openKeyframe = (): Keyframe | null => { const s = useStudio.getState(); return s.room === 'storyboard' && s.view === 'picture' ? keyframeOf(s.opened?.keyframe) : null }
/** Its arrangement is the one in the 3D view. */
export const itsInView = (): StageDoc | null => { const k = openKeyframe(), c = stage().current; return sideNow() !== 'picture' && k?.arrangement && c?.id === k.arrangement ? c : null }

/** The clay in the 3D view: the open keyframe's, or in the Shot room the shot's (D304). */
export const inView = (): StageDoc | null => itsInView() ?? (clayOpen() ? clayOf() : null)

// ---- the side that shows ----------------------------------------------------------------------------------------------------------------
export function showSide(side: Side): void {
  useStudio.getState().set({ side, making: 'new', reframing: false, beginning: false })
  if (side === 'both' && itsInView()) stage().setView('camera')                    // laid over what the camera sees
}

// ---- the arrangement in the 3D view ------------------------------------------------------------------------------------------------------
let before: { id: string; project: string } | null = null                      // what today's Clay had open
let holding = false
let wanted: string | null = null
const ours = new Set<string>()                                                 // what was opened from here: never what today's Clay had
let line: Promise<unknown> = Promise.resolve()
const inLine = (fn: () => Promise<void>): Promise<void> => { const p = line.then(fn, fn); line = p; return p }
/** The project's shape, which is the framing's; an arrangement made before the project's shape changed takes it. */
function fit(): void {
  const d = stage().current, f = useSession.getState().project?.format
  if (d && f && Math.abs(d.size.w / d.size.h - f.width / f.height) > 0.005) stage().setSize({ w: f.width, h: f.height })
}
/** Show something of the new version in today's 3D view, and remember what today's Clay had open. `open` runs in line, unless something else is wanted by then. */
function take(key: string | null, open: () => Promise<void>): Promise<void> {
  if (!holding) { holding = true; const c = stage().current; if (!c || !ours.has(c.id)) before = c ? { id: c.id, project: path() } : null }
  wanted = key
  return inLine(async () => { if (wanted === key) await open() })
}
/** A keyframe's arrangement. */
export function hold(id: string | null): Promise<void> {
  if (id) ours.add(id)
  return take(id, async () => {
    if ((stage().current?.id ?? null) === id) return
    await stage().open(id)
    if (!id || stage().current?.id !== id) return
    useStage.setState({ mode: 'build', view: 'camera', tool: 'select', posing: false })
    fit()
  })
}
/** Somebody of the cast alone on a floor, as their clay is now; a character's figure is picked. False: it could not be opened, or something else is wanted by then. */
export async function holdAlone(member: string, version: string): Promise<boolean> {
  const key = `${member}/${version}`
  let ok = false
  await take(key, async () => {
    if (!(await stage().openBench(member, version, false, () => undefined))) return
    const c = stage().current
    if (!c) return
    ours.add(c.id)
    useStage.setState({ mode: 'build', tool: 'select', posing: false })
    const who = c.objects.find((o) => o.kind === 'mannequin' && o.profile_id === member)
    if (who) stage().select(who.id)
    ok = wanted === key
  })
  return ok
}
/** The clay is left: what was changed is saved, and today's Clay has its own scene again. */
export function letGo(): Promise<void> {
  holding = false; wanted = null
  return inLine(async () => { if (!holding) await stage().open(before?.project === path() ? before.id : null) })
}
/** What was open here is saved: from now on the server has it as it stands. A change of a moment ago still waits for its save, whether or not
 *  the clay was closed by now — the shot said "its clay is in it" of a keyframe whose clay had just been changed. */
export const left = (): Promise<void> => inLine(async () => { if (ours.has(stage().current?.id ?? '')) await stage().flush() })
onBeforeDrawing(async () => { if (ours.has(stage().current?.id ?? '')) await stage().flush() })       // the clay behind a picture is drawn from what is saved

// ---- the ways to begin -------------------------------------------------------------------------------------------------------------------
/** The keyframe's first arrangement, or another one in its place: the old one is one Undo away. `asked` may have to be read first. */
export async function begin(asked: Start | (() => Promise<Start>)): Promise<void> {
  const k = openKeyframe()
  if (!k || useOwnClay.getState().busy) return
  const was = k.arrangement
  useOwnClay.setState({ busy: true })
  try {
    await stage().flush()
    const start = typeof asked === 'function' ? await asked() : asked, r = await useBoard.getState().beginClay(k.id, start)
    useOwnClay.setState({ note: r.guessed.length || r.left_out.length ? { keyframe: k.id, ...r } : null })
    useStudio.setState({ beginning: false, clayTab: start.kind === 'empty' ? 'add' : useStudio.getState().clayTab })
    if (was) toast(`Keyframe ${numberOf(k.id)} has another clay`, 'success', { label: 'Undo', run: () => void giveBack(k.id, was) })
  } catch (e) { toast(`No clay made: ${says(e)}`, 'error') } finally { useOwnClay.setState({ busy: false }) }
}
const giveBack = (kid: string, id: string | null) => { useOwnClay.setState({ note: null }); return useBoard.getState().change(kid, { arrangement: id }, true) }
/** Without clay again; Undo brings it back as it was. */
export async function takeAway(): Promise<void> {
  const k = openKeyframe(), was = k?.arrangement
  if (!k || !was) return
  await stage().flush()
  await giveBack(k.id, null)
  toast(`The clay of keyframe ${numberOf(k.id)} is taken away`, 'info', { label: 'Undo', run: () => void giveBack(k.id, was) })
}
/** A scene of today's Clay as it stands at one frame: whoever walks or is keyed stands where they are then. */
export async function sceneAt(id: string, frame: number): Promise<S['FromScene']> {
  const [{ blocksReady }, { sampleDoc }, doc] = await Promise.all([import('../suites/stage/blocks'), import('../suites/stage/anim'),
    unwrap(http.GET('/stages/{st_id}', { params: { path: { st_id: id } } })) as Promise<StageDoc>])
  await blocksReady(doc)
  const at = sampleDoc(doc, frame)
  return { kind: 'scene', objects: at.objects as never, cameras: at.cameras as never, active_camera: at.active_camera ?? null, ambient: at.ambient ?? null }
}

// ---- into a picture ------------------------------------------------------------------------------------------------------------------------
/** The clay as its camera sees it behind the next picture: the form opens with every setting, and only *Make* starts anything. */
export async function drawOver(shows?: 'lines' | 'pose'): Promise<void> {
  const d = inView()
  if (!d) return
  await stage().flush()
  const own = !!openKeyframe()
  behind({ stage_id: d.id, camera_id: stage().activeCamera()?.id ?? d.active_camera ?? null, frame: own ? 0 : stage().frame })     // of a shot's clay the moment at the playhead
  useStudio.getState().set({ beside: 'clay', making: 'new', ...(own ? {} : { room: 'storyboard', view: 'sketches', from: 'sketches', side: 'picture', drawer: false }) })
  setBand(true, 'clay')
  showOf(shows ?? (clayNow()?.shows === 'lines' ? 'clay' : clayNow()?.shows ?? 'clay'))
}
/** Whether anything is drawn over the clay in view by hand, at the moment it shows. */
export const drawnHere = (): boolean => { const d = inView(); return !!d && drawingAt(sketchOf(d), openKeyframe() ? 0 : stage().frame).some((x) => x.key.strokes.length > 0) }

/** The part of the picture its framing shows, in per cent of the camera's picture: where the whole picture lies behind it. */
export function framedBox(f: { x: number; y: number; width: number }, w: number, h: number, aspect: number): { left: number; top: number; width: number; height: number } {
  const across = 100 / f.width, tall = (across * aspect * h) / w
  return { left: -f.x * across, top: -f.y * tall, width: across, height: tall }
}
