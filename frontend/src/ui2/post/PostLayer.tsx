// PO0 (D204, proto02 08 §3): Post — the shot's post-processing, a suite of its own on the top rail (World · Clay · Post · Shots · Episode ·
// Bin). Laid out as a compositor: the shot rail on top (the same as Clay's), the column on the left (the shot, its draft — the finals —,
// its voice, its output; the foot renders), the viewer in the centre with the composition's verbs over it and the timeline under it — whose
// lanes are the layer stack, each with its switches — and the Inspector of the picked layer on the right (blend, matte, parent, then
// Properties · Masks · Effects · Passes). Once Clay's third mode, Final (RS4); Clay keeps Scene · Process. One-way (D204): Post reads the
// Clay draft and never writes the scene.
import { lazy, Suspense, useEffect } from 'react'
import { CommandButton, MenuButton } from '../../frame/CommandButton'
import { runCommand, type MenuItem } from '../../frame/commands'
import { useRailState } from '../../frame/router'
import { useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'
import { NoProject } from '../NoProject'
import { Part } from '../Part'
import { ShotRail } from '../clay/ShotRail'
import { useRouteRows } from '../shots/scene'
import { openPost, startPost, usePostView } from './postStore'
import { DraftCentre, DraftFoot, DraftProperties, DraftStack } from '../clay/DraftView'
import { Pane, Properties } from '../../frame/Properties'
import { GraphStoreCtx, setActiveGraph, useDraft, usePost, usePostOfShot } from '../clay/draftStore'
import './postCommands'
import '../shots/shots.css'
import '../world/world.css'
import '../clay/clay.css'
import './post.css'
import { ShotRooms } from '../clay/ShotRooms'

// the compositor's parts load with the layer (FinalSuite registers Final's keys when it loads)
const PostColumn = lazy(() => import('../../suites/animate/FinalSuite').then((m) => ({ default: ({ tab }: { tab: string }) => <m.PostColumn tab={tab} /> })))
const PostStrip = lazy(() => import('../../suites/animate/FinalSuite').then((m) => ({ default: m.PostStrip })))
const PostViewer = lazy(() => import('../../suites/animate/FinalSuite').then((m) => ({ default: m.FinalViewer })))
const PostFoot = lazy(() => import('../../suites/animate/FinalSuite').then((m) => ({ default: m.FinalFoot })))
const PostProperties = lazy(() => import('../../suites/animate/FinalSuite').then((m) => ({ default: m.PostLayerProperties })))   // K9a: the picked layer in Properties; K9d: its Output

/** The shot in Post: its name (▾ the route's shots, opened here), the recipe graph's toggle, and the way back to Clay. */
function PostHeader() {
  const s = useStory((st) => st.shot())
  const node = useStory((st) => { const sh = st.shot(); return sh?.owner_node ? st.flowNodes[sh.owner_node] : undefined })
  const route = useRouteRows()
  if (!s) return <div className="w-head" data-testid="post-header"><span className="w-empty">Pick a shot on the rail</span></div>
  const r = route.find((x) => x.shot.id === s.id)
  const shots = (): MenuItem[] => route.map((x) => ({ label: `${x.n} · ${x.label}`, checked: x.shot.id === s.id, run: () => void openPost(x.shot.id) }))
  return (
    <div className="w-head" data-testid="post-header">
      <div className="w-head-row">
        <MenuButton label={r ? `${r.n} · ${r.label}` : node?.title || s.name} items={shots} text />
        <span className="spacer" />
        <CommandButton id="shots.graph" />
      </div>
      <div className="w-head-row c-shot-modes-row"><ShotRooms here="post" /></div>{/* WF8 (WD1): the shot's rooms, as in Clay's header */}
      <div className="w-head-row"><PostViews /></div>
    </div>
  )
}

/** K4b: Composition | Graph — the compositor, or the shot's Post graph. */
function PostViews() {
  const view = usePostView((x) => x.view)
  return (
    <div className="segmented" role="group" aria-label="Post's view" data-testid="post-views">
      {(['composition', 'graph'] as const).map((v) => <button key={v} type="button" data-view={v} className={view === v ? 'active' : ''} aria-pressed={view === v}
        onClick={() => runCommand(`post.view.${v}`)}>{v === 'composition' ? 'Composition' : 'Graph'}</button>)}
    </div>
  )
}

/** K4b (proto03 14): the shot's Post graph — Draft's stack, viewer, node editor and Inspector on Post's store; its bottom reads the draft. */
function PostGraphBench() {
  const gid = usePostOfShot()
  useEffect(() => { setActiveGraph(usePost); return () => setActiveGraph(useDraft) }, [])
  return (
    <GraphStoreCtx.Provider value={usePost}>
      <section className="w-left p-left" data-testid="post-shot">
        <PostHeader />
        <div className="w-panel">{gid ? <DraftStack /> : <div className="w-empty" data-testid="post-graph-none">No Post graph yet <CommandButton id="post.graph.new" text /></div>}</div>
        {gid && <div className="p-compose"><CommandButton id="post.graph.compose" text label="Write the composition ▶" /></div>}
        {gid && <DraftFoot />}
      </section>
      <section className="w-centre p-centre" data-testid="post-graph">{gid ? <DraftCentre /> : <div className="w-empty">No Post graph yet</div>}</section>
      {gid ? <DraftProperties place="post.graph" /> : <Properties place="post.graph" tabs={[]} />}
    </GraphStoreCtx.Provider>
  )
}

export function PostLayer() {
  const project = useSession((s) => s.project)
  const shot = useStory((s) => s.shotId)
  const tab = useRailState((r) => r.active.final) ?? 'shot'
  const view = usePostView((x) => x.view)
  useEffect(() => startPost(), [])
  useEffect(() => { if (project?.open) { void useStory.getState().loadShots(); void useStory.getState().loadFlow() } }, [project?.open, project?.path])   // the rail's shots and their nodes, once the project (and the API's address) is there
  if (!project?.open) return <div className="w-layer"><section className="w-centre wide"><NoProject /></section></div>
  return (
    <div className="s-layer p-layer" data-testid="post-layer">
      <ShotRail open={shot} onPick={(id) => void openPost(id)} testId="post-shot-rail" />
      <div className="p-body" data-view={view}>
        {view === 'graph' && shot ? <PostGraphBench /> : <>
        <section className="w-left p-left" data-testid="post-shot">
          <PostHeader />
          <div className="w-panel">{shot ? <Suspense fallback={null}><PostColumn tab={tab} /></Suspense> : null}</div>
          {shot && <div className="s-foot"><Suspense fallback={null}><PostFoot /></Suspense><CommandButton id="story.shot.finalize" text label="Mark the shot final ✓" /></div>}
        </section>
        <section className="w-centre p-centre">
          {shot ? <Suspense fallback={<div className="w-empty">Loading Post…</div>}>
            <div className="strip p-strip" data-testid="post-strip"><PostStrip /></div>
            <div className="p-viewer" data-testid="post-viewer"><PostViewer /></div>
          </Suspense> : <div className="w-empty">No shot open</div>}
        </section>
        <Part label="The layer" quiet="hide" fallback={<aside className="w-insp p-insp" />}>
          {shot ? <Suspense fallback={<aside className="w-insp p-insp" />}><PostProperties place="post.layers" /></Suspense>
            : <Properties place="post.layers" tabs={[{ id: 'layer', body: <Pane className="p-insp" testId="post-inspector" /> }]} />}
        </Part>
        </>}
      </div>
    </div>
  )
}
