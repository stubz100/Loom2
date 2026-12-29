// proto05 wave 2, step 2e (D295): the form of *Redo in the picked keyframes…* and of *Make this one …* — the version, the basis pictures that go,
// the sentence as the model gets it, the model and every setting of the painting — and the form of *Find them…*. Only a form's own button
// starts anything (redo.ts).
import { X } from 'lucide-react'
import { useEffect } from 'react'
import { api } from '../api/client'
import type { ParamCaps } from '../api/types'
import { CommandButton } from '../frame/CommandButton'
import { Help } from '../frame/Help'
import { defaultFirstItems, imageModelItems } from '../frame/modelCardItems'
import { declaredDefaults, paramFields, paramOf, type Over } from '../frame/params'
import { RunForm } from '../frame/RunForm'
import { defaultModel } from '../store/modelCaps'
import { useSession } from '../store/session'
import { useEditor } from '../suites/edit/editorStore'
import { LoraSlotsView, useLoraOptions } from '../suites/generate/LoraSlots'
import { secs } from '../suites/story/runStale'
import { numberOf, useBoard } from './boardStore'
import { showsWords, useCast, versionOf } from './castStore'
import { noCast, usePick } from './pick'
import { asked, find, findSettings, lookIn, openForm, plan, redo, redoSettings, setFind, setRedo, target, useRedo, type FindSettings, type RedoPlan, type RedoSettings } from './redo'

type Value = number | string | boolean
/** A settings record in a run form: its rows as the server declares them, its values as the rows show them (a share in %, pixels in MP). */
function rows<T extends object>(params: ParamCaps[] | undefined, keys: string[], now: T, put: (p: Partial<T>) => void, over: Record<string, Over> = {}) {
  const scale = (k: string) => paramOf(params, k)?.scale ?? 1, at = now as Record<string, Value | null>
  const whole = (k: string) => Number.isInteger(paramOf(params, k)?.default)
  return {
    fields: paramFields(params, keys, over),
    values: Object.fromEntries(keys.map((k) => { const v = at[k]; return [k, typeof v === 'number' ? +(v * scale(k)).toFixed(4) : v ?? 'default'] })) as Record<string, Value>,
    onChange: (k: string, v: Value) => put({ [k]: typeof v === 'number' ? (whole(k) ? Math.round(v / scale(k)) : +(v / scale(k)).toFixed(5)) : v === 'default' ? null : v } as Partial<T>),
  }
}
const PAINT = ['count', 'seed', 'expand', 'ref_max_px', 'prompt_mode', 'max_pixels', 'min_size', 'margin_pct', 'feather', 'blend', 'te_device']
const LOOK = ['grow', 'threshold', 'refine_iterations', 'max_size', 'expand', 'feather']
const list = (ns: number[]) => (ns.length < 2 ? ns.join('') : `${ns.slice(0, -1).join(', ')} and ${ns.at(-1)}`)
const inKeyframes = (ids: string[]) => { const ns = [...new Set(ids)].map(numberOf).filter(Boolean); return `${ns.length === 1 ? 'keyframe' : 'keyframes'} ${list(ns)}` }

function Head({ title, close }: { title: string; close: () => void }) {
  return <div className="st-form-head"><h3>{title}</h3><button type="button" className="quiet" title="Close" aria-label="close the form" onClick={close}><X size={14} /></button></div>
}

/** Which basis pictures go, for each version that is painted: a click leaves one out, another takes it along again. */
function Pictures({ versions, p }: { versions: string[]; p: RedoPlan | null }) {
  const t = target(), without = useRedo((s) => s.without)
  if (!t) return null
  return <>{versions.map((id) => {
    const v = versionOf(t.m, id), full = new Set(p?.items.find((i) => i.version === id)?.no_room)
    const there = v?.basis.filter((b) => b.state === 'here') ?? []
    return <div key={id} className="st-with" data-version={id}>{versions.length > 1 && <span>{v?.label}</span>}
      {there.map((b) => { const out = without.includes(b.asset_id), state = out ? 'out' : full.has(b.asset_id) ? 'room' : 'goes', shows = showsWords(b.shows)
        return <button key={b.asset_id} type="button" className={`st-with-one ${state}`} data-id={b.asset_id} aria-pressed={state === 'goes'} aria-label={shows || 'a basis picture'}
          title={`${shows ? `${shows} · ` : ''}${out ? 'left out this time — click to take it along' : state === 'room' ? `no room: this model takes ${p?.max_refs}` : 'click to leave it out this time'}`}
          onClick={() => useRedo.setState({ without: out ? without.filter((x) => x !== b.asset_id) : [...without, b.asset_id] })}><img src={api.thumbUrl(b.asset_id, 256)} alt="" /></button> })}
      {!there.length && <small>no basis picture yet: the sentence only</small>}</div>
  })}</>
}

