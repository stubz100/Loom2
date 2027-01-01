// AE2 (proto01_animate 20 §2, D114) → PO0 (D204, proto02 08 §3.1): the compositor's layer parts in Post — the switches at the head of each
// lane (the stack is the timeline), the verbs over the viewer, and the **Inspector** of the picked layer (blend mode, track matte, parent,
// then its editor) — once a Layers section with the editor under the selected row (UX9 U1). The editor has these parts: Properties (transform and opacity, a keyframe at the playhead, each key's ease / hold), Masks
// (drawn on the frame: rectangle, ellipse, the pen, from the layer's content, EffectCraft's object matte; mode, inverted, feather, opacity,
// expansion; tracked) and Effects (Effects.tsx). Every action is one engine command on the composition (a mouse home here, the toolbar's
// commands and the row's right-click menu too, D32); the viewer follows the new revision. Help hides behind ? (D116).
import { Rack } from '../../frame/Rack'
import { Lock, Volume2 } from 'lucide-react'
import { Pane, Properties, type PropTab } from '../../frame/Properties'
import { paramOf } from '../../frame/params'
import { useMemo, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { CommandButton, CommandRow } from '../../frame/CommandButton'
import type { MenuItem } from '../../frame/commands'
import { showMenu, useMenu } from '../../frame/ContextMenu'
import { addLayerMenu, layerMenu } from './layerMenu'
import { Help } from '../../frame/Help'
import { onlyAssets, useDropTarget } from '../../frame/drag'
import { fmtTime } from './animateStore'
import { EffectsBody } from './Effects'
import { useSession } from '../../store/session'
import { MASK_MODES, passLabel, passStrength, detailSize, postSize, useComposition, type CompLayer, type EditorTab, type FlatProp, type MaskInfo, type PassMouth, type PassPreset, type PropKey, type Take } from './compositionStore'

const BLEND_MODES = ['Normal', 'Multiply', 'Screen', 'Overlay', 'Add', 'Darken', 'Lighten', 'Soft Light', 'Hard Light', 'Difference']
const MATTE_KINDS: [string, string][] = [['luma', 'luma'], ['lumaInverted', 'luma inverted'], ['alpha', 'alpha'], ['alphaInverted', 'alpha inverted']]
const LABELS: Record<string, string> = { 'transform/anchor': 'Anchor', 'transform/position': 'Position', 'transform/scale': 'Scale', 'transform/rotation': 'Rotation', 'transform/opacity': 'Opacity' }
const TABS: [EditorTab, string, string][] = [['props', 'Properties', 'transform, opacity, keyframes'], ['masks', 'Masks', 'shapes that keep or cut parts of the layer'], ['effects', 'Effects', 'colour, blur, grain, mattes, mood'],
  ['passes', 'Passes', "AI passes over the layer's frames: clean-up, creative, the face pass, lip-sync"]]
// D118 (AE4a): the passes as tiles; AE4c (E29b): Face and Lip-sync — the head as its own layer, rendered at 512 px and pasted back. K1d: each
// tile's name, hint and own strength are PassBody's declared choices; what the form keeps is the rule of where a pass may run.
const PASS_RULES: Partial<Record<PassPreset, { head?: boolean; step?: boolean }>> = { face: { head: true }, lipsync: { head: true }, detail: { step: true }, repair: { step: true }, widen: { step: true } }   // step: over everything below only (D206)
type PassTile = { id: PassPreset; label: string; hint: string; strength: number; head?: boolean; step?: boolean }
function usePassParams() { return useSession((s) => s.capabilities?.params?.pass) }
function usePasses(): PassTile[] {
  const params = usePassParams()
  const d = paramOf(params, 'preset')
  return ((d?.options ?? []) as unknown as { value: PassPreset; label: string; hint?: string | null }[]).map((o) => ({ id: o.value, label: o.label, hint: o.hint ?? '', strength: passStrength(o.value), ...PASS_RULES[o.value] }))
}
const MASK_TOOLS_HELP = 'Rectangle and ellipse: drag on the frame. Pen: click the points of a shape, the first again (or a double-click) closes it, Esc drops it. '
  + "From the layer: what is visible on the layer at the playhead — a character's silhouette, a prop, the shadows — traced into a mask that follows across the shot. "
  + "Object: click a thing on the frame; EffectCraft's Object Matte cuts the layer to it and follows it (an effect, under Effects). "
  + 'Follow the motion: EffectCraft tracks what is inside the selected mask from the playhead to the end. Fill: the masks as filled areas instead of outlines.'
const MASKS_HELP = 'A mask is a shape on the layer. Add keeps what is inside and hides the rest; Subtract cuts the inside away; Intersect keeps only what this mask '
  + 'and the ones above it share — the masks apply in order. Inverted swaps inside and outside. Feather softens the edge over that many pixels, expand grows or '
  + 'shrinks it, opacity is how much the mask counts. The outlines show on the frame while the layer is selected: drag a point to reshape, click an outline to select. '
  + "A character's own cut-out is not a mask but her track matte (the Layers row), made by SAM 3 when the layer was performed."
const cp = () => useComposition.getState()

/** The engine's matte kind ("Luma Matte", "Alpha Inverted Matte") as the command's word. */
function matteKind(kind: string): string {
  const k = kind.toLowerCase()
  return `${k.includes('luma') ? 'luma' : 'alpha'}${k.includes('invert') ? 'Inverted' : ''}`
}

const shown = (v: number) => String(Math.round(v * 100) / 100)

/** A number typed, committed on Enter or blur (the engine round-trip per edit, not per keystroke); the parent keys it by the value, so a
 *  value that moved (an edit, an undo, another frame) remounts it fresh. */
export function NumField({ value, step = 1, onCommit, label }: { value: number; step?: number; onCommit: (v: number) => void; label: string }) {
  const [draft, setDraft] = useState(shown(value))
  const commit = () => { const v = Number(draft); if (Number.isFinite(v) && v !== value) onCommit(v); else setDraft(shown(value)) }
  return <input type="number" step={step} value={draft} aria-label={label} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit() } }} />
}

