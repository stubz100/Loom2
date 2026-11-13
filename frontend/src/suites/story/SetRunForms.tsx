// RS2b (D197 G2; Q13, Q16): a place's set jobs' run forms — what the fit, the painting (the Fills, the clean) and the crowd's or walkers'
// loop run with, as the version keeps them (`ProfileVersion.set_run`); a change is kept at once, so the next job runs what is shown. The
// defaults are the measured ones, each said behind its ?. The model tiles come from /capabilities.set (D65: no model id here).
import { useState, type ReactNode } from 'react'
import { Help } from '../../frame/Help'
import type { Profile } from '../../api/types'
import { RunForm, type RunField } from '../../frame/RunForm'
import { useSession } from '../../store/session'
import { SET_RUN_DEFAULTS, useStory, type SetRun } from './storyStore'

type Version = Profile['versions'][number]
type Card = { id: string; label: string; short?: string; hint?: string | null; presets?: string[]; seconds?: number | null }
const cards = (xs: Card[] | undefined) => (xs ?? []).map((x) => ({ id: x.id, label: x.short ?? x.label, hint: x.hint, seconds: x.seconds ?? null }))
const runOf = (v: Version): SetRun => ({ ...SET_RUN_DEFAULTS, ...((v.set_run ?? {}) as Partial<SetRun>) })
const keep = (p: Profile, v: Version, patch: Partial<SetRun>) => void useStory.getState().putSetRun(p.id, v.id, { ...runOf(v), ...patch })

const FIT: RunField[] = [
  { key: 'lens_deg', label: 'lens °', kind: 'number', min: 0, max: 150, step: 1,
    help: "The picture's horizontal field of view, 20–150°. 0: MoGe reads it from the picture (the default, D143); set it when you know the lens the picture was made with." },
  { key: 'relief', label: 'relief', kind: 'choice', options: [{ value: 'cut', label: 'cut', hint: 'torn at depth edges — the default' }, { value: 'sheet', label: 'sheet', hint: 'one sheet, stretched across the edges' }],
    help: 'How the depth map becomes a surface before the set is fitted to it. Cut tears it where the depth jumps (the default, D120: a sheet smears a thing in front across the wall behind it); sheet keeps one surface.' },
  { key: 'decimation', label: 'decimation', kind: 'number', min: 1, max: 4, step: 1,
    help: 'Every n-th point of the depth map is kept (1–4). 2 is the default; 1 is the finest and slower, more is coarser.' },
]
const PAINT: RunField[] = [
  { key: 'fill_expand', label: 'Fill expand', kind: 'number', min: 0, max: 64, step: 1, help: 'A face\'s Fill: the unseen part grown by this many pixels before it is painted. 6 is the measured default (W21).' },
  { key: 'fill_feather', label: 'Fill feather', kind: 'number', min: 0, max: 64, step: 1, help: 'A face\'s Fill: its edge softened over this many pixels. 8 is the measured default (W21).' },
  { key: 'clean_feather', label: 'clean feather', kind: 'number', min: 0, max: 64, step: 1, help: 'The clean of the set picture under its things that move: its edge softened over this many pixels. 8 is the default (E57).' },
  { key: 'texel_cm', label: 'bake texel cm', kind: 'number', min: 0, max: 20, step: 0.5,
    help: "The bake: a face's texture pixel, in centimetres. 0: by the set's kind (D143: 1 cm a room, 2 cm a corridor, 4 cm a street or open ground — a larger face at a finer texel is a large texture to Fill). Bake again ▶ uses it." },
]

/** The fit's form: MoGe's tile, the lens, the relief, the decimation — above Build the set ▶. */
export function SetFitForm({ p, v, children }: { p: Profile; v: Version; children?: ReactNode }) {
  const caps = useSession((s) => s.capabilities?.set) as { fit_models?: Card[] } | undefined
  const run = runOf(v)
  const models = cards(caps?.fit_models)
  return <RunForm testId="set-fit-form" models={models} model={models[0]?.id ?? null} onModel={() => undefined} fields={FIT}
    values={{ lens_deg: run.lens_deg ?? 0, relief: run.relief, decimation: run.decimation }}
    onChange={(k, x) => keep(p, v, k === 'lens_deg' ? { lens_deg: Number(x) >= 20 ? Number(x) : null } : { [k]: x } as Partial<SetRun>)} cost="≈ 1 min">{children}</RunForm>
}

/** The painting's fields (the set's model card is the set's own, D186): the Fills' expand and feather, the clean's feather. */
export function SetPaintForm({ p, v, children }: { p: Profile; v: Version; children?: ReactNode }) {
  const run = runOf(v)
  return <RunForm testId="set-paint-form" models={[]} model={null} onModel={() => undefined} fields={PAINT}
    values={{ fill_expand: run.fill_expand, fill_feather: run.fill_feather, clean_feather: run.clean_feather, texel_cm: run.texel_m ? +(run.texel_m * 100).toFixed(1) : 0 }}
    onChange={(k, x) => keep(p, v, k === 'texel_cm' ? { texel_m: Number(x) >= 0.5 ? Number(x) / 100 : null } : { [k]: x } as Partial<SetRun>)}>{children}</RunForm>
}

/** The loop's form (a crowd's, the walkers'): the video model that runs from a first to a last frame, its preset, the start's refine. */
export function SetLoopForm({ p, v }: { p: Profile; v: Version }) {
  const caps = useSession((s) => s.capabilities?.set) as { loop_models?: Card[] } | undefined
  const run = runOf(v)
  const loops = caps?.loop_models ?? []
  if (!loops.length) return null
  const model = loops.find((m) => m.id === run.loop_model_id) ?? loops[0]
  const presets = model.presets?.length ? model.presets : ['draft']
  const fields: RunField[] = [
    { key: 'loop_preset', label: 'preset', kind: 'choice', options: presets.map((x) => ({ value: x, label: x })),
      help: "The loop's preset. Draft is the measured default (D173: Motion was no more reliable at twice the time)." },
    { key: 'crowd_strength', label: 'refine', kind: 'number', min: 0.05, max: 1, step: 0.05,
      help: "A crowd's start: how far the refine moves the face when it paints the people in. 0.6 is the measured default (E49b); less keeps the face, more changes it. The walkers are painted into their places by a Fill instead." },
  ]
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
