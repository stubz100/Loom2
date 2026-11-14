// D199: the licence confirmations a model waits for, asked once at startup — every one neither ticked nor answered yet
// (`/capabilities.licences`, `Settings.licences_answered`). Save keeps the ticks and records each one shown as answered (an unticked box
// is a "no", not asked again); Later closes it until the next start. Settings › Licences is where an answer changes.
import { useState } from 'react'
import { Help } from './Help'
import { useSession } from '../store/session'

type Licence = { flag: string; model: string; summary: string; statement: string; help: string }

function pendingLicences(caps: { licences?: Licence[] } | null, settings: Record<string, unknown> | null): Licence[] {
  if (!caps || !settings) return []
  const answered = new Set((settings.licences_answered as string[] | undefined) ?? [])
  return (caps.licences ?? []).filter((l) => !settings[l.flag] && !answered.has(l.flag))
}

export function LicencePrompt() {
  const caps = useSession((s) => s.capabilities) as { licences?: Licence[] } | null
  const settings = useSession((s) => s.settings) as Record<string, unknown> | null
  const [later, setLater] = useState(false)
  const [ticks, setTicks] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState(false)
  const pending = pendingLicences(caps, settings)
  if (later || !pending.length) return null
  const save = async () => {
    setBusy(true)
    try {
      const answered = [...new Set([...((settings?.licences_answered as string[] | undefined) ?? []), ...pending.map((l) => l.flag)])]
      await useSession.getState().saveSettings({ licences_answered: answered, ...Object.fromEntries(pending.filter((l) => ticks[l.flag]).map((l) => [l.flag, true])) })
    } finally { setBusy(false) }
  }
  return (
    <div className="modal-backdrop">
      <div className="modal ask licence-prompt" role="dialog" aria-modal="true" aria-label="Licences" data-testid="licence-prompt">
        <div className="head">Licences <Help text="Some models wait for you to confirm how you use them. Asked once: an unticked box is not asked again — Settings › Licences changes it any time." /></div>
        <div className="body">
          {pending.map((l) => (
            <div key={l.flag} className="licence-row">
              <div><b>{l.model}</b> <span className="hint">{l.summary}</span> <Help text={l.help} /></div>
              <label className="ask-check"><input type="checkbox" aria-label={`confirm ${l.model}`} checked={!!ticks[l.flag]} onChange={(e) => setTicks({ ...ticks, [l.flag]: e.target.checked })} /> {l.statement}</label>
            </div>
          ))}
        </div>
        <div className="foot">
          <button onClick={() => setLater(true)} title="Ask again at the next start">Later</button>
          <button className="primary" disabled={busy} onClick={() => void save()}>Save</button>
        </div>
      </div>
    </div>
  )
}
