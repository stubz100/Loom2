// proto05 wave 4 (D304): under the viewer of the Shot room — what plays it, and its timeline: the keyframes at their moments, then what there
// is of its clay, then its clip. While the clay shows, its tracks stand between the two (ShotClayView.tsx hands them in).
import { useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import type { Clip } from '../api/types'
import { CommandButton } from '../frame/CommandButton'
import { runCommand } from '../frame/commands'
import { showMenu } from '../frame/ContextMenu'
import type { DragPayload } from '../frame/drag'
import { Timeline, type BarDrag, type TLRow } from '../suites/animate/Timeline'
import { keyframesOf, keyedFrames } from '../suites/stage/anim'
import { useStage } from '../suites/stage/stageStore'
import { Framed } from './Board'
import { numberOf, type BoardView } from './boardStore'
import { shotKeyMenu, shotMenu } from './menus'
import { ClipTrack } from './ShotClip'
import { addTo, keyframeIn, seek, setTime, useShots, within, type BoardShot } from './shotStore'
import { atFrame, holds, moved, secs, withLength } from './shotTime'

/** The lanes of the clay that shows: `useSceneTimeline` of the scene's own timeline. */
export interface Lanes {
  rows: TLRow[]; span: readonly [number, number]
  onKeyDrag: (row: string, from: number, to: number) => void
  onKeyMenu: (e: MouseEvent, row: string, frame: number) => void
  onBarDrag: (row: string, bar: string, mode: BarDrag, delta: number) => void
  onBarRow: (row: string, bar: string, way: 1 | -1) => void
  acceptDrop: (p: DragPayload, row: string) => boolean
  onDrop: (row: string, frame: number, p: DragPayload) => void
}

const keysOf = (p: DragPayload): string[] => (p.from === 'board' ? p.items.map((i) => (i as { keyframe?: string }).keyframe ?? '').filter(Boolean) : [])

const TRANSPORT = ['studio.shot.start', 'studio.shot.keyBefore', 'studio.shot.back', 'studio.shot.playBack', 'studio.shot.play', 'studio.shot.on', 'studio.shot.keyAfter', 'studio.shot.end', 'studio.shot.loop']
const PACES = [['studio.shot.pace.full', 1, '1', 'Full speed'], ['studio.shot.pace.half', 0.5, '½', 'Half speed'], ['studio.shot.pace.quarter', 0.25, '¼', 'A quarter of the speed']] as const
/** What plays the shot; `children`: what the clay adds while it shows. */
export function Transport({ b, children }: { b: BoardShot; children?: ReactNode }) {
  const { frame, playing, loop, way, pace } = useShots()
  const on: Record<string, boolean> = { 'studio.shot.play': playing && way > 0, 'studio.shot.playBack': playing && way < 0, 'studio.shot.loop': loop }
  return (
    <div className="st-transport">
      {TRANSPORT.map((id) => <CommandButton key={id} id={id} active={on[id]} />)}
      <span className="segmented st-pace" role="group" aria-label="how fast it plays">{PACES.map(([id, p, l, title]) => <button key={id} type="button" className={p === pace ? 'active' : ''} aria-pressed={p === pace} title={title} aria-label={title} onClick={() => runCommand(id)}>{l}</button>)}</span>
      <span className="st-clock" data-testid="shot-clock"><b>{(frame / b.time.fps).toFixed(2)}</b> / {secs(b.time.frames, b.time.fps)}</span>
      <label className="st-frame">frame <input type="number" min={0} max={b.time.frames - 1} value={frame} aria-label="frame" onChange={(e) => seek(Number(e.target.value) || 0)} /></label>
      {children}
      <span className="spacer" /><CommandButton id="studio.shot.undo" /><CommandButton id="studio.shot.redo" />
    </div>
  )
}

/** The keyframes on the timeline: each lies from its moment to the next one's, its picture at the moment itself. One is dragged by any part. */
function Keyframes({ b, view, frame, span }: { b: BoardShot; view: BoardView; frame: number; span: [number, number] }) {
  const [drag, setDrag] = useState<{ id: string; to: number } | null>(null)
  const held = useRef<{ id: string; to: number } | null>(null)
  const t = drag ? moved(b.time, drag.id, drag.to) : b.time, now = b.time.moments[atFrame(b.time, frame)].keyframe
  const pc = (f: number) => `${((f - span[0]) / (span[1] - span[0])) * 100}%`
  const grab = (e: React.PointerEvent<HTMLDivElement>, id: string, at: number) => {
    if (e.button !== 0) return
    e.stopPropagation(); e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur()               // the keys are the shot's again, and words just typed are taken
    const x0 = e.clientX, w = e.currentTarget.parentElement!.clientWidth, first = id === b.time.moments[0].keyframe
    const move = (ev: PointerEvent) => { if (first || (!held.current && Math.abs(ev.clientX - x0) < 4)) return; held.current = { id, to: at + ((ev.clientX - x0) / w) * (span[1] - span[0]) }; setDrag(held.current) }
    const up = () => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up)
      const d = held.current; held.current = null; setDrag(null)
      if (d) { const next = moved(b.time, d.id, d.to); setTime(b, next, true); seek(next.moments.find((m) => m.keyframe === d.id)!.frame) } else seek(at)
    }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
  }
  return <>{t.moments.map((m, i) => {
    const k = keyframeIn(m.keyframe), n = numberOf(m.keyframe)
    return (
      <div key={m.keyframe} className={`st-moment${m.keyframe === now ? ' now' : ''}${drag?.id === m.keyframe ? ' held' : ''}${i ? '' : ' first'}`} data-keyframe={m.keyframe} data-frame={m.frame} style={{ left: pc(m.frame), width: `calc(${pc(m.frame + holds(t, i))} - ${pc(m.frame)})` }}
        title={`${n ? `Keyframe ${n}` : 'Not on the board any more'}, at ${secs(m.frame, t.fps)}, for ${secs(holds(t, i), t.fps)}${i ? '. Drag it to another moment' : '. A shot begins with it'}`} onPointerDown={(e) => grab(e, m.keyframe, m.frame)}
        onContextMenu={(e) => { seek(m.frame); showMenu(e, shotKeyMenu()) }}>
        <span className="st-moment-picture" style={{ aspectRatio: String(view.aspect) }}>{k && <Framed k={k} view={view} size={256} />}</span>
        <span className="st-moment-name"><b>{n || '–'}</b> {drag?.id === m.keyframe ? secs(m.frame, t.fps) : k?.happens}</span>
      </div>
    )
  })}</>
}

