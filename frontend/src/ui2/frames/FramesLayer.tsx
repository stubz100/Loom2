// FB0 (D221, D222; .docs/proto03_frames 02): the Frames bench — its own place on the top rail. On the left the sessions (each a sequence
// opened from Post: the stack from a layer down, or a layer's own frames); in the centre the frame, big, with the onion skin, the transport
// and the strip of every frame (a click shows one, a drag picks a range — Play loops it with the shot's lines); on the right the session in
// Properties (where it came from, its edit list, Write back). FB0 has no edit tools yet: what is written back is what was opened.
import { useEffect, useRef, useState } from 'react'
import { CommandButton } from '../../frame/CommandButton'
import { Help } from '../../frame/Help'
import { Pane, Properties } from '../../frame/Properties'
import { useSession } from '../../store/session'
import { NoProject } from '../NoProject'
import { editedFrames, frameAt, frameUrl, nextFrame, onionFrames, rangeOf, slipFrom, soundUrl, strokeFrames, toFramePx, useFrames, type FrameSession } from './framesStore'
import { showMenu } from '../../frame/ContextMenu'
import { PauseIcon } from './framesCommands'
import '../world/world.css'
import './frames.css'

const STATE: Record<FrameSession['state'], string> = { opening: 'opening', ready: 'ready', failed: 'failed' }
const EDIT_LABEL: Record<string, string> = { brush: 'Brush', clone: 'Clone', eraser: 'Eraser', hold: 'Hold', replace: 'Replace', drop: 'Drop', picture: 'Picture' }
/** FB2: what an operation reads, after its frames in the list. */
const editNote = (e: FrameSession['edits'][number]): string => (e.kind === 'hold' ? ` (frame ${String(e.data?.source)})` : e.kind === 'replace' ? ` (from ${String(e.data?.from)})` : e.kind === 'drop' ? ' (filled)' : e.kind === 'picture' ? ' (from Edit)' : '')
const STRIP_MENU = [{ cmd: 'frames.edit' }, { cmd: 'frames.op.hold' }, { cmd: 'frames.op.replace' }, { cmd: 'frames.op.slip' }, { cmd: 'frames.op.drop' }, { cmd: 'frames.range.clear' }]
const fromLabel = (s: FrameSession) => (s.source.kind === 'post_below' ? 'the stack from the layer down' : "the layer's own frames")

function Sessions() {
  const sessions = useFrames((s) => s.sessions)
  const current = useFrames((s) => s.current)
  return (
    <section className="w-left fr-left" data-testid="frames-sessions">
      <div className="w-head"><div className="w-head-row"><strong>Sessions</strong><span className="spacer" />
        <Help text="A session is a sequence opened from Post: right-click a layer there › Open in Frames — everything from it down, or the layer only. What you change here is written back where it came from." /></div></div>
      <div className="w-panel">
        {sessions.length ? <ul className="fr-sessions">{sessions.map((s) => (
          <li key={s.id}><button type="button" className={`fr-session${current?.id === s.id ? ' active' : ''}`} data-session={s.id} data-state={s.state} onClick={() => void useFrames.getState().openSession(s.id)}>
            <span className="name">{s.name}</span>
            <span className="hint">{s.state === 'ready' ? `${s.frames} f @ ${s.rate}` : STATE[s.state]}{s.written_to ? ' · written' : ''}</span>
          </button></li>))}</ul>
          : <div className="w-empty">No session yet</div>}
      </div>
    </section>
  )
}

/** The frame, big, with the onion skin's frames faint over it (before reddish, after greenish). */
function FrameView({ s }: { s: FrameSession }) {
  const frame = useFrames((x) => x.frame)
  const onion = useFrames((x) => x.onion)
  const { before, after } = onionFrames(frame, s.frames, onion)
  return (
    <div className="fr-stage"><div className="fr-view" data-testid="frames-view" data-frame={frame} style={{ aspectRatio: `${s.size[0]} / ${s.size[1]}` }}>
      <img className="fr-frame" src={frameUrl(s, frame)} alt={`frame ${frame}`} draggable={false} />
      {before.map((f, k) => <img key={`b${f}`} className="fr-onion before" src={frameUrl(s, f)} alt="" draggable={false} style={{ opacity: 0.35 / (k + 1) }} data-onion={f} />)}
      {after.map((f, k) => <img key={`a${f}`} className="fr-onion after" src={frameUrl(s, f)} alt="" draggable={false} style={{ opacity: 0.35 / (k + 1) }} data-onion={f} />)}
      <DrawLayer s={s} />
    </div></div>
  )
}

