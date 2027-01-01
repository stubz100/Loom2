// proto05 wave 4 (03 §3, D304): the Shot room — one shot in the middle, its timeline under it, the board at the foot. Its keyframes stand at
// their moments and are played as they are held, and its clip is played over them (4b). The ways to a clip stand at the left, what the shot is
// made of and what is set at the right.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { CommandButton } from '../frame/CommandButton'
import { runCommand } from '../frame/commands'
import { showMenu } from '../frame/ContextMenu'
import { useStage } from '../suites/stage/stageStore'
import { Framed, Tile } from './Board'
import { numberOf, useBoard, type BoardView, type Keyframe } from './boardStore'
import { InfoPanel, Tabs } from './InfoPanel'
import { KeyframePanel } from './KeyframePanel'
import { ClayOfKeyframe, ClayOfShot } from './ClayOfShot'
import { clipMenu, shotKeyMenu, stripMenu } from './menus'
import { ClipForm } from './ClipForm'
import { followedBy } from './clips'
import { ClipView, Followed, Takes, Ways } from './ShotClip'
import { clipNow, film, stepNow, useClips, useShotGraph } from './clipStore'
import { freePicked } from './shotCommands'
import type { Clip } from '../api/types'
import { left } from './ownClay'
import { useItsClay } from './shotScene'
import { clayOpen, goToShot, graphOpen, keyframeIn, keyframeNow, numbersOf, openShot, renameShot, seek, setTime, settleShot, shotOf, useShots, within, type BoardShot } from './shotStore'
import { ShotTimeline, Transport } from './ShotTimeline'
import { atFrame, holds, moved, playedTo, secs, withLength, withRate } from './shotTime'

const ShotGraph = lazy(() => import('./ShotGraph')), StepForm = lazy(() => import('./ShotGraph').then((m) => ({ default: m.StepForm })))
const ClayMiddle = lazy(() => import('./ShotClayView').then((m) => ({ default: m.ShotClay }))), BeginClay = lazy(() => import('./ShotClayView').then((m) => ({ default: m.BeginShotClay })))

/** The board as the shot sees it: with the pictures of the keyframes that were taken off it and still stand in a shot. */
function useSeen(): BoardView | null {
  const board = useBoard((s) => s.view), off = useShots((s) => s.view?.pictures)
  return useMemo(() => board && { ...board, pictures: { ...off, ...board.pictures } }, [board, off])
}

/** Playing: the frame follows the clock, so a slow window skips frames and keeps the time. While the clip shows it follows the film, and the
 *  clock again where the film is over and the shot is not. Backwards no film plays: it stands where the playhead stands, frame after frame
 *  (ClipView), and the clock leads. */
function usePlaying(b: BoardShot | null): void {
  const playing = useShots((s) => s.playing), way = useShots((s) => s.way), pace = useShots((s) => s.pace), id = b?.id, fps = b?.time.fps ?? 24
  useEffect(() => {
    if (!playing || !id) return
    let raf = 0, from = performance.now(), at = useShots.getState().frame, put = at, el: HTMLVideoElement | null = null
    const cue = (to: number) => { if (!el) return; const s = (to + 0.5) / fps; if (way > 0 && s < film.seconds) { el.playbackRate = pace; el.currentTime = s; void el.play().catch(() => {}) } else el.pause() }
    const tick = (now: number) => {
      const s = useShots.getState(), t = shotOf(id)?.time
      if (!t || !s.playing) return
      if (s.frame !== put) { from = now; at = put = s.frame; cue(at) }                                              // the playhead was put elsewhere
      if (film.el !== el) { el?.pause(); el = film.el; from = now; at = put; cue(at) }                               // the clip came on, or another one
      if (el && !el.paused && !el.ended) { from = now; at = Math.max(at, Math.floor(el.currentTime * fps + 1e-6)) }
      const f = playedTo(at, now - from, fps, pace, way), last = t.frames - 1
      if (f > last || f < 0) {
        if (!s.loop) { useShots.setState({ playing: false, frame: way > 0 ? last : 0 }); return }
        from = now; at = put = way > 0 ? 0 : last; useShots.setState({ frame: at }); cue(at)
      } else if (f !== s.frame) useShots.setState({ frame: (put = f) })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf); el?.pause() }
  }, [playing, id, fps, way, pace])
}

