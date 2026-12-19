// D121 (proto01_animate 26 §5.4) → PO0 (D204, proto02 08 §3): the compositor's parts, placed by the Post layer (ui2/post/PostLayer.tsx) —
// the column (Shot · Voice and lip-sync · Output), the strip (the composition's verbs), the viewer (FinalViewer: the composition's frames,
// its transport and the timeline whose lanes are the layer stack), the Inspector (the picked layer, FinalEditor.LayerInspector) and the foot
// (Render the finished shot ▶). The Shot section opens a final of the shot; Output says what was rendered and from which revision. Keys:
// Final's reach (animateCommands.ts) — its own commands and the one transport (the composition's here).
import { useEffect, useState } from 'react'
import { command, handleKeysAt, isEnabled, markUsed, runCommand } from '../../frame/commands'
import { useStory } from '../story/storyStore'
import { http, unwrap } from '../../api/client'
import { inField } from '../../frame/fieldKeys'
import { CommandButton } from '../../frame/CommandButton'
import { Help } from '../../frame/Help'
import { askConfirm, useSession } from '../../store/session'
import { deliveryRate, postOf, rendering, useFinals, useFinalsPoll } from '../stage/finalShot'
import type { Final } from '../../api/types'
import { RenderSettingsBlock } from './RenderSettingsBlock'
import { useStage } from '../stage/stageStore'
import { AnimColumn, Sec } from './column'
import { postSize, useComposition } from './compositionStore'
import { LayerVerbs } from './FinalEditor'
import { MatchTo } from './Effects'
export { FinalViewer } from './FinalViewer'
export { LayerInspector, LayerProperties } from './FinalEditor'
import { LayerProperties } from './FinalEditor'
import { Pane } from '../../frame/Properties'
import './animate.css'
import { registerKeyHost } from '../../frame/keyHosts'

const FINAL_SECTIONS = ['shot', 'colour', 'voice', 'history'] as const        // K9d (D217): the Output is Properties' Output tab

/** PO1a (D204, proto02 08 §7.3): the draft the Post is built on — a take of the shot, or its layered build — and, when Clay has a newer
 *  take in use, *Bring the new take in ▶*: the same Post, the footage replaced in place, every edit and layer above kept; the steps made on
 *  the old frames (a pass's takes, a processing layer) marked stale, never deleted or run by themselves. */