/** FB1: where the tool draws — the frame's own pixels (an SVG letterboxed as the picture is): the brush's ring under the pointer, the stroke
 *  while it is drawn, the clone's source picked. A stroke is sent when the button is let go; a click while picking the source sets it. */
function DrawLayer({ s }: { s: FrameSession }) {
  const tool = useFrames((x) => x.tool)
  const opts = useFrames((x) => x.opts)
  const pick = useFrames((x) => x.pickSource)
  const busy = useFrames((x) => x.busy)
  const svg = useRef<SVGSVGElement | null>(null)
  const [at, setAt] = useState<[number, number] | null>(null)
  const [path, setPath] = useState<[number, number][] | null>(null)
  const active = tool !== 'look' || pick === 'waiting'
  if (!active) return null
  const px = (e: React.PointerEvent): [number, number] | null => { const r = svg.current?.getBoundingClientRect(); return r ? toFramePx(e.clientX, e.clientY, r, [s.size[0], s.size[1]]) : null }
  return (
    <svg ref={svg} className={`fr-draw tool-${tool}${pick === 'waiting' ? ' picking' : ''}`} data-testid="frames-draw" viewBox={`0 0 ${s.size[0]} ${s.size[1]}`} preserveAspectRatio="xMidYMid meet"
      onPointerMove={(e) => { const p = px(e); setAt(p); if (p && path) setPath([...path, p]) }}
      onPointerLeave={() => setAt(null)}
      onPointerDown={(e) => {
        if (e.button !== 0 || busy) return
        const p = px(e)
        if (!p) return
        if (pick === 'waiting') { useFrames.getState().setPickSource(p); return }
        ;(e.target as Element).setPointerCapture?.(e.pointerId)
        setPath([p])
      }}
      onPointerUp={() => { if (path) { const pts = path; setPath(null); void useFrames.getState().stroke(pts) } }}>
      {path && path.length > 0 && <polyline points={path.map((q) => q.join(',')).join(' ')} className="fr-path" strokeWidth={opts.diameter} />}
      {at && pick !== 'waiting' && <circle cx={at[0]} cy={at[1]} r={opts.diameter / 2} className="fr-ring" />}
      {Array.isArray(pick) && <g className="fr-source" data-source={pick.map(Math.round).join(',')}><circle cx={pick[0]} cy={pick[1]} r={opts.diameter / 2} /><path d={`M${pick[0] - 8} ${pick[1]}h16M${pick[0]} ${pick[1] - 8}v16`} /></g>}
    </svg>
  )
}

/** FB1: the tool and its settings (Properties' Session tab) — what a stroke lasts, the brush's size, hardness and opacity, the brush's colour,
 *  the clone's source in time and in place. */
