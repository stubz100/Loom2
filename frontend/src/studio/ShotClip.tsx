// proto05 wave 4b, 4c (03 §3, D304): a shot's clips — the ways to one at the left, the clips made at the right, the clip in the middle and on
// the timeline. The form of the open way is ClipForm.tsx. Everything shown is what the shot's graph holds; a press on Make starts one model.
import { History, Pin } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api } from '../api/client'
import type { Clip, Graph, GraphNode } from '../api/types'
import { CommandButton } from '../frame/CommandButton'
import { isEnabled, command, runCommand } from '../frame/commands'
import { showMenu } from '../frame/ContextMenu'
import { useSession } from '../store/session'
import { numberOf } from './boardStore'
import { Making } from './ClipForm'
import { clipNow, film, look, pickStep, stepNow, takeNow, useClips, useShotGraph } from './clipStore'
import { clipOf, followsOf, older, pickedIn, pictureOf, readerName, takesOf, takeWith, wayOf, WAYS, waysIn, type Pick } from './clips'
import { clipMenu, stepMenu, wayMenu } from './menus'
import { useShots, type BoardShot } from './shotStore'
import { otherClips, stepName } from './steps'

/** A model by its short name; what no model made is a film. */
const modelName = (id: string | null | undefined): string => { const i = useSession.getState().capabilities?.i2v; return !id ? '' : id === 'film' ? 'film' : i?.models[id]?.short ?? i?.along?.[id]?.short ?? (i?.references?.model_id === id ? readerName(i.references) : id) }
/** What a way makes its clips with. */
const madeWith = (n: GraphNode, props: unknown = n.props): string => (n.kind === 'film' ? 'film' : !useShotGraph.getState().kinds.find((k) => k.name === n.kind)?.props.some((d) => d.key === 'model_id') && n.kind !== 'clip_from_references' ? stepName(n, useShotGraph.getState().kinds) : n.kind === 'clip_from_references' ? readerName(useSession.getState().capabilities?.i2v?.references)
  : modelName((props as { model_id?: string } | null)?.model_id ?? useShotGraph.getState().kinds.find((k) => k.name === n.kind)?.props.find((d) => d.key === 'model_id')?.default as string | undefined))
/** What sets one way apart from another of its kind: what it begins with when that is not the first keyframe, and what it ends on. */
const goes = (n: GraphNode, g: Graph | null): string[] => {
  const way = wayOf(n, g)
  if (way === 'clay') return [followsOf(n, g) === 'pose' ? 'its poses' : '', (n.props as { hold?: string }).hold === 'first' ? 'only the first held' : ''].filter(Boolean)
  if (way !== 'one') return []
  const name = (p: Pick | null) => (!p ? '' : 'picture' in p ? 'another picture' : String(numberOf(p.keyframe) || '–')), from = pickedIn(n, g, 'start'), to = pickedIn(n, g, 'end')
  return [from && to ? `${name(from)} to ${name(to)}` : from ? `from ${name(from)}` : '']
}
const BEGINS = { keyframes: 'studio.clip.fromKeyframes', clay: 'studio.clip.fromClay', one: 'studio.clip.fromOne', cast: 'studio.clip.fromCast', film: 'studio.clip.fromFilm' } as const

