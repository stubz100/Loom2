// proto05 wave 1 (03 §1.5): making, in one bar at the foot of the room — the words, the basis, the model, how many, the time it takes, and
// every setting folded behind "settings". One button, one kind of run: the bar says which. Over an open picture its other side changes
// this picture, with the picture's own tools in the right column.
import { ChevronDown, ChevronUp, Minus, Plus, Square, X } from 'lucide-react'
import { useEffect } from 'react'
import { api } from '../api/client'

import { CommandButton } from '../frame/CommandButton'
import { runCommand } from '../frame/commands'
import { assetIds, onlyAssets, useDropTarget } from '../frame/drag'
import { imageModelItems } from '../frame/modelCardItems'
import { useSession } from '../store/session'
import { CameraSection, ModelSection, PreviewSection, PromptSection, RefsSection, SizeSection } from '../suites/generate/GenerateColumn'
import { DEFAULT_PANEL, panelModelOf, submitBlock, useGenerate, type Panel } from '../suites/generate/generateStore'
import { secs as said } from '../suites/story/runStale'
import { addBasis, ownPanel } from './actions'
import { ClayTile } from './ClayForm'
import { CountSection } from './CountForm'
import { LookFold, LookTile } from './LookForm'
import { AlongRow, Words } from './WordsBar'
import { useStudio } from './studioStore'

const SHAPES: [string, number, number][] = [['16:9', 16, 9], ['3:2', 3, 2], ['4:3', 4, 3], ['1:1', 1, 1], ['3:4', 3, 4], ['2:3', 2, 3], ['9:16', 9, 16], ['21:9', 21, 9]]
const snap = (n: number) => Math.max(256, Math.round(n / 16) * 16)
/** How many settings behind the fold are not what they are by default — said on the fold, so nothing acts unseen. */
const FOLDED: (keyof Panel)[] = ['ref_max_px', 'steps', 'guidance', 'cfg', 'sampler', 'scheduler', 'seed_mode', 'turbo', 'loras', 'negative', 'base_shift', 'max_shift', 'weight_dtype', 'te_id', 'te_device', 'tiled_vae']
const changed = (p: Panel): number => FOLDED.filter((k) => JSON.stringify(p[k] ?? null) !== JSON.stringify(DEFAULT_PANEL[k] ?? null)).length

function Basis() {
  const refs = useGenerate((g) => g.panel.refs)
  const g = useGenerate.getState()
  const { ref, over } = useDropTarget(onlyAssets, (p) => { addBasis(assetIds(p)) }, () => ({ ok: true, label: 'Use as a basis' }))
  return (
    <div ref={ref} className={`st-basis${over ? ' over' : ''}`} aria-label="basis pictures">
      <ClayTile />
      {refs.map((r, i) => <span key={r.asset_id} className="st-ref" title={r.note || `basis picture ${i + 1}`}><img src={api.thumbUrl(r.asset_id, 256)} alt={`basis picture ${i + 1}`} />
        <button aria-label={`remove basis picture ${i + 1}`} title="Remove" onClick={() => g.set({ refs: refs.filter((x) => x.asset_id !== r.asset_id) })}><X size={11} /></button></span>)}
      <span className="st-ref-hint">{refs.length ? '' : 'basis'}</span>
      <LookTile />
    </div>
  )
}