// ------------------------------------------------------------------ Properties
function PropRow({ p, keys }: { p: FlatProp; keys: PropKey[] }) {
  const frame = useComposition((s) => s.frame)
  const rate = useComposition((s) => s.final?.rate ?? 16)
  const busy = useComposition((s) => s.busy)
  const t = frame / rate
  const atKey = keys.some((k) => Math.abs(k.time - t) < 1e-6)
  const vec = Array.isArray(p.value) ? (p.value as number[]) : null
  const scalar = typeof p.value === 'number' ? p.value : 0
  const label = LABELS[p.path] ?? p.path
  const setVec = (i: number, v: number) => { const next = [...(vec ?? [0, 0, 0])]; next[i] = v; void cp().setProp(p.path, next) }
  return (
    <div className="prop-row" data-path={p.path}>
      <button type="button" className={`key ${atKey ? 'on' : ''}`} title={atKey ? 'Remove the keyframe at the playhead' : 'Keyframe at the playhead'} disabled={busy}
        aria-pressed={atKey} onClick={() => void cp().keyToggle(p.path)}>◆</button>
      <span className="label">{label}{keys.length ? <span className="hint"> · {keys.length} key{keys.length === 1 ? '' : 's'}</span> : null}</span>
      <span className="fields">
        {vec ? <><NumField key={`x:${vec[0]}`} value={vec[0]} onCommit={(v) => setVec(0, v)} label={`${label} x`} /><NumField key={`y:${vec[1]}`} value={vec[1]} onCommit={(v) => setVec(1, v)} label={`${label} y`} /></>
          : <NumField key={`v:${scalar}`} value={scalar} step={p.path.endsWith('opacity') ? 1 : 0.5} onCommit={(v) => void cp().setProp(p.path, v)} label={label} />}
      </span>
      {keys.length > 0 && <ul className="keys">{keys.map((k) => (
        <li key={k.time} className={Math.abs(k.time - t) < 1e-6 ? 'here' : ''}>
          <button type="button" className="quiet" title="Go to this key" onClick={() => cp().setFrame(Math.round(k.time * rate))}>{fmtTime(Math.round(k.time * rate), rate)}</button>
          <span className="hint">{k.out === 'hold' ? 'hold' : k.in === 'bezier' || k.in === 'autoBezier' ? 'ease' : 'linear'}</span>
          <button type="button" className="quiet" title="Easy ease" disabled={busy} onClick={() => void cp().keyEase(p.path, k.time, 'ease')}>ease</button>
          <button type="button" className="quiet" title="Hold (the value stays till the next key)" disabled={busy} onClick={() => void cp().keyEase(p.path, k.time, 'hold')}>hold</button>
          <button type="button" className="quiet" title="Linear" disabled={busy} onClick={() => void cp().keyEase(p.path, k.time, 'linear')}>linear</button>
          <button type="button" className="quiet danger" title="Delete this keyframe" disabled={busy} onClick={() => void cp().keyDelete(p.path, k.time)}>×</button>
        </li>))}</ul>}
    </div>
  )
}

function PropertiesBody() {
  const props = useComposition((s) => s.props)
  const keysOf = useComposition((s) => s.keysOf)
  return (
    <div className="comp-props">
      <div className="verbs"><CommandRow ids={['anim.final.key.position', 'anim.final.key.opacity']} /><Help text="Drag the layer on the frame to move it. ◆ keys a property at the playhead; each key can be eased, held or linear." /></div>
      {props.map((p) => <PropRow key={p.path} p={p} keys={keysOf[p.path] ?? []} />)}
      {!props.length && <span className="hint">reading…</span>}
    </div>
  )
}