function DraftLine() {
  const final = useComposition((s) => s.final)
  const comp = useComposition((s) => s.comp)
  const busy = useComposition((s) => s.busy)
  const take = useStory((s) => s.shotVersion()?.clip_id ?? null)
  const [kind, setKind] = useState<{ id: string; model: string } | null>(null)
  useEffect(() => {
    if (!take) return
    let live = true
    void unwrap(http.GET('/clips/{clip_id}', { params: { path: { clip_id: take } } })).then((c) => { if (live) setKind({ id: take, model: c.model_id }) }).catch(() => undefined)
    return () => { live = false }
  }, [take])
  if (!final || !comp) return null
  const from = (final as { from_clip?: string | null }).from_clip ?? null
  const graph = (final as { from_graph?: string | null }).from_graph ?? null
  if (graph) return <GraphDraftLine />                                                              // K4d: a final written from the Post graph
  const newer = !!from && !!take && take !== from && kind?.id === take && kind.model !== 'composition'   // a render of this Post is no draft
  const assembled = (final as { assembled_at?: string | null }).assembled_at ?? null
  const rebuilt = !from && !!assembled && assembled !== comp.assembled_at                           // PO1b: the layered build assembled again
  const owing = !from && !assembled && (final as { draft_rev?: number }).draft_rev                  // … being made again in Clay
  const stale = (final.layers.flatMap((l) => (l as { takes?: { stale?: boolean }[] }).takes ?? []).filter((t) => t.stale).length)
    + Object.values(comp.processing_stale ?? {}).filter(Boolean).length
  const convertible = !!(final as { shot_id?: string | null }).shot_id
  return (
    <div className="final-draft" data-testid="post-draft" data-newer={newer || rebuilt ? 'true' : undefined}>
      <div className="kv"><span>draft</span><span>{from ? 'the take' : 'the layered build'} · {final.frames} f @ {final.rate} · {final.size.w}×{final.size.h}
        <Help text="What Clay made for the shot — its take in use, or the layered build (plate, figures, shadows) — the bottom of the Post's stack. Post never changes Clay; a newer draft is brought in here, in place." /></span></div>
      {newer && <div className="kv final-draft-newer"><span>Clay</span><span>a newer take is in use
        <button type="button" className="primary" data-redraft disabled={busy} title="The shot's take in use as the draft — in place: the edits on the footage and every layer above it kept; the steps made on the old frames marked stale"
          onClick={() => void useComposition.getState().redraft(take)}>Bring the new take in ▶</button></span></div>}
      {rebuilt && <div className="kv final-draft-newer"><span>Clay</span><span>the layers were made again
        <button type="button" className="primary" data-redraft disabled={busy} title="The rebuilt layers into this Post — in place: each layer's footage replaced (its edits kept), a new figure added over her matte, a layer gone taken out; the steps made on the old frames marked stale"
          onClick={() => void useComposition.getState().redraft()}>Bring the new build in ▶</button></span></div>}
      {!!owing && <div className="kv"><span>Clay</span><span className="hint" data-owing>the layers are being made again — assemble them in Clay</span></div>}
      {stale > 0 && <div className="kv"><span>stale</span><span className="stale" data-stale-steps={stale}>{stale} step{stale === 1 ? '' : 's'} made on an earlier draft</span></div>}
      {convertible && <div className="kv"><span>graph</span><span>made before the graphs <CommandButton id="post.makeGraph" text />
        <Help text="Offered, never forced: this Post opens as it is. Made a graph, its steps become nodes of the shot's Post graph (nothing run again) and the composition stays the same file." /></span></div>}
    </div>
  )
}

/** K4d: a final written from the Post graph — its steps over the draft; the graph moved on (a new take of a step, the draft rendered again, a
 *  step added or gone): written again in place. */
function GraphDraftLine() {
  const final = useComposition((s) => s.final)
  const comp = useComposition((s) => s.comp)
  const busy = useComposition((s) => s.busy)
  if (!final || !comp) return null
  const kept = !!(final as { draft_kept?: boolean }).draft_kept
  const steps = final.layers.filter((l) => l.kind === 'step' && l.id !== 'draft').length
  const behind = comp.graph_behind ?? []
  const stale = final.layers.filter((l) => (l as { state?: string | null }).state === 'stale').length
  return (
    <div className="final-draft" data-testid="post-draft" data-graph="true" data-newer={behind.length ? 'true' : undefined}>
      <div className="kv"><span>draft</span><span>the Post graph · {steps} step{steps === 1 ? '' : 's'} · {final.frames} f @ {final.rate} · {final.size.w}×{final.size.h}
        <Help text="Written from the shot's Post graph: the draft at the bottom, a layer per step above it, each showing its node's frames where the graph keeps them (nothing copied). Written again, each layer keeps its edits." /></span></div>
      {kept && <div className="kv" data-kept="true"><span>bottom</span><span>the layers from before <CommandButton id="post.graph.useDraft" text />
        <Help text="Made a graph from a Post made before the graphs: its draft is still the layers it had, with their edits. The draft graph's output can take their place; Clay's changes then come in here." /></span></div>}
      {behind.length > 0 && <div className="kv final-draft-newer"><span>graph</span><span data-behind={behind.length}>{behind.length} changed
        <button type="button" className="primary" data-redraft disabled={busy} title="The Post graph as it stands into this composition — in place: each layer pointed at its node's frames now (its edits kept), a step added or gone followed"
          onClick={() => void import('../../ui2/post/postStore').then((m) => m.composeFromGraph())}>Write it again ▶</button></span></div>}
      {stale > 0 && <div className="kv"><span>stale</span><span className="stale" data-stale-steps={stale}>{stale} step{stale === 1 ? '' : 's'} made on an earlier draft</span></div>}
    </div>
  )
}

