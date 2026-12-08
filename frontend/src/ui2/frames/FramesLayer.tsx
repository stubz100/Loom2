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
import { frameAt, frameUrl, nextFrame, onionFrames, rangeOf, soundUrl, useFrames, type FrameSession } from './framesStore'
import { PauseIcon } from './framesCommands'
import '../world/world.css'
import './frames.css'

const STATE: Record<FrameSession['state'], string> = { opening: 'opening', ready: 'ready', failed: 'failed' }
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
    </div></div>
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
  useEffect(() => { cur.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [frame])
  useEffect(() => { const up = () => { drag.current = null }; window.addEventListener('pointerup', up); return () => window.removeEventListener('pointerup', up) }, [])
  return (
    <div className="fr-strip" data-testid="frames-strip" role="listbox" aria-label="the frames">
      {Array.from({ length: s.frames }, (_, i) => {
        const inRange = !!range && i >= range[0] && i <= range[1]
        return (
          <button key={i} ref={i === frame ? cur : undefined} type="button" role="option" aria-selected={i === frame} className={`fr-thumb${i === frame ? ' current' : ''}${inRange ? ' in-range' : ''}`} data-frame={i}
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
      <div className="d-insp-sec" data-testid="frames-edits">
        <div className="d-insp-h">Edits <Help text="The changes made on this session's frames, each on its frames, each switched on or off. Paint and clone come with the next wave (FB1)." /></div>
        {s.edits.length ? s.edits.map((e) => <div key={e.id} className="kv"><span>{e.kind}</span><span>{(e.frames ?? []).join('–')}</span></div>) : <span className="hint">none yet</span>}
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