function New() {
  const g = useGenerate(), p = g.panel
  const caps = useSession((s) => s.capabilities), open = useStudio((s) => s.settings)
  const project = useSession((s) => !!s.project?.open)
  const mid = panelModelOf(p, caps), models = imageModelItems(caps, (c) => !!c.recipes.t2i)
  const set = useStudio.getState().set
  const why = submitBlock(g, project), n = changed(p), secs = g.preview?.estimate.seconds, refSecs = g.preview?.estimate.refs_seconds, heavy = g.preview?.estimate.refs_fit === 'spill', fits = g.preview?.estimate.refs_fit_px, r = p.width / p.height
  const shape = SHAPES.find(([, w, h]) => Math.abs(r - w / h) < 0.02)
  return (
    <div className="st-new">
      <Basis />
      {p.prompt_mode === 'text'
        ? <Words />
        : <button className="st-tree" onClick={() => set({ settings: true })}>The words are in the settings, field by field.</button>}
      <AlongRow />
      <div className="st-new-row">
        <CommandButton id="studio.name" /><CommandButton id="studio.clay" /><CommandButton id="studio.look" />
        <select value={mid} onChange={(e) => g.setModel(e.target.value)} aria-label="model" title={models.find((m) => m.id === mid)?.hint ?? undefined}>{models.map((m) => <option key={m.id} value={m.id} disabled={!!m.off}>{m.label.replace(/ · JSON$/, '')}{m.health === 'missing' ? ' (not on this computer)' : ''}</option>)}</select>
        <select value={shape?.[0] ?? ''} aria-label="shape" title={`${p.width} × ${p.height}`} onChange={(e) => { const s = SHAPES.find(([x]) => x === e.target.value); if (s) { const a = p.width * p.height, w = Math.sqrt((a * s[1]) / s[2]); g.set({ width: snap(w), height: snap((w * s[2]) / s[1]), tier: 'custom' }) } }}>
          {!shape && <option value="">{p.width} × {p.height}</option>}{SHAPES.map(([x]) => <option key={x}>{x}</option>)}</select>
        <span className="stepper" title="how many"><button aria-label="fewer" disabled={p.count <= 1} onClick={() => g.set({ count: p.count - 1 })}><Minus size={12} /></button><b>{p.count}</b><button aria-label="more" disabled={p.count >= 16} onClick={() => g.set({ count: p.count + 1 })}><Plus size={12} /></button></span>
        <button className={`st-fold${open ? ' active' : ''}`} aria-expanded={open} onClick={() => runCommand('studio.settings')} title="Every setting of the making">{open ? <ChevronDown size={13} /> : <ChevronUp size={13} />} settings{n ? ` · ${n} changed` : ''}</button>
        {heavy && <span className="st-heavy" title="The basis pictures do not fit on the graphics card beside the model, so each step waits for the computer's memory.">too many for the card{fits ? <button title="Smaller copies are shown to the model; the size is in the settings, under Basis pictures" onClick={() => g.set({ ref_max_px: fits })}>read them at {fits} px</button> : ' — leave some out'}</span>}
        <span className="st-time" title={refSecs ? `about ${said(Math.max(1, refSecs))} of each picture is for its ${g.preview!.refs} basis picture${g.preview!.refs === 1 ? '' : 's'}` : undefined}>{secs ? `about ${said(secs * p.count)}` : ''}</span>
        <button className="primary" disabled={!!why} title={why ?? 'Make (Ctrl+Enter)'} onClick={() => runCommand('studio.make')}>Make{p.count > 1 ? ` ${p.count}` : ''}</button>
      </div>
    </div>
  )
}

/** Every setting, in folds. */
export function Settings() {
  return (
    <div className="st-settings" data-testid="making-settings">
      {([['Words', PromptSection], ['Basis pictures', RefsSection], ['Look', LookFold], ['Camera', CameraSection], ['Model and sampling', ModelSection], ['Size and how many', SizeSection], ['Counting the people', CountSection]] as const).map(([t, S], i) => (
        <details key={t} open={i === 4 || i === 5}><summary>{t}</summary><S /></details>))}
      <PreviewSection />
      <button className="quiet" onClick={() => { const p = useGenerate.getState().panel; useGenerate.getState().set({ ...structuredClone(DEFAULT_PANEL), style_id: undefined, style_without: [], prompt_mode: 'text', text: p.text, model_id: p.model_id, refs: p.refs, width: p.width, height: p.height, tier: p.tier, count: p.count }) }}>All as they were at first</button>
    </div>
  )
}

export function MakeBar() {
  const view = useStudio((s) => s.view), making = useStudio((s) => s.making), open = useStudio((s) => s.settings)
  const running = useSession((s) => s.queue?.running ?? null)
  useEffect(() => { ownPanel(); void useGenerate.getState().refreshPreview() }, [])
  const set = useStudio.getState().set, inPicture = view === 'picture', here = inPicture && making === 'this'
  return (
    <footer className="st-make" aria-label="making">
      {open && !here && <Settings />}
      <div className="st-make-bar">
        {inPicture && <div className="segmented st-which"><button className={here ? '' : 'active'} onClick={() => set({ making: 'new' })}>New picture</button><button className={here ? 'active' : ''} onClick={() => set({ making: 'this' })}>This picture</button></div>}
        {here ? <div className="st-new-row this"><span className="st-facts">Changing this picture: a part, all of it, by words, or larger. The tools are at the right.</span></div> : <New />}
        {running && <button className="quiet" title="Stop what is being made" aria-label="stop" onClick={() => void useSession.getState().cancelJob(running)}><Square size={13} /></button>}
      </div>
    </footer>
  )
}
