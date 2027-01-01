// proto05 wave 4d (D304): the clay of the open shot — held in the 3D view's store as long as the shot is open, with one playhead and one
// history. It is made out of the clay of its keyframes or begun empty, one keyframe's clay is taken again after a change, and it is
// recorded as a film. What goes where is worked out in shotClay.ts; the view of it is ShotClayView.tsx.
import { useEffect } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { http, unwrap } from '../api/client'
import type { StageDoc } from '../api/types'
import { declaredDefaults } from '../frame/params'
import { useSession } from '../store/session'
import { history, newId, useStage } from '../suites/stage/stageStore'
import { enterKind } from './kinds'
import { openPicture } from './actions'
import { cannot, clayNow, setClay } from './clay'
import { drawOver, hold, letGo, showPoses, showSide, useOwnClay } from './ownClay'
import { outOf, standing, takeIn, type Making, type Standing, type Taken } from './shotClay'
import { canStep, clayOf, failed, forgetClay, inLine, keyframeIn, openShot, sendTimes, shotOf, step, takeShots, useShots, type BoardShot } from './shotStore'
import { useStudio } from './studioStore'

interface SceneState {
  mine: Partial<Making>                                    // what the author set about taking the clay, for the next one too
  height: number                                           // of the film of the clay
  recording: number | null                                 // how much of it is done, 0 to 1
}
export const useShotScene = create<SceneState>()(persist(() => ({ mine: {}, height: 720, recording: null }) as SceneState, { name: 'loom2.studio.shotClay', partialize: (s) => ({ mine: s.mine, height: s.height }) as never }))

const toast = useSession.getState().toast
const stage = () => useStage.getState()
const caps = () => useSession.getState().capabilities?.params?.shot_clay
export const making = (): Making => ({ ...declaredDefaults<Making>(caps()), ...useShotScene.getState().mine })
export const setMaking = (p: Partial<Making>): void => { useShotScene.setState((s) => ({ mine: { ...s.mine, ...p } })) }

// ---- held, with one playhead and one history ---------------------------------------------------------------------------------------------
/** The clay stands where the shot's playhead stands; a key or a motion that moves the clay's moves the shot's. */
function together(scene: string): () => void {
  let own = false
  const follow = () => {
    const d = stage().current, f = d?.id === scene ? Math.min(useShots.getState().frame, d.range?.end ?? Infinity) : null
    if (f === null || f === stage().frame) return
    own = true
    try { stage().setFrame(f) } finally { own = false }
  }
  const shots = useShots.subscribe((s, was) => { if (s.frame !== was.frame) follow() })
  const clay = useStage.subscribe((s, was) => {
    if (own || s.current?.id !== scene) return
    if (was.current?.id !== scene) { follow(); return }
    if (s.playing) { useStage.setState({ playing: false }); useShots.setState({ playing: true, way: 1 }); return }
    const b = openShot()
    if (s.frame !== was.frame && b && s.frame !== useShots.getState().frame) useShots.setState({ frame: Math.min(b.time.frames - 1, s.frame) })
  })
  follow()
  return () => { shots(); clay() }
}
/** While the Shot room shows a shot, its clay is the scene that is open, whatever the middle shows: Undo goes through both. */
export function useItsClay(b: BoardShot | null): void {
  const scene = b?.scene ?? null
  useEffect(() => {
    if (!scene) return
    const own = { can: canStep, step }, off = together(scene)
    history.own = own
    void hold(scene)
    return () => { off(); if (history.own === own) history.own = null; forgetClay(); void letGo() }
  }, [scene])
}

