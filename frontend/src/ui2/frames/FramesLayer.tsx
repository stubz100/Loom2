// FB0 (D221, D222; .docs/proto03_frames 02): the Frames bench — its own place on the top rail. On the left the sessions (each a sequence
// opened from Post: the stack from a layer down, or a layer's own frames); in the centre the frame, big, with the onion skin, the transport
// and the strip of every frame (a click shows one, a drag picks a range — Play loops it with the shot's lines); on the right the session in
// Properties (where it came from, its edit list, Write back). FB0 has no edit tools yet: what is written back is what was opened.
import { Rack } from '../../frame/Rack'
import { useEffect, useRef, useState } from 'react'
import { CommandButton } from '../../frame/CommandButton'
import { Help } from '../../frame/Help'
import { Pane, Properties } from '../../frame/Properties'
import { useSession } from '../../store/session'
import { NoProject } from '../NoProject'
import { boxFrom, dragWord, editedFrames, MOUTH_WAYS, peaksPerFrame, shapeAt, wordAt, type MouthWay, frameAt, frameUrl, nextFrame, onionFrames, rangeOf, regionAt, REMAKE_PRESETS, remaking, slipFrom, soundUrl, strokeFrames, toFramePx, useFrames, type FrameSession, type RemakePreset } from './framesStore'
import { onlyAssets, useDropTarget } from '../../frame/drag'
import { passLabel, passStrength } from '../../suites/animate/passChoices'
import { mouthLabel, SHAPES } from '../world/mouth'
import { api, fetchRead } from '../../api/client'
import { showMenu } from '../../frame/ContextMenu'
import { PauseIcon } from './framesCommands'
import '../world/world.css'
import './frames.css'

const STATE: Record<FrameSession['state'], string> = { opening: 'opening', ready: 'ready', failed: 'failed' }
const EDIT_LABEL: Record<string, string> = { brush: 'Brush', clone: 'Clone', eraser: 'Eraser', hold: 'Hold', replace: 'Replace', drop: 'Drop', picture: 'Picture', remake: 'Made again', mouth: 'Mouth' }
const REMAKE_STATE: Record<string, string> = { queued: 'queued', running: 'with the model', done: 'done', failed: 'failed' }
/** FB2: what an operation reads, after its frames in the list. */
const editNote = (e: FrameSession['edits'][number]): string => (e.kind === 'hold' ? ` (frame ${String(e.data?.source)})` : e.kind === 'replace' ? ` (from ${String(e.data?.from)})` : e.kind === 'drop' ? ' (filled)' : e.kind === 'picture' ? ' (from Edit)'
  : e.kind === 'remake' ? ` (${e.data?.lane ? 'the head follows the lane' : e.data?.preset === 'lipsync' && e.data?.mouth === 'model' ? 'LatentSync' : passLabel(String(e.data?.preset))} · ${REMAKE_STATE[String(e.data?.status)] ?? String(e.data?.status)})`
  : e.kind === 'mouth' ? ' (the chart pasted)' : '')
const STRIP_MENU = [{ cmd: 'frames.edit' }, { cmd: 'frames.remake' }, { cmd: 'frames.mouth.make' }, { cmd: 'frames.op.hold' }, { cmd: 'frames.op.replace' }, { cmd: 'frames.op.slip' }, { cmd: 'frames.op.drop' }, { cmd: 'frames.range.clear' }]
const FROM: Record<FrameSession['source']['kind'], [string, string]> = {   // where the frames came from, and what Write back makes (02 §5)
  post_below: ['the stack from the layer down', 'a step of the Post'], post_layer: ["the layer's own frames", 'a take of the layer'],
  graph_node: ["a Post-graph node's frames", 'a Frames bench node after it'], clay_take: ['a take of the shot', 'a new take of the shot'],
  bin_clip: ['a clip of the Bin', 'a clip beside it'] }
const fromLabel = (s: FrameSession) => FROM[s.source.kind]?.[0] ?? s.source.kind

