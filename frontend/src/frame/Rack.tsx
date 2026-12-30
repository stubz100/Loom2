// D233 → D234 (proto01_rig 02 §12–13): a rack — every value a one-click utility calculates with, folded under it until asked. Each group is a
// run form of the server's declarations (label, help behind the ?, range; the default the value it runs by default, T8); the fold says how
// many differ from the defaults and *defaults* puts them all back. The surface owns the values (kept on the thing, at once) and the saving.
import { useState } from 'react'
import type { ParamCaps } from '../api/types'
import { Help } from './Help'
import { paramDefaults, paramFields } from './params'
import { RunForm } from './RunForm'
import { say } from './say'

export type RackGroups = [string, string[]][]
type Value = number | string | boolean

export function Rack({ testId, title, help, params, groups, values, onChange, onReset, editable, why }: {
  testId: string; title: string; help: string
  params: readonly ParamCaps[] | undefined                                   // the declarations (/capabilities.params.<record>)
  groups: RackGroups                                                         // the groups' titles and their fields, in order
  values: Record<string, Value | null | undefined>
  onChange(key: string, value: Value): void
  onReset(defaults: Record<string, Value>): void
  editable: boolean; why?: string                                            // why not (shown on each row when it is not)
}) {
  const [shown, setShown] = useState(false)
  const keys = groups.flatMap(([, k]) => k)
  const defaults = paramDefaults(params, keys)
  const changed = keys.filter((k) => k in defaults && values[k] != null && values[k] !== defaults[k]).length
  if (!params) return null
  return (
    <div className="rack" data-testid={testId}>
      <div className="rack-head">
        <button type="button" className="quiet rack-toggle" aria-expanded={shown} data-testid={`${testId}-toggle`} onClick={() => setShown(!shown)}
          title={`${title} — ${help}`}>
          <span className="rack-title">{title}</span><span className="rack-mark">{shown ? '▴' : '▾'}</span>
          {changed ? <span className="rack-count">· {changed} changed</span> : null}</button>
        <Help text={help} />
        {shown && <button type="button" className="quiet" disabled={!editable || !changed} onClick={() => onReset(defaults)} data-testid={`${testId}-defaults`}
          title="every value here back to what it runs by default">defaults</button>}
      </div>
      {shown && groups.map(([name, ks]) => (
        <div className="rack-group" key={name} data-group={name}>
          <h5>{say(name)}</h5>
          <RunForm models={[]} model={null} onModel={() => undefined} fields={paramFields(params, ks).map((f) => ({ ...f, more: false, fixed: editable ? undefined : why ?? 'not editable' }))}
            values={Object.fromEntries(ks.map((k) => [k, (values[k] ?? defaults[k]) as Value]))} onChange={onChange} />
        </div>))}
    </div>
  )
}