function ToolSection({ s }: { s: FrameSession }) {
  const tool = useFrames((x) => x.tool)
  const opts = useFrames((x) => x.opts)
  const frame = useFrames((x) => x.frame)
  const range = useFrames((x) => x.range)
  const pick = useFrames((x) => x.pickSource)
  const set = useFrames.getState().setOpts
  const [a, b] = strokeFrames(frame, range)
  const num = (label: string, v: number, lo: number, hi: number, on: (n: number) => void, unit = '') => (
    <label className="kv"><span>{label}</span><span><input type="number" aria-label={label} min={lo} max={hi} value={v} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) on(Math.max(lo, Math.min(hi, n))) }} />{unit}</span></label>)
  return (
    <div className="d-insp-sec fr-tool" data-testid="frames-tool" data-tool={tool}>
      <div className="d-insp-h">Tool <Help text="Draw on the frame. A stroke lasts the range picked on the strip when the frame shown is inside it, else the frame alone. Each stroke is an entry of the list below — switch it off or remove it there." /></div>
      <div className="fr-tools"><CommandButton id="frames.tool.look" active={tool === 'look'} /><CommandButton id="frames.tool.brush" active={tool === 'brush'} />
        <CommandButton id="frames.tool.clone" active={tool === 'clone'} /><CommandButton id="frames.tool.eraser" active={tool === 'eraser'} /></div>
      {tool !== 'look' && <>
        <div className="kv"><span>lasts</span><span data-lasts={`${a}-${b}`}>{a === b ? `frame ${a}` : `frames ${a}–${b} (the range)`}</span></div>
        {num('size', opts.diameter, 1, 2000, (n) => set({ diameter: n }), ' px')}
        {num('hardness', opts.hardness, 0, 100, (n) => set({ hardness: n }), ' %')}
        {num('opacity', opts.opacity, 1, 100, (n) => set({ opacity: n }), ' %')}
        {tool === 'brush' && <label className="kv"><span>colour</span><span><input type="color" aria-label="colour" value={opts.color} onChange={(e) => set({ color: e.target.value })} /></span></label>}
        {tool === 'clone' && <>
          <label className="kv"><span>from</span><span>
            <select aria-label="clone from" value={opts.source.mode} onChange={(e) => set({ source: { mode: e.target.value as 'shift' | 'frame', value: e.target.value === 'frame' ? Math.max(0, frame - 1) : -1 } })}>
              <option value="shift">frames earlier (−) or later (+)</option><option value="frame">one frame</option></select>
            <input type="number" aria-label="clone frames" value={opts.source.value} min={opts.source.mode === 'frame' ? 0 : -(s.frames - 1)} max={s.frames - 1}
              onChange={(e) => { const n = Math.round(Number(e.target.value)); if (Number.isFinite(n)) set({ source: { ...opts.source, value: n } }) }} />
            <Help text="Frames earlier or later: each frame painted reads that many frames away (−2: two frames earlier). One frame: every frame painted reads the same frame — a clean frame copied over a range." /></span></label>
          <div className="kv"><span>place</span><span data-offset={opts.offset.map(Math.round).join(',')}>{opts.offset[0] || opts.offset[1] ? `${Math.round(opts.offset[0])}, ${Math.round(opts.offset[1])} px away` : 'the same place'}
            <CommandButton id="frames.clone.pick" text label={pick === 'waiting' ? 'Click the frame…' : 'Pick the source'} />
            {(opts.offset[0] !== 0 || opts.offset[1] !== 0) && <button type="button" className="quiet" title="Read from the same place again" onClick={() => set({ offset: [0, 0] })}>Reset</button>}</span></div>
        </>}
      </>}
    </div>
  )
}