/** The shot's Post (PO1: one per shot) and, folded, its older finals (PO1c, D205: made before PO1 or for a retired version) — each
 *  openable, an older one removable. */
function FinalPicker() {
  const current = useStage((s) => s.current)
  const finals = useFinals((s) => s.finals)
  const comps = useFinals((s) => s.compositions)
  const open = useComposition((s) => s.finalId)
  const shot = useStory((s) => s.shotId)
  const version = useStory((s) => s.shotVersion()?.id ?? null)
  useFinalsPoll(current?.id)                                                                   // a render's clip lands (one poll for every view of the finals)
  if (!shot) return <span className="hint">No shot open.</span>
  const { post, older } = postOf(finals, comps, shot, version)
  const remove = (f: Final) => void askConfirm({ title: `Remove ${f.name}?`, okLabel: 'Remove', danger: true,
    text: "This older final's folder goes — its layers, their takes and its composition. The shot's Post is not touched; a clip it rendered stays in the Bin." })
    .then((ok) => { if (ok) void useFinals.getState().remove(f.id) })
  const row = (f: Final, old: boolean) => {
    const c = comps[f.id] ?? null
    const on = open === f.id
    return (
      <div key={f.id} className={`final-pick${on ? ' active' : ''}`} data-pick={f.id} data-older={old ? 'true' : undefined}>
        <span className="name">{f.name}</span>
        <span className="meta">{f.frames} f @ {f.rate} · {c ? `revision ${c.revision}${c.stale ? ' · stale' : ''}` : f.assembled_at || f.from_clip ? 'no composition yet' : 'not assembled'}</span>
        {c ? <button type="button" className={on ? 'quiet' : ''} disabled={on} onClick={() => useFinals.getState().openFinal(f.id)} title={on ? 'Open here' : `${f.name}'s composition in the viewer`}>{on ? 'open' : 'Open'}</button>
          : f.assembled_at ? <button type="button" onClick={() => void useFinals.getState().compose(f.id)} title="An EffectCraft composition beside the final: the shot to finish here">Make the composition</button> : null}
        {old && <button type="button" className="quiet danger" data-remove disabled={on} title={on ? 'Open in the viewer — open the Post first' : 'Remove this older final (asks first)'} onClick={() => remove(f)}>Remove…</button>}
      </div>
    )
  }
  return (
    <div className="final-picker">
      {current && !post && !older.length && <span className="hint">No draft made yet <Help text="Clay › Draft makes the shot's draft: pick a starter there (One pass, From a still, From keys, Layered …) and Render the stale ▶; its output comes here." /> <CommandButton id="post.toClay" text label="Clay › Draft ▸" /></span>}{/* WF9: the door to where it is made */}
      {post && row(post, false)}
      {older.length > 0 && <details className="final-older" data-testid="post-older" open={older.some((f) => f.id === open) || undefined}>
        <summary>older finals ({older.length}) <Help text="Finals the shot collected before it had one Post (PO1), or made for a version no longer in use. Open one to look or copy from it; Remove takes it away. The Post above is the shot's." /></summary>
        {older.map((f) => row(f, true))}
      </details>}
    </div>
  )
}

/** U6c (04 §5): the shot's voice — its lines on their lanes (*Lay the lines*: every voiced line not there yet, one after another), and
 *  lip-sync per speaking character: the Lip-sync pass over that character's layer (Passes has its settings), on when the take in use is one. */
