// K1 (D210, proto03 11): a run form's rows from the server's declarations (`/capabilities.params`, orchestrator/loom2/params.py) — the
// label, the help behind the ?, the range, the choices and the default are the field's own, written once where the field is defined (a
// recipe's or a settings record's, K1c); a form says only which parameters it shows, in its order, and hands in what only it knows at run
// time — a model's presets, a placeholder with a name in it, why a row is fixed, a note after the help (`Over`). Never a label, a help or a
// range. A key that is not declared is a fault, not a blank row.
import type { ParamCaps } from '../api/types'
import type { RunChoice, RunField } from './RunForm'
import { say } from './say'

export const SEED_MAX = 2147483647

/** What a form may hand in for a row: the run-time facts, never what the declaration says. */
export interface Over { options?: RunChoice[]; placeholder?: string; fixed?: string; note?: string }

/** The declaration of `key` — a seed is declared as the recipe's `seeds` and shown as one `seed`. */
function find(params: readonly ParamCaps[], key: string): ParamCaps {
  const d = params.find((x) => x.key === key || (key === 'seed' && x.key === 'seeds'))
  if (!d) throw new Error(`no declared parameter ${key}`)
  return d
}

const shown = (v: number | null | undefined, scale: number) => (v == null ? undefined : +(v * scale).toFixed(6))

function toField(d: ParamCaps, o: Over = {}): RunField {
  const help = d.help ? (o.note ? `${d.help} ${o.note}` : d.help) : o.note
  const base = { key: d.kind === 'seed' ? 'seed' : d.key, label: say(d.label), help: help ? say(help) : undefined, fixed: o.fixed, ...(d.more ? { more: true } : {}) }
  const scale = d.scale ?? 1
  switch (d.kind) {
    case 'choice': {
      const options = o.options ?? (d.options ?? []).map((x) => ({ value: x.value, label: String(x.label), hint: x.hint ? say(x.hint as string) : undefined }) as RunChoice)
      return { ...base, kind: 'choice', options }
    }
    case 'number': {
      const min = shown(d.min, scale)                                          // a None shown as a number (0: read it from the picture) is in range
      return { ...base, kind: 'number', min: d.none_as != null && min != null ? Math.min(min, d.none_as) : min, max: shown(d.max, scale), step: d.step ?? undefined }
    }
    case 'seed':
      return { ...base, kind: 'number', min: 0, max: SEED_MAX, step: 1 }
    case 'text':
      return { ...base, kind: 'text', placeholder: o.placeholder ?? d.placeholder ?? undefined }
    case 'toggle':
      return { ...base, kind: 'toggle' }
    default:
      throw new Error(`a run form cannot draw the ${d.kind} parameter ${d.key}`)
  }
}

/** The run form's rows for these parameters, in this order (none while the capabilities are not loaded); `over` per key. */
export function paramFields(params: readonly ParamCaps[] | undefined, keys: readonly string[], over: Record<string, Over> = {}): RunField[] {
  return params ? keys.map((k) => toField(find(params, k), over[k])) : []
}

/** What runs when the author sets nothing: each parameter's declared default, keyed as the form keys it (`seed` for `seeds`). */
export function paramDefaults(params: readonly ParamCaps[] | undefined, keys: readonly string[]): Record<string, number | string | boolean> {
  const out: Record<string, number | string | boolean> = {}
  for (const k of keys) {
    if (!params) continue
    const d = find(params, k)
    out[d.kind === 'seed' ? 'seed' : d.key] = d.default as number | string | boolean
  }
  return out
}

/** Every declared parameter's default — a settings record with nothing kept (K1c: the set's run, the turn test). */
export function declaredDefaults<T>(params: readonly ParamCaps[] | undefined): T {
  return Object.fromEntries((params ?? []).map((d) => [d.key, d.default ?? null])) as T
}

/** One declaration (a form that draws its own row — the matte's — still takes its label, help and range from here). */
export function paramOf(params: readonly ParamCaps[] | undefined, key: string): ParamCaps | undefined {
  return params ? find(params, key) : undefined
}