// ---- the ways, at the left -----------------------------------------------------------------------------------------------------------
export function Ways() {
  const graph = useShotGraph((s) => s.graph), kinds = useShotGraph((s) => s.kinds), picked = useShotGraph((s) => s.selected), way = useClips((s) => s.node), tab = useShots((s) => s.tab)
  useShots((s) => s.graph)
  const node = stepNow() ? null : way, others = otherClips(graph, kinds), open = (id: string) => { useShots.setState({ graph: true, playing: false }); pickStep(id) }
  return (
    <aside className="st-clip-ways" aria-label="ways to a clip" data-testid="shot-ways">
      <h3>Ways to a clip</h3>
      {WAYS.map((w) => { const its = waysIn(graph).filter((n) => wayOf(n, graph) === w.way), cmd = BEGINS[w.way]
        return <div key={w.way} className="st-way" data-way={w.way}>
          {!its.length && <CommandButton id={cmd} text />}
          {its.map((n) => { const k = n.takes.length
            return <button key={n.id} type="button" className={n.id === node && tab === 'clip' ? 'active' : ''} aria-pressed={n.id === node} data-node={n.id} title={`${w.needs}. Right-click: one more like it, or take it out`}
              onClick={() => pickStep(n.id)} onContextMenu={(e) => { pickStep(n.id); showMenu(e, wayMenu()) }}>
              <b>{w.label}</b><small>{[...goes(n, graph), n.kind === 'film' ? '' : madeWith(n), k ? `${k} clip${k === 1 ? '' : 's'}` : n.kind === 'film' ? 'no clip yet' : ''].filter(Boolean).join(' · ')}</small></button> })}
        </div> })}
      {others.length > 0 && <><h3>In the graph</h3><div className="st-way" data-way="graph">{others.map((n) => { const k = n.takes.length
        return <button key={n.id} type="button" className={n.id === picked && stepNow()?.id === n.id ? 'active' : ''} aria-pressed={n.id === picked} data-node={n.id} title="A clip made of steps put together in the graph: a click shows it there"
          onClick={() => open(n.id)} onContextMenu={(e) => { open(n.id); showMenu(e, stepMenu()) }}><b>{stepName(n, kinds)}</b><small>{k ? `${k} clip${k === 1 ? '' : 's'}` : 'no clip yet'}</small></button> })}</div></>}
      {isEnabled(command('studio.shot.showGraph')!) && !useShots.getState().graph && <CommandButton id="studio.shot.showGraph" text />}
    </aside>
  )
}

/** Why a clip is an older one. */
const before = (n: GraphNode, g: Graph | null): string => `Made before the keyframes, their moments${wayOf(n, g) === 'clay' ? ', the clay' : ''} or the length were changed.`

// ---- the clips made -----------------------------------------------------------------------------------------------------------------------
export function Takes({ b }: { b: BoardShot }) {
  const graph = useShotGraph((s) => s.graph), plan = useShotGraph((s) => s.plan)
  useClips((s) => s.look)
  const all = takesOf(graph), now = clipNow(b), t = takeNow()
  return (
    <div className="st-panel" data-testid="shot-takes">
      <Making graph={graph?.id} />
      {!all.length && <p className="st-none">No clip yet.</p>}
      <div className="st-takes">{all.map((x) => { const c = clipOf(x.take)!, pic = pictureOf(x.take), old = older(x.take, plan?.nodes.find((n) => n.id === x.node.id)), with_ = madeWith(x.node, x.take.props)
        return <button key={c} type="button" className={`${c === now ? 'active' : ''}${old ? ' older' : ''}`} aria-pressed={c === now} data-clip={c} data-its={c === b.clip ? 'yes' : undefined} title={`${old ? `${before(x.node, graph)} ` : ''}${c === b.clip ? 'The shot shows this one' : 'Look at it'}`}
          onClick={() => look(c)} onContextMenu={(e) => { look(c); showMenu(e, clipMenu()) }}>
          {pic ? <img src={api.thumbUrl(pic, 256)} alt="" draggable={false} /> : <span />}
          {c === b.clip && <i className="st-its-clip"><Pin size={11} /> in the shot</i>}{old && <i className="st-old"><History size={12} /></i>}
          <small>{with_}{x.take.seed != null ? ` · ${x.take.seed}` : ''}</small></button> })}</div>
      {t && <div className="st-col">{older(t.take, plan?.nodes.find((n) => n.id === t.node.id)) && <p className="st-facts st-note">{before(t.node, graph)}</p>}
        <CommandButton id="studio.clip.use" text /><CommandButton id="studio.clip.letGo" text /><CommandButton id="studio.clip.settings" text /></div>}
    </div>
  )
}

