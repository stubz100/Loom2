// D198: image to video's LoRA slots on Wan 2.2 — Make's four slots (LT1: GET /loras lists what fits the model, the ones that do not stay
// visible with the sentence), each with its strength and the expert it joins: Wan 2.2 runs a high-noise and a low-noise model and its LoRAs
// ship as a pair, so a pair takes two slots (high, low); a LoRA made for both takes one (both). They load after the preset's Lightning LoRA.
import { useEffect, useState } from 'react'
import { http, unwrap } from '../../api/client'
import { Help } from '../../frame/Help'
import type { LoraOption } from '../generate/generateStore'
import { useAnimate, type VideoLora } from './animateStore'

const SLOTS = [0, 1, 2, 3]
const EXPERTS: [VideoLora['expert'], string][] = [['both', 'both'], ['high', 'high'], ['low', 'low']]

export function VideoLoraSlots({ modelId }: { modelId: string }) {
  const loras = useAnimate((s) => s.panel.loras) ?? []
  const [got, setGot] = useState<{ model: string; items: LoraOption[] }>({ model: '', items: [] })
  useEffect(() => {
    if (!modelId) return
    let live = true
    void unwrap(http.GET('/loras', { params: { query: { model_id: modelId } } })).then((r) => { if (live) setGot({ model: modelId, items: r.items }) }).catch(() => undefined)
    return () => { live = false }
  }, [modelId])
  const opts = got.model === modelId ? got.items : []                              // the model's own list, never the last model's
  const set = (next: VideoLora[]) => useAnimate.getState().set({ loras: next })
  const fitting = opts.filter((o) => o.fits)
  const others = opts.filter((o) => !o.fits)
  const guess = (name: string): VideoLora['expert'] => (/high/i.test(name) ? 'high' : /low/i.test(name) ? 'low' : 'both')   // a pair's files say which they are
  const setSlot = (i: number, id: string) => {
    const next = loras.slice(0, 4)
    if (!id) next.splice(i, 1)
    else {
      const slot: VideoLora = { model_id: id, strength: next[i]?.strength ?? 1, expert: guess(opts.find((o) => o.id === id)?.label ?? id) }
      if (i < next.length) next[i] = slot
      else next.push(slot)
    }
    set(next)
  }
  const patch = (i: number, p: Partial<VideoLora>) => set(loras.map((l, j) => (j === i ? { ...l, ...p } : l)))
  return <>
    <label>LoRAs <Help text="Wan 2.2 runs two models — high noise for the first steps, low noise for the rest — and its LoRAs come as a pair: put the high file on high and the low file on low; a LoRA made for both takes one slot. They load after the preset's Lightning LoRA. A file under the loras folder says no family: the job log names keys the engine cannot load." /></label>
    <div className="video-lora-slots" data-testid="video-loras">
      {SLOTS.map((i) => {
        const cur = loras[i]
        if (i > loras.length) return null                                          // the next free slot follows the last used one
        return <div key={i} className="row">
          <select aria-label={`video LoRA slot ${i + 1}`} value={cur?.model_id ?? ''} style={{ maxWidth: 200 }} onChange={(e) => setSlot(i, e.target.value)}
            title={cur ? (opts.find((o) => o.id === cur.model_id)?.label ?? cur.model_id) : 'a LoRA to load on the experts'}>
            <option value="">{cur ? '— none —' : '+ LoRA'}</option>
            {fitting.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            {others.length > 0 && <optgroup label="does not fit this model">{others.map((o) => <option key={o.id} value={o.id} disabled title={o.why ?? ''}>{o.label} — {o.why}</option>)}</optgroup>}
          </select>
          {cur && <>
            <input type="number" aria-label={`video LoRA strength ${i + 1}`} step={0.05} min={0} max={2} value={cur.strength} style={{ width: 58 }}
              onChange={(e) => patch(i, { strength: Math.max(0, Math.min(2, Number.isFinite(Number(e.target.value)) ? Number(e.target.value) : 1)) })} title="its strength (0–2)" />
            <div className="segmented" role="group" aria-label={`video LoRA expert ${i + 1}`}>
              {EXPERTS.map(([k, l]) => <button key={k} type="button" className={cur.expert === k ? 'active' : ''} onClick={() => patch(i, { expert: k })} title={k === 'both' ? 'on both experts' : `on the ${k}-noise expert only`}>{l}</button>)}
            </div>
          </>}
        </div>
      })}
      {fitting.length === 0 && <span className="hint">no LoRA under the loras folder</span>}
    </div>
  </>
}
