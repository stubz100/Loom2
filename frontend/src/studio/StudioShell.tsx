// proto05 (D288–D292): the new version's window — a menu bar, the rooms with the Bin beside them, one thing in the middle, the making bar at
// the foot. The Storyboard and the Shot are here; the Episode says what will be there and leads to where the work is done today.
import { lazy, Suspense, useEffect } from 'react'
import { HardDriveDownload } from 'lucide-react'
import { AngleSheet } from '../suites/generate/AngleTab'
import { AskDialog } from '../frame/AskDialog'
import { Banner } from '../frame/Banner'
import { CommandSearch } from '../frame/CommandSearch'
import { answersTo, handleKeyFor, markUsed, runCommand } from '../frame/commands'
import { inField } from '../frame/fieldKeys'
import { CommandButton } from '../frame/CommandButton'
import { ContextMenuHost } from '../frame/ContextMenu'
import { Dock } from '../frame/Dock'
import { ErrorBoundary } from '../frame/ErrorBoundary'
import { HelpOverlay } from '../frame/HelpOverlay'
import { KeyHosts } from '../frame/keyHosts'
import { LicencePrompt } from '../frame/LicencePrompt'
import { ModelsSheet } from '../frame/ModelsSheet'
import { PictureViewer } from '../frame/PictureViewer'
import { ProjectDialog } from '../frame/ProjectDialog'
import { onNavigate, settleSuite, type Place } from '../frame/router'
import { SettingsModal } from '../frame/SettingsModal'
import { applyTheme } from '../frame/theme'
import { Toasts } from '../frame/Toasts'
import { useKeyboardMap } from '../frame/useKeyboardMap'
import { useViewer } from '../frame/viewer'
import { messages, selectMissingWeights, selectRunningJob, useSession } from '../store/session'
import { BinLayer } from '../ui2/bin/BinLayer'
import { FilmClipSheet } from '../ui2/bin/FilmClipSheet'
import { MeshSheet } from '../ui2/bin/MeshSheet'
import { CopyShotsSheet } from '../ui2/shots/CopyShotsSheet'
import { useLayer } from '../ui2/layers'
import { editLooked, moreLikeThis, quiet } from './actions'
import { Board } from './Board'
import { followBoard, useBoard } from './boardStore'
import { Cast, CastHead } from './Cast'
import { PARTS, useMemberClay } from './memberClay'
import { followCast, useCast } from './castStore'
import { followRedo, useRedo } from './redo'
import { followCounts, loadCounts, useCounts } from './counts'
import { Beside } from './Beside'
import { Side } from './KeyframePanel'
import { MakeBar } from './MakeBar'
import { MenuBar } from './MenuBar'
import { followLooks, someGrade, useLooks } from './looks'
import { useLookRedo } from './lookRedo'
import { PrintSheet } from './PrintSheet'
import { enter, homeNow, sideNow, useStudio, type Room } from './studioStore'
import { Wall } from './Wall'
import { followWall, useWall } from './wallStore'
import { followRuns } from './runs'
import { inView } from './ownClay'
import { clayOpen, followShots, forgetShots, shotOf, useShots } from './shotStore'
import './studioCommands'
import './castCommands'
import './clayCommands'
import './ownClayCommands'
import './memberClayCommands'
import './skeletonCommands'
import './lookCommands'
import './shotCommands'
import './shotClayCommands'
import { followClips, forgetClips } from './clipStore'
import '../frame/frame.css'
import '../ui2/shell.css'
import '../ui2/world/world.css'
import './studio.css'

const PictureView = lazy(() => import('./PictureView')), Shot = lazy(() => import('./Shot'))
const ROOMS: [Room, string][] = [['storyboard', 'Storyboard'], ['shot', 'Shot'], ['episode', 'Episode'], ['bin', 'Bin']]
const today = (layer: 'episode') => { useStudio.setState({ on: false }); useLayer.getState().setLayer(layer) }

