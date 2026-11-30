// LT1 (18 §3e, D25): the four LoRA slots of Generate's Model tab. The picker lists what GET /loras offers for the model — the project's
// trained LoRAs first (LT2), the roster's free LoRAs, the files under the loras folder — with a strength per slot; the ones that do not
// fit stay visible but disabled with the sentence. The recipe carries loras[], the preview names the files, the manifest records them.
// K1e (D210, proto03 11): the slots are a view on any recipe's `loras` (`LoraSlotsView`) — Make's here, Edit's AI tab's Inpaint and Refine.
import { useEffect, useState } from 'react'
import { http, unwrap } from '../../api/client'
import { Help } from '../../frame/Help'
import { panelModel, useGenerate } from './generateStore'

const SLOTS = [0, 1, 2, 3]

export interface LoraRef { model_id: string; strength: number }
export interface LoraOption { id: string; label: string; fits: boolean; why?: string | null; strength?: number | null; trigger?: string | null }

/** K1e: what the slots may hold for a model (GET /loras) — for a surface without Make's store. */
export function useLoraOptions(modelId: string | null | undefined): LoraOption[] {
  const [opts, setOpts] = useState<LoraOption[]>([])
  useEffect(() => {
    let live = true
    if (!modelId) { setOpts([]); return }
    void unwrap(http.GET('/loras', { params: { query: { model_id: modelId } } })).then((r) => { if (live) setOpts(r.items as LoraOption[]) }).catch(() => { if (live) setOpts([]) })
    return () => { live = false }
  }, [modelId])
  return opts
}

/** The slots on a recipe's `loras`: four pickers and their strengths; `trigger` offers a LoRA's trigger word where the surface has a prompt. */
export function LoraSlotsView({ opts, loras, onChange, trigger, title = 'LORA SLOTS', help }: {
  opts: LoraOption[]; loras: LoraRef[]; onChange: (next: LoraRef[]) => void
  trigger?: { wants: (word: string) => boolean; add: (word: string) => void }; title?: string; help?: string | null
}) {
  const fitting = opts.filter((o) => o.fits)
  const others = opts.filter((o) => !o.fits)
  const setSlot = (i: number, id: string) => {
    const next = loras.slice(0, 4)
    if (!id) { next.splice(i, 1) } else {
      const strength = next[i]?.strength ?? fitting.find((o) => o.id === id)?.strength ?? 1
      if (i < next.length) next[i] = { model_id: id, strength }
      else next.push({ model_id: id, strength })
    }
    onChange(next)
  }
  const setStrength = (i: number, v: number) => onChange(loras.map((l, j) => (j === i ? { ...l, strength: Math.max(0, Math.min(2, Number.isFinite(v) ? v : 1)) } : l)))
  const used = loras.length
  return (
    <div className="lora-slots">
      <h4 style={{ margin: '12px 0 6px', color: 'var(--fg3)', fontSize: 11 }}>{title}{help ? <> <Help text={help} /></> : null}</h4>
      <div className="gen-form" style={{ gridTemplateColumns: '84px 1fr' }}>
        {SLOTS.map((i) => {
          const cur = loras[i]
          const disabled = i > used                                              // the next free slot follows the last used one
          const word = cur ? opts.find((o) => o.id === cur.model_id)?.trigger : null
          return (
            <div key={`slot-${i}`} style={{ display: 'contents' }}>
              <label>slot {i + 1}</label>
              <div>
                <select aria-label={`LoRA slot ${i + 1}`} value={cur?.model_id ?? ''} disabled={disabled} style={{ width: 220 }} onChange={(e) => setSlot(i, e.target.value)}
                  title={cur ? (opts.find((o) => o.id === cur.model_id)?.why ?? opts.find((o) => o.id === cur.model_id)?.label ?? cur.model_id) : 'a LoRA to load after the model (D25)'}>
                  <option value="">— none —</option>
                  {fitting.map((o) => <option key={o.id} value={o.id} title={o.why ?? ''}>{o.label}</option>)}
                  {others.length > 0 && <optgroup label="does not fit this model">{others.map((o) => <option key={o.id} value={o.id} disabled title={o.why ?? ''}>{o.label} — {o.why}</option>)}</optgroup>}
                </select>
                {word && trigger?.wants(word) &&
                  <button className="quiet" aria-label={`add trigger ${i + 1}`} title="Put the LoRA's trigger word at the start of the prompt" onClick={() => trigger.add(word)}>+ trigger</button>}
                {cur && <> <input type="number" aria-label={`LoRA strength ${i + 1}`} step={0.05} min={0} max={2} value={cur.strength} style={{ width: 64 }} onChange={(e) => setStrength(i, Number(e.target.value))} title="strength_model of the LoraLoaderModelOnly node (0–2)" /></>}
              </div>
            </div>
          )
        })}
        <span className="hint">
          {opts.length === 0 ? 'no LoRA on disk for this model' : `${fitting.length} available${others.length ? `, ${others.length} for other models` : ''}`}
          <Help text={opts.length === 0 ? 'Train one in World (the LT wave) or put a .safetensors under the loras folder.' : 'A file LoRA declares no family: the job log names keys the engine cannot load.'} />
        </span>
      </div>
    </div>
  )
}

export function LoraSlots() {
  const g = useGenerate()
  const p = g.panel
  const modelId = panelModel(p)                                                     // M2: the model that runs (the panel's own id is blank for the default)
  useEffect(() => { void g.loadLoras(modelId) }, [modelId]) // eslint-disable-line react-hooks/exhaustive-deps
  return <LoraSlotsView opts={g.lorasAvailable as LoraOption[]} loras={p.loras} onChange={(loras) => g.set({ loras })}
    trigger={{ wants: (w) => p.prompt_mode === 'text' && !p.text.includes(w), add: (w) => g.set({ text: `${w}, ${p.text}`.replace(/, $/, '') }) }} />
}