/** Play: the shot's lines drive the frame (the sound's clock), looping the range; without lines a timer at the sequence's rate. */
function usePlayback(s: FrameSession) {
  const playing = useFrames((x) => x.playing)
  const audio = useRef<HTMLAudioElement | null>(null)
  const src = soundUrl(s)
  const [failed, setFailed] = useState<string | null>(null)              // the sound URL that would not load (no line in the shot)
  const hasSound = failed !== src
  useEffect(() => {
    if (!playing) { audio.current?.pause(); return }
    const st = useFrames.getState
    const [a, b] = st().range ?? [0, s.frames - 1]
    let raf = 0, timer = 0
    const el = audio.current
    if (hasSound && el) {
      el.currentTime = (st().frame >= a && st().frame < b ? st().frame : a) / s.rate
      void el.play().catch(() => setFailed(el.getAttribute('src')))
      const tick = () => {
        let f = frameAt(el.currentTime, s.rate, s.frames)
        if (f > b || el.ended) { el.currentTime = a / s.rate; f = a; if (el.paused) void el.play() }
        if (f !== st().frame) st().setFrame(f)
        raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    } else {
      timer = window.setInterval(() => st().setFrame(nextFrame(st().frame, s.frames, st().range)), 1000 / s.rate)
    }
    return () => { cancelAnimationFrame(raf); window.clearInterval(timer); el?.pause() }
  }, [playing, hasSound, s.id, s.frames, s.rate])
  return <audio ref={audio} src={src} preload="auto" onError={() => setFailed(src)} data-testid="frames-sound" data-sound={hasSound ? 'yes' : 'no'} />
}

function Transport({ s }: { s: FrameSession }) {
  const frame = useFrames((x) => x.frame)
  const range = useFrames((x) => x.range)
  const playing = useFrames((x) => x.playing)
  const onion = useFrames((x) => x.onion)
  const sound = usePlayback(s)
  return (
    <div className="fr-transport" data-testid="frames-transport">
      {sound}
      <CommandButton id="frames.first" /><CommandButton id="frames.prev" />
      {playing ? <button type="button" className="icon active" title="Pause (Space)" aria-label="Pause" onClick={() => useFrames.getState().setPlaying(false)}><PauseIcon size={16} /></button> : <CommandButton id="frames.play" />}
      <CommandButton id="frames.next" /><CommandButton id="frames.last" />
      <span className="fr-counter" data-testid="frames-counter">frame {frame} / {s.frames - 1} · {(frame / s.rate).toFixed(2)} s</span>
      {range && <span className="fr-range" data-range={`${range[0]}-${range[1]}`}>{range[0]}–{range[1]} ({range[1] - range[0] + 1} f)<CommandButton id="frames.range.clear" /></span>}
      <span className="spacer" />
      <CommandButton id="frames.onion" active={onion > 0} />{onion > 0 && <span className="hint">{onion} each side</span>}
    </div>
  )
}

/** Every frame, as a thumbnail: a click shows it, a drag across picks a range. */
function Strip({ s }: { s: FrameSession }) {
  const frame = useFrames((x) => x.frame)
  const range = useFrames((x) => x.range)
  const drag = useRef<number | null>(null)
  const cur = useRef<HTMLButtonElement | null>(null)
  const edited = editedFrames(s)
  useEffect(() => { cur.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [frame])
  useEffect(() => { const up = () => { drag.current = null }; window.addEventListener('pointerup', up); return () => window.removeEventListener('pointerup', up) }, [])
  return (
    <div className="fr-strip" data-testid="frames-strip" role="listbox" aria-label="the frames" onContextMenu={(e) => { e.preventDefault(); showMenu(e, STRIP_MENU) }}>
      {Array.from({ length: s.frames }, (_, i) => {
        const inRange = !!range && i >= range[0] && i <= range[1]
        return (
          <button key={i} ref={i === frame ? cur : undefined} type="button" role="option" aria-selected={i === frame} className={`fr-thumb${i === frame ? ' current' : ''}${inRange ? ' in-range' : ''}${edited.has(i) ? ' edited' : ''}`} data-frame={i}
            title={`frame ${i} — drag across frames to pick a range`}
            onPointerDown={(e) => { if (e.button !== 0) return; drag.current = i; useFrames.getState().setPlaying(false); useFrames.getState().setRange(null); useFrames.getState().setFrame(i) }}
            onPointerEnter={() => { if (drag.current !== null && drag.current !== i) useFrames.getState().setRange(rangeOf(drag.current, i, s.frames)) }}>
            <img src={frameUrl(s, i, 'out', 96)} alt="" loading="lazy" draggable={false} /><small>{i}</small>
          </button>
        )
      })}
    </div>
  )
}

/** FB2: the frames themselves, over the range picked (else the frame shown) — hold one, replace them by others, slip them, drop and fill
 *  them. They act before any paint; each is an entry of the list. */
function FramesSection({ s }: { s: FrameSession }) {
  const frame = useFrames((x) => x.frame)
  const range = useFrames((x) => x.range)
  const hold = useFrames((x) => x.opHold)
  const from = useFrames((x) => x.opFrom)
  const slip = useFrames((x) => x.opSlip)
  const set = useFrames.getState().setOp
  const r: [number, number] = range ?? [frame, frame]
  const slipTo = slipFrom(r, slip, s.frames)
  const field = (label: string, v: number, on: (n: number) => void, lo: number, hi: number) => (
    <input type="number" aria-label={label} min={lo} max={hi} value={v} onChange={(e) => { const n = Math.round(Number(e.target.value)); if (Number.isFinite(n)) on(Math.max(lo, Math.min(hi, n))) }} />)
  return (
    <div className="d-insp-sec fr-ops" data-testid="frames-ops">
      <div className="d-insp-h">Frames <Help text="The frames themselves, over the range picked on the strip (else the frame shown): hold one frame over them, show other frames in their place, slip them later or earlier, or drop them and fill the gap from the frames either side. They act before any paint — a stroke on a held frame paints the held frame. Right-click the strip for the same." /></div>
      <div className="kv"><span>acts on</span><span data-acts={`${r[0]}-${r[1]}`}>{r[0] === r[1] ? `frame ${r[0]}` : `frames ${r[0]}–${r[1]}`}</span></div>
      <div className="kv"><span>hold</span><span>frame {field('the frame held', hold, (n) => set({ opHold: n }), 0, s.frames - 1)}<CommandButton id="frames.op.hold" text label="Hold ▶" /></span></div>
      <div className="kv"><span>replace</span><span>from {field('the first frame read', from, (n) => set({ opFrom: n }), 0, s.frames - 1)}<CommandButton id="frames.op.replace" text label="Replace ▶" /></span></div>
      <div className="kv"><span>slip</span><span>by {field('frames slipped', slip, (n) => set({ opSlip: n }), -(s.frames - 1), s.frames - 1)}<CommandButton id="frames.op.slip" text label="Slip ▶" />
        <span className="hint">{slipTo === null ? 'past the ends' : `reads ${slipTo}–${slipTo + r[1] - r[0]}`}</span></span></div>
      <div className="kv"><span>drop</span><span><CommandButton id="frames.op.drop" text label="Drop and fill ▶" /></span></div>
      <div className="kv"><span>in Edit</span><span><CommandButton id="frames.edit" text label={`Open frame ${frame} in Edit`} />
        <Help text="The frame as the list makes it now becomes an Edit document — every Edit tool on it, AI inpaint too; the frames before and after sit above it, hidden, to compare. In Edit, Put back into Frames brings it here: an entry of the list that stands for that frame." /></span></div>
    </div>
  )
}

function SessionPane() {
  const s = useFrames((x) => x.current)
  const jobs = useSession((x) => x.jobs)
  if (!s) return <Pane className="fr-insp" testId="frames-session"><div className="w-empty">Pick a session</div></Pane>
  const job = s.job_id ? jobs[s.job_id] : undefined
  return (
    <Pane className="fr-insp" testId="frames-session" data-session={s.id} data-state={s.state}>
      <div className="d-insp-sec">
        <div className="kv"><span>name</span><span>{s.name}</span></div>
        <div className="kv"><span>from</span><span>{fromLabel(s)}</span></div>
        <div className="kv"><span>frames</span><span>{s.state === 'ready' ? `${s.frames} @ ${s.rate} fps · ${s.size[0]}×${s.size[1]}` : s.state === 'failed' ? 'failed' : `opening${job?.progress_text ? ` · ${job.progress_text}` : ''}`}</span></div>
        {s.error && <div className="kv"><span>why</span><span className="error">{s.error}</span></div>}
        <div className="kv"><span>written</span><span data-written={s.written_to ?? ''}>{s.written_to ? `${s.written_to.startsWith('take_') ? 'a take of the layer' : 'a step of the Post'} · ${s.writes}×` : 'not yet'}</span></div>
      </div>
      {s.state === 'ready' && <ToolSection s={s} />}
      {s.state === 'ready' && <FramesSection s={s} />}
      <div className="d-insp-sec" data-testid="frames-edits">
        <div className="d-insp-h">Edits <Help text="The changes made on this session's frames, newest last: each lasts its frames, each switched on or off on its own (the frames it touched rendered again), each removable. Written back, the frames are as the list makes them." /></div>
        {s.edits.length ? <ul className="fr-edits">{s.edits.map((e, i) => {
          const fs = e.frames ?? []
          return (
            <li key={e.id} className={`fr-edit${e.on ? '' : ' off'}`} data-edit={e.id} data-kind={e.kind}>
              <input type="checkbox" aria-label={`edit ${i + 1} on`} checked={e.on} onChange={(x) => void useFrames.getState().switchEdit(e.id, x.target.checked)} />
              <button type="button" className="link" title="Show its first frame" onClick={() => useFrames.getState().setFrame(fs[0] ?? 0)}>{EDIT_LABEL[e.kind] ?? e.kind} · {fs[0] === fs[1] ? `frame ${fs[0]}` : `${fs[0]}–${fs[1]}`}{editNote(e)}</button>
              <button type="button" className="quiet danger" title="Remove the edit (its frames rendered again without it)" aria-label="Remove the edit" onClick={() => void useFrames.getState().removeEdit(e.id)}>×</button>
            </li>)
        })}</ul> : <span className="hint">none yet</span>}
      </div>
      <div className="d-insp-sec fr-actions"><CommandButton id="frames.write" text label="Write back ▶" /><CommandButton id="frames.delete" text /></div>
    </Pane>
  )
}

export function FramesLayer() {
  const project = useSession((s) => s.project)
  const current = useFrames((s) => s.current)
  useEffect(() => { if (project?.open) void useFrames.getState().load() }, [project?.open, project?.path])
  useEffect(() => { if (current?.id && current.state === 'opening') void useFrames.getState().openSession(current.id) }, [current?.id, current?.state])
  if (!project?.open) return <div className="w-layer"><section className="w-centre wide"><NoProject /></section></div>
  return (
    <div className="fr-layer" data-testid="frames-layer">
      <Sessions />
      <section className="w-centre fr-centre">
        {!current ? <div className="w-empty">No session open</div>
          : current.state !== 'ready' ? <div className="w-empty" data-testid="frames-wait">{current.state === 'failed' ? `The opening failed: ${current.error ?? ''}` : 'Opening — rendering the stack…'}</div>
            : <><FrameView s={current} /><Transport s={current} /><Strip s={current} /></>}
      </section>
      <Properties place="frames" pick={current ? { tab: 'session', key: current.id } : null} tabs={[{ id: 'session', body: <SessionPane /> }]} />
    </div>
  )
}