export function RedoForm() {
  const caps = useSession((s) => s.capabilities), params = caps?.params?.cast_redo, looks = caps?.params?.cast_find
  const { plan: p, error, version, without, busy } = useRedo()
  useRedo((s) => s.redo); useRedo((s) => s.find)
  const view = useCast((s) => s.view); useCast((s) => `${s.member}/${s.version}/${s.tiles.join()}`)
  const board = useBoard((s) => s.view); usePick((s) => s.again); useEditor((s) => `${s.doc?.id}${!!s.selection}${s.quickMask}${s.editingMask}${!!s.transform}`)
  const t = target(), who = t?.m.id
  const key = JSON.stringify(asked(t))
  useEffect(() => { useRedo.setState({ version: null, without: [] }) }, [who])                             // another one: their own version and pictures
  useEffect(() => { const h = setTimeout(() => void plan(), 150); return () => clearTimeout(h) }, [key, view, board])
  const def = defaultModel('inpaint', caps), now = redoSettings()
  const models = defaultFirstItems(imageModelItems(caps, (c) => Array.isArray(c.recipes.inpaint) && c.recipes.inpaint.includes('fill')), def).map((c) => ({ ...c, label: c.label.replace(/ · JSON$/, '') }))
  const model = now.model_id && models.some((x) => x.id === now.model_id) ? now.model_id : def
  const loras = useLoraOptions(model)
  if (!t || !params) return null
  const encoders = (model ? caps?.models?.[model]?.te_options : null) ?? [], gguf = !!(encoders.find((e) => e.id === now.te_id) ?? encoders.find((e) => e.default))?.gguf
  const r = rows(params, t.here ? PAINT : [...PAINT.slice(0, 3), 'look_after', ...PAINT.slice(3)], now, setRedo, gguf ? { te_device: { fixed: 'the GPU — this encoder is a GGUF, it loads on the default device' } } : {})
  const items = p?.items ?? [], can = items.filter((i) => !i.why), cannot = items.filter((i) => i.why)
  const versions = t.version ? [t.version] : [...new Set(items.map((i) => i.version))]
  const words = [...new Set((can.length ? can : items).map((i) => i.words))]
  const why = t.here ? noCast() ?? (error || cannot[0]?.why || null) : !t.at.length ? 'pick keyframes first' : error ?? (p && !can.length ? cannot[0]?.why ?? null : null)
  const many = now.count * (t.here ? 1 : can.length), time = p?.estimate?.seconds ? `about ${secs(p.estimate.seconds * Math.max(1, many))}` : undefined
  const close = () => (t.here ? usePick.setState({ again: null }) : openForm(null))
  const sentence = paramOf(params, 'sentence'), plainSentence = declaredDefaults<RedoSettings>(params).sentence
  const setVersion = (v: string) => (t.here ? usePick.setState({ again: { member: t.m.id, version: v } }) : useRedo.setState({ version: v || null }))
  return (
    <div className="st-redo" data-testid="redo-form">
      <Head title={t.here ? `Make this one ${t.m.name}` : `Redo ${t.m.name}`} close={close} />
      <p className="st-facts">{t.here ? 'What is picked is painted again from their basis; it comes as a layer.' : t.at.length ? `In ${inKeyframes(t.at.map((x) => x.keyframe))}. Each new picture stands beside the old one until you use it.` : 'Pick the keyframes at the left.'}</p>
      {t.m.versions.length > 1 && <><label htmlFor="st-redo-version">In which version</label>
        <select id="st-redo-version" value={t.version ?? ''} onChange={(e) => setVersion(e.target.value)}>{!t.here && <option value="">as each keyframe asks</option>}{t.m.versions.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</select></>}
      <label>Basis pictures <Help text="The first ones first: a model that takes only a few gets those. Which ones there are, and their order, is in the Cast. A click leaves one out: for somebody seen from behind, leave out the pictures of the face, or they may be turned round." /></label>
      <Pictures versions={versions.length ? versions : [t.m.current]} p={p} />
      <label htmlFor="st-redo-sentence">{sentence?.label} <Help text={sentence?.help ?? ''} /></label>
      <textarea id="st-redo-sentence" rows={4} key={now.sentence} defaultValue={now.sentence} maxLength={2000} onBlur={(e) => { if (e.target.value !== now.sentence) setRedo({ sentence: e.target.value }) }} />
      {now.sentence !== plainSentence && <button type="button" className="quiet st-add" title={plainSentence} onClick={() => setRedo({ sentence: plainSentence })}>back to the default</button>}
      {words.length > 0 && <details className="st-as-sent" open><summary>As the model gets it</summary>{words.map((w) => <p key={w} className="st-words">{w || '(no words)'}</p>)}</details>}
      <RunForm testId="redo-settings" models={models} model={model ?? null} onModel={(id) => setRedo({ model_id: id === def ? null : id, te_id: null })} {...r} cost={time}>
        <button type="button" className="primary" disabled={!!why || busy || !p} title={why ?? undefined} onClick={() => void redo()}>{t.here ? `Make this ${t.m.name}` : can.length ? `Redo in ${can.length === 1 ? 'one keyframe' : `${can.length} keyframes`}` : 'Redo'}{now.count > 1 ? `, ${now.count} ${t.here ? 'to choose from' : 'each'}` : ''} ▶</button>
      </RunForm>
      {why && t.here && <p className="st-facts">{why}</p>}
      {!t.here && cannot.length > 0 && <div className="st-cannot">{[...new Set(cannot.map((i) => i.why!))].map((w) => <p key={w}>{inKeyframes(cannot.filter((i) => i.why === w).map((i) => i.keyframe ?? ''))}: {w}.</p>)}<CommandButton id="studio.cast.find" text /></div>}
      {without.length > 0 && <button type="button" className="quiet st-add" onClick={() => useRedo.setState({ without: [] })}>take all basis pictures along</button>}
      <LoraSlotsView opts={loras} loras={(now.loras ?? []).map((l) => ({ model_id: l.model_id, strength: l.strength ?? 1 }))} onChange={(l) => setRedo({ loras: l as RedoSettings['loras'] })} title={paramOf(params, 'loras')?.label ?? 'LoRAs'} help={paramOf(params, 'loras')?.help} />
      {encoders.length > 1 && <label className="kv"><span>{paramOf(params, 'te_id')?.label} <Help text={paramOf(params, 'te_id')?.help ?? ''} /></span>
        <select value={now.te_id && encoders.some((e) => e.id === now.te_id) ? now.te_id : ''} onChange={(e) => setRedo({ te_id: e.target.value || null })}>
          {encoders.map((e) => <option key={e.id} value={e.default ? '' : e.id}>{e.default ? `usual · ${e.label}` : e.label}{e.health === 'missing' ? ' (not on this computer)' : ''}</option>)}</select></label>}
      {!t.here && now.look_after && <details><summary>How the new outline is looked for</summary><RunForm testId="redo-look" models={[]} model={null} onModel={() => undefined} {...rows<FindSettings>(looks, LOOK, findSettings(), setFind)} /></details>}
      {version && !t.here && <p className="st-facts">A keyframe that asks for another version of {t.m.name} asks for this one once its new picture is used.</p>}
    </div>
  )
}

export function FindForm() {
  const caps = useSession((s) => s.capabilities), params = caps?.params?.cast_find
  const busy = useRedo((s) => s.busy); useRedo((s) => s.find)
  const view = useCast((s) => s.view), member = useCast((s) => s.member); useCast((s) => s.tiles.join()); useBoard((s) => s.view)
  const m = view?.members.find((x) => x.id === member)
  if (!m || !params) return null
  const at = lookIn(), blind = at.filter((p) => !p.who.box).length, has = at.length - blind
  const usual = m.cls === 'character' ? 'person' : m.name
  return (
    <div className="st-redo" data-testid="find-form">
      <Head title={`Find ${m.name}`} close={() => openForm(null)} />
      <p className="st-facts">{at.length ? `In ${inKeyframes(at.map((p) => p.keyframe))}.` : `Where ${m.name} is, is known in every keyframe. Pick one to look again.`}{blind ? ` ${blind === 1 ? 'One has' : `${blind} have`} no outline yet: there the words are looked for.` : ''}{has ? ` ${has === 1 ? 'One has' : `${has} have`} an outline: there it is looked for inside it.` : ''}</p>
      <RunForm testId="find-settings" models={[]} model={null} onModel={() => undefined} {...rows<FindSettings>(params, ['words', ...LOOK], findSettings(), setFind, { words: { placeholder: usual } })}>
        <button type="button" className="primary" disabled={!at.length || busy} title={at.length ? undefined : 'pick a keyframe first'} onClick={() => void find()}>Look in {at.length === 1 ? 'one keyframe' : `${at.length} keyframes`} ▶</button>
        <CommandButton id="studio.cast.notThem" text />
      </RunForm>
    </div>
  )
}
