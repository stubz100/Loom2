// U7a (D157, proto01_UI2 05 §1): Episode — how the shots play together and what leaves loom2. Today's FilmCraft cut editor (D126, CE1–CE5)
// mounted as it is (Story's Episode tab: the cuts and the bins, the tracks, the Inspector, the foot), with the route's Finals listed in
// order beside it: each shot's final (✓ rendered, ○ not yet, ! stale since), and whether the shot is marked final; a click opens it in Shots.
import { lazy, Suspense, useEffect } from 'react'
import { MARKS } from '../../frame/marks'
import { CommandButton } from '../../frame/CommandButton'
import { showMenu } from '../../frame/ContextMenu'
import { navigate } from '../../frame/router'
import { useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'
import { useRouteRows } from '../shots/scene'
import '../world/world.css'
import './episode.css'
import { NoProject } from '../NoProject'
import { useMultishot } from './multishot'

const Panel = lazy(() => import('../../suites/story/StoryParts').then((m) => ({ default: () => <m.Panel tab="episode" /> })))
const Stage = lazy(() => import('../../suites/story/StoryParts').then((m) => ({ default: m.Stage })))
const Foot = lazy(() => import('../../suites/story/StoryParts').then((m) => ({ default: m.PrimaryAction })))
const EpisodeProperties = lazy(() => import('../../suites/story/StoryParts').then((m) => ({ default: m.EpisodeProperties })))   // K9a: the picked strip in Properties

const MARK: Record<string, [string, string]> = { done: [MARKS.done.mark, 'rendered'], stale: [MARKS.stale.mark, 'changed since its render'], owed: [MARKS.owed.mark, 'not rendered yet'], running: [MARKS.running.mark, 'rendering'] }   // WF18: the marks of frame/marks.ts

/** The route's shots in order with their finals (05 §1: the one thing a cut's V1 takes). */
function Finals() {
  const rows = useRouteRows()
  const ticked = useMultishot((s) => s.ticked)
  const order = rows.map((r) => r.shot.id)
  return (
    <div className="e-finals" data-testid="episode-finals">
      <div className="e-finals-head"><h4>The shots' outputs</h4>{/* WF9: the word sheet — what Episode takes of a shot is its output */}
        {ticked.length > 0 && <span className="w-val">{ticked.length} ticked</span>}
        <CommandButton id="episode.multishot" text label="Make in one pass…" /></div>
      {rows.length ? <ol>{rows.map((r) => {
        const state = r.dots.final === 'na' ? 'owed' : r.dots.final                     // D157: every shot owes a final (the old routes owed none)
        const [mark, why] = MARK[state] ?? MARK.owed
        const marked = r.v.state === 'final'
        const menu = (e: React.MouseEvent) => showMenu(e, [
          { label: ticked.includes(r.shot.id) ? 'Untick this shot' : 'Tick this shot', run: () => useMultishot.getState().tick(r.shot.id, order) },
          { label: 'Tick from here (one pass)', run: () => useMultishot.getState().tickRange(r.shot.id, order) },
          { label: 'Untick all', run: () => useMultishot.getState().clear(), disabled: !ticked.length },
          { sep: true }, { cmd: 'episode.multishot' }])
        return <li key={r.shot.id} data-id={r.shot.id} data-final={state} onContextMenu={menu}>
          <input type="checkbox" className="e-tick" checked={ticked.includes(r.shot.id)} aria-label={`tick ${r.label} for a pass in one go`}
            title="Tick shots to make them in one pass (Make in one pass…)" onChange={() => useMultishot.getState().tick(r.shot.id, order)} />
          <button className="link" title={`${r.label}: its final ${why}${marked ? ' · the shot is marked final' : ''} — open it in Story`}
            onClick={() => { navigate({ suite: 'final' }); void import('../shots/shotsStore').then((m) => m.useShots.getState().open(r.shot.id, 'final')) }}>
            <span className={`e-mark m-${state}`}>{mark}</span> {r.n} · {r.label}</button>
          {marked && <span className="e-lock" title="marked final">final</span>}
        </li>
      })}</ol> : <span className="w-val">No shot on the route yet</span>}
    </div>
  )
}

export function EpisodeLayer() {
  const project = useSession((s) => s.project)
  useEffect(() => { navigate({ suite: 'story', tab: 'episode' }) }, [])                  // the cut editor's keys and reads come alive with its tab
  useEffect(() => { if (project?.open) { const st = useStory.getState(); void Promise.all([st.loadFlow(), st.loadShots()]).then(() => void useStory.getState().loadBoard()) } }, [project?.path])   // eslint-disable-line react-hooks/exhaustive-deps
  if (!project?.open) return <div className="e-layer"><section className="w-centre wide"><NoProject /></section></div>
  return (
    <div className="e-layer" data-testid="episode-layer">
      <section className="w-left"><div className="w-panel"><Finals /><Suspense fallback={null}><Panel /></Suspense></div>
        <div className="s-foot"><Suspense fallback={null}><Foot /></Suspense></div></section>
      <section className="w-centre"><Suspense fallback={<div className="w-empty">Loading the cut…</div>}><div className="e-stage"><Stage /></div></Suspense></section>
      <Suspense fallback={<aside className="w-insp" />}><EpisodeProperties /></Suspense>
    </div>
  )
}
