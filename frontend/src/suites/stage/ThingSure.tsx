// RS9 (D197 G2; proto02 05 A23): how sure SAM 3 must be of the thing the points pick — the segment's `threshold` declaration (its label,
// help, range and default from /capabilities, T8). A change finds again on the same points; blank: the default the worker runs.
import { useState } from 'react'
import { Help } from '../../frame/Help'
import { paramOf } from '../../frame/params'
import { useSession } from '../../store/session'

export function ThingSure({ value, onChange, disabled }: { value: number | null; onChange: (v: number | null) => void; disabled?: boolean }) {
  const d = paramOf(useSession((s) => s.capabilities?.params?.segment), 'threshold')
  const def = Number(d?.default ?? 0.5)
  const [text, setText] = useState<string | null>(null)
  const lo = d?.min ?? 0, hi = d?.max ?? 1
  const commit = () => {
    if (text === null) return
    setText(null)
    const n = Number(text)
    if (!text.trim()) { if (value !== null) onChange(null); return }
    if (!Number.isFinite(n)) return
    const c = Math.min(hi, Math.max(lo, n))
    if (c !== (value ?? def)) onChange(c === def ? null : c)
  }
  return (
    <label className="kv thing-sure" data-testid="thing-sure">
      <span>{d?.label ?? 'threshold'}{d?.help ? <> <Help text={d.help} /></> : null}</span>
      <input type="number" aria-label="how sure SAM 3 must be" min={lo} max={hi} step={d?.step ?? 0.05} disabled={disabled}
        value={text ?? String(value ?? def)} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
    </label>
  )
}
