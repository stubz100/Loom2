// U4 (D157, proto01_UI2 04 §2): Shots — what happens, shot by shot, refined level by level. The storyboard strip shows the route's shots
// with their level dots; the rail is Flow, then the open shot's Clay (C0, D181: a jump to Clay's layer, the scene through the shot's camera)
// · Performance · Final; the left column is the shot's header (§2.1) and the level's sections; the centre the level's viewer.
import { lazy, Suspense, useEffect, useState } from 'react'
import { api } from '../../api/client'
import { CommandButton, MenuButton } from '../../frame/CommandButton'
import { showMenu } from '../../frame/ContextMenu'
import { command, isEnabled, runCommand, type MenuItem } from '../../frame/commands'
import { useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'
import { boardPlaylist, DOT, type PlayItem } from './route'
import { useRouteRows } from './scene'
import { ShotHeader } from './ShotHeader'
import { forShot } from './copyShots'
import { LEVELS, startShots, useShots } from './shotsStore'
import './shotsCommands'
import '../levels/levelCommands'
import { useLevel } from '../levels/levelStore'
import '../world/world.css'
import './shots.css'
import { NoProject } from '../NoProject'
import { Pane, Properties } from '../../frame/Properties'

// the reused parts load with their level (the Flow's canvas; Clay's three.js)
const ShotsFlow = lazy(() => import('./ShotsFlow').then((m) => ({ default: m.ShotsFlow })))   // B2a: the canvas or its List view, Play, a node's recipe
const BoardPanel = lazy(() => import('../../suites/story/ShotsBoard').then((m) => ({ default: m.BoardPanel })))
const FlowVariables = lazy(() => import('../../suites/story/StoryParts').then((m) => ({ default: m.FlowVariables })))   // W23
const StoryInspector = lazy(() => import('../../suites/story/StoryParts').then((m) => ({ default: m.Inspector })))
const LevelInspector = lazy(() => import('../levels/ShotLevelView').then((m) => ({ default: m.ShotLevelInspector })))   // K6a
const InsideBench = lazy(() => import('../levels/InsideBench'))                                                          // K6b: Draft / Post inside
// C0 (D181): Clay is a layer of its own — the rail's Clay opens the shot's scene there (shotsStore.openInClay). RS4 (D197): Performance and Final
// are Clay's Process and Final (ui2/clay/ClayLayer.tsx) — the rail's two buttons open the shot there.

const NEW_SHOT: MenuItem[] = [{ cmd: 'shots.new.scene' }, { cmd: 'shots.new.same' }, { sep: true }, { cmd: 'shots.openInClay' }, { cmd: 'shots.board.play' }]   // C4: the storyboard's right-click plays it too

/** C4 (04 §4.4, "the storyboard plays"): the cards' current pictures in order over the centre — a video plays for its length, a still
 *  holds for the shot's; the card playing is marked on the strip; ■ or the end stops it. */
function BoardPlayer() {
  const route = useRouteRows()
  const clipsById = useStory((s) => s.clipsById)
  const cards = useStory((s) => s.cards)
  const [i, setI] = useState(0)
  const list = boardPlaylist(route, clipsById, cards)
  const item: PlayItem | undefined = list[i]
  useEffect(() => { if (item && item.kind !== 'final' && item.kind !== 'performance' && item.kind !== 'animatic') { const t = window.setTimeout(() => setI((k) => k + 1), item.seconds * 1000); return () => window.clearTimeout(t) } }, [i, item])
  useEffect(() => { void useStory.getState().loadBoard() }, [])                      // the cards' clips and lengths, fresh for the play
  useEffect(() => { if (!item) useShots.getState().setPlaying(false) }, [item])
  useEffect(() => { useShots.setState({ playingShot: item?.shot ?? null }) }, [item])
  if (!item) return null
  const video = item.kind === 'final' || item.kind === 'performance' || item.kind === 'animatic'
  return (
    <div className="s-player" data-testid="shots-player" data-kind={item.kind} data-n={item.n}>
      {video && item.asset ? <video key={`${item.shot}:${item.asset}`} src={api.assetUrl(item.asset)} autoPlay muted onEnded={() => setI((k) => k + 1)} onError={() => setI((k) => k + 1)} />
        : item.asset ? <img key={item.shot} src={api.thumbUrl(item.asset, 1024)} alt="" /> : <div className="s-player-empty">{item.n} · {item.label} — nothing to show yet</div>}
      <div className="s-player-bar"><span>{item.n} · {item.label} · {item.kind === 'none' ? 'empty' : item.kind}</span><span className="spacer" />
        <button type="button" onClick={() => setI((k) => k + 1)} title="The next card">next ▸</button><CommandButton id="shots.board.stop" text label="■ Stop" /></div>
    </div>
  )
}

function Storyboard() {
  const route = useRouteRows()
  const shotId = useStory((s) => s.shotId)
  const playingShot = useShots((s) => s.playingShot)
  return (
    <div className="s-board" data-testid="shots-storyboard" onContextMenu={(e) => { if (e.target === e.currentTarget) showMenu(e, NEW_SHOT) }}>
      {route.map((r) => (
        <button key={r.shot.id} className={`s-card${shotId === r.shot.id ? ' active' : ''}${playingShot === r.shot.id ? ' playing' : ''}`} data-id={r.shot.id} title={r.group ? `${r.group} · ${r.label}` : r.label}
          onClick={() => useShots.getState().open(r.shot.id)} onContextMenu={(e) => { useShots.getState().open(r.shot.id); showMenu(e, [...NEW_SHOT, { sep: true }, { cmd: 'shots.copy', on: forShot(r.shot.id) }]) }}>
          <span className="s-thumb">{r.thumb ? <img src={api.thumbUrl(r.thumb, 256)} alt="" draggable={false} /> : null}</span>
          <span className="s-name"><b>{r.n}</b> {r.label}</span>
          <span className="s-dots" title="Clay · Performance · Final">{DOT[r.dots.clay]}{DOT[r.dots.performance]}{DOT[r.dots.final]}</span>
        </button>
      ))}
      <div className="s-new"><MenuButton label="＋ New shot" items={() => NEW_SHOT} text /><CommandButton id="shots.board.play" text label="Play" /></div>
    </div>
  )
}

function Rail() {
  const level = useShots((s) => s.level)
  useStory((s) => s.shotId)                                               // the levels of a shot enable with the selection
  return <nav className="w-rail" aria-label="Story">{LEVELS.filter((l) => l.id === 'flow').map((l, i) => {   // RS5: the Flow alone — a shot opens on Clay's bench
    const c = command(`shots.level.${l.id}`)
    if (!c) return null
    const Icon = c.icon!
    return <div key={l.id} style={{ display: 'contents' }}>
      {i === 1 && <div className="w-rail-sep" />}
      <button className={`w-rail-btn${level === l.id ? ' active' : ''}`} title={c.hint ? `${c.label} — ${c.hint}` : c.label} aria-label={c.label} data-level={l.id}
        disabled={!isEnabled(c)} onClick={() => runCommand(c.id)}><Icon size={18} /></button>
    </div>
  })}</nav>
}

function Centre() {
  const playing = useShots((s) => s.playing)
  if (playing) return <div className="s-clay"><BoardPlayer /></div>                     // C4: the storyboard playing takes the centre
  return <Suspense fallback={null}><ShotsFlow paneItems={[...NEW_SHOT, { sep: true }]} /></Suspense>   // RS4 (D197): Shots shows the Flow — a shot's levels and its recipe graph are Clay's bench
}

/** The Flow's column under the header: the List view's filters and order (B2a), the variables (W23). RS4: a shot's levels are Clay's bench. */
function LevelColumn() {
  const list = useShots((s) => s.flowView === 'list')
  return <div className="w-panel">{list && <Suspense fallback={null}><BoardPanel /></Suspense>}<Suspense fallback={null}><FlowVariables /></Suspense></div>
}

export function ShotsLayer() {
  const project = useSession((s) => s.project)
  const level = useShots((s) => s.level)
  const inside = useLevel((s) => s.shotId)
  const part = useLevel((s) => s.part)
  useEffect(() => startShots(), [])
  if (!project?.open) return <div className="w-layer"><nav className="w-rail" /><section className="w-centre wide"><NoProject /></section></div>
  return (
    <div className="s-layer" data-testid="shots-layer" data-level={level}>
      <Storyboard />
      <div className={`w-layer s-body${level === 'flow' ? '' : ' no-insp'}`}>
        <Rail />
        {inside && part && level === 'flow' ? <Suspense fallback={null}><InsideBench part={part} /></Suspense> : <>
          <section className="w-left"><ShotHeader /><LevelColumn /></section>
          <section className="w-centre"><Centre /></section>
          {level === 'flow' && <StoryProperties inside={!!inside} />}
        </>}
      </div>
    </div>
  )
}

/** K9a (proto03 19 §2): Story's Properties — the picked Flow node, or inside a shot its picked level part (D217: a pick shows the tab). */
function StoryProperties({ inside }: { inside: boolean }) {
  const node = useStory((s) => s.nodeId)
  const part = useLevel((s) => s.picked)
  const key = inside ? part : node
  return <Properties place={inside ? 'story.shot' : 'story'} pick={key ? { tab: inside ? 'shot' : 'story', key } : null}
    tabs={[{ id: inside ? 'shot' : 'story', body: <Pane className="s-insp"><Suspense fallback={null}>{inside ? <LevelInspector /> : <StoryInspector />}</Suspense></Pane> }]} />
}