function Viewer({ b, view, clip }: { b: BoardShot; view: BoardView; clip: Clip | null }) {
  const frame = useShots((s) => s.frame), k = keyframeIn(b.time.moments[atFrame(b.time, frame)].keyframe)
  const by = useClips((s) => s.beside) ? followedBy(clip) : null
  if (clip) return (
    <div className={`st-viewer${by ? ' two' : ''}`} data-testid="shot-viewer" data-clip={clip.id} onContextMenu={(e) => showMenu(e, clipMenu())} onClick={() => runCommand('studio.shot.play')}>
      {by && <div className="st-seen" data-testid="clip-followed" style={{ ['--aspect' as string]: clip.w / clip.h }}><Followed b={b} c={clip} asset={by.asset} /></div>}
      <div className="st-seen" style={{ ['--aspect' as string]: clip.w / clip.h }}><ClipView b={b} c={clip} /></div>
    </div>
  )
  return (
    <div className="st-viewer" data-testid="shot-viewer" data-keyframe={k?.id} onContextMenu={(e) => showMenu(e, shotKeyMenu())} onDoubleClick={() => runCommand('studio.shot.picture')}>
      <div className="st-seen" style={{ ['--aspect' as string]: view.aspect }}>{k ? <Framed k={k} view={view} size={0} /> : <span className="st-gone">this keyframe is gone</span>}</div>
    </div>
  )
}