// ------------------------------------------------------------------ Masks
/** AE2c: one mask of the selected layer — feather, opacity, expansion, mode, inverted, follow (D116), remove (each one engine command). */
function MaskRow({ m }: { m: MaskInfo }) {
  const busy = useComposition((s) => s.busy)
  const selected = useComposition((s) => s.selectedMask === m.uid)
  return (
    <li className={`comp-mask${selected ? ' selected' : ''}`} data-mask={m.uid} data-animated={m.animated ? 'true' : undefined} onClick={() => cp().selectMask(m.uid)}>
      <span className="name" title="Selected: its outline is brighter on the frame; drag its points there">{m.name} <span className="hint">· {m.vertices.length} points</span>{m.animated && <span className="keyed" title="The shape is keyed over the shot: it follows">· follows</span>}</span>
      <select value={MASK_MODES.includes(m.mode) ? m.mode : 'Add'} title="Mode: Add keeps what is inside, Subtract cuts it, Intersect keeps only what every mask shares" disabled={busy} onClick={(e) => e.stopPropagation()} onChange={(e) => void cp().setMaskMode(m.uid, e.target.value)}>
        {MASK_MODES.map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
      <label className="inv" title="Inside and outside swapped"><input type="checkbox" checked={m.inverted} disabled={busy} onChange={(e) => void cp().invertMask(m.uid, e.target.checked)} /> inverted</label>
      <span className="fields">
        <label title="The edge softened over this many pixels">feather <NumField key={`f:${m.feather}`} value={m.feather} step={1} onCommit={(v) => void cp().setMaskField(m.uid, 'feather', Math.max(0, v))} label={`${m.name} feather`} /></label>
        <label title="How much the mask counts, 0–100">opacity <NumField key={`o:${m.opacity}`} value={m.opacity} step={1} onCommit={(v) => void cp().setMaskField(m.uid, 'opacity', Math.max(0, Math.min(100, v)))} label={`${m.name} opacity`} /></label>
        <label title="The edge grown (or shrunk, negative) by this many pixels">expand <NumField key={`e:${m.expansion}`} value={m.expansion} step={1} onCommit={(v) => void cp().setMaskField(m.uid, 'expansion', v)} label={`${m.name} expansion`} /></label>
      </span>
      <button type="button" className="quiet" title="Follow the motion: EffectCraft tracks what is inside this mask from the playhead to the end and keys its shape on every frame" disabled={busy}
        onClick={(e) => { e.stopPropagation(); cp().selectMask(m.uid); void cp().trackMask() }}>follow</button>
      <button type="button" className="quiet danger" title="Remove this mask" disabled={busy} onClick={(e) => { e.stopPropagation(); void cp().removeMask(m.uid) }}>×</button>
    </li>
  )
}

function MasksBody() {
  const masks = useComposition((s) => s.masks)
  const tool = useComposition((s) => s.maskTool)
  const view = useComposition((s) => s.maskView)
  return (
    <div className="comp-masks">
      <div className="verbs">
        <CommandRow ids={['anim.final.mask.rect', 'anim.final.mask.ellipse', 'anim.final.mask.poly', 'anim.final.mask.layer', 'anim.final.mask.object', 'gap', 'anim.final.mask.track']} active={tool === 'off' ? undefined : `anim.final.mask.${tool}`} />
        <CommandButton id="anim.final.mask.view" active={view === 'fill'} />
        <Help text={MASK_TOOLS_HELP} />
      </div>
      {masks.length ? <>
        <div className="list-head"><span>{masks.length} mask{masks.length === 1 ? '' : 's'}, applied in order</span><Help text={MASKS_HELP} /></div>
        <ul className="comp-mask-list">{masks.map((m) => <MaskRow key={m.uid} m={m} />)}</ul>
      </> : <span className="hint">No mask on this layer. <Help text={MASKS_HELP} /></span>}
    </div>
  )
}

// ------------------------------------------------------------------ Passes (D118, AE4a)
/** A step's name and, where it means something (Clean up, Creative), its strength — Face, Detail and Repair run at their own. */
const stepName = (p: { preset: string; strength: number }) => `${passLabel(p.preset)}${p.preset === 'cleanup' || p.preset === 'creative' ? ` · ${p.strength}` : ''}`
const when = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '')

/** AE4e: the Passes part on a processing layer — what it is, whether the layers below changed since, run again (PO2a: a new attempt
 *  beside it) or drop it; the pass form under it starts the next step from this one. */
function ProcessingBody({ layer }: { layer: number }) {
  const r = useComposition((s) => s.processingOf(layer))
  const stale = useComposition((s) => s.processingStale(layer))
  const point = useComposition((s) => s.comp?.layers.find((l) => l.id === r?.above)?.name)
  if (!r) return null
  return (
    <div className="comp-passes comp-processing" data-processing={r.id} data-stale={stale ? 'true' : undefined}>
      <span className="hint">{stepName(r)} · over everything from {point ?? r.above} down · {when(r.made_at)}
        {stale && <strong className="stale" title="A layer below changed since this was rendered: run the pass again to catch up"> · stale</strong>}</span>
      <div className="verbs">
        <CommandRow ids={['anim.final.proc.again', 'anim.final.proc.remove']} />
        <Help text="A step is a pass over the picture as composited from its layer down, frozen as footage above that layer. The layers below stay editable; when one changes, this reads stale. Run again makes a new attempt above this one and switches this one off — its eye in the timeline brings it back. A next step can start from this one (the form below): it reads this step and everything under it." />
      </div>
    </div>
  )
}

/** D207 (PO4a): Repair's area — drawn on the frame (the tool), shown as a box there, its size; the pieces and the time. */
function RepairLine() {
  const final = useComposition((s) => s.final)
  const area = useComposition((s) => s.repairArea)
  const tool = useComposition((s) => s.maskTool)
  const caps = useSession((s) => (s.capabilities?.stage as { layer_passes?: Record<string, { piece?: number | null; seconds_per_frame?: number | null }> } | undefined)?.layer_passes?.repair)
  const d = paramOf(usePassParams(), 'area')                                                     // K1d: PassBody.area's declaration
  if (!final) return null
  const piece = caps?.piece ?? 81
  const pieces = final.frames <= piece ? 1 : 1 + Math.ceil((final.frames - piece) / (piece - 9))
  return (
    <div className="kv repair-line" data-repair-area={area ? area.map(Math.round).join(',') : undefined}>
      <span>{d?.label ?? 'area'}</span>
      <span>{area ? `${Math.round(area[2])}×${Math.round(area[3])} at ${Math.round(area[0])}, ${Math.round(area[1])}` : 'none yet'}
        <button type="button" className={`quiet${tool === 'area' ? ' active' : ''}`} data-draw-area aria-pressed={tool === 'area'} title="Drag a box on the frame around what should go"
          onClick={() => cp().setMaskTool(tool === 'area' ? 'off' : 'area')}>{area ? 'Draw again' : 'Draw the area'}</button>
        {area && <button type="button" className="quiet" title="Forget the area" onClick={() => cp().setRepairArea(null)}>Clear</button>}
        {caps?.seconds_per_frame ? <span className="hint"> · {pieces} piece{pieces === 1 ? '' : 's'} · about {Math.round(pieces * piece * caps.seconds_per_frame)} s</span> : null}
        {d?.help ? <Help text={d.help} /> : null}</span>
    </div>
  )
}