function Sessions() {
  const sessions = useFrames((s) => s.sessions)
  const current = useFrames((s) => s.current)
  return (
    <section className="w-left fr-left" data-testid="frames-sessions">
      <div className="w-head"><div className="w-head-row"><strong>Sessions</strong><span className="spacer" /><CommandButton id="frames.open.clip" />
        <Help text="A session is a sequence opened from Post (right-click a layer › Open in Frames: everything from it down, or the layer only), from a node of a Post graph (its right-click) or from a clip in the Bin (its right-click; a shot's take opens as that take). What you change here is written back where it came from: a step of the Post, a Frames bench node after the node, a new take of the shot, a clip beside the one opened." /></div></div>
      <div className="w-panel">
        {sessions.length ? <ul className="fr-sessions">{sessions.map((s) => (
          <li key={s.id}><button type="button" className={`fr-session${current?.id === s.id ? ' active' : ''}`} data-session={s.id} data-state={s.state} onClick={() => void useFrames.getState().openSession(s.id)}>
            <span className="name">{s.name}</span>
            <span className="hint">{s.state === 'ready' ? `${s.frames} f @ ${s.rate}` : STATE[s.state]}{s.written_to ? ' · written' : ''}</span>
          </button></li>))}</ul>
          : <div className="w-empty">No session yet <CommandButton id="frames.open.clip" text /></div>}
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
  const [drag, setDrag] = useState<[[number, number], [number, number]] | null>(null)   // FB4: a region's box being drawn
  const frame = useFrames((x) => x.frame)
  const keys = useFrames((x) => x.regionKeys)
  const active = tool !== 'look' || pick === 'waiting'
  if (!active) return null
  const px = (e: React.PointerEvent): [number, number] | null => { const r = svg.current?.getBoundingClientRect(); return r ? toFramePx(e.clientX, e.clientY, r, [s.size[0], s.size[1]]) : null }
  const size: [number, number] = [s.size[0], s.size[1]]
  if (tool === 'region') {
    const shown = drag ? boxFrom(drag[0], drag[1], size) : regionAt(keys, frame)
    const keyed = keys.some((k) => k.frame === frame)
    return (
      <svg ref={svg} className="fr-draw tool-region" data-testid="frames-draw" viewBox={`0 0 ${size[0]} ${size[1]}`} preserveAspectRatio="xMidYMid meet"
        onPointerDown={(e) => { if (e.button !== 0 || busy) return; const p = px(e); if (!p) return; (e.target as Element).setPointerCapture?.(e.pointerId); setDrag([p, p]) }}
        onPointerMove={(e) => { if (!drag) return; const p = px(e); if (p) setDrag([drag[0], p]) }}
        onPointerUp={() => {
          if (!drag) return
          const b = boxFrom(drag[0], drag[1], size)
          setDrag(null)
          if (b[2] >= 16 && b[3] >= 16) useFrames.getState().setKey(frame, b)
          else useSession.getState().toast('Drag a box at least 16 px a side', 'info')
        }}>
        {shown && <rect x={shown[0]} y={shown[1]} width={shown[2]} height={shown[3]} className={`fr-region${keyed || drag ? ' keyed' : ''}`} data-region={shown.map(Math.round).join(',')} />}
      </svg>
    )
  }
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
        <CommandButton id="frames.tool.clone" active={tool === 'clone'} /><CommandButton id="frames.tool.eraser" active={tool === 'eraser'} />
        <CommandButton id="frames.tool.region" active={tool === 'region'} /></div>
      {tool === 'region' && <div className="kv"><span>region</span><span className="hint">drag a box on the frame · see Make again here</span></div>}
      {tool !== 'look' && tool !== 'region' && <>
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

/** FB5: the sound's loudest sample per frame (0–1), decoded in the browser from the session's sound — null while it loads or when no line plays. */
function useWave(s: FrameSession, on: boolean): number[] | null {
  const src = soundUrl(s)
  const [peaks, setPeaks] = useState<{ src: string; v: number[] } | null>(null)
  useEffect(() => {
    if (!on || typeof AudioContext === 'undefined') return
    let gone = false
    void fetchRead(src).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))).then(async (buf) => {
      const ctx = new AudioContext()
      try { const a = await ctx.decodeAudioData(buf); if (!gone) setPeaks({ src, v: peaksPerFrame(a.getChannelData(0), a.sampleRate, s.rate, s.frames) }) } finally { void ctx.close() }
    }).catch(() => { if (!gone) setPeaks({ src, v: [] }) })
    return () => { gone = true }
  }, [src, on, s.rate, s.frames])
  return peaks?.src === src && peaks.v.length ? peaks.v : null
}

/** Every frame, as a thumbnail: a click shows it, a drag across picks a range. FB5: under the frames, when a line is laid over them, the
 *  sound's waveform and the words — a word's first frame dragged moves its start, any other of its frames moves the whole word. */
