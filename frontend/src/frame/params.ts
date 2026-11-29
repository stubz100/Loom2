// K1 (D210, proto03 11): a run form's rows from the server's declarations (`/capabilities.params`, orchestrator/loom2/params.py) — the
// label, the help behind the ?, the range, the choices and the default are the recipe field's own, written once where the field is
// defined; a form says only which parameters it shows, in its order. A key the recipe does not declare is a fault, not a blank row.
import type { ParamCaps } from '../api/types'
import type { RunChoice, RunField } from './RunForm'

export const SEED_MAX = 2147483647

/** The declaration of `key` — a seed is declared as the recipe's `seeds` and shown as one `seed`. */
function find(params: readonly ParamCaps[], key: string): ParamCaps {
  const d = params.find((x) => x.key === key || (key === 'seed' && x.key === 'seeds'))
  if (!d) throw new Error(`no declared parameter ${key}`)
  return d
}

function toField(d: ParamCaps): RunField {
  const base = { key: d.kind === 'seed' ? 'seed' : d.key, label: d.label, help: d.help ?? undefined }
  switch (d.kind) {
    case 'choice':
      return { ...base, kind: 'choice', options: (d.options ?? []).map((o) => ({ value: o.value, label: String(o.label), hint: (o.hint as string | null) ?? undefined }) as RunChoice) }
    case 'number':
      return { ...base, kind: 'number', min: d.min ?? undefined, max: d.max ?? undefined, step: d.step ?? undefined }
    case 'seed':
      return { ...base, kind: 'number', min: 0, max: SEED_MAX, step: 1 }
    case 'text':
      return { ...base, kind: 'text', placeholder: d.placeholder ?? undefined }
    default:
      throw new Error(`a run form cannot draw the ${d.kind} parameter ${d.key}`)
  }
}

/** The run form's rows for these parameters of a recipe kind, in this order (none while the capabilities are not loaded). */
export function paramFields(params: readonly ParamCaps[] | undefined, keys: readonly string[]): RunField[] {
  return params ? keys.map((k) => toField(find(params, k))) : []
}

/** What runs when the author sets nothing: each parameter's declared default, keyed as the form keys it (`seed` for `seeds`). */
export function paramDefaults(params: readonly ParamCaps[] | undefined, keys: readonly string[]): Record<string, number | string> {
  const out: Record<string, number | string> = {}
  for (const k of keys) {
    if (!params) continue
    const d = find(params, k)
    out[d.kind === 'seed' ? 'seed' : d.key] = d.default as number | string
  }
  return out
}
