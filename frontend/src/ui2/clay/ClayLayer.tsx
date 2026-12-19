// RS4 (D197, proto02 01 §5): Clay is the shot bench — the shot rail on top (the Flow's shots and forks), the rail Shot · Animations, the shot
// header with its modes Scene · Process · Final. Before: C0 (D181, propo02 04 §4.3): Clay — the scenes of the story, and the animations. The rail is Animations · Scenes. Animations is the
// workshop (D182): every animation as a tile, one opened on the animation bench. Scenes is the editor on a scene (a stage), opened from a
// shot card with the way back. RS1 (D197, proto02 01 §4.2): an entity's 3D — the body, the shell, the skeleton, a prop's model, a place's
// set, their bench and the line-up — is World's Clay mode (ui2/world/WorldClay.tsx); the Library's Figures / Props / Sets are gone.
import { Clapperboard, Film } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { CommandButton, MenuButton } from '../../frame/CommandButton'
import { DraftCentre, DraftFoot, DraftProperties, DraftStack } from './DraftView'
import { StarterTiles } from './StarterTiles'
const FinalSection = lazy(() => import('../../suites/stage/FinalPanel').then((m) => ({ default: m.FinalSection })))
import { Pane, Properties, showTab } from '../../frame/Properties'
import { setActiveGraph, useDraft, useDraftOfShot } from './draftStore'
import { command, isEnabled, runCommand, type MenuItem } from '../../frame/commands'
import { useRailState } from '../../frame/router'
import { useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'
import { NoProject } from '../NoProject'
import { Part } from '../Part'
import { SHOT_MODES, startClay, useClay, useOpenScene } from './clayStore'
import { clampLength, fpsOf, SCENE_SECONDS_MAX, sceneLength, sceneSeconds } from '../../suites/stage/sceneLength'
import { askConfirm } from '../../store/session'
import { OnShotBench } from '../../suites/stage/shotBench'
import { extendRange, liteOf, rescene, useRouteRows } from '../shots/scene'
import { ShotWords } from '../shots/ShotWords'
import { lineSpans, linesOutlast } from '../../suites/stage/tracks'
import { owedTitle, useShots } from '../shots/shotsStore'
import { ShotRail } from './ShotRail'
import '../shots/shots.css'
import { Help } from '../../frame/Help'
import './clayCommands'
import '../world/world.css'
import './clay.css'

// the editor's parts load with the scene (three.js)
const ClayColumn = lazy(() => import('../../suites/stage/StageParts').then((m) => ({ default: ({ tab }: { tab: string }) => <m.ClayColumn tab={tab} /> })))
const ClayStrip = lazy(() => import('../../suites/stage/StageParts').then((m) => ({ default: m.Strip })))
const ClayStage = lazy(() => import('../../suites/stage/StageParts').then((m) => ({ default: m.Stage })))
const SceneRender = lazy(() => import('../../suites/stage/StageParts').then((m) => ({ default: m.SceneRender })))   // K9b: the passes and the still, Properties' Render tab
const SceneProperties = lazy(() => import('../../suites/stage/StageParts').then((m) => ({ default: m.SceneProperties })))   // C1: one selected thing, one editor; K9a: Properties' Object tab
const AnimationsGrid = lazy(() => import('./AnimationsGrid').then((m) => ({ default: m.AnimationsGrid })))   // D182 (C2b): the author's animations as tiles
// RS4 (D197 Q9): the shot's Process — Performance's parts, mounted as they were in Shots (U6b); PO0 (D204): Final is the Post layer
const PerfColumn = lazy(() => import('../../suites/animate/AnimateSuite').then((m) => ({ default: m.ProcessColumn })))   // RS6b: Source → Still → Generate → Takes
const PerfStrip = lazy(() => import('../../suites/animate/AnimateSuite').then((m) => ({ default: m.AnimateSuite.Strip })))
const PerfStage = lazy(() => import('../../suites/animate/AnimateSuite').then((m) => ({ default: m.AnimateSuite.Stage })))
const PerfFoot = lazy(() => import('../../suites/animate/AnimateSuite').then((m) => ({ default: m.ProcessFoot })))

const RAIL = [{ id: 'shot', cmd: 'clay.rail.shot', Icon: Clapperboard }, { id: 'library', cmd: 'clay.rail.library', Icon: Film }] as const   // RS4 (Q5): Shot · Animations

function Rail() {
  const rail = useClay((s) => s.rail)
  useClay((s) => s.mode)
  useStory((s) => s.shotId)
  return <nav className="w-rail" aria-label="Clay">{RAIL.map(({ id, cmd, Icon }) => {
    const c = command(cmd)
    if (!c) return null
    return <button key={id} className={`w-rail-btn${rail === id ? ' active' : ''}`} title={c.hint ? `${c.label} — ${c.hint}` : c.label} aria-label={c.label} data-rail={id}
      disabled={!isEnabled(c)} onClick={() => runCommand(cmd)}><Icon size={18} /></button>
  })}</nav>
}


function LibraryHeader() {
  const view = useClay((s) => s.view)
  const animation = useClay((s) => s.animation)
  return (
    <div className="w-head" data-testid="clay-library-header">
      {view !== 'animation' && <div className="w-head-row"><span className="w-val">your animations, the project's, the downloaded clips</span><span className="spacer" /><CommandButton id="clay.anim.new" text /></div>}
      {view === 'animation' && animation && <div className="w-head-row c-anim-head" data-testid="clay-animation-header"><AnimationName animation={animation} /><TryOn key={animation.kind === 'template' ? animation.id : `${animation.file}:${animation.clip}`} /><span className="spacer" />
        <CommandButton id="clay.anim.save" text /><CommandButton id="clay.anim.saveAs" text /><CommandButton id="clay.anim.mine" text /><CommandButton id="clay.anim.back" text label="Back" /></div>}
    </div>
  )
}

/** D183 (C2c): the bench figure wears a character's shell for this animation — or the dummy (an animation is nobody's). */
function TryOn() {
  const profiles = useStory((s) => s.profiles)
  const [who, setWho] = useState<string | null>(null)
  useEffect(() => {                                                          // review K113: followed, not read once at the mount (the bench opens after it)
    let live = true, off: (() => void) | null = null
    void import('../../suites/stage/animationBench').then((m) => { if (live) off = m.watchTryOn(setWho) })
    return () => { live = false; off?.() }
  }, [])
  const chars = profiles.filter((p) => p.cls === 'character')
  const pick = (id: string | null) => void import('../../suites/stage/animationBench').then((m) => m.tryOn(id))
  const items = (): MenuItem[] => [{ label: 'the dummy', checked: !who, run: () => pick(null) },
    ...chars.map((p) => ({ label: `${p.name}${p.versions.find((v) => v.id === p.current)?.shell_asset_id ? '' : ' · no shell yet'}`, checked: who === p.id, run: () => pick(p.id) }))]
  const name = who ? chars.find((p) => p.id === who)?.name ?? '…' : 'the dummy'
  return <MenuButton label={`Try it on · ${name}`} items={items} text />
}

function AnimationName({ animation }: { animation: import('../../suites/stage/animationBench').AnimRef }) {
  const [name, setName] = useState<string>(animation.kind === 'clip' ? animation.clip : '…')
  useEffect(() => { let live = true; void import('../../suites/stage/animationBench').then((m) => m.nameOf(animation)).then((n) => { if (live) setName(n) }); return () => { live = false } }, [animation])
  return <b className="c-anim-name" title={animation.kind === 'clip' ? 'a downloaded clip — Make it mine to keep an edited copy' : 'an animation of your own'}>{name}{animation.kind === 'clip' ? <small> · downloaded</small> : null}</b>
}

/** The Library: the animations' tiles, or the one open on the animation bench (Clay's editor on it). */
function Library() {
  const view = useClay((s) => s.view)
  const bench = view === 'animation'
  return <>
    <section className="w-left" data-testid="clay-library">
      <LibraryHeader />
      <div className="w-panel">{bench ? <Suspense fallback={null}><ClayColumn tab="scene" /></Suspense>
        : <span className="hint" data-testid="clay-kind-hint">Pick an animation <Help text="An animation is yours to edit: open one on the bench, pose the figure at the frames you want, Save. A downloaded clip becomes yours with Make it mine." /></span>}</div>
    </section>
    <section className="w-centre">
      {bench ? <Suspense fallback={<div className="w-empty">Loading Clay…</div>}><div className="strip w-edit-strip"><ClayStrip /></div><div className="w-edit-stage" data-testid="clay-animation-bench"><ClayStage /></div></Suspense>
        : <Part label="The animations" fallback={<div className="w-empty">Reading the animations…</div>}><AnimationsGrid /></Part>}
    </section>
    {bench ? <Part label="The selection" quiet="hide" fallback={<aside className="w-insp" />}><SceneProperties place="clay.library" /></Part>
      : <Properties place="clay.library" tabs={[{ id: 'object', label: 'Animation', body: <Pane testId="clay-inspector"><h4>Animations</h4><span className="w-val">A tile opens on the bench; its right-click renames, duplicates or removes it.</span></Pane> }]} />}
  </>
}

/** RS4 (D197, proto02 01 §5): the shot header — the shot (▾ the route's shots; PO1c, D205: no versions — the one in use is the shot; Mark
 *  final is Post's), *final* when it is marked, and the modes Scene · Process · Draft (PO0: then Post ▸). K9b (D217): its length, size and
 *  rate, its description are Properties' Shot and Render tabs. */
function ShotBenchHeader() {
  const s = useStory((st) => st.shot())
  const v = useStory((st) => st.shotVersion())
  const node = useStory((st) => { const sh = st.shot(); return sh?.owner_node ? st.flowNodes[sh.owner_node] : undefined })
  const mode = useClay((x) => x.mode)
  const showProcess = useSession((x) => !!x.settings?.show_process)                  // K3d: Process only when Settings › Clay says so
  const route = useRouteRows()
  const profiles = useStory((x) => x.profiles)
  if (!s || !v) return <div className="w-head" data-testid="clay-shot-header"><span className="w-empty">Pick a shot on the rail, or make one <CommandButton id="clay.shot.new" text label="New shot…" /></span></div>
  const r = route.find((x) => x.shot.id === s.id)
  const open = v.state === 'open'
  const at = route.findIndex((x) => x.shot.id === s.id)
  const before = at > 0 ? route[at - 1] : undefined
  const places = profiles.filter((p) => p.cls === 'place')
  const again = (): MenuItem => ({ label: 'Start the scene again', disabled: !open, items: [                 // RS5 (from Shots' scene menu): the shot's scene made anew
    { cmd: 'shots.scene.new', label: 'An empty scene' },
    ...(places.length ? [{ label: 'At a World place', items: places.map((pl): MenuItem => ({ label: pl.name, run: () => void rescene('new', { place_id: pl.id }).then((ok) => { if (ok) void useClay.getState().reopenShot() }) })) }] : []),
    { label: before ? `Like ${before.n} · ${before.label} — a copy of its scene` : 'Like the shot before — a copy of its scene', disabled: !before?.v.stage_id,
      run: () => void rescene('same', { like: before?.node?.id }).then((ok) => { if (ok) void useClay.getState().reopenShot() }) }] })
  const shotMenu = (): MenuItem[] => [...route.map((x) => ({ label: `${x.n} · ${x.label}`, checked: x.shot.id === s.id, run: () => void useClay.getState().openShot(x.shot.id) })),
    { sep: true }, { cmd: 'clay.shot.new' }, { cmd: 'shots.new.same' }, { sep: true }, again()]
  return (
    <div className="w-head c-shot-head" data-testid="clay-shot-header">
      <div className="w-head-row">
        <MenuButton label={r ? `${r.n} · ${r.label}` : node?.title || s.name} items={shotMenu} text />
        {v.state === 'final' && <span className="badge" data-testid="clay-shot-final" title="The shot is marked final in Post">final</span>}
        {!v.stage_id && <span className="w-val">no scene yet</span>}
      </div>
      <div className="w-head-row c-shot-modes-row"><div className="segmented c-shot-modes" role="group" aria-label="the shot's mode" data-testid="clay-shot-modes">
        {SHOT_MODES.filter((m) => m.id !== 'process' || showProcess).map((m) => { const c = command(`clay.mode.${m.id}`); return c ? (
          <button key={m.id} type="button" data-mode={m.id} className={mode === m.id ? 'active' : ''} aria-pressed={mode === m.id} disabled={!isEnabled(c)} title={c.hint} onClick={() => runCommand(c.id)}>{m.label}</button>) : null })}
      </div><CommandButton id="clay.toPost" text label="Post ▸" /></div>{/* PO0 (D204): the shot's post-processing, in its own layer */}
    </div>
  )
}

/** K9b (D217, proto03 19 §2): Properties' Shot tab — the shot's description, its length (its scene's timeline, 20 s at most; every render of
 *  the shot reads it) with the lines' check (F39), its lines and the words its pictures are told (U4d). */
function ShotProps() {
  const s = useStory((st) => st.shot())
  const v = useStory((st) => st.shotVersion())
  const node = useStory((st) => { const sh = st.shot(); return sh?.owner_node ? st.flowNodes[sh.owner_node] : undefined })
  const scene = useOpenScene()
  const secs = useStory((x) => x.audioSecs)
  const [len, setLen] = useState<string | null>(null)
  useEffect(() => { const ids = (node?.lines ?? []).map((l) => l.audio_asset_id).filter((x): x is string => !!x); if (ids.length) void useStory.getState().loadAudioSecs(ids) }, [node])
  if (!s || !v) return <Pane testId="shot-props"><span className="w-empty">No shot open</span></Pane>
  const mine = scene && v.stage_id === scene.id ? scene : null
  const open = v.state === 'open'
  const need = mine && node ? linesOutlast(lineSpans(node.lines, secs, mine.range.start, fpsOf(mine)), mine.range) : null   // F39: the lines outlast the shot
  const commitLen = () => {
    const x = Number(len)
    setLen(null)
    if (!mine || !Number.isFinite(x) || x <= 0) return
    const frames = clampLength(mine, x)
    if (frames !== sceneLength(mine)) void import('../../suites/stage/stageStore').then((m) => m.useStage.getState().setLength(frames))
  }
  return (
    <Pane className="c-shot-props" testId="shot-props">
      <h4>{node?.title || s.name}</h4>
      {node && <input className="c-shot-desc" aria-label="description" placeholder="what happens" value={node.text} onChange={(e) => void useStory.getState().patchNode(node.id, { text: e.target.value })} />}
      {mine ? <div className="kv"><span>length <Help text="The shot's length — its scene's timeline (20 s at most); every render of the shot reads it." /></span>
        <span className="c-shot-len" data-testid="clay-shot-length">
          <input type="number" min={(mine.range.end + 1) / fpsOf(mine)} max={SCENE_SECONDS_MAX} step={0.5} aria-label="the shot's length (s)" disabled={!open}
            value={len ?? sceneSeconds(mine)} onChange={(e) => setLen(e.target.value)} onBlur={commitLen} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} /> s · {sceneLength(mine)} frames</span></div>
        : <span className="w-val">{v.stage_id ? 'reading the scene…' : 'no scene yet'}</span>}
      {mine && need !== null && <span className="s-outlast c-outlast" data-testid="clay-outlast">the lines run {((need - mine.range.start + 1) / fpsOf(mine)).toFixed(1)} s, the shot {((mine.range.end - mine.range.start + 1) / fpsOf(mine)).toFixed(1)} s
        {open && <button className="link" title="The shot to the lines' end — the scene lengthened first when they run past it (20 s at most)" onClick={() => void extendRange({ start: mine.range.start, end: need }, liteOf(mine as never))}>Extend to the lines</button>}</span>}
      {!!node?.lines.length && <div className="w-facts" data-testid="shot-lines"><span>lines</span><ul>{node.lines.map((l, i) => (
        <li key={i}>{l.speaker ? <b>{l.speaker.replace(/^@/, '')}</b> : null}{l.speaker ? ': ' : ''}{l.text || '…'}<small> · {l.audio_asset_id && secs[l.audio_asset_id] != null ? `${(secs[l.audio_asset_id] as number).toFixed(1)} s` : l.audio_asset_id ? 'voiced' : 'not voiced'}</small></li>))}</ul></div>}
      <ShotWords stageRev={scene?.revision ?? undefined} />{/* RS5: the words the shot's pictures are told, where the models read them */}
    </Pane>
  )
}

/** K9b (D217): Properties' Render tab — in Scene the size and rate of the shot's scene, its passes and its still; in Process, Process's
 *  forms (Source, Still, Generate, Takes — moved from its left column). */
function RenderProps({ process }: { process: boolean }) {
  const v = useStory((st) => st.shotVersion())
  const scene = useOpenScene()
  const project = useSession((x) => x.project)
  if (process) return <Pane className="c-render-props" testId="render-props"><OnShotBench.Provider value={true}><Suspense fallback={null}><PerfColumn /></Suspense></OnShotBench.Provider></Pane>
  const mine = scene && v && v.stage_id === scene.id ? scene : null
  const open = v?.state === 'open'
  const fmt = (project as { format?: { width: number; height: number; fps: number } } | null)?.format
  const sizeMenu = (): MenuItem[] => {
    if (!mine) return []
    const cur = mine.size
    const sizes: [number, number][] = [...(fmt ? [[fmt.width, fmt.height] as [number, number]] : []), [1280, 720], [1920, 1080], [1024, 576], [2560, 1440]]
    const seen = new Set<string>()
    return [
      ...sizes.filter(([w, h]) => { const k = `${w}x${h}`; if (seen.has(k)) return false; seen.add(k); return true })
        .map(([w, h]): MenuItem => ({ label: `${w}×${h}${fmt && fmt.width === w && fmt.height === h ? " · the project's" : ''}`, checked: cur.w === w && cur.h === h, disabled: !open, run: () => void setSceneSize({ w, h }) })),
      { sep: true },
      ...[24, 25, 30].map((fps): MenuItem => ({ label: `${fps} fps${fmt?.fps === fps ? " · the project's" : ''}`, checked: cur.fps === fps, disabled: !open, run: () => void setSceneRate(fps, mine) })),
    ]
  }
  return (
    <Pane className="c-render-props" testId="render-props">
      {mine && <div className="kv"><span>size <Help text="The size and rate of the shot's scene: every render of the shot reads them." /></span><MenuButton label={`${mine.size.w}×${mine.size.h} · ${mine.size.fps} fps`} items={sizeMenu} text /></div>}
      <Suspense fallback={null}><SceneRender /></Suspense>
    </Pane>
  )
}

/** The shot's size on its scene (the open stage store). */
async function setSceneSize(size: { w: number; h: number }): Promise<void> {
  const { useStage } = await import('../../suites/stage/stageStore')
  useStage.getState().setSize(size)
}
/** A new rate keeps the keys on their frames, so the scene's seconds change: asked first. */
async function setSceneRate(fps: number, scene: { size: { fps?: number }; length?: number; range: { start: number; end: number } }): Promise<void> {
  const was = fpsOf(scene)
  if (was === fps) return
  const frames = sceneLength(scene)
  const ok = await askConfirm({ title: `The shot at ${fps} fps?`, okLabel: `${fps} fps`,
    text: `The keys stay on their frames: the scene's ${frames} frames run ${(frames / fps).toFixed(1)} s instead of ${(frames / was).toFixed(1)} s (20 s at most). Its renders are made again at the new rate.` })
  if (!ok) return
  const { useStage } = await import('../../suites/stage/stageStore')
  useStage.getState().setSize({ fps })
}

/** The Process mode's foot: the level's verb and what the draft still owes. JF6 (review J28, RQ2): the way on to Post is the header's
 *  Post ▸ only — one place per action. */
function ProcessFoot() {
  const owed = useShots((x) => x.owed)
  return (
    <div className="s-foot"><Suspense fallback={null}><PerfFoot /></Suspense>
      {owed && <span className="s-owed-work" data-owed={owed.queued} title={owedTitle(owed)}>
        {!!owed.queued && <CommandButton id="shots.performOwed" text label={`Perform the owed layers ▶ · ≈ ${owed.minutes} min on the GPU${owed.extra ? ` with ${owed.extra}` : ''}`} />}
        {owed.items.length > owed.queued && <span className="hint" data-owed-listed={owed.items.length - owed.queued}>{owed.items.length - owed.queued} not queued</span>}</span>}
    </div>
  )
}

/** RS4: the open shot on the bench — Scene (Clay's editor on its scene) or Process (Performance's parts), under the shot header; Process
 *  mounted as it was in Shots, without the Shot section's stage picker and template select (OnShotBench). PO0 (D204): Final is Post's. */
function ShotBench() {
  const tab = useRailState((r) => r.active.stage) ?? 'scene'
  const mode = useClay((x) => x.mode)
  const staged = useStory((st) => !!st.shotVersion()?.stage_id)
  const shot = useStory((st) => st.shotId)
  const project = useSession((x) => x.project)
  useEffect(() => { void useStory.getState().loadShots(); void useStory.getState().loadFlow() }, [project?.path])   // eslint-disable-line react-hooks/exhaustive-deps -- the rail's shots and their nodes
  useEffect(() => { if (tab === 'still') showTab('clay.scene', 'render') }, [tab])   // K9b (D186 → D217): *Make it in Clay ▸* lands on Render's Still
  const m = staged || mode === 'draft' ? mode : 'scene'                        // K3b: a draft needs no scene
  if (shot && m === 'draft') return <DraftBench />
  // no scene yet: say so, with the ways to one (proto04_UI: a stray comment here was printed into the grid, one more column, and the layout broke)
  if (shot && !staged) return <>
    <section className="w-left" data-testid="clay-shot"><ShotBenchHeader /></section>
    <section className="w-centre c-wide"><div className="s-clay" data-testid="clay-no-scene"><NoScene /></div></section>
  </>
  if (!shot) return <>
    <section className="w-left" data-testid="clay-shot"><ShotBenchHeader /></section>
    <section className="w-centre"><NoShotOpen /></section>{/* proto04_UI WF16: no Properties here — the layer is three columns without a shot */}
  </>
  if (m === 'process') {
    return <>
      <section className="w-left" data-testid="clay-shot"><ShotBenchHeader />
        <div className="w-panel" />{/* K9b (D217): Process's forms are Properties' Render tab, the words its Shot tab */}
        <ProcessFoot /></section>
      <section className="w-centre">
        <Suspense fallback={<div className="w-empty">Loading Process…</div>}>
          <div className="strip s-clay-strip" data-testid="clay-process-strip"><PerfStrip /></div><div className="s-clay" data-testid="clay-process"><PerfStage /></div>
        </Suspense>
      </section>
      <Properties place="clay.process" tabs={[{ id: 'render', body: <RenderProps process /> }, { id: 'shot', body: <ShotProps /> }]} />
    </>
  }
  return <>
    <section className="w-left" data-testid="clay-scenes">
      <ShotBenchHeader />
      <div className="w-panel"><Suspense fallback={null}><ClayColumn tab={tab} /></Suspense></div>
    </section>
    <section className="w-centre">
      <Suspense fallback={<div className="w-empty">Loading Clay…</div>}><div className="strip w-edit-strip"><ClayStrip /></div><div className="w-edit-stage" data-testid="clay-scene"><ClayStage /></div></Suspense>
    </section>
    <Part label="The selection" quiet="hide" fallback={<aside className="w-insp" />}><SceneProperties place="clay.scene" tabs={[{ id: 'shot', body: <ShotProps /> }, { id: 'render', body: <RenderProps process={false} /> }]} /></Part>{/* C1 (26 §2 rule 3); K9a–b: Properties */}
  </>
}

/** A shot with no scene (one made from a clip, or before RS3): the ways to give it one — an empty scene, a World place's set, a copy of the
 *  shot before's — and Draft, which needs none (From a still, Speaking). */
function NoScene() {
  const route = useRouteRows()
  const s = useStory((st) => st.shot())
  const profiles = useStory((st) => st.profiles)                                  // the stored list (a filtered one made each read re-renders without end)
  const places = profiles.filter((p) => p.cls === 'place')
  const at = route.findIndex((x) => x.shot.id === s?.id)
  const before = at > 0 ? route[at - 1] : undefined
  return (
    <div className="c-noshot" data-testid="clay-no-scene-ways">
      <div className="hint">No scene yet <Help text="A scene is the shot's 3D clay: an empty one, a World place's set, or a copy of the shot before's. Draft needs none for From a still or Speaking — the shot's still is enough." /></div>
      <div className="c-noshot-new">
        <CommandButton id="shots.scene.new" text label="An empty scene" />
        {places.length > 0 && <MenuButton label="At a World place" text items={() => places.map((pl): MenuItem => ({ label: pl.name,
          run: () => void rescene('new', { place_id: pl.id }).then((ok) => { if (ok) void useClay.getState().reopenShot() }) }))} />}
        {before?.v.stage_id && <button type="button" onClick={() => void rescene('same', { like: before.node?.id }).then((ok) => { if (ok) void useClay.getState().reopenShot() })}>
          Like {before.n} · {before.label}</button>}
        <CommandButton id="clay.mode.draft" text label="Draft ▸" />
      </div>
    </div>
  )
}

/** proto04_UI WF16: Clay with no shot open lists the project's shots to open (in the route's order) and the ways to start one — it said
 *  *No shot open* while the project had shots. */
function NoShotOpen() {
  const rows = useRouteRows()
  return (
    <div className="c-noshot" data-testid="clay-no-shot">
      {rows.length ? <><div className="hint">Open a shot</div>
        <div className="c-noshot-list">{rows.map((r) => (
          <button key={r.shot.id} type="button" className="quiet" data-shot={r.shot.id} onClick={() => void useClay.getState().openShot(r.shot.id)}>{r.n} · {r.label}</button>))}</div></>
        : <div className="hint">No shot yet</div>}
      <div className="c-noshot-new"><CommandButton id="clay.shot.new" text label="New shot…" /><CommandButton id="global.start.animate" text /></div>
    </div>
  )
}

/** K3b (D210, proto03 13): Draft — the stack and its foot in the left column, the viewer over the node editor in the centre. */
function DraftBench() {
  const gid = useDraftOfShot()
  const staged = useStory((st) => !!st.shotVersion()?.stage_id)
  // D267 (proto04_UI 06, F2): the shot's final shot in Draft — the plate's method and settings, each figure's performance settings, the
  // re-takes, the assembly and the composition: Process's Final shot section, as it is
  const finalTab = staged ? [{ id: 'final' as const, body: <Suspense fallback={null}><FinalSection /></Suspense> }] : []
  useEffect(() => setActiveGraph(useDraft), [])                                  // K4b: the commands act on Draft's graph here
  return <>
    <section className="w-left" data-testid="clay-shot"><ShotBenchHeader />
      <div className="w-panel">{gid ? <DraftStack /> : <StarterTiles testId="draft-none" />}</div>
      {gid && <DraftFoot />}</section>
    <section className="w-centre">{gid ? <DraftCentre /> : <div className="w-empty">No draft yet — start it from a tile on the left</div>}</section>
    {gid ? <DraftProperties place="clay.draft" tabs={[{ id: 'shot', body: <ShotProps /> }, ...finalTab]} /> : <Properties place="clay.draft" tabs={[{ id: 'node', body: <Pane testId="draft-inspector" /> }, { id: 'shot', body: <ShotProps /> }, ...finalTab]} />}{/* K3c: the picked node's settings, from their declarations; K9a: Properties */}
  </>
}

export function ClayLayer() {
  const rail = useClay((s) => s.rail)
  const mode = useClay((s) => s.mode)
  const staged = useStory((st) => !!st.shotVersion()?.stage_id)
  const project = useSession((s) => s.project)
  useEffect(() => startClay(), [])
  if (!project?.open) return <div className="w-layer"><Rail /><section className="w-centre wide"><NoProject /></section></div>
  const wide = rail === 'shot' && mode !== 'draft' && !staged                     // a shot with no scene has no Properties; K3c: Draft has; K9b: Process has
  return (
    <div className="s-layer c-bench" data-testid="clay-layer" data-rail={rail} data-mode={rail === 'shot' ? (staged || mode === 'draft' ? mode : 'scene') : undefined}>
      <ShotRail />
      <div className={`w-layer c-layer s-body${wide ? ' no-insp' : ''}`}>
        <Rail />
        {rail === 'library' ? <Library /> : <ShotBench />}
      </div>
    </div>
  )
}