function Strip({ s }: { s: FrameSession }) {
  const frame = useFrames((x) => x.frame)
  const range = useFrames((x) => x.range)
  const lines = useFrames((x) => x.lines)
  const lanes = lines.length > 0 || s.lip.lines.length > 0
  const wave = useWave(s, lanes)
  const [wd, setWd] = useState<{ ref: { layer: number; index: number; f0: number; f1: number }; mode: 'start' | 'move'; from: number; at: number } | null>(null)
  const drag = useRef<number | null>(null)
  const cur = useRef<HTMLButtonElement | null>(null)
  const edited = editedFrames(s)
  const keys = useFrames((x) => x.regionKeys)
  const keyed = new Set(keys.map((k) => k.frame))
  useEffect(() => { cur.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [frame])
  useEffect(() => { const up = () => { drag.current = null }; window.addEventListener('pointerup', up); return () => window.removeEventListener('pointerup', up) }, [])
  useEffect(() => {                                                                 // FB5: a word let go — its new frames sent
    if (!wd) return
    const up = () => {
      const [f0, f1] = dragWord(wd.ref, wd.mode, wd.at - wd.from, s.frames)
      setWd(null)
      if (f0 !== wd.ref.f0 || f1 !== wd.ref.f1) void useFrames.getState().moveWord(wd.ref.layer, wd.ref.index, f0, f1)
    }
    window.addEventListener('pointerup', up)
    return () => window.removeEventListener('pointerup', up)
  }, [wd, s.frames])
  const shown = (f: number) => {                                                   // the words as they lie now, the dragged one where it is dragged
    const w = wordAt(s, f)
    if (!wd) return w
    const [a, b] = dragWord(wd.ref, wd.mode, wd.at - wd.from, s.frames)
    if (f >= a && f < b) { const ln = s.lip.lines.find((x) => x.layer === wd.ref.layer)!; return { layer: wd.ref.layer, index: wd.ref.index, word: { ...ln.words[wd.ref.index], f0: a, f1: b }, start: f === a } }
    return w && !(w.layer === wd.ref.layer && w.index === wd.ref.index) ? w : null
  }
  return (
    <div className="fr-strip" data-testid="frames-strip" role="listbox" aria-label="the frames" onContextMenu={(e) => { e.preventDefault(); showMenu(e, STRIP_MENU) }}>
      {Array.from({ length: s.frames }, (_, i) => {
        const inRange = !!range && i >= range[0] && i <= range[1]
        const thumb = (
          <button key={i} ref={i === frame ? cur : undefined} type="button" role="option" aria-selected={i === frame} className={`fr-thumb${i === frame ? ' current' : ''}${inRange ? ' in-range' : ''}${edited.has(i) ? ' edited' : ''}${keyed.has(i) ? ' key' : ''}`} data-frame={i}
            title={`frame ${i} — drag across frames to pick a range`}
            onPointerDown={(e) => { if (e.button !== 0) return; drag.current = i; useFrames.getState().setPlaying(false); useFrames.getState().setRange(null); useFrames.getState().setFrame(i) }}
            onPointerEnter={() => { if (drag.current !== null && drag.current !== i) useFrames.getState().setRange(rangeOf(drag.current, i, s.frames)) }}>
            <img src={frameUrl(s, i, 'out', 96)} alt="" loading="lazy" draggable={false} style={{ aspectRatio: `${s.size[0]} / ${s.size[1]}` }} /><small>{i}</small>
          </button>
        )
        if (!lanes) return thumb
        const w = shown(i)
        return (
          <div key={i} className="fr-col" data-col={i} onPointerEnter={() => { if (wd) setWd({ ...wd, at: i }) }}>
            {thumb}
            <div className="fr-cell fr-wave" aria-hidden><span style={{ height: `${Math.round((wave?.[i] ?? 0) * 100)}%` }} /></div>
            <div className={`fr-cell fr-word${w ? ' on' : ''}${w?.start ? ' first' : ''}${w?.word.by === 'hand' ? ' hand' : ''}`} data-word={w?.start ? w.word.w : undefined}
              title={w ? `${w.word.w} — frames ${w.word.f0}–${w.word.f1 - 1}${w.word.by === 'hand' ? ' (placed by hand)' : ''}; drag its first frame to move its start, another to move the word` : undefined}
              onPointerDown={(e) => {
                if (e.button !== 0 || !w) return
                e.preventDefault()
                useFrames.getState().setPlaying(false)
                setWd({ ref: { layer: w.layer, index: w.index, f0: w.word.f0, f1: w.word.f1 }, mode: w.start ? 'start' : 'move', from: i, at: i })
              }}>
              {w?.start ? <span>{w.word.w}</span> : null}
            </div>
            {(() => { const sh = shapeAt(s, i), prev = i > 0 ? shapeAt(s, i - 1) : null; return (
              <div className={`fr-cell fr-mouth${sh ? ` on shape-${sh}` : ''}`} data-shape={sh ?? undefined} title={sh ? `the mouth: ${mouthLabel(sh)}` : 'no mouth shape'}
                onClick={() => useFrames.getState().setFrame(i)}>{sh && sh !== prev ? <span>{mouthLabel(sh)}</span> : null}</div>) })()}
          </div>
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
        <Help text="The frame as the list makes it now, under the paint, becomes an Edit document — every Edit tool on it, AI inpaint too; the frames before and after sit above it, hidden, to compare. In Edit, Put back into Frames brings it here: an entry of the list that stands for that frame, the bench's paint still over it." /></span></div>
    </div>
  )
}

/** FB4: make again here — the region (a box drawn at some frames, moving evenly between them) of the range picked (else the frame shown)
 *  made again by a model: Repair and Clean up with their words and strength, Face and Lip-sync with the person's face (theirs, or from a
 *  Bin picture) and, for Lip-sync, whose lines move the mouth. The frames read are the list's, under the paint. */
function RemakeSection({ s }: { s: FrameSession }) {
  const frame = useFrames((x) => x.frame)
  const range = useFrames((x) => x.range)
  const keys = useFrames((x) => x.regionKeys)
  const o = useFrames((x) => x.remakeOpts)
  const speakers = useFrames((x) => x.speakers)
  const tool = useFrames((x) => x.tool)
  const set = useFrames.getState().setRemake
  const r: [number, number] = range ?? [frame, frame]
  const face = o.preset === 'face' || o.preset === 'lipsync'
  useEffect(() => { if (o.preset === 'lipsync') void useFrames.getState().loadSpeakers() }, [o.preset, s.id])
  const { ref: dropRef, over } = useDropTarget((p) => onlyAssets(p) && p.items.length === 1 && p.items[0].media === 'image',
    (p) => set({ ref: { id: p.items[0].id, label: p.label ?? p.items[0].id, thumb: p.thumb } }),
    (p) => (onlyAssets(p) && p.items.length === 1 && p.items[0].media === 'image' ? { ok: true, label: 'Their face from this picture' } : { ok: false, reason: 'One picture of the character' }))
  const shownSpeaker = o.speaker && speakers.some((x) => x.id === o.speaker) ? o.speaker : speakers.length === 1 ? speakers[0].id : ''
  const short = face && r[1] - r[0] < 4
  return (
    <div className="d-insp-sec fr-remake" data-testid="frames-remake" data-preset={o.preset}>
      <div className="d-insp-h">Make again here <Help text="A model makes the region of the range again: draw the region with the Region tool (a box at one frame, another box at a later frame and the region moves between them). The frames it reads are the list's as they are now, under the paint; what comes back is laid inside the region only, fading in from its edge, and stands for those frames — switch it off in the list to see them as before. It runs as a job in the Queue, one at a time on the GPU." /></div>
      <div className="kv"><span>acts on</span><span data-acts={`${r[0]}-${r[1]}`}>{r[0] === r[1] ? `frame ${r[0]}` : `frames ${r[0]}–${r[1]}`}{short && <span className="hint"> · a face needs five frames or more</span>}</span></div>
      <div className="kv"><span>region</span><span data-keys={keys.map((k) => k.frame).join(',')}>
        {keys.length ? keys.map((k) => <span key={k.frame} className="fr-key"><button type="button" className="link" title="Show that frame" onClick={() => useFrames.getState().setFrame(k.frame)}>{k.frame}</button>
          <button type="button" className="quiet" aria-label={`Remove the box at frame ${k.frame}`} title="Remove this box" onClick={() => useFrames.getState().removeKey(k.frame)}>×</button></span>)
          : <span className="hint">none drawn</span>}
        {tool !== 'region' && <CommandButton id="frames.tool.region" text label="Draw" />}<CommandButton id="frames.region.clear" /></span></div>
      <label className="kv"><span>model</span><span><select aria-label="make again with" value={o.preset} onChange={(e) => { const p = e.target.value as RemakePreset; set({ preset: p, strength: passStrength(p) }) }}>
        {REMAKE_PRESETS.map((p) => <option key={p} value={p}>{passLabel(p)}</option>)}</select></span></label>
      {!face && <label className="kv"><span>strength</span><span><input type="number" aria-label="strength" min={0.02} max={0.9} step={0.01} value={o.strength}
        onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) set({ strength: Math.max(0.02, Math.min(0.9, n)) }) }} /></span></label>}
      <label className="kv"><span>words</span><span><input type="text" aria-label="words" placeholder={o.preset === 'repair' ? 'what fills the region' : 'optional'} maxLength={1000} value={o.words} onChange={(e) => set({ words: e.target.value })} /></span></label>
      {face && <div ref={dropRef} className={`kv face-ref${over ? ' drop-over' : ''}`} data-face-ref={o.ref?.id}>
        <span>face from</span><span>{o.ref ? <>{o.ref.thumb && <img className="face-ref-thumb" src={o.ref.thumb} alt="" />}{o.ref.label}
          <button type="button" className="quiet" title="Their own face instead" onClick={() => set({ ref: null })}>Clear</button></> : 'their own face'}
          <Help text="Drop a picture of the character from the Bin here and the face is made from it; else from their own face in the region at its first frame." /></span></div>}
      {o.preset === 'lipsync' && <>
        <label className="kv"><span>the lines of</span><span><select aria-label="whose lines" value={shownSpeaker} onChange={(e) => set({ speaker: e.target.value || null })}>
          {speakers.length !== 1 && <option value="">{speakers.length ? 'pick the speaker' : 'no line laid'}</option>}
          {speakers.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.lines} line{x.lines === 1 ? '' : 's'}</option>)}</select>
          <Help text="The speaker's lines as laid on the shot's lanes in Post, timed from the range's first frame." /></span></label>
        <label className="kv"><span>mouth</span><span><select aria-label="mouth" value={o.mouth} onChange={(e) => set({ mouth: e.target.value as 'head' | 'model' })}>
          <option value="head">the talking head</option><option value="model">the lip-sync model</option></select></span></label>
      </>}
      <label className="kv"><span>feather</span><span><input type="number" aria-label="feather" min={0} max={200} value={o.feather} onChange={(e) => { const n = Math.round(Number(e.target.value)); if (Number.isFinite(n)) set({ feather: Math.max(0, Math.min(200, n)) }) }} /> px
        <Help text="How far in from the region's edge the new frames fade in. Outside the region the frames stay exactly as they are." /></span></label>
      <label className="kv"><span>seed</span><span><input type="number" aria-label="seed" min={0} value={o.seed} onChange={(e) => { const n = Math.round(Number(e.target.value)); if (Number.isFinite(n)) set({ seed: Math.max(0, n) }) }} /></span></label>
      <div className="kv"><span /><span><CommandButton id="frames.remake" text label="Make again ▶" />{remaking(s) && <span className="hint"> · one with the model</span>}</span></div>
    </div>
  )
}

