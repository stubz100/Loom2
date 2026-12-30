// RS2b (D197 G2; Q13, Q16): a place's set jobs' run forms — what the fit and the painting (the Fills, the clean) run with (D213: the
// crowd's and the walkers' loop went with them), as the version keeps them (`ProfileVersion.set_run`); a change is kept at once, so the
// next job runs what is shown. The
// defaults are the measured ones, each said behind its ?. The model tiles come from /capabilities.set (D65: no model id here). K1c: the
// rows and the defaults are `SetRun`'s declarations (orchestrator/loom2/story.py).
import { useState, type ReactNode } from 'react'
import { Help } from '../../frame/Help'
import { say } from '../../frame/say'
import type { Profile } from '../../api/types'
import { declaredDefaults, paramFields } from '../../frame/params'
import { Rack, type RackGroups } from '../../frame/Rack'
import { RunForm } from '../../frame/RunForm'
import { adjustKey, useAdjustLast, type Offer } from '../../frame/adjustLast'
import { CommandButton } from '../../frame/CommandButton'
import { useSession } from '../../store/session'
import { setBusyFor, useStory, type SetRun } from './storyStore'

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
  const adjust: Offer = { key: adjustKey.setPaint(p.id, v.id), label: 'Fill ▶', thing: `${p.name}'s set`, Form: () => <LastSetPaint pid={p.id} vid={v.id} />,   // K9f
    redo: { label: 'Fill again ▶', why: (faces) => fillAgainWhy(p.id, v.id, faces as string[] | undefined),
      run: (faces) => void import('./setBuilder').then((m) => m.fillSet((faces as string[] | undefined) ?? null, { pid: p.id, vid: v.id, name: p.name })) } }
  return <RunForm testId="set-paint-form" adjust={adjust} models={[]} model={null} onModel={() => undefined} fields={paramFields(params, PAINT)}
    values={{ fill_expand: run.fill_expand, fill_feather: run.fill_feather, clean_feather: run.clean_feather, texel_m: run.texel_m ? +(run.texel_m * 100).toFixed(1) : 0 }}
    onChange={(k, x) => keep(p, v, k === 'texel_m' ? { texel_m: Number(x) >= 0.5 ? Number(x) / 100 : null } : { [k]: x } as Partial<SetRun>)}>{children}</RunForm>
}

/** D235 (.docs/racks 00 §2): every other value the place's set jobs calculate with — the fit, the bake and Fill, the picture's letterbox,
 *  the things — kept on the version (SetRun) at once; the next job (and the page's bake) runs with them. */
const SET_RACK: RackGroups = [
  ['fitting the set', ['wall_share', 'wall_far_m', 'wall_top_m', 'floor_drop_m', 'level_max_deg', 'snap_deg', 'street_width_m', 'corridor_width_m']],
  ['sizes not seen', ['room_height_m', 'corridor_height_m', 'street_height_m', 'street_length_m', 'pavement_m']],
  ['the bake', ['texel_room', 'texel_corridor', 'texel_street', 'texel_ground']],
  ['what the Fill takes', ['unseen_cos', 'facade_cos', 'ground_cos', 'coarse_texels', 'fill_min', 'seam_band', 'seam_min', 'seam_max']],
  ['the picture\'s letterbox', ['bar_min', 'bar_max', 'bar_step', 'bar_share']],
  ['the things', ['clean_grow', 'clean_same', 'thin_step', 'thin_reach', 'far_m', 'shadow_ratio', 'shadow_side', 'shadow_reach', 'shadow_chroma', 'shadow_scale']],
]

export function SetRack({ p, v }: { p: Profile; v: Version }) {
  const params = useSession((s) => s.capabilities?.params?.set_run)
  const open = v.state === 'open'
  return <Rack testId="set-rack" title={say("the set's calculation", "what it is worked out with")} params={params} groups={SET_RACK} values={runOf(v) as never} editable={open} why={say('the version is final')}
    onChange={(k, x) => { if (open) keep(p, v, { [k]: x } as Partial<SetRun>) }} onReset={(d) => { if (open) keep(p, v, d as Partial<SetRun>) }}
    help={say("Everything the set's jobs calculate with, each at the value it runs now: how the set is fitted to the picture's depth (what counts as a wall, the floor, a street or a corridor, the snap to square), the sizes taken when the picture does not show them, the bake's texel per kind, what the Fill takes (unseen or too coarse a texel, the least worth filling, the seam's tone match), how the picture's letterbox bars are found, and the things' clean, thin parts, distance and shadows. Build the set, Bake, Fill and Clean use them at once.", "What the set is worked out with, each at the value it has now: how it is fitted to the depth of the picture (what counts as a wall, the floor, a street or a corridor, when a wall is square), the sizes taken where the picture does not show them, how fine a face is, which parts of a face are painted, how black bars in the picture are found, and what belongs to a thing taken out of it.")} />
}

/** JF4 (review J12): why the last Fill cannot run again now — its place gone, its set busy (a Fill or fit still on its way), its faces gone. */
function fillAgainWhy(pid: string, vid: string, faces: string[] | undefined): string | null {
  const v = useStory.getState().profiles.find((x) => x.id === pid)?.versions.find((x) => x.id === vid)
  if (!v?.place_set) return 'the place or its set is gone'
  if (setBusyFor(pid, vid)) return 'the set is still being fitted, filled or cleaned — wait for it'
  if (faces?.length && !faces.some((f) => v.place_set!.faces.some((x) => x.id === f && x.baked_asset_id))) return 'the faces it filled are gone'
  return null
}

/** K9f (proto03 19 §4): the paint form at Properties' foot for the place it last filled — its ▶ (adjust.redo) fills the faces that Fill
 *  filled again (JF4, review J14: exactly those — a new take of each, another seed). */
function LastSetPaint({ pid, vid }: { pid: string; vid: string }) {
  const p = useStory((s) => s.profiles.find((x) => x.id === pid))
  const v = p?.versions.find((x) => x.id === vid)
  const faces = useAdjustLast((s) => s.last?.args) as string[] | undefined
  if (!p || !v) return <span className="hint">The place is gone.</span>
  const n = faces?.length ?? 0
  return <SetPaintForm p={p} v={v}><CommandButton id="adjust.redo" className="primary adjust-redo" text
    label={n ? `Fill ${p.name}'s ${n} face${n === 1 ? '' : 's'} again ▶` : `Fill ${p.name}'s set ▶`} /></SetPaintForm>
}

/** RS2c (D197 G1 / G2, proto02 05 §B22–B25): the sentences the set's jobs add to their prompts — the Fills' and the
 *  clean's. Each shows its default; a rewritten one is kept on the version and runs instead (its {what}, {it} filled
 *  in), cleared it runs the default again. Behind one disclosure: the form stays clean (rule 11). */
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
      <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '▾' : '▸'} {say('The words the jobs add', 'The sentences added to the words')}{own ? ` · ${own} yours` : ''}</button>
      <Help text={say("Every Fill and clean adds a sentence of its own to its prompt — these. Each is shown with what it says now; rewrite one and the next job of its kind runs yours ({what} is the face's material or name, {it} 'it' or 'them'). Empty it to run the default again.", "Painting a face, and taking a thing out of the picture, adds a sentence of its own to the words: these. Each shows what it says now; written anew, the next one says that instead ({what} is what the face is made of or the thing's name, {it} is 'it' or 'them'). Emptied, it says what it said before.")} />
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