/** D224 (PO4b): Widen's room — the sides dragged out on the viewer (its handles), even or each on its own; the grown size, the pieces and the time. */
function WidenLine() {
  const final = useComposition((s) => s.final)
  const comp = useComposition((s) => s.comp)
  const sides = useComposition((s) => s.widenSides)
  const even = useComposition((s) => s.widenEven)
  const caps = useSession((s) => (s.capabilities?.stage as { layer_passes?: Record<string, { piece?: number | null; seconds_per_frame?: number | null; max?: number | null }> } | undefined)?.layer_passes?.widen)
  const d = paramOf(usePassParams(), 'widen')                                                    // K1d: PassBody.widen's declaration
  if (!final) return null
  const ps = postSize(final, comp)
  const [l, t, r, b] = (sides ?? [0, 0, 0, 0]).map(Math.round)
  const set = l + t + r + b >= 16
  const piece = caps?.piece ?? 81
  const pieces = final.frames <= piece ? 1 : 1 + Math.ceil((final.frames - piece) / (piece - 9))
  const pct = (a: number, whole: number) => `+${Math.round((100 * a) / whole)} %`
  return (
    <div className="kv widen-line" data-widen={set ? [l, t, r, b].join(',') : undefined}>
      <span>{d?.label ?? 'sides'}</span>
      <span>{set ? `${ps.w + l + r}×${ps.h + t + b} · ${pct(l + r, ps.w)} across, ${pct(t + b, ps.h)} up and down` : 'drag the edges on the viewer'}
        <label className="quiet" title="One share on every side: the frame's shape kept"><input type="checkbox" data-widen-even checked={even} onChange={(e) => cp().setWidenEven(e.target.checked)} /> even</label>
        {set && <button type="button" className="quiet" title="Forget the sides" onClick={() => cp().setWidenSides(null)}>Clear</button>}
        {caps?.seconds_per_frame ? <span className="hint"> · {pieces} piece{pieces === 1 ? '' : 's'} · about {Math.round(pieces * piece * caps.seconds_per_frame)} s</span> : null}
        {d?.help ? <Help text={d.help} /> : null}</span>
    </div>
  )
}

/** D208 (PO5b): Face over everything below — the person picked on the frame (a click on their head), the picture their face is made from
 *  (a Bin picture dropped here, else their own face at the pick), the read's estimate. */
function FaceLine() {
  const final = useComposition((s) => s.final)
  const pick = useComposition((s) => s.facePick)
  const ref = useComposition((s) => s.faceRef)
  const tool = useComposition((s) => s.maskTool)
  const caps = useSession((s) => (s.capabilities?.stage as { layer_passes?: Record<string, { reader_label?: string | null; read_seconds_per_frame?: number | null }> } | undefined)?.layer_passes?.face)
  const params = usePassParams()
  const dp = paramOf(params, 'pick'), dr = paramOf(params, 'ref_asset')                                // K1d: PassBody's declarations
  const { ref: dropRef, over } = useDropTarget((p) => onlyAssets(p) && p.items.length === 1 && p.items[0].media === 'image',
    (p) => cp().setFaceRef({ id: p.items[0].id, label: p.label ?? p.items[0].id, thumb: p.thumb }),
    (p) => (onlyAssets(p) && p.items.length === 1 && p.items[0].media === 'image' ? { ok: true, label: 'Their face from this picture' } : { ok: false, reason: 'One picture of the character' }))
  if (!final) return null
  return (
    <div className="face-line">
      <div className="kv" data-face-pick={pick ? pick.map(Math.round).join(',') : undefined}>
        <span>{dp?.label ?? 'person'}</span>
        <span>{pick ? `picked at frame ${pick[2]}` : 'none yet'}
          <button type="button" className={`quiet${tool === 'pick' ? ' active' : ''}`} data-pick-person aria-pressed={tool === 'pick'} title="Then click the person's head on the frame"
            onClick={() => cp().setMaskTool(tool === 'pick' ? 'off' : 'pick')}>{pick ? 'Pick again' : 'Pick the person'}</button>
          {pick && <button type="button" className="quiet" title="Go to the frame they were picked at" onClick={() => cp().setFrame(pick[2])}>go to</button>}
          {pick && <button type="button" className="quiet" title="Forget the person" onClick={() => cp().setFacePick(null)}>Clear</button>}
          {caps?.read_seconds_per_frame ? <span className="hint"> · the read about {Math.round(final.frames * caps.read_seconds_per_frame)} s</span> : null}
          {dp?.help ? <Help text={`${dp.help}${caps?.reader_label ? ` The pose reader here: ${caps.reader_label}.` : ''}`} /> : null}</span>
      </div>
      <div ref={dropRef} className={`kv face-ref${over ? ' drop-over' : ''}`} data-face-ref={ref?.id}>
        <span>{dr?.label ?? 'face from'}</span>
        <span>{ref ? <>{ref.thumb && <img className="face-ref-thumb" src={ref.thumb} alt="" />}{ref.label}
          <button type="button" className="quiet" title="Their own face instead" onClick={() => cp().setFaceRef(null)}>Clear</button></> : 'their own face'}
          {dr?.help ? <Help text={dr.help} /> : null}</span>
      </div>
    </div>
  )
}

/** PO5c (D218): Lip-sync over everything below — whose laid lines move the mouth (the only speaker by default), how many of theirs are laid. */
function SpeakerLine() {
  const comp = useComposition((s) => s.comp)
  const layers = useComposition((s) => s.layers)
  const speaker = useComposition((s) => s.passSpeaker)
  const ds = paramOf(usePassParams(), 'speaker')                                                    // K1d: PassBody.speaker's declaration
  const speakers = useMemo(() => (comp && layers ? useComposition.getState().laidSpeakers() : []), [comp, layers])
  const shown = speaker && speakers.some((x) => x.id === speaker) ? speaker : speakers.length === 1 ? speakers[0].id : ''
  return (
    <label className="kv speaker-line" data-speaker={shown || undefined}>
      <span>{ds?.label ?? 'the lines of'}</span>
      <span><select aria-label="whose lines" value={shown} onChange={(e) => cp().setSpeaker(e.target.value || null)}>
        {speakers.length !== 1 && <option value="">{speakers.length ? 'pick the speaker' : 'no line laid'}</option>}
        {speakers.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.lines} line{x.lines === 1 ? '' : 's'}</option>)}
      </select>
        {ds?.help ? <Help text={ds.help} /> : null}</span>
    </label>
  )
}

