// K1e (D210, proto03 11): one declared parameter as a row of Edit's AI grid — the label, the help behind the ?, the range, the step, the unit
// and the choices are the recipe field's own (orchestrator/loom2/recipes.py, /capabilities.params); the row only holds the panel's value.
// A number with no default (the model's steps) shows blank as "the model's"; a choice left unset shows the declared default. K1f: `plain`
// for a panel value that is always set (the margin, the feather …: the row hands back the value itself, the default too); toggles.
import { Help } from '../../frame/Help'
import { paramOf } from '../../frame/params'
import { useSession } from '../../store/session'
import { ValueField } from './widgets'

type Value = number | string | boolean | null
type Opt = { value: string | number; label: string; hint?: string | null }

export function DeclField({ kind, k, value, onChange, plain = false, min, max, fixed, choices, own }: {
  kind: string; k: string; value: Value; onChange: (v: Value) => void
  fixed?: string                                                               // shown, not editable — what runs and why (T8: never offered when it cannot run)
  plain?: boolean                                                              // the panel keeps the value itself (no null for the default)
  own?: number | string | null                                                 // D305: what the model uses where the field is blank, shown in it
  choices?: string[]                                                           // a long list of the engine's own (the samplers): a menu, blank = the model's
  min?: number; max?: number                                                   // a narrower range the panel offers (the slider's), inside the declared one
}) {
  const d = paramOf(useSession((s) => s.capabilities?.params?.[kind]), k)
  if (!d) return null
  const help = d.help ? <> <Help text={d.help} /></> : null
  const label = <label>{d.label}{help}</label>
  if (fixed) return <>{label}<span className="hint" data-decl={`${kind}.${k}`} data-fixed>{fixed}</span></>
  if (choices) return <>{label}<select aria-label={d.label} data-decl={`${kind}.${k}`} value={String(value ?? '')} onChange={(e) => onChange(e.target.value || null)}>
    <option value="">{own != null ? `the model’s · ${own}` : 'the model’s'}</option>{choices.map((x) => <option key={x} value={x}>{x}</option>)}</select></>
  if (d.kind === 'text') return <>{label}<textarea rows={2} aria-label={d.label} data-decl={`${kind}.${k}`} placeholder={own != null ? `${own}` : d.placeholder ?? undefined} value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} /></>
  if (d.kind === 'toggle') {
    return <><label /><label className="chk" data-decl={`${kind}.${k}`}><input type="checkbox" checked={!!(value ?? d.default)} aria-label={d.label}
      onChange={(e) => onChange(plain || e.target.checked !== d.default ? e.target.checked : null)} /> {d.label}{help}</label></>
  }
  if (d.kind === 'choice') {
    const opts = (d.options ?? []) as unknown as Opt[]
    const base = (d.default as string | number | null) ?? opts[0]?.value ?? null          // no default declared (None: the model's own): the first choice
    const cur = value ?? base
    return <>{label}<div className="segmented" role="group" aria-label={d.label} data-decl={`${kind}.${k}`}>
      {opts.map((o) => <button key={String(o.value)} type="button" className={cur === o.value ? 'active' : ''} aria-pressed={cur === o.value} title={o.hint ?? undefined}
        onClick={() => onChange(!plain && o.value === base ? null : o.value)}>{o.label}</button>)}</div></>
  }
  const scale = d.scale ?? 1
  const lo = Math.max(d.min ?? -1e9, min ?? -1e9), hi = Math.min(d.max ?? 1e9, max ?? 1e9)
  if (d.default == null && !plain) {                                           // none: the model's (its preset) — blank until set
    return <>{label}<input type="number" aria-label={d.label} data-decl={`${kind}.${k}`} placeholder={own != null ? `${own}` : "the model's"} title={own != null ? `blank: the model’s, ${own}` : undefined} min={lo * scale} max={hi * scale} step={d.step ?? 1}
      value={value == null ? '' : Number(value) * scale} style={{ width: 96 }}
      onChange={(e) => onChange(e.target.value === '' ? null : Math.min(hi, Math.max(lo, Number(e.target.value) / scale)))} /></>
  }
  return <>{label}<span data-decl={`${kind}.${k}`}><ValueField bare label={d.label} value={Number(value ?? d.default)} min={lo} max={hi} scale={scale} unit={d.unit ?? undefined}
    step={d.step != null ? d.step / scale : undefined} onChange={(v) => onChange(!plain && v === d.default ? null : v)} /></span></>
}