/** While the clay does not show: one row that says when its camera is keyed and who moves when. A click shows it. */
function useItsRow(b: BoardShot, hidden: boolean): TLRow | null {
  const doc = useStage((s) => (hidden || !b.scene || s.current?.id !== b.scene ? null : s.current))
  return useMemo(() => {
    if (!doc) return null
    const name = new Map(doc.objects.map((o) => [o.id, o.name]))
    return { id: 'clay', label: 'Clay', title: 'What moves in its clay, and when; a click shows it', className: 'st-row-clay', onSelect: () => runCommand('studio.shot.showClay'),
      keys: keyedFrames(keyframesOf(doc), doc.active_camera).map((f) => ({ frame: f, fixed: true, title: `something is keyed at frame ${f}` })),
      bars: Object.entries(doc.tracks ?? {}).flatMap(([who, all]) => (all ?? []).map((m) => ({ id: m.id, from: m.start, to: m.start + Math.max(1, m.length) - 1, className: 'block', label: `${name.get(who) ?? ''} · ${m.source.clip}` }))) }
  }, [doc])
}

/** The frames that show: the shot and a little after it, to drag its end into. */
export const spanOf = (b: BoardShot, end = 0): [number, number] => [0, Math.max(b.time.frames + Math.max(6, Math.round(b.time.frames * 0.12)), end)]
export function ShotTimeline({ b, view, clip, lanes }: { b: BoardShot; view: BoardView; clip: Clip | null; lanes?: Lanes }) {
  const frame = useShots((s) => s.frame), its = useItsRow(b, !!lanes), span = spanOf(b, lanes?.span[1])
  const rows: TLRow[] = [{ id: 'keyframes', label: 'Keyframes', className: 'st-row-keyframes', content: <Keyframes b={b} view={view} frame={frame} span={span} /> }]
  if (lanes) rows.push(...lanes.rows)
  else if (its) rows.push(its)
  if (clip) rows.push({ id: 'clip', label: 'Clip', className: 'st-row-clip', content: <ClipTrack b={b} span={span} /> })
  return (
    <Timeline className="st-timeline" span={span} fps={b.time.fps} frame={frame} rows={rows} onSeek={(f) => { useShots.setState({ playing: false }); seek(f) }} onMenu={(e) => showMenu(e, shotMenu())}
      work={{ from: 0, to: b.time.frames, title: 'the shot', onChange: b.fixed ? undefined : (_from, to) => setTime(b, withLength(b.time, to), true) }}
      onKeyDrag={lanes?.onKeyDrag} onKeyMenu={lanes?.onKeyMenu} onBarDrag={lanes?.onBarDrag} onBarRow={lanes?.onBarRow}
      acceptDrop={(p, row) => (row === 'keyframes' ? keysOf(p).some((k) => !within()[k]) : !!lanes?.acceptDrop(p, row))}
      onDrop={(row, f, p) => { if (row === 'keyframes') void addTo(b.id, keysOf(p).filter((k) => !within()[k])); else lanes?.onDrop(row, f, p) }} />
  )
}

