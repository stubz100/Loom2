// The settings of a node of a graph, each drawn from its declaration (K1, K3c) — in the Inspector of today's Draft and Post, and in the
// new version's Shot room, which has no editor of nodes on the screen (this part loads without it).
import { useState, type ReactNode } from 'react'
import type { ParamCaps } from '../../api/types'
import { Help } from '../../frame/Help'
import { say } from '../../frame/say'
import { useSession } from '../../store/session'
import './draft.css'

/** The declaration in the words of the version on the screen. */
const inWords = (d: ParamCaps): ParamCaps => ({ ...d, label: say(d.label), help: d.help ? say(d.help) : d.help,
  options: d.options?.map((o) => { const x = o as { label?: string; hint?: string | null }; return { ...o, ...(x.label ? { label: say(x.label) } : {}), ...(x.hint ? { hint: say(x.hint) } : {}) } }) }) as ParamCaps

export type V = unknown
const isText = (d: ParamCaps) => d.kind === 'text' || d.kind === 'model'

/** One setting, drawn from its declaration; `onSet(null)` returns it to its default. Text commits when left, a number when left or Enter.
 *  K7d: `extra` follows a number (its key button); `onMenu` is its label's right-click (Key it here, Clear key). */
export function Prop({ d: declared, value, onSet, extra, onMenu }: { d: ParamCaps; value: V; onSet: (v: V) => void; extra?: ReactNode; onMenu?: (e: React.MouseEvent) => void }) {
  const d = inWords(declared)
  const models = useSession((s) => s.models)
  const cur = value ?? d.default ?? null
  const [draft, setDraft] = useState<string | null>(null)
  const label = <label onContextMenu={onMenu} data-prop-label={d.key}>{d.label}{d.help ? <> <Help text={d.help} /></> : null}</label>
  const key = `${d.key}`
  if (d.kind === 'toggle') {
    return <>{<label />}<label className="chk" data-prop={key}><input type="checkbox" checked={!!cur} aria-label={d.label} onChange={(e) => onSet(e.target.checked === !!d.default ? null : e.target.checked)} /> {d.label}{d.help ? <> <Help text={d.help} /></> : null}</label></>
  }
  if (d.kind === 'choice') {
    const opts = (d.options ?? []) as { value: string | number; label: string; hint?: string | null }[]
    return <>{label}<select data-prop={key} aria-label={d.label} value={cur == null ? '' : String(cur)} onChange={(e) => { const o = opts.find((x) => String(x.value) === e.target.value); onSet(o == null || o.value === d.default ? null : o.value) }}>
      {d.default == null && <option value="">the model's</option>}
      {opts.map((o) => <option key={String(o.value)} value={String(o.value)} title={o.hint ?? undefined}>{o.label}</option>)}</select></>
  }
  if (d.kind === 'number' || d.kind === 'seed') {
    const scale = d.scale ?? 1
    const shown = draft ?? (cur == null ? '' : String(+(Number(Array.isArray(cur) ? cur[0] : cur) * scale).toFixed(6)))
    const commit = () => {
      if (draft === null) return
      setDraft(null)
      if (draft.trim() === '') { onSet(null); return }
      let v = Number(draft) / scale
      if (!Number.isFinite(v)) return
      if (d.min != null) v = Math.max(d.min, v)
      if (d.max != null) v = Math.min(d.max, v)
      onSet(d.kind === 'seed' && d.key === 'seeds' ? [Math.round(v)] : v === d.default ? null : v)
    }
    return <>{label}<span className="d-num"><input type="number" data-prop={key} aria-label={d.label} value={shown} placeholder={d.default == null ? "the model's" : undefined}
      min={d.min != null ? d.min * scale : undefined} max={d.max != null ? d.max * scale : undefined} step={d.step ?? (d.kind === 'seed' ? 1 : 'any')}
      onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />{d.unit ? <small> {d.unit}</small> : null}{extra}</span></>
  }
  if (isText(d)) {
    const shown = draft ?? (cur == null ? '' : String(cur))
    const commit = () => { if (draft === null) return; setDraft(null); onSet(draft.trim() === '' ? null : draft) }
    const long = d.key.includes('prompt') || d.key === 'negative'
    const list = d.kind === 'model' ? `models-${key}` : undefined
    return <>{label}{long
      ? <textarea data-prop={key} aria-label={d.label} rows={3} value={shown} placeholder={d.placeholder ?? undefined} onChange={(e) => setDraft(e.target.value)} onBlur={commit} />
      : <input data-prop={key} aria-label={d.label} value={shown} list={list} placeholder={d.placeholder ?? (d.default == null ? "the model's" : undefined)} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />}
      {list && <datalist id={list}>{models.filter((m) => m.folder === 'diffusion_models' || m.folder === 'checkpoints').map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</datalist>}</>
  }
  // a list or an object (the references, the camera, LoRA slots): as JSON, kept when it reads
  const shown = draft ?? (cur == null ? '' : JSON.stringify(cur))
  const bad = draft !== null && draft.trim() !== '' && (() => { try { JSON.parse(draft); return false } catch { return true } })()
  return <>{label}<textarea data-prop={key} aria-label={d.label} rows={2} className={bad ? 'bad' : ''} value={shown} onChange={(e) => setDraft(e.target.value)}
    onBlur={() => { if (draft === null || bad) return; setDraft(null); onSet(draft.trim() === '' ? null : JSON.parse(draft)) }} /></>
}
