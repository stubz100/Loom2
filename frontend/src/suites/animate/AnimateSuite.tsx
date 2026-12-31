// Animate suite (11): the image-to-video form (Inputs / Model / Length & Size / Presets) and its Animate ▶, now World › Sketches' motion
// test (RS6c). D263/D267: Clay's Process — the column, the player, the clips, the Performance cards — is retired; Draft makes every shot's
// clip. Every action is a registry command (animateCommands.ts, D32).
import { DeclHelp, DeclLabel } from '../../frame/DeclLabel'
import { Help } from '../../frame/Help'
import { EnhanceWordsButtons } from '../../frame/EnhanceButtons'
import type { WordsTarget } from '../../frame/enhanceWords'
import { VideoLoraSlots } from './VideoLoraSlots'
import { X } from 'lucide-react'
import { useEffect } from 'react'
import { api } from '../../api/client'
import { CommandButton } from '../../frame/CommandButton'
import { useMakeFor } from '../../store/origin'
import { PresetPanel } from '../../frame/PresetPanel'
import { fieldGlyph } from '../../frame/presetGlyphs'
import { handleKeysAt, markUsed, runCommand } from '../../frame/commands'
import { inField } from '../../frame/fieldKeys'
import { showMenu } from '../../frame/ContextMenu'
import { byOrder, shortName } from '../../store/modelCaps'
import { useSession } from '../../store/session'
import { CAMERA_MOVES, DEFAULT_CAMERA, frameMin, modelRules, MOTION_CHIPS, settleModel, useAnimate, type AnimPanel, type CameraMove } from './animateStore'
import './animate.css'
import '../../frame/modelCards.css'   // D186: the model cards' base rules
import { onlyAssets, useDropTarget, type DragPayload } from '../../frame/drag'
import { beatDrop, endDrop, startDrop } from '../../frame/dropRules'
import { registerKeyHost } from '../../frame/keyHosts'

const an = () => useAnimate.getState()

// ------------------------------------------------------------------ Panel · Inputs (11 §3a)
function Slot({ which }: { which: 'start' | 'end' }) {
  const id = useAnimate((s) => s.panel[which])
  const asset = useAnimate((s) => (id ? s.assets[id] : undefined))
  const set = (v: string | null) => (which === 'start' ? an().setStart(v) : an().setEnd(v))
  markUsed(which === 'start' ? 'anim.clearStart' : 'anim.clearEnd')     // D90 (01 §11.3): the ✕ and the slot's right-click run the command
  const verdict = (p: DragPayload) => (which === 'start' ? startDrop(p) : endDrop(p))   // D71: clips are not frames; the ghost says so
  const { ref, over } = useDropTarget((p) => onlyAssets(p) && verdict(p).verdict.ok, (p) => {
    if (which === 'end') { set(endDrop(p).end ?? null); return }
    const r = startDrop(p); set(r.start ?? null); if (r.end && !an().panel.end) an().setEnd(r.end)
  }, (p) => verdict(p).verdict)
  return (
    <div ref={ref} className={`slot${over ? ' over' : ''}`} onContextMenu={(e) => { if (id) showMenu(e, [which === 'start' ? { cmd: 'anim.clearStart' } : { cmd: 'anim.clearEnd' }, { cmd: 'anim.swap' }]) }}
      title={which === 'start' ? 'Start frame: drop a picture from the Bin, or Set as the start frame in its right-click menu' : 'End frame (optional): drop a picture from the Bin, or Use as the end frame in its right-click menu — enables first/last-frame mode'}>
      <span className="tag">{which === 'start' ? 'S' : 'E'}</span>
      {id ? <>
        <img src={api.thumbUrl(id, 512)} alt="" />
        <span className="meta">{asset ? `${asset.w}×${asset.h}${asset.kind === 'video' ? ' · a clip (use a frame)' : ''}` : id}</span>
        <button className="quiet x" title={`Clear ${which} frame`} aria-label={`Clear ${which} frame`} onClick={() => runCommand(which === 'start' ? 'anim.clearStart' : 'anim.clearEnd')}><X size={14} /></button>
      </> : <span className="cap">{which === 'start' ? 'start frame' : 'end frame (optional)'}<br /><small>{which === 'start' ? 'drop a tile · Shift+A' : 'drop a tile · Shift+Z'}</small></span>}
    </div>
  )
}

