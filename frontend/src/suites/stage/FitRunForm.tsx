// D232 (proto01_rig 02 §11): Fit the body's run form — the skeleton panel's reference section. The keypoint read (its model tile, the person
// box) and the fit (how sure a point must be to count, the pull toward an adult's proportions, which measures are used) as FitSettings'
// declarations (/capabilities.params.body_fit), kept on the version at once (no save step, D191) and used by the fit job (model_id and boxes
// go into its keypoints recipe) and by every refit; *Fit again* refits from the points kept (on the CPU, at once). The last fit's measures
// are shown under it — the reference's value against the fitted figure's — so a change can be judged. D233 (§12): the rack under it — every
// other value of the calculation, in groups (the read: the person box's box_threshold and max_people; the points; how much each measure
// counts; the figure's calibration; the pull's targets; a human's limits; the solver; the checks; the sole), *defaults* puts them back.
import { useState, type ReactNode } from 'react'
import { Help } from '../../frame/Help'
import type { FitSettings, Profile } from '../../api/types'
import { paramDefaults, paramFields } from '../../frame/params'
import { RunForm } from '../../frame/RunForm'
import { useSession } from '../../store/session'
import { useStory } from '../story/storyStore'

type Version = Profile['versions'][number]
type KeypointCaps = { model_id: string | null; models: { id: string; label: string; short?: string; hint?: string | null; seconds?: number | null }[] }
export const FIT_PARAMS = ['boxes', 'conf', 'pull'] as const
/** D233: the rack's groups — every other value of the fit's calculation (FitSettings' declarations, in this order). */
export const FIT_RACK: [string, string[]][] = [
  ['the read', ['box_threshold', 'max_people']],
  ['the points', ['hand_conf', 'foot_conf']],
  ['how much each measure counts', ['w_head', 'w_head_neck', 'w_torso', 'w_shoulders', 'w_hips', 'w_legs', 'w_arms', 'w_palm', 'w_elbow', 'w_knee', 'w_toes']],
  ['the figure', ['palm_per_leg', 'toes_per_leg', 'ears_per_head']],
  ['the pull\'s targets', ['home_elbow', 'home_knee']],
  ['a human\'s limits', ['head_min', 'head_max', 'arms_min', 'arms_max', 'legs_min', 'legs_max']],
  ['the solver', ['max_step', 'iterations']],
  ['the checks', ['arms_close', 't_pose_deg', 'several_share']],
  ['the sole', ['sole', 'sole_max']],
]
const RACK_KEYS = FIT_RACK.flatMap(([, k]) => k)
const MEASURE: Record<string, string> = { head_w: 'head (ears)', head_neck: 'nose to neck', torso: 'torso', shoulders: 'shoulders', hips: 'hips', leg: 'legs', arm: 'arms',
  palm: 'palm', elbow_at: 'elbow along the arm', knee_at: 'knee along the leg', toes: 'toes' }

/** What the next fit runs with: what the version keeps, else the declared defaults (the model: the build's). */
export function fitValues(v: Version): FitSettings {
  const params = useSession.getState().capabilities?.params?.body_fit
  return { model_id: null, ...(paramDefaults(params, [...FIT_PARAMS, ...RACK_KEYS]) as Omit<FitSettings, 'model_id'>), ...(v.fit ?? {}) } as FitSettings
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
      <FitRack f={f} open={open} set={set} reset={() => { const d = paramDefaults(params, RACK_KEYS); if (open) void useStory.getState().putFit(p.id, v.id, { ...f, ...d } as FitSettings) }} />
      <FitReport v={v} />
    </>
  )
}

/** D233: the rack — every other value of the calculation, folded until asked; each group a run form of FitSettings' declarations. */
function FitRack({ f, open, set, reset }: { f: FitSettings; open: boolean; set: (k: string, x: number | string | boolean) => void; reset: () => void }) {
  const [shown, setShown] = useState(false)
  const params = useSession.getState().capabilities?.params?.body_fit
  const defaults = paramDefaults(params, RACK_KEYS)
  const rec = f as unknown as Record<string, number | boolean>
  const changed = RACK_KEYS.filter((k) => k in defaults && rec[k] !== defaults[k]).length
  return (
    <div className="fit-rack" data-testid="fit-rack">
      <div className="fit-rack-head">
        <button type="button" className="quiet" aria-expanded={shown} data-testid="fit-rack-toggle" onClick={() => setShown(!shown)}
          title="every other value of the fit's calculation">the calculation {shown ? '▴' : '▾'}{changed ? ` · ${changed} changed` : ''}</button>
        <Help text="Everything the fit calculates with, each at the value it runs now: how the people are boxed, how sure a hand or foot point must be, how much each measure counts (0 leaves it out: its part keeps the body's own size), what a measure means on the stage figure, where the pull draws the elbow and knee, a human's limits, the solver's step and iterations, the checks that refuse a fit (arms held close, several figures) and the shoes' sole. Fit again uses them at once; Fit the body reads the picture again with them." />
        {shown && <button type="button" className="quiet" disabled={!open || !changed} onClick={reset} data-testid="fit-rack-defaults" title="every value of the calculation back to what it runs by default">defaults</button>}
      </div>
      {shown && FIT_RACK.map(([title, keys]) => (
        <div className="fit-rack-group" key={title} data-group={title}>
          <h5>{title}</h5>
          <RunForm models={[]} model={null} onModel={() => undefined} fields={paramFields(params, keys).map((x) => ({ ...x, more: false, fixed: open ? undefined : 'the version is final' }))}
            values={Object.fromEntries(keys.map((k) => [k, rec[k]]))} onChange={set} />
        </div>))}
    </div>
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