// ---- in the middle and on the timeline ----------------------------------------------------------------------------------------------------
export function ClipView({ b, c }: { b: BoardShot; c: Clip }) {
  const ref = useRef<HTMLVideoElement | null>(null), frame = useShots((s) => s.frame), playing = useShots((s) => s.playing), seconds = c.frames / c.fps
  const late = useRef(false)                                                                                     // the playhead went on while the film was still looking for an image
  /** The film at the playhead: while nothing plays, and backwards, which no film does by itself. */
  const stand = () => {
    const v = ref.current, s = useShots.getState()
    if (!v || (s.playing && s.way > 0)) return
    v.pause()
    if (v.seeking) { late.current = true; return }
    v.currentTime = Math.min(seconds - 0.5 / c.fps, s.frame / b.time.fps + 0.5 / c.fps)
  }
  const found = () => { if (late.current) { late.current = false; stand() } }
  useEffect(() => { film.el = ref.current; film.seconds = seconds; return () => { film.el = null } }, [c.id, seconds])
  useEffect(stand, [frame, playing, c.id])   // eslint-disable-line react-hooks/exhaustive-deps -- it stands where the playhead stands
  return <video key={c.id} ref={ref} className="st-film" src={api.fileUrl(`/clips/${c.id}/proxy.mp4`)} preload="auto" playsInline aria-label="the clip" onLoadedMetadata={stand} onSeeked={found} />
}
/** S3b: what the clip followed, beside it: the film of the clay its model was given, at the same playhead. It leads nothing. */
export function Followed({ b, c, asset }: { b: BoardShot; c: Clip; asset: string }) {
  const ref = useRef<HTMLVideoElement | null>(null), frame = useShots((s) => s.frame), playing = useShots((s) => s.playing)
  const stand = () => {
    const v = ref.current, s = useShots.getState()
    if (!v || v.seeking || !Number.isFinite(v.duration)) return
    const at = Math.min(v.duration - 0.5 / c.fps, s.frame / b.time.fps + 0.5 / c.fps), runs = s.playing && s.way > 0 && at < v.duration - 1 / c.fps
    if (!runs) v.pause()
    if (Math.abs(v.currentTime - at) > (runs ? 0.1 : 0.001)) v.currentTime = at
    if (runs && v.paused) { v.playbackRate = s.pace; void v.play().catch(() => undefined) }
  }
  useEffect(stand, [frame, playing, asset])   // eslint-disable-line react-hooks/exhaustive-deps -- it stands where the playhead stands
  return <video key={asset} ref={ref} className="st-film" src={api.fileUrl(`/assets/${asset}/file`)} preload="auto" muted playsInline aria-label="what the clip followed" onLoadedMetadata={stand} onSeeked={stand} />
}
/** The clip on the timeline: a strip of its own pictures, as long as it is. */
export function ClipTrack({ b, span }: { b: BoardShot; span: [number, number] }) {
  const clip = useClips((s) => s.look) ?? b.clip ?? null, c = useClips((s) => (clip ? s.clips[clip] : undefined)), graph = useShotGraph((s) => s.graph), plan = useShotGraph((s) => s.plan), host = useRef<HTMLDivElement | null>(null), [wide, setWide] = useState(0)
  useLayoutEffect(() => { const el = host.current; if (!el) return; const o = new ResizeObserver(() => setWide(el.clientWidth)); o.observe(el); return () => o.disconnect() }, [c?.id])
  if (!c) return null
  const long = Math.min(c.frames / c.fps, b.time.frames / b.time.fps), each = Math.round((40 * c.w) / c.h), n = Math.max(1, Math.min(60, Math.ceil(wide / each))), t = takeWith(graph, c.id), old = !!t && older(t.take, plan?.nodes.find((x) => x.id === t.node.id))
  return (
    <div ref={host} className={`st-strip-film${old ? ' older' : ''}`} data-clip={c.id} style={{ width: `${((long * b.time.fps) / (span[1] - span[0])) * 100}%` }} title={`${c.id === b.clip ? 'The shot’s clip' : 'The clip you look at; the shot shows another'}${old ? ', made before the keyframes, their moments or the length were changed' : ''}. A click shows it`}
      onClick={() => runCommand('studio.shot.showClip')} onContextMenu={(e) => { e.stopPropagation(); showMenu(e, clipMenu()) }}>
      {Array.from({ length: n }, (_, i) => <img key={i} src={api.fileUrl(`/clips/${c.id}/frames/${Math.min(c.frames - 1, Math.floor((((i + 0.5) * each) / Math.max(wide, 1)) * long * c.fps))}.png?size=96`)} alt="" draggable={false} style={{ width: each }} />)}
      <span className="st-moment-name">{modelName(c.model_id)}{old && <> · <History size={11} /> older</>}</span>
    </div>
  )
}
