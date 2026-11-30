// K1e (D210, proto03 11): one declared parameter as a row of Edit's AI grid — the label, the help behind the ?, the range, the step, the unit
// and the choices are the recipe field's own (orchestrator/loom2/recipes.py, /capabilities.params); the row only holds the panel's value.
// A number with no default (the model's steps) shows blank as "the model's"; a choice left unset shows the declared default.
import { Help } from '../../frame/Help'
import { paramOf } from '../../frame/params'
import { useSession } from '../../store/session'
import { ValueField } from './widgets'

type Value = number | string | null
type Opt = { value: string | number; label: string; hint?: string | null }

export function DeclField({ kind, k, value, onChange }: { kind: string; k: string; value: Value; onChange: (v: Value) => void }) {
  const d = paramOf(useSession((s) => s.capabilities?.params?.[kind]), k)
  if (!d) return null
  const label = <label>{d.label}{d.help ? <> <Help text={d.help} /></> : null}</label>
  if (d.kind === 'choice') {
    const opts = (d.options ?? []) as unknown as Opt[]
    const base = (d.default as string | number | null) ?? opts[0]?.value ?? null          // no default declared (None: the model's own): the first choice
    const cur = value ?? base
    return <>{label}<div className="segmented" role="group" aria-label={d.label} data-decl={`${kind}.${k}`}>
      {opts.map((o) => <button key={String(o.value)} type="button" className={cur === o.value ? 'active' : ''} aria-pressed={cur === o.value} title={o.hint ?? undefined}
        onClick={() => onChange(o.value === base ? null : o.value)}>{o.label}</button>)}</div></>
  }
  const scale = d.scale ?? 1
  const lo = d.min ?? 0, hi = d.max ?? 1e9
  if (d.default == null) {                                                     // none: the model's (its preset) — blank until set
    return <>{label}<input type="number" aria-label={d.label} data-decl={`${kind}.${k}`} placeholder="the model's" min={lo * scale} max={hi * scale} step={d.step ?? 1}
      value={value == null ? '' : Number(value) * scale} style={{ width: 96 }}
      onChange={(e) => onChange(e.target.value === '' ? null : Math.min(hi, Math.max(lo, Number(e.target.value) / scale)))} /></>
  }
  return <>{label}<span data-decl={`${kind}.${k}`}><ValueField bare label={d.label} value={Number(value ?? d.default)} min={lo} max={hi} scale={scale} unit={d.unit ?? undefined}
    step={d.step != null ? d.step / scale : undefined} onChange={(v) => onChange(v === d.default ? null : v)} /></span></>
}