function VoiceSection() {
  const comp = useComposition((s) => s.comp)
  const final = useComposition((s) => s.final)
  const busy = useComposition((s) => s.busy)
  const [lines, setLines] = useState<number | null>(null)
  const fid = useComposition((s) => s.finalId)
  useEffect(() => { let live = true; void useComposition.getState().loadLines().then((x) => { if (live) setLines(x.length) }); return () => { live = false } }, [fid, comp?.revision])
  if (!comp || !final) return <span className="hint">No final open.</span>
  const audio = comp.audio ?? []
  const speakers = final.layers.filter((l) => l.kind === 'figure' && audio.some((a) => a.final_layer === l.id))
  const lipsynced = (lid: string) => { const l = final.layers.find((x) => x.id === lid) as unknown as { source?: string | null; takes?: { id: string; preset: string }[] }
    return (l?.takes ?? []).some((t) => t.id === l?.source && t.preset === 'lipsync') }
  const sync = async (lid: string) => {
    const c = useComposition.getState()
    c.setScope('layer'); c.setPass('lipsync')
    await c.runPass(lid)
  }
  return (
    <div className="final-voice" data-testid="final-voice">
      <div className="kv"><span>lines</span><span>{audio.length} on the lanes{lines !== null && lines > audio.length ? ` · ${lines - audio.length} voiced, not laid` : ''}
        {lines !== null && lines > audio.length && <button type="button" className="quiet" disabled={busy} onClick={() => void useComposition.getState().layLines()}>Lay the lines</button>}</span></div>
      {speakers.length ? speakers.map((l) => (
        <div key={l.id} className="kv" data-speaker={l.id}><span>{l.name}</span><span>{lipsynced(l.id) ? 'lip-synced ✓' : 'not lip-synced'}
          <button type="button" className="quiet" disabled={busy} title="The Lip-sync pass over this character's layer — its lines drive the mouth (Passes has the settings)" onClick={() => void sync(l.id)}>{lipsynced(l.id) ? 'Again ▶' : 'Lip-sync ▶'}</button></span></div>))
        : audio.some((x) => x.speaker) ? <span className="hint">On no character layer · Lip-sync over everything below <Help text="On a take or a graph's final the lines sit on no character's layer: pick the footage, Passes › Everything below › Lip-sync, then click the speaker's head on the frame." /></span>
        : <span className="hint">No line on a character's layer yet.</span>}
    </div>
  )
}

/** PO6 (F10, proto02 08 §7.18): the shot's colour — its grade (the Colour layer: Lumetri's look, LUT and basic correction in Effects)
 *  and a match to another shot (a Levels on the Colour layer). */
function ColourSection() {
  const comp = useComposition((s) => s.comp)
  const colour = useComposition((s) => s.colourLayer())
  if (!comp) return <span className="hint">No final open.</span>
  return (
    <div className="final-colour" data-testid="final-colour">
      <div className="kv"><span>grade</span><span data-grade>{colour ? `the Colour layer${colour.switches.video ? '' : ' · hidden'}` : 'none yet'}
        <button type="button" className="quiet" data-grade-shot title={command('anim.final.grade')?.hint} onClick={() => runCommand('anim.final.grade')}>{colour ? 'Open ▶' : 'Grade the shot ▶'}</button></span></div>
      {colour && <div className="kv"><span>match</span><MatchTo /></div>}
    </div>
  )
}

/** What the open final renders to, and from which revision; Play and Make the composition again. */
function OutputSection() {
  const fid = useComposition((s) => s.finalId)
  const final = useComposition((s) => s.final)
  const own = useComposition((s) => s.comp)
  const polled = useFinals((s) => (fid ? s.compositions[fid] ?? null : null))          // the poll sees the render's clip land
  const f = useFinals((s) => s.finals.find((x) => x.id === fid))
  useSession((s) => s.jobs)                                                            // re-render as the render job moves
  const scene = useStage((s) => s.current)                                             // RS6e: the shot's scene — its rate is the delivery's
  if (!fid || !final) return <span className="hint">No final open.</span>
  const comp = polled ?? own
  const grown = own?.size ?? comp?.size ?? null                                       // D206: the Post grown for Detail (the open one first)
  const busy = rendering(fid)
  return (
    <div className="final-output" data-output={fid}>
      <div className="kv"><span>made</span><span>{final.frames} frames at {final.rate} fps · {final.size.w}×{final.size.h}</span></div>
      {grown && <div className="kv" data-post-size><span>the Post <Help text="Grown for Detail (D206): the composition at this size, every layer scaled with it; it renders at this size." /></span><span>{grown.w}×{grown.h}</span></div>}
      {f && <div className="kv" data-delivery><span>delivered <Help text="The finished shot's rate is the shot's (its scene's) unless the rate below names another; RIFE conforms the final to it when they differ. Its size is the size it was made at — the scene's size is the frame it was framed in (an upscale is a pass of its own)." /></span>
        <span>{deliveryRate(f, scene)} fps{deliveryRate(f, scene) !== final.rate ? ` (RIFE from ${final.rate})` : ''} · {postSize(final, own).w}×{postSize(final, own).h}{scene && scene.id === f.stage_id && (scene.size.w !== postSize(final, own).w || scene.size.h !== postSize(final, own).h) ? ` · the scene is ${scene.size.w}×${scene.size.h}` : ''}</span></div>}
      <div className="kv"><span>composition</span><span>{comp ? `revision ${comp.revision}${comp.stale ? ' · stale: the final changed' : ''}` : 'none'}</span></div>
      <div className="kv"><span>render</span><span data-render-state>{busy ? 'rendering…' : comp?.clip_id ? `rendered at revision ${comp.rendered_revision}` : 'not rendered yet'}
        <Help text="effectcraft-cli renders the composition on the CPU with the settings below (RIFE to the delivery rate when it differs); the clip becomes the final's and a take on its shot." /></span></div>
      {f && <RenderSettingsBlock f={f} />}
      <div className="verbs">
        {f?.clip_id && <button type="button" className="quiet" data-play onClick={() => useFinals.getState().play(fid)} title="The final's clip in the Performance player">Play ▶</button>}
        {f?.assembled_at && <button type="button" className="quiet" onClick={() => void useFinals.getState().compose(fid)} title="Write the composition afresh from the layers and the assembly (the edits are dropped)">Make the composition again</button>}
      </div>
    </div>
  )
}

/** PO2d (D204, proto02 08 S5): the composition's snapshots — kept before every rebuild (a new draft brought in, the layers made again, the
 *  composition made again, a restore) and by hand; Restore… brings one back (the one there now kept first). The footage stays as it is. */
function HistorySection() {
  const fid = useComposition((s) => s.finalId)
  const rev = useComposition((s) => s.comp?.revision)
  const snaps = useComposition((s) => s.snapshots)
  const busy = useComposition((s) => s.busy)
  useEffect(() => { void useComposition.getState().loadSnapshots() }, [fid, rev])
  if (!fid || rev === undefined) return <span className="hint">No composition open.</span>
  const when = (iso: string) => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  const restore = (id: string, at: string) => void askConfirm({ title: `Restore the composition as it was ${when(at)}?`, okLabel: 'Restore',
    text: "Its layers, their order, masks, effects and keys as they were then. The composition there now is kept as a snapshot first (restore that one to undo this). The footage stays as it is now." })
    .then((ok) => { if (ok) void useComposition.getState().restoreSnapshot(id) })
  return (
    <div className="final-history" data-testid="post-snapshots">
      <div className="verbs"><button type="button" className="quiet" disabled={busy} data-keep-snapshot onClick={() => void useComposition.getState().keepSnapshot()}
        title="The composition as it is now kept aside — restorable">Keep a snapshot</button>
        <Help text="A snapshot keeps the composition — its layers, their order, masks, effects, keys and steps — not the frames they show. One is kept before every rebuild (a new draft brought in, the layers made again, the composition made again, a restore), the last 20." /></div>
      {snaps.length ? <ul className="snap-list">{snaps.map((s) => (
        <li key={s.id} data-snapshot={s.id}><span className="name">{s.why}<small>{when(s.made_at)} · revision {s.revision} · {s.layers} layer{s.layers === 1 ? '' : 's'}</small></span>
          <button type="button" className="quiet" disabled={busy} onClick={() => restore(s.id, s.made_at)} title="The composition as this snapshot kept it (asks first)">Restore…</button></li>))}</ul>
        : <span className="hint">none yet</span>}
    </div>
  )
}

/** K9d (D217, proto03 19 §2): Post's Properties — the picked layer, and the final's Output (what it was made at, its delivery, the render
 *  state and its render settings — moved from the column's Output section). */
export function PostLayerProperties({ place }: { place: string }) {
  return <LayerProperties place={place} tabs={[{ id: 'output', body: <Pane className="post-output" testId="post-output"><div id="anim-sec-output"><OutputSection /></div></Pane> }]} />
}

/** PO0 (D204): Post's column — the shot's finals, its voice (K9d: its output is Properties'). */
export function PostColumn({ tab }: { tab: string }) {
  const project = useSession((s) => s.project)
  if (!project?.open) return <span className="hint">Open or create a project to begin.</span>
  return (
    <AnimColumn suite="final" sections={FINAL_SECTIONS} tab={tab}>
      <Sec id="shot" title="Draft"><DraftLine /><FinalPicker /></Sec>
      <Sec id="colour" title="Colour"><ColourSection /></Sec>
      <Sec id="voice" title="Voice and lip-sync"><VoiceSection /></Sec>
      <Sec id="history" title="Snapshots"><HistorySection /></Sec>
    </AnimColumn>
  )
}

/** The Final level's keys: its reach (animateCommands.ts) — its own commands (anim.final.*), the mode keys, the Shot head's and the one
 *  transport (it runs the composition's here, AW2). */
function useFinalKeys(): void {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (useSession.getState().ui.suite !== 'final') return
      if (document.querySelector('.ctx-menu')) return                     // an open menu owns the arrows, Space and Enter
      if (inField(e)) return
      if (handleKeysAt('final', e)) e.stopImmediatePropagation()
    }
    window.addEventListener('keydown', h, { capture: true })
    return () => window.removeEventListener('keydown', h, { capture: true })
  }, [])
}

