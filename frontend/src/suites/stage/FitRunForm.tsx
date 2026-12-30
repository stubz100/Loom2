// D232 (proto01_rig 02 §11): Fit the body's run form — the skeleton panel's reference section. The keypoint read (its model tile, the person
// box) and the fit (how sure a point must be to count, the pull toward an adult's proportions, which measures are used) as FitSettings'
// declarations (/capabilities.params.body_fit), kept on the version at once (no save step, D191) and used by the fit job (model_id and boxes
// go into its keypoints recipe) and by every refit; *Fit again* refits from the points kept (on the CPU, at once). The last fit's measures
// are shown under it — the reference's value against the fitted figure's — so a change can be judged. D233 (§12): the rack under it — every
// other value of the calculation, in groups (the read: the person box's box_threshold and max_people; the points; how much each measure
// counts; the figure's calibration; the pull's targets; a human's limits; the solver; the checks; the sole), *defaults* puts them back.
import { useState, type ReactNode } from 'react'
import { Rack } from '../../frame/Rack'
import { say } from '../../frame/say'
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
  ['the stance', ['stance_conf', 'leg_stance_max']],                   // D236: the reference's stance, wherever the figure stands in it
]
const RACK_KEYS = FIT_RACK.flatMap(([, k]) => k)
/** D234: Read the hands closer's rack — its values live on FitSettings (closer_*), its button on the bench's foot. */
export const CLOSER_RACK: [string, string[]][] = [
  ['the crop', ['closer_crop_px', 'closer_margin', 'closer_min']],
  ['the reads', ['closer_inset', 'closer_inset2', 'closer_points', 'closer_enough', 'closer_accept']],
]
const CLOSER_KEYS = CLOSER_RACK.flatMap(([, k]) => k)
const MEASURE: Record<string, string> = { head_w: 'head (ears)', head_neck: 'nose to neck', torso: 'torso', shoulders: 'shoulders', hips: 'hips', leg: 'legs', arm: 'arms',
  palm: 'palm', elbow_at: 'elbow along the arm', knee_at: 'knee along the leg', toes: 'toes' }

/** What the next fit runs with: what the version keeps, else the declared defaults (the model: the build's). */
export function fitValues(v: Version): FitSettings {
  const params = useSession.getState().capabilities?.params?.body_fit
  return { model_id: null, ...(paramDefaults(params, [...FIT_PARAMS, ...RACK_KEYS, ...CLOSER_KEYS]) as Omit<FitSettings, 'model_id'>), ...(v.fit ?? {}) } as FitSettings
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
      <Rack testId="fit-rack" title="the calculation" params={params} groups={FIT_RACK} values={f as never} onChange={set} editable={open} why={say('the version is final')}
        onReset={(d) => { if (open) void useStory.getState().putFit(p.id, v.id, { ...f, ...d } as FitSettings) }}
        help={say("Everything the fit calculates with, each at the value it runs now: how the people are boxed, how sure a hand or foot point must be, how much each measure counts (0 leaves it out: its part keeps the body's own size), what a measure means on the stage figure, where the pull draws the elbow and knee, a human's limits, the solver's step and iterations, the checks that refuse a fit (arms held close, several figures) and the shoes' sole. Fit again uses them at once; Fit the body reads the picture again with them.")} />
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
      <button type="button" className="quiet" aria-expanded={shown} onClick={() => setShown(!shown)} title={say("each measure of the reference against the fitted figure's (shares of the nose-to-ankle height)")}>
        the fit's measures · worst {Math.round(worst * 100)} % off {shown ? '▴' : '▾'}</button>
      {shown && <table className="mono"><tbody>{rows.map((r) => <tr key={r.k} className={Math.abs(r.off) > 0.05 ? 'off' : ''}>
        <td>{MEASURE[r.k] ?? r.k}</td><td>{r.a.toFixed(3)}</td><td>{r.b.toFixed(3)}</td><td>{r.off >= 0 ? '+' : ''}{Math.round(r.off * 100)} %</td></tr>)}</tbody></table>}
    </div>
  )
}

/** D234: Read the hands closer's rack (FitSettings' closer_*), in the panel under the fit's. */
export function CloserRack({ p, v }: { p: Profile; v: Version }) {
  useSession((s) => s.capabilities?.params?.body_fit)
  const params = useSession.getState().capabilities?.params?.body_fit
  const f = fitValues(v)
  const open = v.state === 'open'
  return <Rack testId="closer-rack" title="reading the hands closer" params={params} groups={CLOSER_RACK} values={f as never} editable={open} why={say('the version is final')}
    onChange={(k, x) => { if (open) void useStory.getState().putFit(p.id, v.id, { ...f, [k]: x } as FitSettings) }}
    onReset={(d) => { if (open) void useStory.getState().putFit(p.id, v.id, { ...f, ...d } as FitSettings) }}
    help="Read the hands closer crops each hand of the A-pose round its points (× the margin, never smaller than the smallest crop), reads the crop at the size set on the engine, first at the first read's size and, when it saw fewer points than enough, again at the second; a read with at least the points to take it replaces the first read's hand (a point it does not see keeps the first read's). A hand whose first read has fewer points than needed is not tried." />
}