function Storyboard() {
  const view = useStudio((s) => s.view), form = useRedo((s) => s.form), onLook = useCast((s) => s.onLook), grade = useStudio((s) => s.grade), graded = useLooks((s) => someGrade(s.view)), beside = useStudio((s) => s.beside)
  const clay = useMemberClay((s) => s.on), kind = useCast((s) => s.view?.members.find((m) => m.id === s.member)?.cls), parts = clay && !!kind && PARTS[kind].length > 0
  return (
    <div className="st-room">
      {view === 'picture' ? <Suspense fallback={<div className="st-empty">Opening…</div>}><PictureView /></Suspense> : <div className="st-two">
        <section className="st-middle">
          <div className="st-over"><div className="segmented"><button className={view === 'sketches' ? 'active' : ''} onClick={() => runCommand('studio.sketches')}>Sketches</button><button className={view === 'board' ? 'active' : ''} onClick={() => runCommand('studio.board')}>Board</button><button className={view === 'cast' ? 'active' : ''} onClick={() => runCommand('studio.cast')}>Cast</button></div>
            {view === 'cast' ? <CastHead /> : <><span className="spacer" />{view === 'board' && graded && <CommandButton id="studio.grade" active={grade} />}<CommandButton id="studio.bringIn" /><CommandButton id="studio.blank" /><CommandButton id="studio.print" /></>}<CommandButton id="studio.smaller" /><CommandButton id="studio.larger" /></div>
          {view === 'sketches' ? <Wall /> : view === 'board' ? <Board /> : <Cast />}
        </section>
        <aside className={`st-side${beside || (view === 'cast' && (form || onLook || parts)) ? ' wide' : ''}`}>{beside ? <Beside /> : <Side />}</aside>
      </div>}
      <MakeBar />
    </div>
  )
}

function Later() {
  return <div className="st-later"><h2>Episode</h2>
    <p>Here the shots will be cut into the film, along the board. It is not built yet.</p>
    <button onClick={() => today('episode')}>Go on in today’s loom2</button></div>
}

/** Opening a project sends today's loom2 to a place of its own (session.ts); the new version opens on the Sketches instead. */
let landing = 0
/** The project the rooms show: another one starts at its Sketches, the same one stays where it was (also when the Bin's *used by* leads here). */
let shown: string | null = null

/** Older commands name places of today's loom2: a picture opens here, the Bin and the Sketches too; anything else is offered there. */
function follow(p: Place): void {
  const s = useStudio.getState()
  if (!useSession.getState().project?.open || performance.now() < landing) return
  if (p.suite === 'edit') { if (s.view !== 'picture' || s.room !== 'storyboard') s.set({ room: 'storyboard', view: 'picture', from: homeNow(), opened: null, drawer: false }) }
  else if (p.suite === 'catalogue') enter('bin')
  else if (p.suite === 'generate') s.set({ room: 'storyboard', view: s.view !== 'picture' ? s.view : s.from === 'shot' ? 'sketches' : s.from })
  else if (p.suite !== 'models') useSession.getState().toast('That is in today’s loom2', 'info', { label: 'Go there', run: () => { s.set({ on: false }); requestAnimationFrame(() => void import('../frame/router').then((m) => m.navigate(p))) } })
}

/** D312: the weights that are not on the disk, as an icon with their number at the right end of the top line; a click shows them. */
function MissingWeights() {
  const n = useSession((s) => selectMissingWeights(s).length)
  if (!n) return null
  markUsed('global.models.missing')
  const say = `${n === 1 ? '1 weight is' : `${n} weights are`} missing on the disk. Show ${n === 1 ? 'it' : 'them'}`
  return <button type="button" className="cmd-btn st-missing" title={say} aria-label={say} onClick={() => runCommand('global.models.missing')}><HardDriveDownload size={16} /> {n}</button>
}

