// D232 (proto01_rig 02 §11): Fit the body's run form — the skeleton panel's reference section. The keypoint read (its model tile, the person
// box) and the fit (how sure a point must be to count, the pull toward an adult's proportions, which measures are used) as FitSettings'
// declarations (/capabilities.params.body_fit), kept on the version at once (no save step, D191) and used by the fit job (model_id and boxes
// go into its keypoints recipe) and by every refit; *Fit again* refits from the points kept (on the CPU, at once). The last fit's measures
// are shown under it — the reference's value against the fitted figure's — so a change can be judged.
import { useState, type ReactNode } from 'react'
import type { FitSettings, Profile } from '../../api/types'
import { paramDefaults, paramFields } from '../../frame/params'
import { RunForm } from '../../frame/RunForm'
import { useSession } from '../../store/session'
import { useStory } from '../story/storyStore'

type Version = Profile['versions'][number]
type KeypointCaps = { model_id: string | null; models: { id: string; label: string; short?: string; hint?: string | null; seconds?: number | null }[] }
export const FIT_PARAMS = ['boxes', 'conf', 'pull', 'head', 'palm', 'toes'] as const
const MEASURE: Record<string, string> = { head_w: 'head (ears)', head_neck: 'nose to neck', torso: 'torso', shoulders: 'shoulders', hips: 'hips', leg: 'legs', arm: 'arms',
  palm: 'palm', elbow_at: 'elbow along the arm', knee_at: 'knee along the leg', toes: 'toes' }

/** What the next fit runs with: what the version keeps, else the declared defaults (the model: the build's). */
export function fitValues(v: Version): FitSettings {
  const params = useSession.getState().capabilities?.params?.body_fit
  return { model_id: null, ...(paramDefaults(params, FIT_PARAMS) as Omit<FitSettings, 'model_id'>), ...(v.fit ?? {}) } as FitSettings
}

export function FitRunForm({ p, v, children }: { p: Profile; v: Version; children?: ReactNode }) {
  const caps = useSession((s) => s.capabilities?.keypoints) as KeypointCaps | undefined
  useSession((s) => s.capabilities?.params?.body_fit)                     // drawn again when the declarations land
  const params = useSession.getState().capabilities?.params?.body_fit
  const f = fitValues(v)
  const open = v.state === 'open'
  const set = (key: string, value: number | string | boolean) => { if (open) void useStory.getState().putFit(p.id, v.id, { ...f, [key]: value } as FitSettings) }
  const models = (caps?.models ?? []).map((m) => ({ id: m.id, label: m.short ?? m.label, hint: m.hint, seconds: m.seconds ?? null, measured: true }))
  return (
    <>
      <RunForm testId="fit-run-form" models={models} model={f.model_id ?? caps?.model_id ?? null} onModel={(id) => set('model_id', id)}
        fields={paramFields(params, FIT_PARAMS)} values={Object.fromEntries(FIT_PARAMS.map((k) => [k, f[k] as number | boolean]))} onChange={set}>{children}</RunForm>
      <FitReport v={v} />
    </>
  )
}

/** The last fit's measures: the reference's ratio (of the nose-to-ankle height) against the fitted figure's, and how far apart. */
function FitReport({ v }: { v: Version }) {
  const [shown, setShown] = useState(false)
  const rep = v.body_fit_report as Record<string, { reference?: number; dummy?: number; fitted?: number }> | null | undefined
  if (!rep || !Object.keys(rep).length) return null
  const rows = Object.entries(rep).map(([k, r]) => { const a = r.reference ?? 0, b = r.fitted ?? r.dummy ?? 0; return { k, a, b, off: a ? (b - a) / a : 0 } })
  const worst = rows.reduce((m, r) => Math.max(m, Math.abs(r.off)), 0)
  return (
    <div className="fit-report" data-testid="fit-report">
      <button type="button" className="quiet" aria-expanded={shown} onClick={() => setShown(!shown)} title="each measure of the reference against the fitted figure's (shares of the nose-to-ankle height)">
        the fit's measures · worst {Math.round(worst * 100)} % off {shown ? '▴' : '▾'}</button>
      {shown && <table className="mono"><tbody>{rows.map((r) => <tr key={r.k} className={Math.abs(r.off) > 0.05 ? 'off' : ''}>
        <td>{MEASURE[r.k] ?? r.k}</td><td>{r.a.toFixed(3)}</td><td>{r.b.toFixed(3)}</td><td>{r.off >= 0 ? '+' : ''}{Math.round(r.off * 100)} %</td></tr>)}</tbody></table>}
    </div>
  )
}
