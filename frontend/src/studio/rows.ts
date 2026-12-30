import type { ParamCaps } from '../api/types'
import { paramFields, paramOf, type Over } from '../frame/params'

type Value = number | string | boolean
/** A settings record in a run form: its rows as the server declares them, its values as the rows show them (a share in %, pixels in MP). */
export function rows<T extends object>(params: ParamCaps[] | undefined, keys: string[], now: T, put: (p: Partial<T>) => void, over: Record<string, Over> = {}) {
  const scale = (k: string) => paramOf(params, k)?.scale ?? 1, at = now as Record<string, Value | null>
  const whole = (k: string) => Number.isInteger(paramOf(params, k)?.default)
  return {
    fields: paramFields(params, keys, over),
    values: Object.fromEntries(keys.map((k) => { const v = at[k]; return [k, typeof v === 'number' ? +(v * scale(k)).toFixed(4) : v ?? 'default'] })) as Record<string, Value>,
    onChange: (k: string, v: Value) => put({ [k]: typeof v === 'number' ? (whole(k) ? Math.round(v / scale(k)) : +(v / scale(k)).toFixed(5)) : v === 'default' ? null : v } as Partial<T>),
  }
}
