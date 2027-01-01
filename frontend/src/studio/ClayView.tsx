// proto05 wave 3 (D300, 03 §2.4): a keyframe's own clay in the middle — today's 3D view with the room's tools at the left, its camera in the
// row above, and at the right the keyframe, what is picked, everything in it, and what can be added. Loaded with the first clay shown.
import { X } from 'lucide-react'
import { useEffect } from 'react'
import { api } from '../api/client'
import { CommandButton } from '../frame/CommandButton'
import { settleSuite } from '../frame/router'
import { useSession } from '../store/session'
import { useStageLoad, Viewport, type ViewOwn } from '../suites/stage/StageParts'
import { useStage } from '../suites/stage/stageStore'
import { profilesForMentions } from '../suites/story/storyStore'
import { Beside } from './Beside'
import { BoardStrip } from './Board'
import { keyframeOf, useBoard, type Keyframe } from './boardStore'
import { clayNow, look as drawAgain } from './clay'
import { Add, CameraPart, InIt, Picked, PictureThere, PosesPart, Tools } from './BesideClay'
import { ClayWays } from './ClayWays'
import { Side } from './KeyframePanel'
import { clayCameraMenu, clayFloorMenu, clayThingMenu } from './menus'
import { drawnHere, framedBox, hold, letGo, posesNow, useOwnClay } from './ownClay'
import { PictureHead } from './PictureHead'
import { boardAspect } from './studioCommands'
import { useStudio, type ClayTab } from './studioStore'

const stage = () => useStage.getState()

/** The keyframe's picture over what the clay's camera sees: the part its framing shows, faded, or up to a line. */
function Laid({ k }: { k: Keyframe }) {
  const both = useStudio((s) => s.both), p = useBoard((s) => s.view?.pictures[k.picture]), aspect = boardAspect()
  if (!p?.w || !p.h) return null
  const b = framedBox(k.framing, p.w, p.h, aspect), pc = (n: number) => `${n}%`
  return <div className="st-laid" data-testid="picture-over-clay" style={{ background: k.framing.bars, ...(both.how === 'fade' ? { opacity: both.at } : { clipPath: `inset(0 ${pc((1 - both.at) * 100)} 0 0)` }) }}>
    <img src={api.thumbUrl(k.picture, 1024)} alt="" draggable={false} style={{ left: pc(b.left), top: pc(b.top), width: pc(b.width), height: pc(b.height) }} /></div>
}

/** The row over the clay: how the picture lies over it, its camera, and what can be made from it. */
function Row({ ready }: { ready: boolean }) {
  const side = useStudio((s) => s.side), both = useStudio((s) => s.both), cameras = useStage((s) => s.current?.cameras.length), drawn = useStage(() => drawnHere())
  if (!ready || !cameras) return <div className="st-options st-clay-row" />
  return (
    <div className="st-options st-clay-row">
      {side === 'both' && <><div className="segmented" role="group" aria-label="how the picture lies over it">{([['fade', 'Faded'], ['split', 'Split']] as const).map(([h, l]) => <button key={h} type="button" className={both.how === h ? 'active' : ''} aria-pressed={both.how === h} onClick={() => useStudio.setState({ both: { ...both, how: h } })}>{l}</button>)}</div>
        <input type="range" min={0} max={1} step={0.01} value={both.at} aria-label={both.how === 'fade' ? 'how much of the picture shows' : 'up to where the picture shows'} onChange={(e) => useStudio.setState({ both: { ...both, at: Number(e.target.value) } })} /></>}
      <CameraPart /><PosesPart />
      <span className="spacer" />
      {drawn && <CommandButton id="studio.ownClay.lines" />}<CommandButton id="studio.ownClay.draw" text /><CommandButton id="studio.ownClay.begin" /><CommandButton id="studio.ownClay.remove" />
    </div>)
}

