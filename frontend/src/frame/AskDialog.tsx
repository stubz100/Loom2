// In-app confirm / text prompt (07 §1: no native dialogs except OS file pickers — WebView2 routes window.confirm /
// window.prompt to a Tauri plugin that is not allowed, so they crash). Enter confirms, Escape cancels; the promise
// behind it resolves with true / the text, or null when cancelled. D125: a confirm may carry one checkbox (`check`); confirmed with it
// ticked, it resolves with 'checked'.
import { useEffect, useRef, useState } from 'react'
import { useSession } from '../store/session'

type Ask = NonNullable<ReturnType<typeof useSession.getState>['ask']>

/** One dialog per question, its value in the field from the first: the cursor marks what stands there when it arrives, so typing replaces it.
 *  Put in afterwards, the value came unmarked and "-40" typed over a 0 was "0-40", no number, and nothing was said (2027-01-01). */
export function AskDialog() {
  const ask = useSession((s) => s.ask)
  const [shown, setShown] = useState({ ask, n: 0 })
  if (shown.ask !== ask) setShown({ ask, n: shown.n + 1 })
  return ask ? <Question key={shown.n} ask={ask} /> : null
}

function Question({ ask }: { ask: Ask }) {
  const resolve = useSession((s) => s.resolveAsk)
  const [value, setValue] = useState(ask.initial ?? '')
  const [checked, setChecked] = useState(!!ask.checkOn)
  const [picks, setPicks] = useState<Record<string, string>>(() => Object.fromEntries((ask.choices ?? []).map((c) => [c.key, c.value])))                  // RS6e: the confirm's choices
  const okRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (ask.kind === 'confirm') okRef.current?.focus() }, [ask])
  const canOk = ask.kind === 'confirm' || !!ask.allowEmpty || value.trim().length > 0
  const ok = () => { if (canOk) resolve(ask.kind === 'prompt' ? (ask.multiline ? value.replace(/\s+$/, '') : value.trim()) : ask.choices?.length ? picks : ask.check && checked ? 'checked' : true) }
  const cancel = () => resolve(null)
  return (
    <div className="modal-backdrop" onClick={cancel}>
      <div className="modal ask" role="dialog" aria-modal="true" aria-label={ask.title} onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); cancel() } else if (e.key === 'Enter' && (!ask.multiline || e.ctrlKey || e.metaKey)) { e.stopPropagation(); e.preventDefault(); ok() } }}>
        <div className="head">{ask.title}</div>
        <div className="body">
          {ask.text && <p className="ask-text">{ask.text}</p>}
          {ask.kind === 'prompt' && !ask.multiline && <input type="text" autoFocus value={value} placeholder={ask.placeholder} onChange={(e) => setValue(e.target.value)} onFocus={(e) => e.target.select()} />}
          {ask.kind === 'prompt' && ask.multiline && <textarea autoFocus rows={10} value={value} placeholder={ask.placeholder} aria-label={ask.title} onChange={(e) => setValue(e.target.value)} />}{/* W2: Enter is a new line, Ctrl+Enter confirms */}
          {ask.kind === 'confirm' && (ask.choices ?? []).map((c) => (
            <div key={c.key} className="ask-choice" data-choice={c.key}><span>{c.label}</span>
              <span className="segmented" role="group" aria-label={c.label}>{c.options.map((o) => (
                <button key={o.value} type="button" className={picks[c.key] === o.value ? 'active' : ''} aria-pressed={picks[c.key] === o.value} title={o.hint}
                  onClick={() => setPicks({ ...picks, [c.key]: o.value })}>{o.label}</button>))}</span></div>))}
          {ask.kind === 'confirm' && ask.check && <label className="ask-check"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} /> {ask.check}</label>}
        </div>
        <div className="foot">
          <button onClick={cancel}>Cancel</button>
          <button ref={okRef} className={ask.danger ? 'danger' : 'primary'} disabled={!canOk} onClick={ok}>{ask.okLabel ?? 'OK'}</button>
        </div>
      </div>
    </div>
  )
}
