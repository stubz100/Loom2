// U4c (D157, proto01_UI2 04 §2.1): the shot header's scene — its stage as the header reads it (the open stage's when Clay has it, else
// fetched), the cameras and which shot looks through each, the cast standing on it, and the scene menu's two changes. Pure parts:
// shots.test.ts.
import { useEffect, useState } from 'react'
import { http, unwrap } from '../../api/client'
import type { Profile, Shot, StageDoc } from '../../api/types'
import { useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'
import { clayReadiness } from '../world/readiness'
import { readiness } from '../world/readiness'
import { routeRows } from './route'
import { flushClay } from './shotsStore'
import { SCENE_SECONDS_MAX, sceneLength } from '../../suites/stage/sceneLength'

/** The route's rows, from the Story store's records. */
export function useRouteRows() {
  const flowGraph = useStory((s) => s.flowGraph)
  const flowNodes = useStory((s) => s.flowNodes)
  const shots = useStory((s) => s.shots)
  const finals = useStory((s) => s.boardFinals)
  const cuts = useStory((s) => s.boardCuts)
  const clipsById = useStory((s) => s.clipsById)
  const cards = useStory((s) => s.cards)
  return routeRows({ flowGraph, flowNodes, shots, finals, cuts, clipsById, cards })
}

export interface StageLite {
  id: string; name: string; revision: number; fps: number; range: { start: number; end: number }; length: number   // C3 (Q4): the scene's length in frames
  cameras: { id: string; name: string }[]
  objects: { id: string; kind: string; name: string; profile_id: string | null; version: string | null; visible: boolean }[]
}

export const liteOf = (d: Pick<StageDoc, 'id' | 'name' | 'revision' | 'size' | 'range' | 'cameras' | 'objects'> & { length?: number }): StageLite => ({
  id: d.id, name: d.name, revision: d.revision, fps: d.size?.fps ?? 24, range: { start: d.range?.start ?? 0, end: d.range?.end ?? 120 }, length: sceneLength({ length: d.length, range: d.range, size: d.size }),
  cameras: d.cameras.map((c) => ({ id: c.id, name: c.name })),
  objects: d.objects.map((o) => ({ id: o.id, kind: o.kind, name: o.name, profile_id: o.profile_id ?? null, version: (o as { version?: string | null }).version ?? null, visible: o.visible !== false })),
})

/** RS3: a scene written outside the open stage store (the header's *Extend to the lines*) — the headers showing it read it again. */
const sceneWritten = new Set<(id: string) => void>()
export const sceneChanged = (id: string): void => { for (const f of sceneWritten) f(id) }

/** The shot's stage for the header: live from the stage store while it is the open stage (Clay), else read once (again when the shots move
 *  or the scene is written from here). */
export function useShotStage(stageId: string | null): StageLite | null {
  const [doc, setDoc] = useState<StageLite | null>(null)
  const [tick, setTick] = useState(0)
  const shots = useStory((s) => s.shots)                                  // a camera copied for a shot comes back with the shots
  useEffect(() => {
    if (!stageId) return
    const f = (id: string) => { if (id === stageId) setTick((t) => t + 1) }
    sceneWritten.add(f)
    return () => { sceneWritten.delete(f) }
  }, [stageId])
  useEffect(() => {
    if (!stageId) return
    let live = true, off: (() => void) | undefined
    void import('../../suites/stage/stageStore').then(({ useStage }) => {
      const read = (): boolean => { const c = useStage.getState().current; if (c?.id !== stageId) return false; if (live) setDoc(liteOf(c)); return true }
      if (!read()) void unwrap(http.GET('/stages/{st_id}', { params: { path: { st_id: stageId } } })).then((d) => { if (live) setDoc(liteOf(d)) }).catch(() => undefined)
      off = useStage.subscribe((x, p) => { if (x.current !== p.current) read() })
    })
    return () => { live = false; off?.() }
  }, [stageId, shots, tick])
  return doc && doc.id === stageId ? doc : null
}

/** C3 (D181, 04 §4.4): the animatic row's state — none yet, current, or stale since the scene changed (its revision moved past the
 *  recording's; advisory, as a version's). */
export function animaticState(a: { stage_id: string; stage_revision: number } | null | undefined, stage: { id: string; revision: number } | null): 'none' | 'current' | 'stale' {
  if (!a) return 'none'
  if (!stage || stage.id !== a.stage_id) return 'current'
  return stage.revision > a.stage_revision ? 'stale' : 'current'
}

/** Each camera of the stage with the shot that looks through it (a shot's current version first), for the camera menu. */
export function cameraUsers(stageId: string, shots: Pick<Shot, 'id' | 'name' | 'current' | 'versions'>[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const s of shots) {
    const v = s.versions.find((x) => x.id === s.current) ?? s.versions[0]
    if (v?.stage_id === stageId && v.camera_id && !out[v.camera_id]) out[v.camera_id] = s.name
  }
  return out
}

export interface CastMember { id: string; name: string; cls: 'character' | 'prop' | null; profile: string | null; version: string | null; owed: number; line: string }

/** The cast standing on the stage (04 §2.1): its figures and its World props, bound or not, each with what it still lacks for Clay. */
export function castOf(stage: StageLite, profiles: Profile[]): CastMember[] {
  return stage.objects.filter((o) => o.visible && (o.kind === 'mannequin' || (o.kind === 'mesh' && o.profile_id))).map((o) => {
    const p = o.profile_id ? profiles.find((x) => x.id === o.profile_id) : undefined
    const v = p ? p.versions.find((x) => x.id === (o.version ?? p.current)) ?? p.versions[0] : undefined
    const owed = p && v ? readiness(p, v, v.hero_asset_id ? 1 : 0).owed + clayReadiness(p, v).owed : null   // the hero is a reference too (World's bin); C0: the pictures and the 3D
    return { id: o.id, name: p?.name ?? o.name, cls: p ? (p.cls === 'prop' ? 'prop' : 'character') : null, profile: p?.id ?? null, version: v?.id ?? null,
      owed: owed ?? 0, line: owed === null ? 'not bound to World' : owed ? `${owed} to go` : 'Ready for Clay' }
  })
}

/** The scene menu (04 §2.1): a new scene (a place's set, else empty) or the same scene as `like` (that shot's camera, copied). */
export async function rescene(scene: 'new' | 'same', opts: { like?: string | null; place_id?: string | null } = {}): Promise<boolean> {
  const st = useStory.getState(), s = st.shot(), v = st.shotVersion()
  if (!s || !v) return false
  if (scene === 'same') await flushClay()
  try {
    const next = await unwrap(http.POST('/story/shots/{sid}/versions/{vid}/scene', { params: { path: { sid: s.id, vid: v.id } }, body: { scene, like: opts.like ?? null, place_id: opts.place_id ?? null } }))
    useStory.setState({ shots: useStory.getState().shots.map((x) => (x.id === next.id ? next : x)) })
    await Promise.all([useStory.getState().loadFlow(), useStory.getState().loadShotDetails()])
    return true
  } catch (e) { useSession.getState().toast(`Scene: ${(e as { detail?: string }).detail ?? e}`, 'error'); return false }
}

/** C3 (Q4, F37 · F39): *Extend to the lines* — the scene lengthened first when the lines run past it (the author's explicit ask, never the
 *  range by itself; 20 s the cap), through the open stage store when the scene is open in Clay, else the record. RS3 (D197 Q2b): then the
 *  scene's range — the shot's frames — runs to the lines' end. */
export async function extendRange(range: { start: number; end: number }, stage: StageLite | null): Promise<void> {
  if (!stage) return
  {
    const want = Math.max(stage.length, range.end + 1)
    if (want > SCENE_SECONDS_MAX * stage.fps) { useSession.getState().toast(`The lines run past ${SCENE_SECONDS_MAX} s — a scene is at most that long`, 'error'); return }
    try {
      const { useStage } = await import('../../suites/stage/stageStore')
      if (useStage.getState().current?.id === stage.id) {
        if (want !== stage.length) useStage.getState().setLength(want)
        useStage.getState().setRange(range.start, range.end)
        await useStage.getState().flush()
      } else {
        const doc = await unwrap(http.GET('/stages/{st_id}', { params: { path: { st_id: stage.id } } }))
        await unwrap(http.PUT('/stages/{st_id}', { params: { path: { st_id: stage.id } }, body: { ...doc, length: want, range: { start: range.start, end: range.end } } as never }))
      }
      sceneChanged(stage.id)                                                 // the header's scene is read again (useShotStage)
    } catch (e) { useSession.getState().toast(`Scene: ${(e as { detail?: string }).detail ?? e}`, 'error') }
  }
}

/** The shot's range on its scene's timeline (null: the stage's whole range). */
export async function setRange(range: { start: number; end: number } | null): Promise<void> {
  const st = useStory.getState(), s = st.shot(), v = st.shotVersion()
  if (!s || !v) return
  try {
    const next = await unwrap(http.PATCH('/story/shots/{sid}', { params: { path: { sid: s.id } }, body: { revision: s.revision, versions: [{ id: v.id, range }] } as never }))
    useStory.setState({ shots: useStory.getState().shots.map((x) => (x.id === next.id ? next : x)) })
  } catch (e) { useSession.getState().toast(`Range: ${(e as { detail?: string }).detail ?? e}`, 'error') }
}