/** D201: the image-to-video prompt as the enhancer's field (Process › From the still, World › Sketches). */
const I2V_WORDS: WordsTarget = { key: 'i2v.prompt', suite: 'animate', words: () => an().panel.prompt, set: (text) => an().set({ prompt: text }),
  start: () => an().panel.start, modelId: () => an().panel.model_id }

function InputsTab() {
  const p = useAnimate((s) => s.panel)
  const assets = useAnimate((s) => s.assets)
  const caps = useSession((s) => s.capabilities?.i2v)
  const cur = caps?.models[p.model_id]
  const beats = !!cur?.recipes.beats                                       // D65: keyframe beats where the spec says so
  const beatModel = byOrder(caps?.models).find(([, m]) => m.recipes.beats)?.[1]
  const cfgPresets = Object.values(cur?.preset_params ?? {}).filter((x) => (x.cfg_high ?? 1) > 1 || (x.cfg_low ?? 1) > 1).map((x) => x.label.split(' · ')[0])
  const { ref: beatRef, over: beatOver } = useDropTarget((d) => onlyAssets(d) && beatDrop(d).verdict.ok, (d) => { const ids = beatDrop(d).take; ids.forEach((id, k) => an().addBeat(id, Math.round(an().panel.frames * (k + 1) / (ids.length + 1)))) }, (d) => beatDrop(d).verdict)
  return (
    <div className="anim-form">
      <div className="slots full"><Slot which="start" /><span className="slot-swap"><CommandButton id="anim.swap" /></span><Slot which="end" /></div>
      {p.end && cur && !beats && !cur.recipes.flf_holds && <span className="hint full">may morph mid-clip <Help text={`First/last-frame on ${cur.short}: a large pose or composition gap morphs mid-clip — try ${beatModel ? `${beatModel.short} beats` : 'a different end frame'} or a shorter clip when it does (11 §3a).`} /></span>}{/* review K95: rule 11 */}
      <DeclLabel kind="i2v" k="prompt_text"><EnhanceWordsButtons target={I2V_WORDS} /></DeclLabel>{/* K1f: I2V's declarations */}{/* D201: LTX's enhancer where the model names one */}
      <div>
        <textarea value={p.prompt} onChange={(e) => an().set({ prompt: e.target.value })} placeholder="motion, camera, mood — e.g. she turns toward the window, soft push-in" />
        <div className="chip-row">{MOTION_CHIPS.map((c) => <button key={c} onClick={() => an().set({ prompt: (p.prompt ? p.prompt.replace(/[\s,]*$/, '') + ', ' : '') + c })} title="append to the prompt">{c}</button>)}</div>
      </div>
      {cur?.takes_negative !== false && <>{/* D193: H3 has no negative (no CFG) */}
        <DeclLabel kind="i2v" k="negative" />
        <div>
          <label className="chk"><input type="checkbox" checked={p.use_negative} onChange={(e) => an().set({ use_negative: e.target.checked })} /> write my own</label>
          {p.use_negative ? <textarea value={p.negative} onChange={(e) => an().set({ negative: e.target.value })} placeholder="what to avoid" /> : <span className="hint">stock list <Help text={cur ? `${cur.short} uses its stock negative list${cfgPresets.length ? `; it only matters above CFG 1 (${cfgPresets.join(' / ')})` : ''}.` : 'The model uses its stock negative list.'} /></span>}
        </div>
      </>}
      {beats && <>
        <DeclLabel kind="i2v" k="beats" />
        <div>
          <div className="beats">
            {p.beats.map((b, i) => <div key={i} className="beat">
              <input type="number" min={1} max={p.frames - 1} value={b.frame} onChange={(e) => an().set({ beats: p.beats.map((x, k) => k === i ? { ...x, frame: Math.max(1, Math.min(p.frames - 1, Number(e.target.value) || 1)) } : x) })} title="frame index" />
              <span className="row"><img src={api.thumbUrl(b.asset_id, 256)} alt="" /><small>{assets[b.asset_id] ? `${assets[b.asset_id].w}×${assets[b.asset_id].h}` : b.asset_id}</small></span>
              {cur?.recipes.beat_strength === false ? <small title={`${cur.short} holds every picture in full`}>in full</small> : <input type="range" min={0.1} max={1} step={0.05} value={b.strength} onChange={(e) => an().set({ beats: p.beats.map((x, k) => k === i ? { ...x, strength: Number(e.target.value) } : x) })} title={`strength ${b.strength.toFixed(2)}`} />}
              <button className="quiet" title="Remove beat" aria-label="Remove beat" onClick={() => an().removeBeat(i)}><X size={14} /></button>
            </div>)}
          </div>
          <div ref={beatRef} className={`slot${beatOver ? ' over' : ''}`} style={{ aspectRatio: 'auto', minHeight: 40, marginTop: 6 }}>
            drop frames here <Help text="Frames dropped here are mid-clip keyframes (LTX: strength 0.3–1.0; H3 holds each in full); set each one's frame in its number field — the ♦ on the timeline shows where." />
          </div>
        </div>
      </>}
    </div>
  )
}