// ---- out of the keyframes' clay --------------------------------------------------------------------------------------------------------------
const arrangement = async (kid: string): Promise<StageDoc | null> => { const a = keyframeIn(kid)?.arrangement; return a ? (await unwrap(http.GET('/stages/{st_id}', { params: { path: { st_id: a } } }))) as unknown as StageDoc : null }
/** The clay of these keyframes, as it is saved; those without are left out. */
async function claysOf(kids: string[]): Promise<Record<string, StageDoc>> {
  const all = await Promise.all(kids.map(async (k) => [k, await arrangement(k)] as const))
  return Object.fromEntries(all.filter((x): x is readonly [string, StageDoc] => !!x[1]))
}
/** An empty floor of that kind, with a camera. */
function blankOf(like: StageDoc): StageDoc {
  const seen = like.cameras.find((c) => c.id === like.active_camera) ?? like.cameras[0], id = newId('cam')
  if (!seen) throw new Error('the clay of the first one has no camera')
  return { ...like, id: 'new', objects: [], cameras: [{ ...seen, id, name: 'Camera 1' }], active_camera: id, keyframes: { camera: {}, objects: {} }, tracks: {}, sketch: [], ambient: null, from_keyframes: null } as unknown as StageDoc
}
/** What the keyframe of a shot gave its clay, and how the clay it has now stands to that. */
export const takenOf = (d: StageDoc | null, kid: string): Taken | undefined => d?.from_keyframes?.taken.find((t) => t.keyframe === kid)
export function standingOf(d: StageDoc | null, kid: string): Standing {
  const a = keyframeIn(kid)?.arrangement
  return standing(takenOf(d, kid), a, a ? useShots.getState().view?.clays[a] : undefined)
}
/** The keyframes of a shot that have clay. */
export const withOwn = (b: BoardShot): string[] => b.time.moments.map((m) => m.keyframe).filter((k) => !!keyframeIn(k)?.arrangement)

const give = (b: BoardShot, scene: string | null, camera: string | null) => inLine(async () => takeShots((await unwrap(http.PUT('/board/shots/{sid}/clay', { params: { path: { sid: b.id } }, body: { scene, camera } }))).view))
/** The shot's clay: out of the clay of these keyframes, or (`null`) an empty floor with a camera. The one it had is one Undo away. */
export async function beginShotClay(kids: string[] | null): Promise<void> {
  const b = openShot()
  if (!b || b.fixed || useOwnClay.getState().busy) return
  const had = b.scene
  useOwnClay.setState({ busy: true })
  try {
    await sendTimes(); await stage().flush()
    let scene = null
    if (kids) {
      const clays = await claysOf(kids), first = b.time.moments.map((m) => clays[m.keyframe]).find(Boolean)
      if (!first) throw new Error('none of them has clay')
      const d = outOf(blankOf(first), shotOf(b.id)!.time.moments, clays, making())
      scene = { objects: d.objects, cameras: d.cameras, active_camera: d.active_camera!, keyframes: d.keyframes, ambient: d.ambient ?? null, from_keyframes: d.from_keyframes }
    }
    takeShots((await inLine(() => unwrap(http.POST('/board/shots/{sid}/clay', { params: { path: { sid: b.id } }, body: { scene: scene as never } })))).view)
    useShots.setState({ shows: 'clay', beginning: false }); useStudio.setState({ clayTab: kids ? 'about' : 'add' })
    if (had) toast(`${b.name} has another clay`, 'success', { label: 'Undo', run: () => void give(b, had, b.camera).catch((e) => failed('Not given back', e)) })
  } catch (e) { failed('No clay made', e) } finally { useOwnClay.setState({ busy: false }) }
}
/** The shot without clay; Undo brings it back as it was. */
export async function takeShotClayAway(): Promise<void> {
  const b = openShot(), had = b?.scene
  if (!b || !had) return
  try {
    await sendTimes(); await stage().flush(); await give(b, null, null)
    useShots.setState({ beginning: false, shows: 'keyframes' })
    toast(`The clay of ${b.name} is taken away`, 'info', { label: 'Undo', run: () => void give(b, had, b.camera).catch((e) => failed('Not given back', e)) })
  } catch (e) { failed('Not taken away', e) }
}
/** What these keyframes' clay is now, at their moments, in the place of what they gave before; one step of Undo. */
export async function takeClayOf(kids: string[]): Promise<void> {
  const b = openShot()
  if (!clayOf(b) || !b || b.fixed) return
  try {
    const clays = await claysOf(kids), how = making()
    if (!clayOf(b) || !Object.keys(clays).length) return
    const moments = shotOf(b.id)!.time.moments
    stage().apply((d) => kids.reduce((x, k) => (clays[k] ? takeIn(x, moments, k, clays[k], how) : x), d), 'take the clay of a keyframe')
    useShots.setState((s) => ({ view: s.view && { ...s.view, clays: { ...s.view.clays, ...Object.fromEntries(Object.values(clays).map((d) => [d.id, d.revision ?? 0])) } } }))
  } catch (e) { failed('Not taken', e) }
}

