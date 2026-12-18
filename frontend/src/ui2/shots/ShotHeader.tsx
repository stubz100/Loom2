// U4 (D157, proto01_UI2 04 §2.1) → RS5 (D197, proto02 01 §6): the shot's ledger in Shots — read-only: the shot and its version, the description,
// the lines, the scene (its stage, the shot's camera, its frames), the cast standing on it (a click opens one in World), the performance, the
// final and the animatic, each with the way to Clay where it is made; *Open in Clay ▸*. Every editor of a shot is Clay's bench (RS4).
import { useEffect, useState } from 'react'
import { CommandButton, MenuButton } from '../../frame/CommandButton'
import type { MenuItem } from '../../frame/commands'
import { stillFromBin } from '../forShot'
import { Help } from '../../frame/Help'
import { navigate } from '../../frame/router'
import { useStory } from '../../suites/story/storyStore'
import { lineVoiceStale } from '../../suites/story/board'
import { lineSpans, linesOutlast } from '../../suites/stage/tracks'
import { useWorld } from '../world/worldStore'
import { api } from '../../api/client'
import { animaticState, castOf, useRouteRows, useShotStage, type CastMember } from './scene'
import { METHOD_LABEL, newestFinal, recordInClay, useShots } from './shotsStore'
import type { Shot, ShotVersion } from '../../api/types'

/** A cast member's World page (its class's rail, the entity and the version the stage wears). */
function openInWorld(m: CastMember): void {
  if (!m.profile) return
  navigate({ suite: 'generate' })                                          // World's Make; the layer follows
  useWorld.getState().pick(m.profile, m.version)
}

/** RS3 (D197 Q2b): a shot is its scene — its frames are the scene's range, set on Clay's timeline; here they are said. A final version made
 *  before RS3 with a range of its own says that one. */
export function RangeField({ start, end, fps, whole }: { start: number; end: number; fps: number; whole: boolean }) {
  return (
    <span className="s-range" data-testid="shots-range" title={whole ? "the scene's frames — set them on Clay's timeline" : 'this final version\'s own range (made before a shot was its scene)'}>
      <span className="w-val">frames {start}–{end} · {((end - start + 1) / fps).toFixed(1)} s{whole ? '' : ' · its own'}</span>
    </span>
  )
}

/** C3 (D181, 04 §4.3–4.4; Q6): the animatic row — ▶ plays it here, its frames, when it was recorded, current or stale since the scene
 *  changed; Record ▸ (again) opens the scene in Clay's Record mode. */
