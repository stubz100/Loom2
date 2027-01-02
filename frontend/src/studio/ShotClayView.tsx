// proto05 wave 4d (D304): the clay of a shot in the middle of the Shot room — today's 3D view with its tools at the left, its camera in the row
// above, its lanes on the shot's timeline, and at the right the shot, what is picked, everything in it, what can be added, and the motions.
// Loaded with the first one that is shown; the light part is ClayOfShot.tsx.
import { Rows3 } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import type { Clip } from '../api/types'
import { CommandButton, MenuButton } from '../frame/CommandButton'
import { MotionLibrary } from '../suites/stage/motion/MotionLibrary'
import { CurvesView, KeyWays, useSceneTimeline, useStageLoad, Viewport, type ViewOwn } from '../suites/stage/StageParts'
import { KEY_WAYS } from '../suites/stage/partKeys'
import { barLabel, endOf, isOwn } from '../suites/stage/motionBars'
import { pickedBar, useStage } from '../suites/stage/stageStore'
import { profilesForMentions } from '../suites/story/storyStore'
import { Add, CameraPart, InIt, Picked, PictureThere, PosesPart, Tools } from './BesideClay'
import { Framed } from './Board'
import { numberOf, type BoardView } from './boardStore'
import { clayNow, look as drawAgain } from './clay'
import { HowTaken } from './ClayOfShot'
import { Way } from './ClayWays'
import { clayCameraMenu, clayFloorMenu, clayThingMenu, keyHoldItems } from './menus'
import { drawnHere, posesNow, useOwnClay } from './ownClay'
import { beginShotClay, openItsClay, withOwn } from './shotScene'
import { keyframeIn, keyframeNow, useShots, type BoardShot } from './shotStore'
import { ClipView } from './ShotClip'
import { ShotTimeline, spanOf, Transport } from './ShotTimeline'
import { useStudio, type ClayTab } from './studioStore'

const TABS: [ClayTab, string][] = [['about', 'shot'], ['picked', 'picked'], ['in', 'in it'], ['add', 'add'], ['motions', 'motions']]

/** S2c (D315): what a key of somebody gets when a joint is turned or *Key* is pressed. */
function KeyHolds() {
  const way = useStage((s) => s.keyHolds)
  const into = useStage((s) => { const b = pickedBar(s); return b && isOwn(b) && s.frame >= b.start && s.frame <= endOf(b) ? barLabel(b) : null })          // S4: the picked motion takes them
  return <MenuButton label={`A key holds ${KEY_WAYS.find((x) => x.way === way)!.holds}${into ? ` · in ${into}` : ''}`} text items={keyHoldItems} />
}
/** What plays it, the keys, and its lanes under the keyframes. */
function Times({ b, view, clip }: { b: BoardShot; view: BoardView; clip: Clip | null }) {
  const t = useSceneTimeline(true), keyed = t.keyed.includes(t.frame), curves = t.timelineView === 'curves'
  return <>
    <Transport b={b}><i className="st-bar" />
      <CommandButton id="stage.anim.keyCamera" text label="Key the camera" /><CommandButton id="stage.anim.keyObject" text label="Key what is picked" /><KeyHolds /><CommandButton id="stage.anim.removeKey" label="Take the keys at this frame out" active={keyed} /><CommandButton id="studio.shot.clay.keyOut" /><KeyWays />
      <i className="st-bar" /><MenuButton label={t.hiddenIds.length ? `Lanes · ${t.hiddenIds.length} hidden` : 'Lanes'} icon={Rows3} text items={t.lanesMenu} /><CommandButton id="stage.timeline.curves" text active={curves} /></Transport>
    <ShotTimeline b={b} view={view} clip={clip} lanes={{ rows: curves ? [] : t.rows, span: t.span, onKeyDrag: t.onKeyDrag, onKeyMenu: t.onKeyMenu, onBarDrag: t.onBarDrag, onBarRow: t.onBarRow, acceptDrop: t.acceptDrop, onDrop: t.onDrop }} />
    {curves && <div className="st-curves"><CurvesView doc={t.current} span={spanOf(b, t.span[1])} frame={t.frame} focus={t.selected} gutter={120} right={8} /></div>}
  </>
}