/** D206 (PO3): what Detail does to the Post — the size it runs at (the Post grows to it the first time), its frames, its estimate. */
function DetailLine() {
  const final = useComposition((s) => s.final)
  const comp = useComposition((s) => s.comp)
  const caps = useSession((s) => (s.capabilities?.stage as { layer_passes?: Record<string, { px?: number | null; frames?: number | null; seconds_per_frame?: number | null }> } | undefined)?.layer_passes?.detail)
  if (!final || !comp) return null
  const ps = postSize(final, comp)
  const [W, H] = detailSize(ps.w, ps.h, caps?.px ?? 901120)
  const grows = W !== ps.w || H !== ps.h
  const long = !!caps?.frames && final.frames > caps.frames
  return (
    <div className="kv detail-line" data-detail-size={`${W}x${H}`} data-grows={grows ? 'true' : undefined}>
      <span>size</span>
      <span>{W}×{H}{grows ? ` — the Post grows from ${ps.w}×${ps.h} first` : ''}{caps?.seconds_per_frame ? ` · about ${Math.round(final.frames * caps.seconds_per_frame)} s` : ''}
        {long && <strong className="stale"> · {final.frames} frames: at most {caps!.frames}</strong>}
        <Help text="Detail runs at about 0.9 MP (the most this card holds, E68h). The first time, the Post grows to that size: every layer scaled with it, so the frame shows what it showed — a snapshot is kept before. The draft's layers then show the draft enlarged; the Detail step on top shows the detail. Hide the step to see the draft again; a new draft keeps the Post's size." /></span>
    </div>
  )
}

/** RS6f (D197 G2, A33–A35 · B25): the pass's model, its words (blank: the pass's own sentence, shown) and its seed — run with the pass. */
function PassRunFields({ preset }: { preset: string }) {
  const caps = useSession((s) => (s.capabilities?.stage as { layer_passes?: Record<string, { label: string | null; words: string }> } | undefined)?.layer_passes?.[preset])
  const words = useComposition((s) => s.passWords)
  const seed = useComposition((s) => s.passSeed)
  const params = usePassParams()
  const dw = paramOf(params, 'words'), ds = paramOf(params, 'seed')                                  // K1d: PassBody's declarations
  const head = useComposition((s) => s.passHead)
  if (!caps) return null
  return (
    <div className="pass-run" data-pass-run={preset}>
      <div className="kv"><span>model</span><span className="w-val" data-pass-model>{caps.label ?? 'not in this build'}</span></div>
      <label className="kv"><span>{dw?.label ?? 'words'} {dw?.help ? <Help text={dw.help} /> : null}</span>
        <input type="text" aria-label="the pass's words" placeholder={caps.words} value={words} onChange={(e) => cp().setPassWords(e.target.value)} /></label>
      <label className="kv"><span>{ds?.label ?? 'seed'} {ds?.help ? <Help text={ds.help} /> : null}</span>
        <input type="number" aria-label="the pass's seed" min={0} placeholder="the layer's" value={seed ?? ''} onChange={(e) => cp().setPassSeed(e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value))))} /></label>
      {(preset === 'face' || preset === 'lipsync') && <Rack testId="head-rack" title="the head's calculation" params={params} editable
        groups={[['the head box', ['head_smooth', 'head_conf', 'head_min_px']], ['the paste', ['paste_grow', 'paste_soft', 'crop_edge']], ['over everything below', ['below_grow', 'below_soft']]]}
        values={head} onChange={(k, v) => { if (typeof v === 'number') cp().setPassHead({ ...head, [k]: v }) }} onReset={() => cp().setPassHead({})}
        help="How the face and lip-sync passes find, crop and paste the head: its box (smoothed over so many frames, from points this sure, never smaller than set), the paste under the head's silhouette grown and feathered, inside the crop's rounded edge; over everything below, pulled in and feathered instead. Sent with the next pass (D238)." />}
    </div>
  )
}

