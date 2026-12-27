// C0 (D181, propo02 04 §4.3): Clay's own view state — the rail (Library · Scenes), the animation on the bench, and the scene open in the
// editor with where *← Back* goes (the shot it was opened from). RS1 (D197, proto02 01 §4.2): the Library holds the animations only — an
// entity's 3D (a character's body, shell and skeleton, a prop's model, a place's set) and its bench are World's Clay mode again
// (ui2/world/worldStore.ts); a link to the old pages (#clay/library/figure|prop|set/<profile>/<version>[/bench|/skeleton]) lands there.
// The place is kept in the hash: #clay/library, #clay/library/animation/anm/<id> and #clay/scene/<stage>. The scene is the stage store's
// open stage (loaded on demand: three.js stays out of the layer until the editor shows). RS4 (D197, proto02 01 §5): Clay is the shot bench —
// the rail is Shot · Animations; Shot is the open shot (the Story store's selection) in one of two modes, Scene (the editor on its scene,
// through its camera) and Process (Performance's parts); #clay/shot/<shot>[/process]; a scene's link (#clay/scene/<stage>) opens the shot
// that owns it. PO0 (D204): the third mode, Final (the compositor), is the Post layer — an old #clay/shot/<shot>/final opens it there.
import { create } from 'zustand'
import { useEffect, useState } from 'react'
import { http, unwrap } from '../../api/client'
import type { StageDoc } from '../../api/types'
import { navigate, onNavigate } from '../../frame/router'
import { useLayer } from '../layers'
import { useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'
import type { AnimRef } from '../../suites/stage/animationBench'

export type ClayRail = 'library' | 'shot'
/** RS4 (Q9): the open shot's modes. PO0 (D204): the compositor is the Post layer. K3b (D210): Draft — the version's draft graph (the stack,
 *  the viewer, the node editor). D263/D267: Process retired — Draft makes every clip, the Layered final shot included. */
export type ShotMode = 'scene' | 'draft'
export const SHOT_MODES: { id: ShotMode; label: string }[] = [{ id: 'scene', label: 'Scene' }, { id: 'draft', label: 'Draft' }]
/** A mode from a link: an old link to Process opens Draft (D263). */
const modeOf = (x: string | undefined): ShotMode | null => (x === 'scene' || x === 'draft' ? x : x === 'process' ? 'draft' : null)
/** RS1: the class of an old Library kind (a link from before the move). */
const OLD_KIND: Record<string, 'build'> = { figure: 'build', prop: 'build', set: 'build' }

export interface ClayPlace { rail: ClayRail; stage: string | null; anim: AnimRef | null; shot?: string | null; mode?: ShotMode
  /** PO0 (D204): an old link to the shot's Final mode (#clay/shot/<shot>/final) — opened in Post. */
  post?: boolean
  /** RS1: an old Library link's entity — opened in World's Clay (on its bench or its skeleton when the link said so). */
  entity?: { profile: string; version: string | null; tab: 'build' | 'bench' | 'skeleton' } }
/** The hash's Clay place: #clay/library[/animation/anm/<id> | /animation/clip/<file>/<clip>], #clay/shot/<shot>[/<mode>], #clay/scene/<stage>
 *  (the parts optional). */
export function placeOfHash(hash: string): ClayPlace | null {
  const [layer, rail, a, b, c, d] = hash.replace(/^#/, '').split('/')
  if (layer !== 'clay') return null
  if (rail === 'scene') return { rail: 'shot', stage: a || null, anim: null }                 // RS4: an old scene link — the shot that owns it
  if (rail === 'shot') return { rail: 'shot', stage: null, anim: null, shot: a || null, mode: modeOf(b) ?? 'scene', ...(b === 'final' ? { post: true } : {}) }
  if (a === 'animation') {                                                          // D182 (C2b): #clay/library/animation/anm/<id> · /clip/<file>/<clip>
    const anim: AnimRef | null = b === 'anm' && c ? { kind: 'template', id: c } : b === 'clip' && c && d ? { kind: 'clip', file: c, clip: decodeURIComponent(d) } : null
    return { rail: 'library', stage: null, anim }
  }
  const tail = [b, c, d], named = (x?: string) => (x && x !== 'bench' && x !== 'skeleton' ? x : null)
  const profile = a && OLD_KIND[a] ? named(b) : null
  return { rail: 'library', stage: null, anim: null,
    ...(profile ? { entity: { profile, version: named(c), tab: tail.includes('skeleton') ? 'skeleton' as const : tail.includes('bench') ? 'bench' as const : 'build' as const } } : {}) }
}
const writeHash = (h: string): void => { if (location.hash !== h) history.replaceState(null, '', `${location.pathname}${location.search}${h}`) }
const animHash = (a: AnimRef): string => (a.kind === 'template' ? `#clay/library/animation/anm/${a.id}` : `#clay/library/animation/clip/${a.file}/${encodeURIComponent(a.clip)}`)

/** A scene's shots: the shots whose current version is a camera on the stage (the storyboard's names). */
export function shotsOnStage<T extends { id: string; name: string; current: string; versions: { id: string; stage_id?: string | null }[] }>(stageId: string, shots: T[]): T[] {
  return shots.filter((s) => (s.versions.find((v) => v.id === s.current) ?? s.versions[0])?.stage_id === stageId)
}

export interface From { shot: string; version: string; camera: string | null; record?: boolean }   // C3: opened to record (Record mode at once)

interface ClayState {
  rail: ClayRail
  mode: ShotMode                                                 // RS4 (Q9): the open shot's mode
  view: 'page' | 'animation'                                     // the animations' tiles, or the animation bench (D182)
  animation: AnimRef | null                                      // D182 (C2b): the animation on the bench
  animSel: AnimRef | null                                        // D182: the animation a tile's right-click acts on
  from: From | null                                              // the shot open on the bench (its version and camera; RS4: the shot rail's)
  setRail: (rail: ClayRail) => void
  /** The Library: the animations' tiles. */
  openLibrary: () => void
  /** D182 (C2b): an animation opened on the animation bench (a figure playing it as its one block), and the way back to the tiles. */
  openAnimation: (ref: AnimRef) => Promise<void>
  closeAnimation: () => void
  selectAnimation: (ref: AnimRef | null) => void
  /** The editor on a scene: RS4 — the shot that owns it opened on the bench (`from` names it and its version; else the scene's owner); a
   *  stage no shot owns opens by itself. */
  openScene: (stageId: string, from?: From | null, section?: 'still') => Promise<void>   // D186: `section` — the column section to land on (the Still's form)
  /** RS4: a shot opened on the bench, in a mode (the one last used when left out), on its scene through its camera. */
  openShot: (shotId: string, mode?: ShotMode, opts?: { version?: string; record?: boolean; section?: 'still' }) => Promise<void>
  setMode: (mode: ShotMode) => void
  /** The open shot again (its scene or camera changed on the server). */
  reopenShot: () => Promise<void>
}

/** RS1: an entity's 3D is World's — the layer and the part (the dynamic import keeps World's store out of Clay's until a link needs it). */
export function openInWorld(profile: string, version: string | null, tab: 'build' | 'bench' | 'skeleton' | 'poses' = 'build'): void {
  void import('../world/worldStore').then((m) => m.useWorld.getState().openClay(profile, version, tab))
}

let opening = 0                                                         // RS6a: the bench's opens in turn — a later one wins
export const useClay = create<ClayState>()((set, get) => ({
  rail: placeOfHash(location.hash)?.rail ?? 'shot', mode: placeOfHash(location.hash)?.mode ?? 'scene', view: 'page', animation: null, animSel: null, from: null,
  setRail: (rail) => {
    if (rail === 'library') { get().openLibrary(); return }
    if (get().view === 'animation') get().closeAnimation()
    const sid = get().from?.shot ?? useStory.getState().shotId
    if (sid && useStory.getState().shots.some((x) => x.id === sid)) { void get().openShot(sid); return }
    set({ rail, view: 'page' })
    navigate({ suite: 'stage' })
    writeHash('#clay/shot')
  },
  openLibrary: () => {
    if (get().view === 'animation') void import('../../suites/stage/animationBench').then((m) => m.closeAnimationBench())
    set({ rail: 'library', view: 'page', animation: null })
    navigate({ suite: 'story', tab: 'cast', layer: 'clay' })
    writeHash('#clay/library')
  },
  openAnimation: async (ref) => {
    set({ rail: 'library', view: 'animation', animation: ref, animSel: ref })
    const m = await import('../../suites/stage/animationBench')
    if (!(await m.openAnimationBench(ref))) { set({ view: 'page', animation: null }); return }
    navigate({ suite: 'stage', layer: 'clay' })
    writeHash(animHash(ref))
  },
  closeAnimation: () => {
    if (get().view !== 'animation') return
    void import('../../suites/stage/animationBench').then((m) => m.closeAnimationBench())
    set({ view: 'page', animation: null })
    navigate({ suite: 'story', tab: 'cast', layer: 'clay' })
    writeHash('#clay/library')
  },
  selectAnimation: (animSel) => set({ animSel }),
  openScene: async (stageId, from, section) => {
    if (!useStory.getState().shots.length) await useStory.getState().loadShots()
    const owner = from?.shot ?? shotsOnStage(stageId, useStory.getState().shots)[0]?.id
    if (owner && useStory.getState().shots.some((x) => x.id === owner)) {                     // RS4: a scene is its shot's — the shot opens
      await get().openShot(owner, 'scene', { ...(from?.version ? { version: from.version } : {}), record: !!from?.record, ...(section ? { section } : {}) })
      return
    }
    set({ rail: 'shot', mode: 'scene', view: 'page', from: null })                         // a stage no shot owns (an old project's): by itself
    const m = await import('../../suites/stage/stageStore')
    const sg = m.useStage.getState()
    if (sg.current?.id !== stageId) await sg.open(stageId)
    navigate(section ? { suite: 'stage', tab: section } : { suite: 'stage' })
    writeHash(`#clay/scene/${stageId}`)
  },
  openShot: async (shotId, mode, opts = {}) => {
    const m = mode ?? get().mode
    if (!useStory.getState().shots.some((x) => x.id === shotId)) await useStory.getState().loadShots()
    if (useStory.getState().shotId !== shotId || (opts.version && useStory.getState().shotVersionId !== opts.version)) useStory.getState().selectShot(shotId, opts.version)
    const s = useStory.getState().shot(), v = useStory.getState().shotVersion()
    if (!s || !v) return
    if (s.owner_node && useStory.getState().nodeId !== s.owner_node) useStory.getState().selectNode(s.owner_node)
    if (get().view === 'animation') void import('../../suites/stage/animationBench').then((x) => x.closeAnimationBench())
    set({ rail: 'shot', mode: m, view: 'page', animation: null, from: { shot: s.id, version: v.id, camera: v.camera_id ?? null, ...(opts.record ? { record: true } : {}) } })
    writeHash(`#clay/shot/${s.id}${m === 'scene' ? '' : `/${m}`}`)                       // the place at once, with the mode shown (the parts load after)
    const seq = ++opening                                                                 // RS6a: the layer at once; after the loads only if still wanted —
    const suite = m === 'scene' ? 'stage' as const : 'animate' as const                 //   a tab picked while a slow scene loaded stays picked
    navigate(m === 'scene' && opts.section ? { suite, tab: opts.section } : { suite, layer: 'clay' })
    const stillWanted = async () => seq === opening && (await import('../layers')).useLayer.getState().layer === 'clay'
    const shots = await import('../shots/shotsStore')
    await shots.openShotStage()
    await (await import('./shotSettings')).applyShotSettings()                              // RS4c (PG9): the shot's own forms, after the scene opened
    if (m === 'scene') {
      const { useStage } = await import('../../suites/stage/stageStore')
      if (opts.record) useStage.getState().setMode('record')                              // C3: Record again ▸ from the shot's row
      if (await stillWanted()) navigate(opts.section ? { suite: 'stage', tab: opts.section } : { suite: 'stage' })   // D186: *Start still ▸* lands on the Still section
    } else {
      await shots.enterPerformance()                                                       // the For chip and the recipe graph name the shot, scene or not
      if (await stillWanted()) navigate({ suite: 'animate', layer: 'clay' })
    }
  },
  setMode: (mode) => { const sid = get().from?.shot ?? useStory.getState().shotId; if (sid) void get().openShot(sid, mode); else set({ mode }) },
  reopenShot: async () => {
    const f = get().from
    if (get().rail !== 'shot' || !f || f.shot !== useStory.getState().shotId) return
    const { useLayer } = await import('../layers')
    if (useLayer.getState().layer === 'clay') { await get().openShot(f.shot); return }
    const v = useStory.getState().shotVersion()                                // another layer changed it (Shots' scene menu): read again, stay there
    if (v) set({ from: { shot: f.shot, version: v.id, camera: v.camera_id ?? null } })
    await (await import('../shots/shotsStore')).openShotStage()
  },
}))

/** The scene open in the editor, read without loading the stage store into the layer: null until it is. */
let stageMod: typeof import('../../suites/stage/stageStore') | null = null   // K9b: once loaded, a part mounted later starts from the open scene

export function useOpenScene(): Pick<StageDoc, 'id' | 'name' | 'purpose' | 'objects' | 'cameras' | 'range' | 'size' | 'length' | 'revision'> | null {
  const [doc, setDoc] = useState<StageDoc | null>(() => stageMod?.useStage.getState().current ?? null)
  useEffect(() => {
    let live = true, off: (() => void) | undefined
    void import('../../suites/stage/stageStore').then((m) => {
      stageMod = m
      const { useStage } = m
      if (!live) return
      setDoc(useStage.getState().current)
      off = useStage.subscribe((x, p) => { if (x.current !== p.current) setDoc(x.current) })
    })
    return () => { live = false; off?.() }
  }, [])
  return doc
}

export type SceneLite = { id: string; name: string; purpose: string; objects: number; cameras: number; range: { start: number; end: number }; fps: number }
/** review K93: what the scene picker shows of the stage store's stages — a stage made, removed or renamed; not a save's new revision (every
 *  save re-read every stage document of the project). */
export function sceneListKey(stages: readonly { id: string; name: string }[], current: { id: string; name: string } | null | undefined): string {
  return JSON.stringify([stages.map((s) => [s.id, s.name]), current ? [current.id, current.name] : null])
}
/** The project's scenes (the stages that are no bench): read when the Scenes rail opens, again when one is made or renamed. */
export function useScenes(on: boolean): SceneLite[] {
  const [list, setList] = useState<SceneLite[]>([])
  const tick = useSession((s) => s.project?.path)
  useEffect(() => {
    if (!on) return
    let live = true
    const read = () => void unwrap(http.GET('/stages')).then((r) => { if (live) setList((r.items as StageDoc[]).filter((s) => (s.purpose ?? 'stage') === 'stage')
      .map((s) => ({ id: s.id, name: s.name, purpose: s.purpose ?? 'stage', objects: s.objects.length, cameras: s.cameras.length, range: { start: s.range?.start ?? 0, end: s.range?.end ?? 120 }, fps: s.size?.fps ?? 24 }))) }).catch(() => undefined)
    read()
    let off: (() => void) | undefined
    void import('../../suites/stage/stageStore').then(({ useStage }) => { if (live) off = useStage.subscribe((x, p) => { if ((x.stages !== p.stages || x.current !== p.current) && sceneListKey(x.stages, x.current) !== sceneListKey(p.stages, p.current)) read() }) })   // review K93
    return () => { live = false; off?.() }
  }, [on, tick])
  return list
}

/** Mounted with the Clay layer: once a project is open, the records and the place from the hash; a navigation to the stage suite from
 *  elsewhere (*Open the stage*, a recipe node, a job's origin) lands on Scenes. Returns the cleanup. */
export function startClay(): () => void {
  let opened: string | null = null
  const go = () => {
    const pj = useSession.getState().project
    const path = pj?.open ? (pj as { path?: string }).path ?? 'open' : null
    if (!path || path === opened) return
    opened = path
    const read = placeOfHash(location.hash), n0 = opening
    void useStory.getState().loadProfiles().then(() => {
      if (useLayer.getState().layer !== 'clay') return                    // RS6a: the author left Clay while the profiles loaded — the link's place no longer wanted
      if (opening !== n0) return                                          // a shot opened meanwhile (the rail's pick while the profiles loaded under load): the
                                                                          //   link read at the start is stale — the e2e's intermittent Story re-pick (traced 2026-12-21)
      const from = placeOfHash(location.hash) ?? read                      // a link followed while the profiles loaded wins: opening the one read first wrote over its
                                                                          //   address before `hashchange` was told of it (traced 2026-12-27, an old Final link lost)
      const c = useClay.getState()
      if (from?.rail === 'shot') {                                         // RS4: the shot (or the scene's owner); else the open shot, else the rail to pick from
      if (from.shot && from.post) { void import('../post/postStore').then((m) => m.openPost(from.shot!)); return }   // PO0: the old Final mode's link
      if (from.shot) { void c.openShot(from.shot, from.mode); return }
      if (from.stage) { void c.openScene(from.stage); return }
      c.setRail('shot'); return
    }
      if (from?.anim) { void c.openAnimation(from.anim); return }
      if (from?.entity) { openInWorld(from.entity.profile, from.entity.version, from.entity.tab); return }   // RS1: an old Library link
      if (c.rail === 'shot') c.setRail('shot'); else c.openLibrary()
    })
  }
  const offSession = useSession.subscribe((s, prev) => { if (s.project !== prev.project) go() })
  go()
  const onHash = () => {                                                  // a deep link followed or typed
    const at = placeOfHash(location.hash), c = useClay.getState()
    if (!at || !opened) return
    if (at.rail === 'shot') {
      if (at.shot && at.post) { void import('../post/postStore').then((m) => m.openPost(at.shot!)); return }   // PO0: the old Final mode's link
      if (at.shot) { if (at.shot !== c.from?.shot || at.mode !== c.mode || c.rail !== 'shot') void c.openShot(at.shot, at.mode) }
      else if (at.stage) void c.openScene(at.stage)
      else if (c.rail !== 'shot') c.setRail('shot')
      return
    }
    if (at.anim) { if (c.view !== 'animation' || JSON.stringify(c.animation) !== JSON.stringify(at.anim)) void c.openAnimation(at.anim); return }
    if (at.entity) { openInWorld(at.entity.profile, at.entity.version, at.entity.tab); return }                 // RS1
    if (c.rail !== 'library' || c.view !== 'page') c.openLibrary()
  }
  window.addEventListener('hashchange', onHash)
  const offNav = onNavigate((p) => {                                       // the editor, Performance or Final opened from anywhere shows under Shot
    const c = useClay.getState()
    const mode: ShotMode | null = p.suite === 'stage' ? 'scene' : p.suite === 'animate' ? 'draft' : null   // PO0: the final suite is Post's; K3b: Draft sits on the animate suite (D263: Process retired)
    if (!mode || (p.layer && p.layer !== 'clay') || c.view === 'animation') return       // RS1: the stage suite on another layer (World's bench) is not Clay's
    if (c.rail !== 'shot' || c.mode !== mode) useClay.setState({ rail: 'shot', mode, view: 'page' })
  })
  let offForms: (() => void) | null = null, gone = false
  void import('./shotSettings').then((m) => { if (!gone) offForms = m.startShotSettings() })   // RS4c: a form changed on the bench is the shot's
  return () => { gone = true; offSession(); offNav(); offForms?.(); window.removeEventListener('hashchange', onHash) }
}