/** `head`: the row over the middle; `about`: what the shot's own tab holds. */
export function ShotClay({ b, view, clip, head, about }: { b: BoardShot; view: BoardView; clip: Clip | null; head: ReactNode; about: ReactNode }) {
  const tab = useStudio((s) => s.clayTab), steer = useOwnClay((s) => s.steer), ready = useStage((s) => s.current?.id === b.scene), picked = useStage((s) => s.selected ?? s.selectedCamera), rev = useStage((s) => s.current?.revision), drawn = useStage(() => drawnHere()), poses = useOwnClay(posesNow), onPicture = useOwnClay((s) => s.poses && s.posesHow === 'picture'), onClip = useOwnClay((s) => s.poses && s.posesHow === 'clip')
  const k = useShots(() => keyframeNow(b))
  const bar = useStage((s) => s.selectedBar)
  useStageLoad()
  useEffect(() => { profilesForMentions() }, [])
  useEffect(() => { if (picked && useStudio.getState().clayTab === 'about') useStudio.setState({ clayTab: 'picked' }) }, [picked])                       // something picked: what it is, beside it
  useEffect(() => { if (bar) useStudio.setState({ clayTab: 'motions' }) }, [bar])                                                                        // S4: a motion picked on the timeline: its settings
  useEffect(() => { if (ready && clayNow()?.taken?.stage_id === b.scene) { const h = setTimeout(() => void drawAgain(), 400); return () => clearTimeout(h) } }, [rev, ready, b.scene])   // it stands behind the next picture: drawn as it is now
  const own: ViewOwn = { over: onClip && clip ? <div className="st-laid" data-testid="clip-under-poses"><ClipView b={b} c={clip} /></div> : k && onPicture ? <PictureThere k={k} view={view} /> : undefined, poses, steer, menu: (on) => (on === 'thing' ? clayThingMenu() : on === 'camera' ? clayCameraMenu() : clayFloorMenu()) }
  return <div className="st-two">
    <aside className="st-tools" aria-label="tools">{ready && <Tools history={false} way />}</aside>
    <section className="st-middle">
      {head}
      <div className="st-options st-clay-row">{ready && <><CameraPart /><PosesPart clip={!!clip} /><span className="spacer" />{drawn && <CommandButton id="studio.ownClay.lines" />}<CommandButton id="studio.ownClay.draw" text label="A picture from here…" /><CommandButton id="studio.shot.clay.record" /><CommandButton id="studio.shot.clay.begin" /><CommandButton id="studio.shot.clay.away" /></>}</div>
      <div className="st-stage st-clay" data-testid="shot-clay-view">{ready ? <Viewport own={own} /> : <div className="st-empty">Opening the clay …</div>}</div>
      {ready ? <Times b={b} view={view} clip={clip} /> : <><Transport b={b} /><ShotTimeline b={b} view={view} clip={clip} /></>}
    </section>
    <aside className={`st-side${tab !== 'about' ? ' wide' : ''}`}>
      <div className="tabs2">{TABS.map(([t, l]) => <button key={t} className={tab === t ? 'active' : ''} disabled={t !== 'about' && !ready} onClick={() => useStudio.setState({ clayTab: t })}>{l}</button>)}</div>
      {tab === 'about' || !ready ? about : tab === 'picked' ? <Picked /> : tab === 'in' ? <InIt /> : tab === 'add' ? <Add /> : <div className="st-clay-props"><MotionLibrary /></div>}</aside>
  </div>
}

/** The ways to begin the clay of a shot, in the middle. */
export function BeginShotClay({ b, view }: { b: BoardShot; view: BoardView }) {
  const [not, setNot] = useState<string[]>([]), own = withOwn(b), used = own.filter((k) => !not.includes(k))
  return (
    <div className="st-begin" data-testid="shot-clay-ways">
      <div className="st-row"><h2>{b.scene ? 'Another clay for this shot' : 'This shot has no clay yet'}</h2>{b.scene && <button type="button" onClick={() => useShots.setState({ beginning: false })}>Keep the one there is</button>}</div>
      <div className="st-begin-all">
        <Way id="keyframes" title="Out of its keyframes’ clay" help="Where the camera is, where everybody stands and in what pose: each keyframe’s clay gives that at its moment, and everything goes from one to the next. Somebody who is in several is one figure throughout. The keyframes’ own clay stays as it is." wide={own.length > 0}
          no={own.length ? (used.length ? null : 'pick at least one of them') : 'none of its keyframes has clay yet: open one below'} quiet={false} make={() => void beginShotClay(used)}>
          <div className="st-begin-tiles">{b.time.moments.map((m) => { const k = keyframeIn(m.keyframe), n = numberOf(m.keyframe), has = own.includes(m.keyframe), on = used.includes(m.keyframe)
            return k && <div key={k.id} className="st-begin-of"><button type="button" className={`st-tile${on ? ' picked' : ''}`} style={{ aspectRatio: String(view.aspect) }} disabled={!has} aria-pressed={on} aria-label={`keyframe ${n}`} title={has ? (on ? 'Its clay is taken; a click leaves it out' : 'It is left out; a click takes it') : undefined}
              onClick={() => setNot((x) => (x.includes(k.id) ? x.filter((y) => y !== k.id) : [...x, k.id]))}><Framed k={k} view={view} size={256} /><i className="st-no">{n || '–'}</i></button>
              {has ? <span className="st-facts">has clay</span> : n > 0 ? <button type="button" onClick={() => void openItsClay(k.id)}>Make its clay…</button> : <span className="st-facts">no clay</span>}</div> })}</div>
          {own.length > 0 && <details className="st-more"><summary>How it is taken in</summary><HowTaken /></details>}
        </Way>
        <Way id="empty" title="Empty" help="A floor and a camera, as long as the shot. Everything else comes from Add, at the right." make={() => void beginShotClay(null)} />
      </div>
    </div>)
}