// U1 (D157): the keys are the shell's (frame/keyHosts.tsx), not the Strip's
registerKeyHost('final', function FinalKeys() { useFinalKeys(); return null })

/** PO0 (D204): the strip over the viewer — the composition's verbs, the final's size and rate. */
export function PostStrip() {
  const final = useComposition((s) => s.final)
  const comp = useComposition((s) => s.comp)
  return (
    <>
      <LayerVerbs />
      <span className="spacer" />
      {final && <span className="hint" data-final-name>{final.name} · {postSize(final, comp).w}×{postSize(final, comp).h} @ {final.rate} fps</span>}
    </>
  )
}

/** The foot: Render the finished shot ▶ (Ctrl+Enter), with why it cannot run. */
export function FinalFoot() {
  const fid = useComposition((s) => s.finalId)
  const comp = useComposition((s) => s.comp)
  const polled = useFinals((s) => (fid ? s.compositions[fid] ?? null : null))
  useSession((s) => s.jobs)
  markUsed('anim.final.render')
  const busy = fid ? rendering(fid) : false
  const c = polled ?? comp
  const reason = !fid ? 'no draft made yet — Clay › Draft makes it' : !comp ? 'no composition yet' : busy ? 'rendering…' : null
  useStory((s) => s.shotVersion()?.clip_id)                                             // RS6a: a take landing offers its composition
  const take = command('anim.final.fromTake')
  if (!fid && take && isEnabled(take)) return (
    <div>
      <button className="primary" data-from-take onClick={() => runCommand('anim.final.fromTake')} title={take.hint}>Compose the take ▶</button>
      <div className="estimate"><span>the take as the composition's footage — then Render the finished shot ▶</span></div>
    </div>
  )
  return (
    <div>
      <button className="primary" disabled={!!reason} onClick={() => runCommand('anim.final.render')} title="effectcraft-cli renders the composition on the CPU with the Output section's settings; the clip becomes the final's and a take on its shot (Ctrl+Enter)">
        {busy ? 'Rendering…' : c?.clip_id ? 'Render again ▶' : 'Render the finished shot ▶'}</button>
      <div className="estimate">{reason ? <span style={{ color: 'var(--fg3)' }}>{reason}</span> : <span>{c?.clip_id ? `rendered at revision ${c.rendered_revision} · now at ${c.revision}` : `revision ${c?.revision ?? 0} · on the CPU`}</span>}</div>
    </div>
  )
}