function AnimaticRow({ a, stage, open }: { a: NonNullable<ShotVersion['animatic']> | null; stage: { id: string; revision: number } | null; open: boolean }) {
  const [playing, setPlaying] = useState(false)
  const state = animaticState(a, stage)
  const when = a ? new Date(a.recorded_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''
  return (
    <span className="s-animatic" data-testid="shots-animatic" data-state={state}>
      {a ? <>
        <button className="link" disabled={!a.asset_id} title={playing ? 'Stop' : 'Play the animatic here'} onClick={() => setPlaying(!playing)}>{playing ? '■' : '▶'} {a.frames} frames</button>
        <span className="w-val">· recorded {when} · </span><span className={state === 'stale' ? 's-stale' : 'w-val'}>{state === 'stale' ? 'stale since the scene changed' : 'current'}</span>
      </> : <span className="w-val">none yet</span>}
      {open && <button className="link" onClick={() => void recordInClay()} title="Clay's Record mode on the shot's scene: Record ▶ writes the animatic">{a ? 'Record again ▸' : 'Record ▸'}</button>}
      {playing && a?.asset_id && <video className="s-animatic-player" src={api.assetUrl(a.asset_id)} controls autoPlay loop />}
    </span>
  )
}

/** C4 (D181, 04 §4.4; Q8): the ledger's *performance* row — the method (▾ sets it), the take in use with its identity, what the final owes;
 *  Perform ▶ with its minutes, takes ▸ (the Performance level, its editor beneath). */
function PerformanceRow({ v }: { v: ShotVersion }) {
  const clip = useStory((st) => (v.clip_id ? st.clipsById[v.clip_id] : undefined))
  const owed = useShots((x) => x.owed)
  const method = (v.method ?? 'layered') as keyof typeof METHOD_LABEL
  const ident = clip?.identity && typeof (clip.identity as { mean?: unknown }).mean === 'number' ? ` · identity ${((clip.identity as { mean: number }).mean).toFixed(2)}` : ''
  const take = clip ? `${clip.model_id === 'composition' ? 'the render' : 'take'} · ${clip.frames} f at ${clip.fps} fps${ident}` : v.clip_id ? 'a take' : 'no take yet'
  return (
    <span className="s-ledger" data-testid="shots-row-performance" data-method={method}>
      <span className="w-val">{METHOD_LABEL[method]} · {take}{owed?.queued ? ` · ${owed.queued} owed` : ''}</span>
      <button className="link" onClick={() => useShots.getState().setLevel('performance')} title="The shot's Draft in Clay: its starter, its ways, the takes">open in Draft ▸</button>
    </span>
  )
}

/** C4 (04 §4.4): the ledger's *final* row — the shot's newest final (its layers, its assembly), the render as the shot's clip, marked or
 *  not; open in Post ▸ (PO0, D204). */
function FinalRow({ s, v }: { s: Shot; v: ShotVersion }) {
  const finals = useStory((st) => st.boardFinals)
  const clip = useStory((st) => (v.clip_id ? st.clipsById[v.clip_id] : undefined))
  const f = newestFinal(finals as { id: string; shot_id?: string | null; shot_version?: string | null; created_at: string; revision?: number; layers: { status: string }[]; clip_id: string | null; assembled_at?: string | null }[], s.id, v.id)
  const rendered = clip && clip.model_id === 'composition' ? `rendered ${new Date(clip.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ${clip.w}×${clip.h}` : null
  const fact = rendered ?? (f ? (f.clip_id ? 'assembled, not rendered' : `${f.layers.filter((l) => l.status === 'done').length} / ${f.layers.length} layers`) : 'no final yet')
  const marked = v.state === 'final'
  return (
    <span className="s-ledger" data-testid="shots-row-final" data-state={marked ? 'marked' : rendered ? 'rendered' : f ? 'made' : 'none'}>
      <span className="w-val">{fact} · {marked ? 'marked final ✓' : 'not marked'}</span>
      <button className="link" onClick={() => useShots.getState().setLevel('final')} title={f ? "The shot's Post: the composition's layers, blends and mattes; Render the finished shot ▶, Mark final" : "Post — Clay › Draft makes the shot's draft first"}>{f ? 'open in Post ▸' : 'Post ▸'}</button>
    </span>
  )
}

export function ShotHeader() {
  const s = useStory((st) => st.shot())
  const v = useStory((st) => st.shotVersion())
  const node = useStory((st) => { const sh = st.shot(); return sh?.owner_node ? st.flowNodes[sh.owner_node] : undefined })
  const profiles = useStory((st) => st.profiles)
  const route = useRouteRows()
  const stage = useShotStage(v?.stage_id ?? null)
  const secs = useStory((st) => st.audioSecs)
  useEffect(() => { const ids = (node?.lines ?? []).map((l) => l.audio_asset_id).filter((x): x is string => !!x); if (ids.length) void useStory.getState().loadAudioSecs(ids) }, [node])
  if (!s || !v) return <div className="w-head"><span className="w-empty">Pick a shot on the storyboard, or make one</span></div>
  const r = route.find((x) => x.shot.id === s.id)
  const shotMenu = (): MenuItem[] => route.map((x) => ({ label: `${x.n} · ${x.label}`, checked: x.shot.id === s.id, run: () => useShots.getState().open(x.shot.id) }))
  const cam = stage?.cameras.find((c) => c.id === v.camera_id)
  const cast = stage ? castOf(stage, profiles) : []
  const range = (v.range ?? stage?.range) as { start: number; end: number } | undefined
  const fps = stage?.fps ?? 24
  const need = range && node ? linesOutlast(lineSpans(node.lines, secs, range.start, fps), range) : null
  const who = (id: string | null) => (id ? profiles.find((p) => p.id === id)?.name ?? 'someone' : 'narrator')
  const lines = (node?.lines ?? []).filter((l) => l.text.trim())
  return (
    <div className="w-head s-ledger-head" data-testid="shots-header">
      <div className="w-head-row"><MenuButton label={r ? `${r.n} · ${r.label}` : node?.title || s.name} items={shotMenu} text />
        {v.state === 'final' && <span className="badge" title="The shot is marked final in Post">final</span>}
        <span className="spacer" /><CommandButton id="shots.copy" text label="Copy to…" /><CommandButton id="shots.openInClay" text label="Open in Clay ▸" className="primary" /></div>
      <div className="w-field"><span>description</span><span className="w-val s-desc" data-testid="shots-description">{node?.text?.trim() || 'none yet'}</span></div>
      <div className="w-field"><span>lines</span>
        {lines.length ? <ol className="s-line-list" data-testid="shots-lines">{lines.map((l, i) => (
          <li key={i} data-voiced={l.audio_asset_id ? (lineVoiceStale(l) ? 'stale' : 'yes') : 'no'}><b>{who(l.speaker)}</b> {l.text}</li>))}</ol>
          : <span className="w-val">none yet</span>}</div>
      <div className="w-field"><span>scene</span>
        {v.stage_id ? <span className="s-scene" data-testid="shots-scene">
          <span className="w-val">{stage?.name ?? 'the stage'} · {cam?.name ?? 'no camera'}</span>
          {range && stage && <RangeField start={range.start} end={range.end} fps={stage.fps} whole={!v.range} />}
          {need !== null && range && <span className="s-outlast" data-testid="shots-outlast">the lines run {((need - range.start + 1) / fps).toFixed(1)} s, the shot {((range.end - range.start + 1) / fps).toFixed(1)} s — extend it in Clay</span>}
        </span> : <span className="w-val">no scene yet</span>}
      </div>
      {stage && <div className="w-field"><span>cast <Help text="What stands on the shot's scene, from World; one not ready for Clay says what it lacks — a click opens it in World." /></span>
        <span className="s-cast" data-testid="shots-cast">{cast.length ? cast.map((m) => (
          <button key={m.id} className={`s-member${m.owed ? ' owed' : ''}`} disabled={!m.profile} title={m.profile ? `${m.line} — open in World` : m.line} onClick={() => openInWorld(m)}>
            {m.name}{m.owed ? <span className="s-owed"> · {m.line}</span> : m.profile ? null : <span className="s-owed"> · unbound</span>}
          </button>)) : <span className="w-val">nobody yet</span>}
        </span>
      </div>}
      <div className="w-field"><span>still <Help text="The shot's one picture a clip can start from (Draft's From a still). Made from its clay in Clay › Still, from words, or any picture of the Bin given to it (right-click ▸ For a shot)." /></span>
        <span className="w-val" data-testid="shots-still" data-from={stillFromBin(v) ? 'bin' : v.frame_asset_id ? 'made' : 'none'}>{!v.frame_asset_id ? 'none yet' : stillFromBin(v) ? 'from the Bin — not of its clay' : 'made for it'}</span></div>
      {v.stage_id && <div className="w-field"><span>draft <Help text="How the moving picture is made — the method, the take in use and what the final still owes. Clay › Draft makes it." /></span>
        <PerformanceRow v={v} /></div>}
      {v.stage_id && <div className="w-field"><span>post <Help text="The shot's Post — its layers, its assembly, its render — and whether the shot is marked final (the Flow and the Episode bind its clip). Post marks it." /></span>
        <FinalRow s={s} v={v} /></div>}
      {v.stage_id && <div className="w-field"><span>animatic <Help text="The scene's lit clay through the shot's camera, recorded in Clay's Record mode. Stale: the scene changed since it was recorded." /></span>
        <AnimaticRow a={v.animatic ?? null} stage={stage ? { id: stage.id, revision: stage.revision } : null} open={v.state === 'open'} /></div>}
    </div>
  )
}