/** What was guessed or left out when the clay was begun, until it is closed. */
function Note({ k }: { k: Keyframe }) {
  const n = useOwnClay((s) => s.note)
  if (!n || n.keyframe !== k.id) return null
  const of = (why: string) => n.left_out.filter((x) => x.why === why).map((x) => x.name).join(', ')
  const parts = [n.guessed.length && `${n.guessed.join(', ')}: the picture’s edge cuts them off, so how far away they stand is a guess by their width.`, of('outline') && `Not placed, they have no outline yet: ${of('outline')}.`,
    of('model') && `Not placed, there is no 3D model yet: ${of('model')}.`, of('height') && `Not placed, their height is not known yet: ${of('height')}.`].filter(Boolean)
  return <div className="st-clay-note" role="status" data-testid="clay-note"><div>{parts.map((x) => <p key={x as string}>{x}</p>)}</div><button className="quiet" aria-label="close" onClick={() => useOwnClay.setState({ note: null })}><X size={12} /></button></div>
}

const TABS: [ClayTab, string][] = [['about', 'keyframe'], ['picked', 'picked'], ['in', 'in it'], ['add', 'add']]
export default function ClayView() {
  const kid = useStudio((s) => s.opened?.keyframe), side = useStudio((s) => s.side), tab = useStudio((s) => (s.clayTab === 'motions' ? 'about' : s.clayTab)), beside = useStudio((s) => s.beside), beginning = useStudio((s) => s.beginning), steer = useOwnClay((s) => s.steer), suite = useSession((s) => s.ui.suite)
  const board = useBoard((s) => s.view), poses = useOwnClay(posesNow), onPicture = useOwnClay((s) => s.poses && s.posesHow === 'picture')
  const k = keyframeOf(kid), id = k?.arrangement ?? null, current = useStage((s) => s.current), view = useStage((s) => s.view), picked = useStage((s) => s.selected ?? s.selectedCamera), rev = useStage((s) => s.current?.revision)
  const ready = !!id && current?.id === id, ways = !!k && (!id || beginning)
  useStageLoad()
  useEffect(() => { profilesForMentions(); return () => void letGo() }, [])
  useEffect(() => { void hold(id) }, [id])
  useEffect(() => { if (suite === 'edit') settleSuite({ suite: 'stage' }) }, [suite])                                                  // a picture that opens behind it takes the keys: the clay's tools have them
  useEffect(() => { if (ready && side === 'both') { if (stage().view === 'free') stage().setView('camera') } }, [ready, side])
  useEffect(() => { if (ready && view === 'free' && useStudio.getState().side === 'both') useStudio.setState({ side: 'clay' }) }, [view]) // eslint-disable-line react-hooks/exhaustive-deps -- only when the view changes
  useEffect(() => { if (picked && useStudio.getState().clayTab === 'about') useStudio.setState({ clayTab: 'picked' }) }, [picked])                       // something picked: what it is, beside it
  useEffect(() => { if (ready && clayNow()?.taken?.stage_id === id) { const h = setTimeout(() => void drawAgain(), 400); return () => clearTimeout(h) } }, [rev, ready, id])   // it stands behind the next picture: drawn as it is now
  const own: ViewOwn = { over: k && board && onPicture ? <PictureThere k={k} view={board} /> : side === 'both' && k ? <Laid k={k} /> : undefined, poses, steer, menu: (on) => (on === 'thing' ? clayThingMenu() : on === 'camera' ? clayCameraMenu() : clayFloorMenu()) }
  return <>
    <aside className="st-tools" aria-label="tools">{ready && !ways && <Tools />}</aside>
    <section className="st-canvas">
      <PictureHead><span className="spacer" /></PictureHead>
      {!ways && <Row ready={ready} />}
      {k && <Note k={k} />}
      <div className="st-stage st-clay" data-testid="own-clay">{!k ? <div className="st-empty">This picture is not on the board.</div> : ways ? <ClayWays k={k} /> : ready ? <Viewport own={own} /> : <div className="st-empty">Opening the clay …</div>}</div>
      <BoardStrip />
    </section>
    <aside className={`st-side${beside || tab !== 'about' ? ' wide' : ''}`}>{beside ? <Beside /> : <>
      <div className="tabs2">{TABS.map(([t, l]) => <button key={t} className={tab === t ? 'active' : ''} disabled={t !== 'about' && (!ready || ways)} onClick={() => useStudio.setState({ clayTab: t })}>{l}</button>)}</div>
      {tab === 'about' || !ready || ways ? <Side /> : tab === 'picked' ? <Picked /> : tab === 'in' ? <InIt /> : <Add />}</>}</aside>
  </>
}