/** FB5: lip-sync frame by frame — the lines laid over the session; a line's words placed on its sound by the aligner, then moved by hand on
 *  the strip. */
function LipSection({ s }: { s: FrameSession }) {
  const lines = useFrames((x) => x.lines)
  const pick = useFrames((x) => x.lipLine)
  const why = useFrames((x) => x.aligner)
  const job = useFrames((x) => x.wordsJob)
  const running = useSession((x) => (job ? x.jobs[job] : undefined))
  useEffect(() => {                                                              // the words job landed: the session read again
    if (!job || !running || !['done', 'failed', 'cancelled'].includes(running.status)) return
    useFrames.setState({ wordsJob: null })
    void useFrames.getState().openSession(s.id)
  }, [job, running, s.id])
  const ln = lines.find((x) => x.layer === pick)
  const placed = s.lip.lines.find((x) => x.layer === pick)
  return (
    <div className="d-insp-sec fr-lip" data-testid="frames-lip">
      <div className="d-insp-h">Lip-sync <Help text="The lines laid on the shot's lanes in Post that play over these frames. Place the words: the line's words are put on its sound by a model (on the CPU, a job in the Queue). Under the strip the sound's waveform and the words: drag a word's first frame to move its start, or any other of its frames to move the word. A word you moved stays where you put it when the words are placed again." /></div>
      {lines.length ? <>
        <label className="kv"><span>line</span><span><select aria-label="the line" value={pick ?? ''} onChange={(e) => useFrames.getState().setLipLine(Number(e.target.value))}>
          {lines.map((x) => <option key={x.layer} value={x.layer}>{x.name ? `${x.name}: ` : ''}{x.text || '(no words)'} · {x.f0}–{x.f1 - 1}</option>)}</select></span></label>
        <div className="kv"><span>words</span><span data-placed={placed?.words.length ?? 0}>{placed?.words.length ? `${placed.words.length} on frames ${placed.words[0].f0}–${placed.words[placed.words.length - 1].f1 - 1}` : 'not placed'}
          <CommandButton id="frames.words.place" text label={job ? 'Placing…' : placed?.words.length ? 'Place again ▶' : 'Place the words ▶'} />
          {why ? <span className="hint" title={why}> · {why}</span> : null}{ln && !ln.text ? <span className="hint"> · the line has no words</span> : null}</span></div>
        <WordsRack />{/* D238: the aligner's rack */}
        <MouthRows s={s} chart={(ln?.chart ?? null) as { name: string; shapes: Record<string, string>; closeup: string } | null} />
      </> : <span className="hint">no line laid over these frames</span>}
    </div>
  )
}