function PassesBody() {
  const finalId = useComposition((s) => s.finalId)
  const selected = useComposition((s) => s.selected)
  const proc = useComposition((s) => (s.selected !== null ? s.processingOf(s.selected) : null))
  const lid = useComposition((s) => s.finalLayerId())
  const point = useComposition((s) => s.pointLayerId())
  const scope = useComposition((s) => s.passScope)
  const layer = useComposition((s) => s.final?.layers.find((x) => x.id === s.finalLayerId()))
  const pointLayer = useComposition((s) => s.final?.layers.find((x) => x.id === s.pointLayerId()))
  const existing = useComposition((s) => (s.final?.processing ?? []).find((p) => p.above === s.pointLayerId() && p.preset === s.passPreset))   // the same step's attempt (PO4a)
  const preset = useComposition((s) => s.passPreset)
  const strength = useComposition((s) => s.passStrength)
  const busy = useComposition((s) => s.busy)
  const target = scope === 'below' || proc ? point : lid
  const running = useSession((s) => Object.values(s.jobs).find((j) => j.kind === 'layer_pass' && j.origin?.ref === finalId && (j.origin?.payload as { layer?: string } | undefined)?.layer === target && (j.status === 'queued' || j.status === 'running')))
  const hasLine = useComposition((s) => !!s.comp?.audio.some((a) => a.final_layer === s.finalLayerId()))
  const spoken = useComposition((s) => !!s.comp?.audio.some((a) => a.speaker))              // PO5c: a line with its speaker is laid
  const mouth = useComposition((s) => s.passMouth)
  const mm = useSession((s) => (s.capabilities?.experimental as { mouth_model?: { available: boolean; why: string | null; seconds_per_77: number; licence: string } } | undefined)?.mouth_model)
  const PASSES = usePasses()
  const params = usePassParams()
  const dPre = paramOf(params, 'preset'), dScope = paramOf(params, 'scope'), dMouth = paramOf(params, 'mouth'), dStr = paramOf(params, 'strength')   // K1d
  const hint = (d: typeof dScope, v: string) => ((d?.options ?? []) as unknown as { value: string; label: string; hint?: string | null }[]).find((o) => o.value === v)
  const lo = dStr?.min ?? 0.02, hi = dStr?.max ?? 0.9
  if (!point) return <span className="hint">Not on this layer. <Help text="A pass runs on a character layer or the plate, or over the stack from any layer down (a processing layer) — a matte is made with its character, the shadows come from the Stage." /></span>
  const below = scope === 'below' || !!proc                          // PO2a (R3): from a step, the next step is over everything below
  const takes = (!below && layer ? (layer.takes ?? []) : []) as unknown as Take[]
  const source = (!below && layer ? layer.source : null) ?? null
  const isFigure = !below && layer?.kind === 'figure'
  const off = (p: typeof PASSES[number]) => below ? p.id === 'lipsync' && !spoken : (!lid || !!p.step || (p.head && !isFigure) || (p.id === 'lipsync' && !hasLine))   // D208: Face over everything below
  const head = PASSES.find((p) => p.id === preset)?.head
  return (
    <>{proc && selected !== null && <ProcessingBody layer={selected} />}
    <div className="comp-passes" data-layer={below ? point : target ?? point} data-scope={below ? 'below' : scope} data-next-step={proc ? 'true' : undefined}>
      {proc ? <h4 className="next-step">A next step from here <Help text="A pass over this step and everything under it, as a new layer above — a chain of steps, each one hideable." /></h4> : <div className="pass-scope">
        <span className="segmented" role="group" aria-label="what the pass runs over" data-scope={scope}>
          <button type="button" className={!below ? 'active' : ''} aria-pressed={!below} title={hint(dScope, 'layer')?.hint ?? undefined} onClick={() => cp().setScope('layer')}>{hint(dScope, 'layer')?.label ?? 'this layer'}</button>
          <button type="button" className={below ? 'active' : ''} aria-pressed={below} title={`${hint(dScope, 'below')?.hint ?? ''}${pointLayer?.name ? ` — from ${pointLayer.name} down` : ''}`} onClick={() => cp().setScope('below')}>{hint(dScope, 'below')?.label ?? 'everything below'}</button>
        </span>
        {dScope?.help ? <Help text={dScope.help} /> : null}
      </div>}
      <div className="pass-tiles" role="radiogroup" aria-label="the pass">
        {PASSES.map((p) => <button key={p.id} type="button" className={`pass-tile${preset === p.id ? ' active' : ''}`} role="radio" aria-checked={preset === p.id} disabled={off(p)} data-pass={p.id}
          title={off(p) ? (p.step ? `${p.label} is a step over the whole picture: pick everything below` : below ? 'Lip-sync over everything below speaks a character’s lines laid on the lanes: none is laid yet (Voice and lip-sync › Lay the lines)' : p.head && !isFigure ? 'The face pass on this layer renders a character\'s head: a character layer — or everything below, on the person you pick' : !lid ? 'A pass on this layer: a character layer or the plate — or everything below' : 'Attach a line to this layer first (Layers › Attach a line…)') : p.hint}
          onClick={() => !off(p) && cp().setPass(p.id, p.strength)}>{p.label}</button>)}
      </div>
      {preset === 'lipsync' && <div className="pass-mouth">
        <span className="hint">{dMouth?.label ?? 'mouth'}</span>
        <span className="segmented" role="group" aria-label="the mouth" data-mouth={mouth}>
          <button type="button" className={mouth === 'head' ? 'active' : ''} aria-pressed={mouth === 'head'} title={hint(dMouth, 'head')?.hint ?? undefined} onClick={() => cp().setMouth('head')}>{hint(dMouth, 'head')?.label ?? 'talking head'}</button>
          <button type="button" className={mouth === 'model' ? 'active' : ''} aria-pressed={mouth === 'model'} disabled={!mm?.available}
            title={mm?.available ? `${hint(dMouth, 'model')?.hint ?? ''} — about ${Math.round(mm.seconds_per_77)} s per 77 frames, the engine stopped meanwhile. ${mm.licence}` : (mm?.why ?? 'the lip-sync model is not set up (scripts/lipsync-setup.ps1)')}
            onClick={() => mm?.available && cp().setMouth('model')}>{hint(dMouth, 'model')?.label ?? 'the model'}</button>
        </span>
        {dMouth?.help ? <Help text={dMouth.help} /> : null}
      </div>}
      <PassRunFields preset={preset} />
      {below && preset === 'detail' && <DetailLine />}
      {below && preset === 'repair' && <RepairLine />}
      {below && preset === 'widen' && <WidenLine />}
      {below && (preset === 'face' || preset === 'lipsync') && <FaceLine />}
      {below && preset === 'lipsync' && <SpeakerLine />}
      <div className="verbs">
        {!head && preset !== 'detail' && preset !== 'repair' && preset !== 'widen' && <label title={dStr?.help ?? undefined}>{dStr?.label ?? 'strength'} <NumField key={`s:${strength}`} value={strength} step={dStr?.step ?? 0.05} onCommit={(v) => cp().setPass(preset, Math.max(lo, Math.min(hi, v)))} label="pass strength" /></label>}
        <CommandRow ids={['anim.final.pass.run']} />
        {running && <span className="hint" data-pass-running>{running.status === 'queued' ? 'queued' : `${Math.round((running.progress ?? 0) * 100)} %`} · {running.progress_text ?? 'the pass runs'}</span>}
        {dPre?.help ? <Help text={dPre.help} /> : null}
      </div>
      {below && existing && <span className="hint" data-existing-processing={existing.id}>A step from here exists ({stepName(existing)}); this run adds another above it.</span>}
      {!below && <ul className="take-list">
        <li className={`take${source === null ? ' shown' : ''}`} data-take="original">
          <span className="name">Original <span className="hint">· as performed</span></span>
          {source !== null ? <button type="button" className="quiet" title="Show the original frames" disabled={busy} onClick={() => void cp().useTake(null)}>✓ show</button> : <span className="hint">shown</span>}
        </li>
        {takes.map((t) => (
          <li key={t.id} className={`take${source === t.id ? ' shown' : ''}`} data-take={t.id} data-stale={t.stale ? 'true' : undefined}>
            <span className="name">{passLabel(t.preset)} <span className="hint">· {t.head ? (t.lines?.length ? `${t.lines.length} line${t.lines.length === 1 ? '' : 's'}${(t.mouth as PassMouth | undefined) === 'model' ? ', the model' : ''}` : (t.mouth as PassMouth | undefined) === 'model' ? "the model's mouth" : 'the head') : t.strength} · {when(t.made_at)}</span>
              {t.stale && <span className="hint" title="Made on the layer's earlier performance: the layer was performed again since (D164)"> · an earlier performance</span>}</span>
            {source !== t.id ? <button type="button" className="quiet" title="Show this take" disabled={busy} onClick={() => void cp().useTake(t.id)}>✓ show</button> : <span className="hint">shown</span>}
            <button type="button" className="quiet danger" title="Drop this take (its frames too)" disabled={busy} onClick={() => void cp().dropTake(t.id)}>×</button>
          </li>))}
      </ul>}
    </div></>
  )
}