// ------------------------------------------------------------------ Panel · Model (11 §3b)
function ModelTab() {
  const p = useAnimate((s) => s.panel)
  const caps = useSession((s) => s.capabilities?.i2v)
  const models = byOrder(caps?.models)                                    // C3 / D65: what this build offers (the open build lists Wan only)
  const cur = caps?.models[p.model_id]
  const pp = cur?.preset_params[p.preset]                                 // D65: the preset's own steps / split / CFG / shift
  const loraHigh = !!pp?.lora_high
  const distilled = Object.entries(cur?.preset_params ?? {}).find(([, x]) => x.lora_high)     // the preset whose high expert runs a distilled LoRA
  const cap1 = (k: string) => k.charAt(0).toUpperCase() + k.slice(1)
  const presetLabel = (k: string) => cur?.presets[k] ?? k
  return (
    <div className="anim-form">
      <DeclLabel kind="i2v" k="model_id" />
      <div className="model-grid">
        {models.map(([id, m]) => {
          const r = modelRules(id)
          return <button key={id} className={`model-card${p.model_id === id ? ' active' : ''}`} onClick={() => an().setModel(id)}>
            <b>{m.short}{m.label.includes(' · ') ? ` (${m.label.split(' · ').slice(1).join(' · ')})` : ''}</b>
            <small>{m.label}</small>
            <small>{r.frames} f @ {r.fps} fps · {r.draft[0]}×{r.draft[1]}{m.recipes.beats ? ' · keyframe beats' : m.recipes.flf ? ' · FLF' : ''}{r.sound ? ' · sound' : ''}</small>
            <span className={`badge ${m.health} health`}>{m.health === 'missing' ? `fetch ${m.approx_gb} GB` : m.health}</span>
          </button>
        })}
        {/* D193: the H3 hero card is listed by the server once Settings › Licences confirms its licence (D17, D192) */}
      </div>
      <DeclLabel kind="i2v" k="preset" />
      <div className="segmented">{modelRules(p.model_id).presets.map((k) => <button key={k} className={p.preset === k ? 'active' : ''} onClick={() => an().set({ preset: k, steps: null, cfg: null, split: null, cfg_low: null, lora_high: null, lora_low: null })} title={presetLabel(k)}>{k}</button>)}</div>
      <span className="hint">{presetLabel(p.preset)}</span>
      {cur?.recipes?.camera && <>
        <DeclLabel kind="i2v" k="camera" />
        <div className="row camera-move">
          <select aria-label="camera move" value={p.camera?.move ?? DEFAULT_CAMERA.move} onChange={(e) => an().set({ camera: { move: e.target.value as CameraMove, speed: p.camera?.speed ?? DEFAULT_CAMERA.speed } })}>
            {CAMERA_MOVES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <input type="number" aria-label="camera speed" min={0.1} max={3} step={0.1} value={p.camera?.speed ?? DEFAULT_CAMERA.speed} onChange={(e) => an().set({ camera: { move: p.camera?.move ?? DEFAULT_CAMERA.move, speed: Math.min(3, Math.max(0.1, Number(e.target.value) || 1)) } })} />
          <span>× speed</span>
        </div>
      </>}
      <h4 className="full sect">advanced</h4>
      <DeclLabel kind="i2v" k="steps" />
      <div className="row"><input type="number" min={1} max={60} placeholder="preset" value={p.steps ?? ''} onChange={(e) => an().set({ steps: e.target.value === '' ? null : Number(e.target.value) })} /><span className="hint" style={{ margin: 0 }}>empty = the preset's steps{pp?.split != null ? ' (split high / low in the same ratio)' : ''}</span></div>
      {pp?.cfg_high != null && <>
        <DeclLabel kind="i2v" k="cfg" />
        <div className="row"><input type="number" min={1} max={12} step={0.5} placeholder={loraHigh ? `${pp.cfg_high} (distilled)` : String(pp.cfg_high)} value={p.cfg ?? ''} onChange={(e) => an().set({ cfg: e.target.value === '' ? null : Number(e.target.value) })} disabled={loraHigh} /><span className="hint" style={{ margin: 0 }}>high expert only{distilled ? `; ${cap1(distilled[0])} runs at CFG ${distilled[1].cfg_high ?? 1}` : ''}</span></div>
      </>}
      {pp?.split != null && <>{/* RS6i (D197 G2, B13): Wan's two experts — the step the low one takes over, its CFG, the Lightning LoRA on each; blank / unticked as the preset */}
        <DeclLabel kind="i2v" k="split" />
        <div className="row"><input type="number" aria-label="the experts' split" min={1} max={59} placeholder={String(pp.split)} value={p.split ?? ''} onChange={(e) => an().set({ split: e.target.value === '' ? null : Math.max(1, Math.round(Number(e.target.value))) })} /><span className="hint" style={{ margin: 0 }}>the low expert's first step</span></div>
        <DeclLabel kind="i2v" k="cfg_low" />
        <div className="row"><input type="number" aria-label="the low expert's CFG" min={1} max={12} step={0.5} placeholder={String(pp.cfg_low ?? 1)} value={p.cfg_low ?? ''} onChange={(e) => an().set({ cfg_low: e.target.value === '' ? null : Number(e.target.value) })} /></div>
        <DeclLabel kind="i2v" k="lora_high" />
        <div className="row">
          <label className="chk"><input type="checkbox" aria-label="Lightning on the high expert" checked={p.lora_high ?? !!pp.lora_high} onChange={(e) => an().set({ lora_high: e.target.checked === !!pp.lora_high ? null : e.target.checked })} /> high</label>
          <label className="chk"><input type="checkbox" aria-label="Lightning on the low expert" checked={p.lora_low ?? !!pp.lora_low} onChange={(e) => an().set({ lora_low: e.target.checked === !!pp.lora_low ? null : e.target.checked })} /> low</label>
          {(p.split != null || p.cfg_low != null || p.lora_high != null || p.lora_low != null) && <button type="button" className="link" onClick={() => an().set({ split: null, cfg_low: null, lora_high: null, lora_low: null })}>back to the preset's</button>}
        </div>
      </>}
      {cur?.lora_slots && <VideoLoraSlots modelId={p.model_id} loras={p.loras ?? []} set={(loras) => an().set({ loras })} />}
      {Object.values(cur?.preset_params ?? {}).some((x) => x.shift != null) && <>{/* D193: only where the graph has a shift (Wan); LTX's scheduler and H3 take none */}
        <DeclLabel kind="i2v" k="shift" />
        <div className="row"><input type="number" min={0.5} max={12} step={0.5} placeholder={pp?.shift != null ? String(pp.shift) : 'scheduler'} value={p.shift ?? ''} onChange={(e) => an().set({ shift: e.target.value === '' ? null : Number(e.target.value) })} /></div>
      </>}
    </div>
  )
}

// ------------------------------------------------------------------ Panel · Length & Size (11 §3c)
function EstimateLine() {
  const pv = useAnimate((s) => s.preview)
  const err = useAnimate((s) => s.previewError)
  const count = useAnimate((s) => s.panel.count)
  if (err) return <div className="estimate-line"><span className="missing">{err}</span></div>
  if (!pv) return <div className="estimate-line">preparing…</div>
  const secs = pv.estimate.seconds ?? 0
  return (
    <div className="estimate-line">
      <span>runs at <b>{pv.width}×{pv.height}</b> · <b>{pv.frames}</b> f @ {pv.fps} fps ({(pv.frames / pv.fps).toFixed(1)} s)</span>
      <span>{pv.label}</span>
      <span>≈ <b>{Math.round(secs / 60)} min</b>{count > 1 ? ` × ${count}` : ''} <small>({pv.estimate.source})</small></span>
      {pv.missing.length > 0 && <span className="missing">missing: {pv.missing.map((m) => m.model_id).join(', ')} <button onClick={() => useSession.getState().openModels({ missing: true })}>Fetch {pv.missing.reduce((a, m) => a + (m.approx_gb ?? 0), 0).toFixed(0)} GB</button></span>}{/* review K95: the sheet over Performance, not World behind it */}
    </div>
  )
}

function LengthTab() {
  const p = useAnimate((s) => s.panel)
  useSession((s) => s.capabilities?.i2v)                                  // re-render when the server's rules arrive (C25)
  const r = modelRules(p.model_id)
  const num = (k: keyof AnimPanel, lo: number, hi: number) => (e: React.ChangeEvent<HTMLInputElement>) => an().set({ [k]: Math.max(lo, Math.min(hi, Number(e.target.value) || lo)) } as Partial<AnimPanel>)
  return (
    <div className="anim-form">
      <label>tier</label>
      <div className="tiers">{(['draft', 'hd', 'custom'] as const).map((t) => <button key={t} className={p.tier === t ? 'active' : ''} onClick={() => an().setTier(t)} title={t === 'draft' ? `${r.draft[0]}×${r.draft[1]} (D18)` : t === 'hd' ? `${r.hd[0]}×${r.hd[1]} — slow on 16 GB` : r.maxPx ? `type a size (up to ${r.maxPx.toLocaleString()} pixels)` : 'type a size'}>{t === 'hd' ? 'HD' : t}</button>)}</div>
      <label>orientation</label>
      <div className="segmented">{(['landscape', 'portrait', 'square'] as const).map((o) => <button key={o} className={p.orientation === o ? 'active' : ''} onClick={() => an().setTier(p.tier === 'custom' ? 'draft' : p.tier, o)}>{o}</button>)}</div>
      <label>size<DeclHelp kind="i2v" k="width" /></label>
      <div className="row">
        <input type="number" min={128} max={1920} step={r.mult} value={p.width} onChange={(e) => an().set({ width: Number(e.target.value) || r.mult * 8, tier: 'custom' })} /> ×
        <input type="number" min={128} max={1920} step={r.mult} value={p.height} onChange={(e) => an().set({ height: Number(e.target.value) || r.mult * 8, tier: 'custom' })} />
        <span className="hint" style={{ margin: 0 }}>snaps to ×{r.mult}</span>
      </div>
      <DeclLabel kind="i2v" k="frames" />
      <div className="row"><input type="number" min={frameMin(r)} max={257} step={r.step} value={p.frames} onChange={num('frames', frameMin(r), 257)} /><span className="hint" style={{ margin: 0 }}>{r.step}n + {r.base} · {(p.frames / p.fps).toFixed(1)} s</span></div>
      <DeclLabel kind="i2v" k="fps" />
      <div className="row"><input type="number" min={8} max={48} value={p.fps} onChange={num('fps', 8, 48)} disabled={r.fpsFixed} title={r.fpsFixed ? `${r.short} runs at ${r.fps} fps (its sound is made at that rate)` : undefined} /><span className="hint" style={{ margin: 0 }}>{r.fpsFixed ? `fixed at ${r.fps}` : <>native {r.fps} <Help text="The master keeps the rate it was made at; conforming to the project's rate is an export step (D27)." /></>}</span></div>
      <DeclLabel kind="i2v" k="seed" />
      <div className="row">
        <div className="segmented">{(['random', 'fixed', 'increment'] as const).map((m) => <button key={m} className={p.seed_mode === m ? 'active' : ''} onClick={() => an().set({ seed_mode: m })}>{m}</button>)}</div>
        {p.seed_mode !== 'random' && <input type="number" min={1} value={p.seed} onChange={num('seed', 1, 2 ** 31)} />}
      </div>
      <label>count</label>
      <div className="row"><input type="number" min={1} max={8} value={p.count} onChange={num('count', 1, 8)} /><span className="hint" style={{ margin: 0 }}>variations per Animate (new seeds)</span></div>
      <div className="full"><EstimateLine /></div>
    </div>
  )
}

// ------------------------------------------------------------------ Panel · Presets · Clips
/** D119 (SC2): the saved Animate panels behind a +, the one applied beside it; save, apply, delete in the panel. */
function PresetsTab() {
  const caps = useSession((s) => s.capabilities)
  const presets = useAnimate((s) => s.presets)
  const last = useAnimate((s) => s.lastPreset)
  const items = presets.map((pr) => ({ id: pr.name, label: pr.name, icon: fieldGlyph('panel'), hint: `${shortName(pr.panel.model_id, caps)} · ${pr.panel.preset} · ${pr.panel.width}×${pr.panel.height}` }))
  const cur = items.find((i) => i.id === last)
  return (
    <div className="anim-presets">
      <PresetPanel label="Animate presets" size={44} showText items={items} selected={last} chosen={cur ? [cur] : []}
        title="The saved panels: model, preset, size, frames, seed mode and prompt (frames and beats are not saved) — apply one, save the current, delete"
        empty="None yet — Save the current panel keeps it under a name." saveLabel="Save the current panel…" onSave={(name) => an().savePreset(name || `Panel ${presets.length + 1}`)}
        onPick={(id) => an().applyPreset(id)}
        verbs={(f) => (f ? <button type="button" className="quiet danger" onClick={() => an().deletePreset(f)}>Delete “{f}”</button> : <span className="hint">Click a panel: it is applied; it can be deleted here.</span>)} />
      <span className="hint">{presets.length ? `${presets.length} saved` : 'No presets yet.'}</span>
    </div>
  )
}


/** The form's preview and model default, kept current while Animate's column is up. */
function useAnimateLoad(): void {
  const project = useSession((s) => s.project)
  const caps = useSession((s) => s.capabilities?.i2v)
  useEffect(() => { if (project?.open) { an().refreshPreview(); void an().loadPresets() } }, [project?.path]) // eslint-disable-line react-hooks/exhaustive-deps
  // C3 / D65: no model yet, or a persisted one this build does not offer (LTX under `open`) → the variant's i2v default
  const def = useSession((s) => s.capabilities?.defaults.i2v)
  useEffect(() => { settleModel() }, [caps, def])                         // review K85: the store settles it on every /capabilities too
}








function PrimaryAction() {
  const p = useAnimate((s) => s.panel)
  const pv = useAnimate((s) => s.preview)
  const err = useAnimate((s) => s.previewError)
  const project = useSession((s) => s.project)
  markUsed('anim.animate'); markUsed('anim.stage')
  const reason = !project?.open ? 'no project' : !p.start ? 'set a start frame' : err ? err : !pv ? 'preparing…' : pv.missing.length ? `weights missing: ${pv.missing.map((m) => m.model_id).join(', ')}` : null
  const eta = pv?.estimate.seconds ? `≈ ${Math.round(pv.estimate.seconds / 60)} min` : ''
  return (
    <div>
      <button className="primary" disabled={!!reason} onClick={() => runCommand('anim.animate')} title={`Animate (Ctrl+Enter) ${eta}`}>Animate {p.count > 1 ? `${p.count} ` : ''}▶ {eta}</button>
      <div style={{ display: 'flex', gap: 6, marginTop: 6 }}><button disabled={!!reason} onClick={() => runCommand('anim.stage')} title="Queue: add to the queue and run it later — Run now in the Dock (Ctrl+Shift+Enter)">Queue</button>{reason && <span className="disabled-why">{reason}</span>}</div>
    </div>
  )
}

// ------------------------------------------------------------------ Strip (11 §4)
export function useAnimateKeys() {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (useSession.getState().ui.suite !== 'animate') return
      if (document.querySelector('.ctx-menu')) return                     // D90: an open menu owns the arrows, Space and Enter
      if (inField(e)) return
      if (handleKeysAt('animate', e)) e.stopImmediatePropagation()   // D121: Performance's reach (animateCommands.ts) — Final's commands are its own mode's
    }
    window.addEventListener('keydown', h, { capture: true })
    return () => window.removeEventListener('keydown', h, { capture: true })
  }, [])
}