/** FB5: the paste's size and nudge — made again with them, the paste over the same frames is replaced. */
function MouthFit() {
  const scale = useFrames((x) => x.mouthScale)
  const [dx, dy] = useFrames((x) => x.mouthOffset)
  const set = useFrames.getState().setMouthFit
  const num = (label: string, v: number, lo: number, hi: number, on: (n: number) => void) => (
    <input type="number" aria-label={label} min={lo} max={hi} value={v} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) on(Math.max(lo, Math.min(hi, n))) }} />)
  return (
    <div className="kv fr-mouth-fit"><span>fit</span><span>size {num('mouth size', Math.round(scale * 100), 30, 300, (n) => set({ mouthScale: n / 100 }))} %
      · move {num('mouth right', dx, -200, 200, (n) => set({ mouthOffset: [n, dy] }))}{num('mouth down', dy, -200, 200, (n) => set({ mouthOffset: [dx, n] }))} px
      <Help text="Where the pasted mouth lands: its size against the region's cut, and a nudge right and down from where her lips were found. Make the mouth again: the paste over the same frames is replaced." /></span></div>
  )
}

/** FB5: the mouth lane's controls — proposed from the words, a shape set on the range (the speaker's chart pictures on the buttons), slipped
 *  against the sound; then the mouth made over the range inside the head's region, one of the three ways (D223). */