// ------------------------------------------------------------------ Layers
function LayerEditor({ l }: { l: CompLayer }) {
  const tab = useComposition((s) => s.editorTab)
  return (
    <div className="layer-editor" data-layer={l.id} onClick={(e) => e.stopPropagation()}>
      <span className="segmented" role="group" aria-label="What to edit">
        {TABS.map(([id, label, hint]) => <button key={id} type="button" className={tab === id ? 'active' : ''} aria-pressed={tab === id} title={hint} onClick={() => cp().setEditorTab(id)}>{label}</button>)}
      </span>
      {tab === 'props' ? <PropertiesBody /> : tab === 'masks' ? <MasksBody /> : tab === 'effects' ? <EffectsBody /> : <PassesBody />}
    </div>
  )
}

/** D118 (AE4b): the shot's voiced lines as a picker — a menu at the pointer; a line attaches at the playhead, bound to its speaker's layer. */
async function pickLine(at: { x: number; y: number }, button: Element): Promise<void> {
  const lines = await cp().loadLines()
  const items: MenuItem[] = lines.length
    ? lines.map((ln) => ({ label: `${ln.speaker_name ?? 'someone'}: "${ln.text.length > 40 ? `${ln.text.slice(0, 40)}…` : ln.text}"${ln.duration_s ? ` · ${ln.duration_s.toFixed(1)} s` : ''}${ln.layer_id ? '' : ' · no layer of theirs here'}`,
        run: () => { void cp().attachLine(ln) } }))
    : [{ label: "No voiced line in this shot — voice one in Story's Flow (Voice all lines)", disabled: true, run: () => {} }]
  useMenu.getState().show(at.x, at.y, items, button)
}

/** PO0 (D204, proto02 08 §3.1): the layer's switches at the head of its lane — shown, solo, locked (a spoken line: 🔊, it plays where its bar
 *  sits). The stack is the timeline: top to bottom as composited. */
export function LaneSwitches({ l }: { l: CompLayer }) {
  const busy = useComposition((s) => s.busy)
  const audio = useComposition((s) => s.audioOf(l.id))
  if (audio) return <span className="sw on" title="A spoken line: it plays where its bar sits on the lanes"><Volume2 size={12} aria-hidden /></span>
  const on = (k: string) => !!l.switches[k]
  const flip = (k: 'video' | 'solo' | 'lock', key: string) => (e: ReactMouseEvent) => { e.stopPropagation(); void cp().layerSwitch(l.id, k, !on(key)) }
  const stop = (e: ReactPointerEvent) => e.stopPropagation()
  return <span className="lane-sw">
    <button type="button" className={`sw ${on('video') ? 'on' : ''}`} title="Video: the layer is shown" disabled={busy} aria-pressed={on('video')} onPointerDown={stop} onClick={flip('video', 'video')}>◉</button>
    <button type="button" className={`sw ${on('solo') ? 'on' : ''}`} title="Solo: only the soloed layers are shown" disabled={busy} aria-pressed={on('solo')} onPointerDown={stop} onClick={flip('solo', 'solo')}>S</button>
    <button type="button" className={`sw ${on('locked') ? 'on' : ''}`} title="Lock: the layer cannot be changed" disabled={busy} aria-pressed={on('locked')} onPointerDown={stop} onClick={flip('lock', 'locked')}><Lock size={12} aria-hidden /></button>
  </span>
}