// U1 (D157): the keys are the shell's (frame/keyHosts.tsx), not the Strip's
registerKeyHost('animate', function AnimateKeys() { useAnimateKeys(); return null })

// ------------------------------------------------------------------ Stage (11 §4/§5)







// ------------------------------------------------------------------ Inspector (11 §6)





// ------------------------------------------------------------------ RS6b (D197 Q9 · Q12, proto02 01 §5.5): Process on Clay's shot bench




/** RS6c (D197 Q8, proto02 01 §4): World › Sketches' motion test — image to video from any picture (a sketch, by default the one selected),
 *  a mood test that is no shot's: no For chip, so the clip is free and lands in the Sketches. Inside a shot every clip starts from its clay
 *  (G4); this is the one place a clip starts from anything. */
export function SketchMotion({ start }: { start: string | null }) {
  useAnimateLoad()
  useEffect(() => { useMakeFor.getState().set('animate', null) }, [])                    // free: no shot's take
  useEffect(() => { if (start) an().setStart(start) }, [start])
  return (
    <div className="sketch-motion" data-testid="sketch-motion">
      <InputsTab /><h4>Model</h4><ModelTab /><h4>Length &amp; size</h4><LengthTab /><h4>Presets</h4><PresetsTab />
    </div>
  )
}
/** The motion test's foot: Animate ▶ and Queue, with why they cannot run. */
export function SketchMotionFoot() { return <PrimaryAction /> }