/** A keyframe's own clay in the middle of the Storyboard, or the ways to begin it. */
export async function openItsClay(kid: string): Promise<void> {
  const k = keyframeIn(kid)
  if (!k) return
  useShots.setState({ playing: false })
  await openPicture(k.picture, k.id)
  if (useStudio.getState().opened?.keyframe === k.id) showSide('clay')
}

// ---- into a picture, and recorded --------------------------------------------------------------------------------------------------------
/** The moment at the playhead behind the next picture, whatever the band made last. */
export async function drawMoment(shows?: 'lines'): Promise<void> { useShots.setState({ playing: false }); enterKind('picture'); await drawOver(shows) }
const atFirst = (): void => useShots.setState({ playing: false, frame: 0, shows: 'clay', beginning: false, graph: false })
/** S3b: the clay at the shot's first moment, its openpose over the first keyframe, to be moved until the two stand alike. */
export function fitFirst(): void { atFirst(); showPoses(true, 'picture') }
/** S3b: that moment behind the next picture: held to everybody's poses where the picked model can, the clay itself as a guide where it cannot. What a clip along the clay
 *  can begin with. Nothing is made by it. */
export async function poseFirst(): Promise<void> {
  if (!clayOf()) return
  atFirst(); enterKind('picture')
  const held = !cannot('held')
  await drawOver(held ? 'pose' : undefined)
  if (held && clayNow()) setClay({ way: 'held' })
}

export const HEIGHTS = [360, 480, 576, 720, 1080]
/** The size of the film of the clay: this high, in the project's shape. */
export function filmSize(d: Pick<StageDoc, 'size'>, height: number): [number, number] { return [Math.round((height * d.size.w) / d.size.h / 2) * 2, height] }
/** The clay as a film, through its camera, over the whole shot: drawn here, picture by picture; no model runs. */
export async function recordShotClay(): Promise<void> {
  const b = openShot(), d = clayOf(b)
  if (!b || !d || useShotScene.getState().recording !== null) return
  useShots.setState({ playing: false }); useShotScene.setState({ recording: 0 })
  try {
    const { recordAnimatic } = await import('../suites/stage/animatic')
    if (await recordAnimatic({ shot: b.id, version: b.version }, { range: d.range, size: filmSize(d, useShotScene.getState().height), onProgress: (n, of) => useShotScene.setState({ recording: n / Math.max(1, of) }) })) await useShots.getState().load()
  } finally { useShotScene.setState({ recording: null }) }
}
/** The revision of its last change. Drawings made from the clay (what a clip follows) are kept with it and count one more each, yet change
 *  nothing in it. */
export function changedAt(d: Pick<StageDoc, 'revision' | 'passes'>): number {
  const drawnFrom = new Set((d.passes ?? []).flatMap((e) => Object.values((e as { guides?: Record<string, { revision?: number }> }).guides ?? {}).map((x) => x.revision)))
  let r = d.revision ?? 0
  while (drawnFrom.has(r - 1)) r--
  return r
}
/** The film shows the clay as it was before a change. */
export function filmIsOlder(b: BoardShot): boolean {
  const d = clayOf(b), its = b.recorded
  return !!its && (its.stage_id !== b.scene || (d ? (its.stage_revision ?? -1) < changedAt(d) : its.stage_revision !== b.scene_revision))
}