/** A number in seconds that is typed freely and taken when it is one. */
function Seconds({ frames, fps, label, disabled, set }: { frames: number; fps: number; label: string; disabled?: boolean; set: (frames: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null)
  return <input type="number" min={0} step={0.1} disabled={disabled} aria-label={label} value={typed ?? +(frames / fps).toFixed(3)} onBlur={() => setTyped(null)} onChange={(e) => { setTyped(e.target.value); const v = Number(e.target.value); if (e.target.value !== '' && v >= 0) set(Math.round(v * fps)) }} />
}
const RATES = [16, 24, 25, 30, 48, 50, 60]

function AboutShot({ b, view }: { b: BoardShot; view: BoardView }) {
  const [name, setName] = useState<string | null>(null), t = b.time, frame = useShots((s) => s.frame), now = atFrame(t, frame)
  return (
    <div className="st-panel" data-testid="shot-panel">
      <label htmlFor="st-shot-name">Name</label>
      <input id="st-shot-name" type="text" value={name ?? b.name} onChange={(e) => setName(e.target.value)} onBlur={() => { if (name !== null) void renameShot(b, name); setName(null) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
      <label>Length</label>
      <span><Seconds frames={t.frames} fps={t.fps} label="length in seconds" disabled={b.fixed} set={(f) => setTime(b, withLength(t, f))} /> s</span>
      <label htmlFor="st-shot-rate">Rate</label>
      <span><select id="st-shot-rate" value={t.fps} disabled={b.fixed} onChange={(e) => setTime(b, withRate(t, Number(e.target.value)), true)}>{[...new Set([...RATES, t.fps])].sort((x, y) => x - y).map((r) => <option key={r} value={r}>{r}</option>)}</select> fps</span>
      <label>Keyframes</label>
      <div className="st-moments">
        {t.moments.map((m, i) => { const k = keyframeIn(m.keyframe), n = numberOf(m.keyframe)
          return (
            <div key={m.keyframe} className={i === now ? 'now' : ''}>
              <button type="button" title={k?.happens || undefined} aria-label={n ? `go to keyframe ${n}` : 'go to this keyframe'} style={{ aspectRatio: String(view.aspect) }} onClick={() => seek(m.frame)}>{k && <Framed k={k} view={view} size={256} />}</button>
              <b title={n ? undefined : 'It was taken off the board'}>{n || '–'}</b>
              <span>at {i ? <Seconds frames={m.frame} fps={t.fps} label={`${n ? `keyframe ${n}` : `keyframe at ${i + 1}`} stands at`} disabled={b.fixed} set={(f) => setTime(b, moved(t, m.keyframe, f))} /> : '0'} s</span>
              <span className="st-facts">for {secs(holds(t, i), t.fps)}</span>
              {b.scene && <ClayOfKeyframe b={b} kid={m.keyframe} />}
            </div>
          ) })}
      </div>
      <div className="st-row"><CommandButton id="studio.shot.times" text /><CommandButton id="studio.shot.apart" text /></div>
      <ClayOfShot b={b} />
    </div>
  )
}

/** The board at the foot: a click goes to that keyframe in its shot; one that stands in no shot is picked, and a shot can be made of those. */
function Strip({ b }: { b: BoardShot | null }) {
  const view = useBoard((s) => s.view), picked = useBoard((s) => s.picked), frame = useShots((s) => s.frame), host = useRef<HTMLDivElement | null>(null)
  useShots((s) => s.view)
  const now = b?.time.moments[atFrame(b.time, frame)].keyframe
  useEffect(() => { host.current?.querySelector(`[data-id="${now}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [now])
  if (!view?.keyframes.length) return null
  const w = within(), free = freePicked()
  const click = (k: Keyframe) => (e: React.MouseEvent) => {
    const s = useBoard.getState(), its = w[k.id]
    if (e.ctrlKey || e.metaKey || e.shiftKey) { s.pick(k.id, e.shiftKey ? 'range' : 'toggle'); return }
    s.pick(k.id)
    if (its) goToShot(its.id, k.id)
  }
  return (
    <div className="st-foot">
      <div className="st-strip" ref={host} role="listbox" aria-label="the board" aria-multiselectable>
        {view.keyframes.map((k, i) => <div key={k.id} className="st-strip-cell" style={{ aspectRatio: String(view.aspect) }}>
          <Tile k={k} n={i + 1} view={view} picked={k.id === now || (free.includes(k.id) && picked.includes(k.id))} main={k.id === now} size={256} click={click(k)} menu={stripMenu} /></div>)}
      </div>
      {free.length > 0 && <div className="st-foot-do"><CommandButton id="studio.shot.make" text />{b && <CommandButton id="studio.shot.add" text label={`Add to ${b.name}`} />}</div>}
    </div>
  )
}

/** What the middle can show, each by its name. */
const MIDDLE = [['studio.shot.showKeyframes', 'keyframes'], ['studio.shot.showClay', 'clay'], ['studio.shot.showClip', 'clip'], ['studio.shot.showGraph', 'graph']] as const

export default function Shot() {
  const view = useSeen(), all = useShots((s) => s.view), id = useShots((s) => s.id), tab = useShots((s) => s.tab), error = useShots((s) => s.error)
  const beside = useClips((s) => s.beside)
  useShots((s) => s.frame); useClips((s) => s.look); useStage((s) => s.current); useShotGraph((s) => s.selected); useShotGraph((s) => s.graph)
  const b = shotOf(id, all), clip = useClips((s) => s.clips[clipNow(b) ?? ''] ?? null), shows = useShots((s) => s.shows), seen = shows === 'clip' ? clip : null, inClay = useShots((s) => clayOpen(b, s)), steps = useShots((s) => graphOpen(b, s)), step = steps ? stepNow() : null, now = steps ? 'graph' : seen ? 'clip' : shows === 'clay' ? 'clay' : 'keyframes'
  useEffect(() => { settleShot() }, [all, id])
  useEffect(() => { void left().then(() => useShots.getState().load()); return () => useShots.setState({ playing: false }) }, [])              // a keyframe's clay changed just before is saved first, so that the list says so
  useItsClay(b)
  usePlaying(b)
  if (!view || !all) return <div className="st-room"><div className="st-empty">{error ?? ''}</div></div>
  const k = b ? keyframeNow(openShot()) : null, opening = <div className="st-empty">Opening the clay …</div>
  const head = b && <div className="st-over"><button className="quiet st-shot-name" title="Rename the shot" onClick={() => runCommand('studio.shot.rename')}><b>{b.name}</b></button><span className="st-facts">{numbersOf(b)}</span><span className="st-chip">{secs(b.time.frames, b.time.fps)} · {b.time.fps} fps</span>
    <span className="spacer" /><span className="segmented" role="group" aria-label="what the middle shows">{MIDDLE.filter(([, l]) => (l !== 'clip' || clip) && (l !== 'graph' || b.graph)).map(([c, l]) => <button key={c} type="button" className={l === now ? 'active' : ''} aria-pressed={l === now} onClick={() => runCommand(c)}>{l}</button>)}</span>
    {!steps && seen && followedBy(seen) && <CommandButton id="studio.clip.beside" active={beside} />}
    {now !== 'clay' && !steps && <CommandButton id={seen ? 'studio.clip.keepFrame' : 'studio.shot.picture'} text />}</div>
  return (
    <div className="st-room st-shot">
      {b && inClay ? <Suspense fallback={<div className="st-two">{opening}</div>}><ClayMiddle b={b} view={view} clip={clip} head={head} about={<AboutShot key={b.id} b={b} view={view} />} /></Suspense> : b ? <div className="st-two">
        <Ways />
        <section className="st-middle">
          {head}
          {steps ? <Suspense fallback={<div className="st-empty">Opening the graph …</div>}><ShotGraph key={b.id} b={b} /></Suspense> : <>
            {now === 'clay' ? <Suspense fallback={opening}><BeginClay key={b.id} b={b} view={view} /></Suspense> : <Viewer b={b} view={view} clip={seen} />}
            <Transport b={b} />
            <ShotTimeline b={b} view={view} clip={clip} /></>}
        </section>
        <aside className={`st-side${tab === 'clip' || tab === 'takes' ? ' wide' : ''}`}>
          <Tabs tabs={[['shot', 'shot'], ['keyframe', 'keyframe'], ['clip', step ? 'step' : 'clip'], ['takes', 'takes'], ['info', 'info']]} now={tab} pick={(t) => useShots.setState({ tab: t })} />
          {tab === 'shot' ? <AboutShot key={b.id} b={b} view={view} /> : tab === 'clip' ? step ? <Suspense fallback={null}><StepForm key={useShotGraph.getState().selected} b={b} n={step} /></Suspense> : <ClipForm key={b.id} b={b} /> : tab === 'takes' ? <Takes b={b} /> : !k ? <div className="st-panel st-none">It is gone.</div>
            : tab === 'info' ? <InfoPanel things={[...(seen?.asset_id ? [{ id: seen.asset_id, label: 'clip' }] : []), { id: k.picture, label: 'keyframe' }]} none="" /> : numberOf(k.id) ? <KeyframePanel key={k.id} k={k} inShot /> : <div className="st-panel st-none">It was taken off the board. It can be put back there.</div>}
        </aside>
      </div> : <div className="st-empty st-noshot">{view.keyframes.length
        ? <>No shot yet. Pick keyframes below that stand side by side, then <b>Make a shot</b>.</>
        : <>Nothing on the board yet. A shot is made out of keyframes: in the <button className="quiet" onClick={() => runCommand('studio.sketches')}>Sketches</button>, press the star on a picture that belongs to the story.</>}</div>}
      <Strip b={b} />
    </div>
  )
}
