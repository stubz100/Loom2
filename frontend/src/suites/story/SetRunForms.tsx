// RS2b (D197 G2; Q13, Q16): a place's set jobs' run forms — what the fit, the painting (the Fills, the clean) and the crowd's or walkers'
// loop run with, as the version keeps them (`ProfileVersion.set_run`); a change is kept at once, so the next job runs what is shown. The
// defaults are the measured ones, each said behind its ?. The model tiles come from /capabilities.set (D65: no model id here). K1c: the
// rows and the defaults are `SetRun`'s declarations (orchestrator/loom2/story.py); the loop's form hands in the model's presets.
import { useState, type ReactNode } from 'react'
import { Help } from '../../frame/Help'
import type { Profile } from '../../api/types'
import { declaredDefaults, paramFields } from '../../frame/params'
import { RunForm } from '../../frame/RunForm'
import { useSession } from '../../store/session'
import { useStory, type SetRun } from './storyStore'

type Version = Profile['versions'][number]
type Card = { id: string; label: string; short?: string; hint?: string | null; presets?: string[]; seconds?: number | null }
const cards = (xs: Card[] | undefined) => (xs ?? []).map((x) => ({ id: x.id, label: x.short ?? x.label, hint: x.hint, seconds: x.seconds ?? null }))
const setParams = () => useSession.getState().capabilities?.params?.set_run
const runOf = (v: Version): SetRun => ({ ...declaredDefaults<SetRun>(setParams()), ...((v.set_run ?? {}) as Partial<SetRun>) })
const keep = (p: Profile, v: Version, patch: Partial<SetRun>) => void useStory.getState().putSetRun(p.id, v.id, { ...runOf(v), ...patch })

const FIT = ['lens_deg', 'relief', 'decimation'] as const
const PAINT = ['fill_expand', 'fill_feather', 'clean_feather', 'texel_m'] as const

/** The fit's form: MoGe's tile, the lens, the relief, the decimation — above Build the set ▶. */
export function SetFitForm({ p, v, children }: { p: Profile; v: Version; children?: ReactNode }) {
  const caps = useSession((s) => s.capabilities?.set) as { fit_models?: Card[] } | undefined
  const run = runOf(v)
  const models = cards(caps?.fit_models)
  const params = useSession((s) => s.capabilities?.params?.set_run)
  return <RunForm testId="set-fit-form" models={models} model={models[0]?.id ?? null} onModel={() => undefined} fields={paramFields(params, FIT)}
    values={{ lens_deg: run.lens_deg ?? 0, relief: run.relief, decimation: run.decimation }}
    onChange={(k, x) => keep(p, v, k === 'lens_deg' ? { lens_deg: Number(x) >= 20 ? Number(x) : null } : { [k]: x } as Partial<SetRun>)} cost="≈ 1 min">{children}</RunForm>
}

/** The painting's fields (the set's model card is the set's own, D186): the Fills' expand and feather, the clean's feather. */
export function SetPaintForm({ p, v, children }: { p: Profile; v: Version; children?: ReactNode }) {
  const run = runOf(v)
  const params = useSession((s) => s.capabilities?.params?.set_run)
  return <RunForm testId="set-paint-form" models={[]} model={null} onModel={() => undefined} fields={paramFields(params, PAINT)}
    values={{ fill_expand: run.fill_expand, fill_feather: run.fill_feather, clean_feather: run.clean_feather, texel_m: run.texel_m ? +(run.texel_m * 100).toFixed(1) : 0 }}
    onChange={(k, x) => keep(p, v, k === 'texel_m' ? { texel_m: Number(x) >= 0.5 ? Number(x) / 100 : null } : { [k]: x } as Partial<SetRun>)}>{children}</RunForm>
}

/** The loop's form (a crowd's, the walkers'): the video model that runs from a first to a last frame, its preset, the start's refine. */
export function SetLoopForm({ p, v }: { p: Profile; v: Version }) {
  const caps = useSession((s) => s.capabilities?.set) as { loop_models?: Card[] } | undefined
  const run = runOf(v)
  const params = useSession((s) => s.capabilities?.params?.set_run)
  const loops = caps?.loop_models ?? []
  if (!loops.length) return null
  const model = loops.find((m) => m.id === run.loop_model_id) ?? loops[0]
  const presets = model.presets?.length ? model.presets : ['draft']
  const fields = paramFields(params, ['loop_preset', 'crowd_strength'], { loop_preset: { options: presets.map((x) => ({ value: x, label: x })) } })
  return <RunForm testId="set-loop-form" models={cards(loops)} model={model.id}
    onModel={(id) => keep(p, v, { loop_model_id: id, loop_preset: (loops.find((m) => m.id === id)?.presets ?? []).includes(run.loop_preset) ? run.loop_preset : 'draft' })}
    fields={fields} values={{ loop_preset: presets.includes(run.loop_preset) ? run.loop_preset : 'draft', crowd_strength: run.crowd_strength }}
    onChange={(k, x) => keep(p, v, { [k]: x } as Partial<SetRun>)} cost="81 frames at 16 fps, first frame = last" />
}

/** RS2c (D197 G1 / G2, proto02 05 §B22–B25): the sentences the set's jobs add to their prompts — the Fills', the crowd's and the walkers',
 *  the loops' camera, the clean's. Each shows its default; a rewritten one is kept on the version and runs instead (its {what}, {people},
 *  {motion}, {who}, {it} filled in), cleared it runs the default again. Behind one disclosure: the form stays clean (rule 11). */
export function SetWords({ p, v }: { p: Profile; v: Version }) {
  const caps = useSession((s) => s.capabilities?.set) as { words?: { key: string; label: string; default: string }[] } | undefined
  const [open, setOpen] = useState(false)
  const run = runOf(v)
  const list = caps?.words ?? []
  if (!list.length) return null
  const own = Object.keys(run.words ?? {}).length
  const put = (key: string, text: string) => {
    const words = { ...(run.words ?? {}) }
    if (text.trim() && text.trim() !== list.find((w) => w.key === key)?.default) words[key] = text.trim(); else delete words[key]
    keep(p, v, { words })
  }
  return (
    <section className="set-words" data-testid="set-words">
      <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '▾' : '▸'} The words the jobs add{own ? ` · ${own} yours` : ''}</button>
      <Help text="Every Fill, crowd, walkers' loop and clean adds a sentence of its own to its prompt — these. Each is shown with what it says now; rewrite one and the next job of its kind runs yours ({what} is the face's material or name, {people}, {motion} and {who} your words or the default ones, {it} 'it' or 'them'). Empty it to run the default again." />
      {open && list.map((w) => (
        <label key={w.key} className="set-word" data-word={w.key}><span>{w.label}</span>
          <textarea key={`${w.key}:${run.words?.[w.key] ?? ''}`} rows={2} defaultValue={run.words?.[w.key] ?? w.default} aria-label={w.label} disabled={v.state !== 'open'}
            onBlur={(e) => { if (e.target.value.trim() !== (run.words?.[w.key] ?? w.default)) put(w.key, e.target.value) }} />
          {run.words?.[w.key] ? <button type="button" className="quiet" onClick={() => put(w.key, '')} title={w.default}>back to the default</button> : null}
        </label>
      ))}
    </section>
  )
}