/** PO0 (D204): the composition's verbs over the viewer — undo, the order, the switches and the trims of the selected layer, a line attached. */
export function LayerVerbs() {
  const comp = useComposition((s) => s.comp)
  if (!comp) return null
  return (
    <div className="verbs comp-verbs"><CommandRow ids={['anim.final.undo', 'anim.final.redo', 'gap', 'anim.final.layer.up', 'anim.final.layer.down', 'anim.final.layer.hide', 'anim.final.layer.solo', 'anim.final.layer.lock', 'gap', 'anim.final.trimIn', 'anim.final.trimOut', 'gap', 'anim.final.grade']} />
      <button type="button" className="quiet" data-add-layer title="Add a layer right above the picked one (the top when none): an adjustment layer, a solid, a still or a clip of the Bin, a duplicate — not a part of the draft"
        onClick={(e) => { const m = useMenu.getState(); if (m.open?.opener === e.currentTarget) m.hide(); else m.show(e.clientX, e.clientY, addLayerMenu(), e.currentTarget) }}>Add layer ▾</button>
      <button type="button" className="quiet" data-attach-line title="Attach a voiced line of this shot as an audio layer at the playhead (D118): move it on its lane, trim its ends; the render carries it"
        onClick={(e) => { const m = useMenu.getState(); if (m.open?.opener === e.currentTarget) m.hide(); else void pickLine({ x: e.clientX, y: e.clientY }, e.currentTarget) }}>Attach a line…</button>
      <Help text="The timeline under the viewer is the layer stack, top to bottom as composited: a lane's switches show, solo or lock it; a click picks it for the Inspector (Layer · Properties · Masks · Effects · Passes); its right-click orders it. A line attached here is an audio layer: it plays where its bar sits, and the lip-sync pass reads it." /></div>
  )
}

/** PO0 (D204): the blend mode, the track matte and the parent of a picture layer — the Inspector's head. */
function LayerSettings({ l }: { l: CompLayer }) {
  const layers = useComposition((s) => s.layers)
  const busy = useComposition((s) => s.busy)
  const others = layers.filter((o) => o.id !== l.id)
  return (
    <div className="p-layer-settings">
      <label className="kv"><span>blend</span><select className="blend" value={l.blendMode} title="Blend mode" disabled={busy} onChange={(e) => void cp().setBlend(l.id, e.target.value)}>
        {(BLEND_MODES.includes(l.blendMode) ? BLEND_MODES : [l.blendMode, ...BLEND_MODES]).map((m) => <option key={m} value={m}>{m}</option>)}</select></label>
      <label className="kv"><span>matte</span><span className="p-matte"><select className="matte" value={l.trackMatte ? String(l.trackMatte.layer) : ''} title="Track matte: the layer whose luma or alpha cuts this one" disabled={busy}
        onChange={(e) => void cp().setMatte(l.id, e.target.value ? Number(e.target.value) : null, l.trackMatte ? matteKind(l.trackMatte.kind) : 'luma')}>
        <option value="">no matte</option>{others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
        {l.trackMatte && <select className="matte-kind" value={matteKind(l.trackMatte.kind)} title="Matte kind" disabled={busy}
          onChange={(e) => void cp().setMatte(l.id, l.trackMatte!.layer, e.target.value)}>{MATTE_KINDS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>}</span></label>
      <label className="kv"><span>parent</span><select className="parent" value={l.parent === null ? '' : String(l.parent)} title="Parent: this layer moves with it" disabled={busy}
        onChange={(e) => void cp().setParent(l.id, e.target.value ? Number(e.target.value) : null)}>
        <option value="">no parent</option>{others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
    </div>
  )
}

/** PO0 (D204, proto02 08 §3.1): the Inspector — the layer picked on the timeline: its name, its blend / matte / parent, and its editor
 *  (Properties · Masks · Effects · Passes); a spoken line: where it plays, Remove. */
/** K9a (proto03 19 §2): Post's Properties over the composition — the picked layer's tab (D217: a pick shows it). */
export function LayerProperties({ place, tabs = [] }: { place: string; tabs?: PropTab[] }) {
  const sel = useComposition((s) => s.selected)
  return <Properties place={place} pick={sel != null ? { tab: 'layer', key: String(sel) } : null}
    tabs={[{ id: 'layer', body: <Pane className="p-insp" testId="post-inspector"><LayerInspector /></Pane> }, ...tabs]} />
}

export function LayerInspector() {
  const comp = useComposition((s) => s.comp)
  const l = useComposition((s) => s.layers.find((x) => x.id === s.selected))
  const audio = useComposition((s) => (s.selected === null ? undefined : s.audioOf(s.selected)))
  const stale = useComposition((s) => (s.selected === null ? false : s.processingStale(s.selected)))
  const busy = useComposition((s) => s.busy)
  if (!comp) return <span className="hint">No composition open</span>
  if (!l) return <span className="hint" data-testid="post-pick">Pick a layer on the timeline <Help text="A lane's name or bar picks the layer: its blend, matte and parent, its properties and keys, masks, effects and passes show here." /></span>
  return (
    <div className="p-layer-insp" data-layer={l.id} data-audio={audio ? audio.asset_id : undefined}>
      <h4 className="p-insp-head" onContextMenu={(e) => { e.preventDefault(); showMenu(e, layerMenu(l)) }}>
        <span className="name" title={`${l.name} · ${l.type ?? 'layer'}`}>{l.name}</span>
        {stale && <strong className="stale" title="A layer below changed since this processing layer was rendered: run it again (Passes)"> · stale</strong>}
        <span className="spacer" /><span className="hint">{l.in.toFixed(2)}–{l.out.toFixed(2)} s</span></h4>
      {audio ? <>
        <span className="w-val">{audio.text || l.name}</span>
        <div className="verbs"><button type="button" className="quiet danger" title="Remove the line from the composition" disabled={busy} onClick={() => void cp().removeAudio(l.id)}>Remove the line</button></div>
      </> : <><LayerSettings l={l} /><LayerEditor l={l} /></>}
    </div>
  )
}