export function StudioShell() {
  const ui = useSession((s) => s.ui), project = useSession((s) => s.project), init = useSession((s) => s.init)
  const settingsOpen = useSession((s) => s.settingsOpen), projectDialog = useSession((s) => s.projectDialog), helpOpen = useSession((s) => s.helpOpen)
  const running = useSession(selectRunningJob), counts = useSession((s) => s.queue?.counts)
  const room = useStudio((s) => s.room), view = useStudio((s) => s.view), drawer = useStudio((s) => s.drawer), side = useStudio(sideNow), inClay = useShots((s) => clayOpen(shotOf(s.id, s.view), s)) && room === 'shot'
  useKeyboardMap()
  useEffect(() => { void init() }, [init])
  useEffect(() => onNavigate(follow), [])
  useEffect(() => { messages.plain = true; useViewer.setState({ editor: editLooked, more: (id) => void moreLikeThis(id) }); return () => { messages.plain = false; useViewer.setState({ editor: null, more: null }) } }, [])
  useEffect(() => { document.body.classList.toggle('density-compact', ui.density === 'compact') }, [ui.density])
  useEffect(() => { applyTheme(ui.theme) }, [ui.theme])
  const path = (project?.open && project.path) || null
  useEffect(() => {                                                       // a project opens on its Sketches
    if (shown !== path) {
      if (shown) useStudio.setState({ room: 'storyboard', view: 'sketches', from: 'sketches', opened: null, side: 'picture', beginning: false })
      shown = path; forgetShots(); forgetClips()
      useBoard.setState({ view: null, off: [], error: null }); useCast.setState({ view: null, error: null, member: null, version: null, tiles: [], pick: null, offer: null, onLook: null }); useMemberClay.setState({ on: false, part: {}, asking: null }); useLooks.setState({ view: null, error: null }); useLookRedo.setState({ look: null, plan: null, error: null }); useCounts.setState({ counts: {} }); useWall.setState({ items: [], cursor: null, total: null, read: false, pile: null, piles: [], home: null, search: '', picked: [] })
    }
    if (!path) return
    landing = performance.now() + 1500
    void useBoard.getState().load(); void useBoard.getState().loadOff(); void useCast.getState().load(); void useLooks.getState().load(); void loadCounts(); void useWall.getState().reload(); void useWall.getState().loadPiles(); void useShots.getState().load()
    const a = followBoard(), b = followWall(), c = followCast(), d = followRedo(), e = followCounts(), f = followLooks(), g = followRuns(), h = followShots(), i = followClips()
    return () => { a(); b(); c(); d(); e(); f(); g(); h(); i() }
  }, [path])
  // whose keys are live: the Bin's while it shows, the picture's tools while one is open, those of a clay while it shows, else only the new version's own
  useEffect(() => {
    if (room === 'bin' || drawer) useLayer.getState().setLayer('bin')
    else { useLayer.setState({ layer: 'edit' }); if (inClay) settleSuite({ suite: 'stage' }); else if (room !== 'storyboard' || view !== 'picture') quiet(); else settleSuite({ suite: side === 'picture' ? 'edit' : 'stage' }) }
  }, [room, view, drawer, side, inClay])
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const s = useStudio.getState()
      if (e.defaultPrevented || (s.room !== 'storyboard' && s.room !== 'shot') || s.drawer || inField(e) || (e.target as HTMLElement | null)?.closest?.('.ctx-menu')) return
      if (e.key === 'Enter' && (e.target as HTMLElement | null)?.closest?.('button, summary')) return
      if (clayOpen() && (e.key === 'Delete' || e.key === 'Enter')) return                                          // in the clay of a shot these would take a keyframe out, or make a clip, unseen
      if (inView() && answersTo('stage', e)) return                                                                // the clay's own keys answer it: once, not twice
      if (handleKeyFor('studio', e)) { e.preventDefault(); e.stopPropagation() }
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [])
  return (
    <div className="frame st" data-room={room}>
      <header className="st-top">
        <MenuBar />
        <nav className="st-rooms" aria-label="rooms">{ROOMS.map(([id, label]) => <button key={id} data-room={id} className={`${room === id ? 'active' : ''}${id === 'bin' ? ' beside' : ''}`} onClick={() => enter(id)}>{label}</button>)}</nav>
        <span className="st-project" title={path ?? undefined}>{project?.open ? project.name : ''}</span>
        <CommandSearch />
        <span className="spacer" />
        <button className="chip" title="What is being made and what waits" onClick={() => useSession.getState().setUi({ dockOpen: !ui.dockOpen })}><i className={`dot ${running ? 'busy' : ''}`} /> {running ? `${Math.round((running.progress ?? 0) * 100)} %` : 'nothing running'}{counts?.queued ? ` · ${counts.queued} waiting` : ''}</button>
        {running && <button className="quiet" title="Stop what is being made now; what waits goes on" onClick={() => void useSession.getState().cancelJob(running.id)}>Stop</button>}
        <MissingWeights />
      </header>
      <Banner />
      <main className="st-main" aria-label={ROOMS.find(([r]) => r === room)![1]}>
        {!project?.open ? <div className="st-later"><h2>No project is open</h2><p><button onClick={() => runCommand('global.project.new')}>New project…</button> <button onClick={() => runCommand('global.project.open')}>Open a project…</button></p></div>
          : <ErrorBoundary key={room} label={room}>{room === 'storyboard' ? <Storyboard /> : room === 'bin' ? <BinLayer /> : room === 'shot' ? <Suspense fallback={<div className="st-empty">Opening…</div>}><Shot /></Suspense> : <Later />}
            {drawer && room !== 'bin' && <aside className="st-drawer" aria-label="the Bin"><button className="quiet st-drawer-shut" onClick={() => runCommand('studio.drawer')} aria-label="close the Bin">✕</button><BinLayer /></aside>}</ErrorBoundary>}
      </main>
      <Dock /><Toasts /><ContextMenuHost />
      {settingsOpen && <SettingsModal />}
      {projectDialog && <ProjectDialog mode={projectDialog} />}
      {helpOpen && <HelpOverlay />}
      <ModelsSheet /><AngleSheet /><FilmClipSheet /><MeshSheet /><CopyShotsSheet /><PrintSheet /><PictureViewer /><AskDialog /><LicencePrompt /><KeyHosts />
    </div>
  )
}