function MouthRows({ s, chart }: { s: FrameSession; chart: { name: string; shapes: Record<string, string>; closeup: string } | null }) {
  const way = useFrames((x) => x.mouthWay)
  const mm = useSession((x) => (x.capabilities?.experimental as { mouth_model?: { available: boolean; why: string | null } } | undefined)?.mouth_model)
  const ways = MOUTH_WAYS.filter((w) => w.way !== 'model' || mm?.available)          // T8: LatentSync only where this build offers it
  useEffect(() => { if (way === 'model' && !mm?.available) useFrames.getState().setMouthWay('2d') }, [way, mm?.available])
  const frame = useFrames((x) => x.frame)
  const range = useFrames((x) => x.range)
  const keys = useFrames((x) => x.regionKeys)
  const r: [number, number] = range ?? [frame, frame]
  const set = s.lip.shapes.filter(Boolean).length
  return <>
    <div className="kv"><span>mouth</span><span data-shapes={set}>{set ? `${set} frames with a shape` : 'no shape yet'}<CommandButton id="frames.mouth.propose" text label="Propose ▶" />
      <CommandButton id="frames.mouth.earlier" /><CommandButton id="frames.mouth.later" /></span></div>
    <div className="kv"><span>set {r[0] === r[1] ? `frame ${r[0]}` : `${r[0]}–${r[1]}`}</span><span className="fr-shapes" data-testid="frames-shapes">
      {SHAPES.map((m) => {
        const pic = chart?.shapes[m.key] ?? (m.key === 'rest' ? chart?.closeup : undefined)
        return <span key={m.key} className="fr-shape" data-shape={m.key}>{pic && <img src={api.thumbUrl(pic, 256)} alt="" />}<CommandButton id={`frames.mouth.shape.${m.key}`} text label={m.label} /></span>
      })}<CommandButton id="frames.mouth.clear" text label="none" /></span></div>
    <div className="kv"><span>chart</span><span>{chart ? `${chart.name}'s · ${Object.keys(chart.shapes).length} of ${SHAPES.length} shapes` : <span className="hint">the speaker has no mouth chart yet — World › Make</span>}</span></div>
    <label className="kv"><span>make it by</span><span><select aria-label="the way" value={way} onChange={(e) => useFrames.getState().setMouthWay(e.target.value as MouthWay)}>
      {ways.map((x) => <option key={x.way} value={x.way}>{x.label}</option>)}</select>
      <Help text="Over the range picked, inside the head's region (draw it round the head with the Region tool, as the close-up was cut). Paste: the chart's mouths laid on the frames by the lane, at once, exact but flat. The head made again following the lane: Wan Animate's head with the chart's mouths as its face (a job). LatentSync: the lip-sync model from the line's sound (a job)." /></span></label>
    {way === '2d' && <MouthFit />}
    <div className="kv"><span /><span><CommandButton id="frames.mouth.make" text label="Make the mouth ▶" />{!keys.length && <span className="hint"> · draw the head's region first</span>}</span></div>
  </>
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
        <div className="kv"><span>written</span><span data-written={s.written_to ?? ''}>{s.written_to ? `${FROM[s.source.kind]?.[1] ?? 'written'} · ${s.writes}×` : 'not yet'}</span></div>
      </div>
      {s.state === 'ready' && <ToolSection s={s} />}
      {s.state === 'ready' && <FramesSection s={s} />}
      {s.state === 'ready' && <RemakeSection s={s} />}
      {s.state === 'ready' && <LipSection s={s} />}
      <div className="d-insp-sec" data-testid="frames-edits">
        <div className="d-insp-h">Edits <Help text="The changes made on this session's frames, newest last: each lasts its frames, each switched on or off on its own (the frames it touched rendered again), each removable. Written back, the frames are as the list makes them." /></div>
        {s.edits.length ? <ul className="fr-edits">{s.edits.map((e, i) => {
          const fs = e.frames ?? []
          const busyRemake = e.kind === 'remake' && ['queued', 'running'].includes(String(e.data?.status))
          return (
            <li key={e.id} className={`fr-edit${e.on ? '' : ' off'}`} data-edit={e.id} data-kind={e.kind}>
              <input type="checkbox" aria-label={`edit ${i + 1} on`} checked={e.on} disabled={busyRemake} onChange={(x) => void useFrames.getState().switchEdit(e.id, x.target.checked)} />
              <button type="button" className="link" title="Show its first frame" onClick={() => useFrames.getState().setFrame(fs[0] ?? 0)}>{EDIT_LABEL[e.kind] ?? e.kind} · {fs[0] === fs[1] ? `frame ${fs[0]}` : `${fs[0]}–${fs[1]}`}{editNote(e)}</button>
              <button type="button" className="quiet danger" title="Remove the edit (its frames rendered again without it)" aria-label="Remove the edit" disabled={busyRemake} onClick={() => void useFrames.getState().removeEdit(e.id)}>×</button>
              {e.kind === 'remake' && e.data?.status === 'failed' && <span className="error fr-why" title={String(e.data?.error ?? '')}>{String(e.data?.error ?? '')}</span>}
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

/** D238: the word aligner's rack — the words placed earlier than it says by (FramesWords.bias_ms); kept for the session, sent with Place the words. */
function WordsRack() {
  const params = useSession((s) => s.capabilities?.params?.frames_words)
  const bias = useFrames((s) => s.wordsBias)
  return <Rack testId="words-rack" title="the aligner's calculation" params={params} groups={[['the words', ['bias_ms']]]} values={{ bias_ms: bias ?? undefined }} editable
    onChange={(_k, v) => { if (typeof v === 'number') useFrames.getState().setWordsBias(v) }} onReset={() => useFrames.getState().setWordsBias(null)}
    help="The aligner (S2V's wav2vec2) fires a little after each word starts: the words are placed this much earlier (65 ms, E82). Used by the next Place the words." />
}
