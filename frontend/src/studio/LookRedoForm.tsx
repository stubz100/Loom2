// proto05 wave 2, step 2g (D295): the form of *Redo in this look…* — in which look, what of it goes, the sentence, the model and every setting of
// the making. Only its own button starts anything (lookRedo.ts).
import { useEffect } from 'react'
import { api } from '../api/client'
import type { ParamCaps } from '../api/types'
import { CommandButton } from '../frame/CommandButton'
import { Help } from '../frame/Help'
import { defaultFirstItems, imageModelItems } from '../frame/modelCardItems'
import { declaredDefaults, paramOf } from '../frame/params'
import { RunForm } from '../frame/RunForm'
import { defaultModel } from '../store/modelCaps'
import { useSession } from '../store/session'
import { LoraSlotsView, useLoraOptions } from '../suites/generate/LoraSlots'
import type { LookPart } from '../suites/generate/generateStore'
import { honoursNegative } from '../suites/generate/generateStore'
import { secs } from '../suites/story/runStale'
import { numberOf, useBoard } from './boardStore'
import { useCast } from './castStore'
import { lookOf, lookShown, PARTS, sameLook, useLooks } from './looks'
import { asked, lookRedo, lookRedoSettings, plan, redoLook, setLookRedo, useLookRedo, type LookRedoSettings } from './lookRedo'
import { Head } from './RedoForm'
import { rows } from './rows'
import { useStudio } from './studioStore'

const NAMES: Record<LookPart, string> = { words: 'its words', pictures: 'its pictures', loras: 'its LoRA files' }
const MAIN = ['count', 'seed', 'max_pixels', 'ref_max_px']
const list = (ns: number[]) => (ns.length < 2 ? ns.join('') : `${ns.slice(0, -1).join(', ')} and ${ns.at(-1)}`)
const inKeyframes = (ids: string[]) => { const ns = [...new Set(ids)].map(numberOf).filter(Boolean).sort((a, b) => a - b); return `${ns.length === 1 ? 'keyframe' : 'keyframes'} ${list(ns)}` }

type Key = keyof LookRedoSettings
/** The settings only some models have: shown where the picked one has them; an empty field is the model's own value. */
function Sampling({ params, mid }: { params: ParamCaps[]; mid: string }) {
  const caps = useSession((s) => s.capabilities), now = lookRedoSettings(), cap = caps?.models[mid], encoders = cap?.te_options ?? []
  const gguf = !!(encoders.find((e) => e.id === now.te_id) ?? encoders.find((e) => e.default))?.gguf
  const row = (k: Key, field: React.ReactNode) => { const d = paramOf(params, k); return <div className="kv" data-field={k} key={k}><span>{d?.label} <Help text={d?.help ?? ''} /></span>{field}</div> }
  const num = (k: Key, own: number | null | undefined, step: number, min: number, max: number) => row(k, <input type="number" aria-label={paramOf(params, k)?.label} step={step} min={min} max={max} value={(now[k] as number | null) ?? ''} placeholder={own == null ? 'the model’s' : String(own)}
    onChange={(e) => { const n = Number(e.target.value); setLookRedo({ [k]: e.target.value === '' || !Number.isFinite(n) ? null : n }) }} />)
  const pick = (k: Key, own: string, all: readonly string[], off = false) => row(k, <select aria-label={paramOf(params, k)?.label} disabled={off} value={(now[k] as string | null) ?? ''} onChange={(e) => setLookRedo({ [k]: e.target.value || null })}><option value="">{own}</option>{all.map((x) => <option key={x}>{x}</option>)}</select>)
  const tick = (k: Key) => row(k, <input type="checkbox" aria-label={paramOf(params, k)?.label} checked={!!now[k]} onChange={(e) => setLookRedo({ [k]: e.target.checked })} />)
  const flux2 = caps?.advanced?.flux2_schedule ?? 'flux2'
  return (
    <>
      {cap?.turbo && <>{tick('turbo')}{now.turbo && num('turbo_strength', 1, 0.05, 0, 2)}</>}
      <details><summary>Sampling</summary>
        {!cap?.distilled && num('steps', cap?.steps, 1, 1, 200)}
        {cap?.guidance_node && num('guidance', cap.guidance, 0.1, 0, 10)}
        {!cap?.distilled && !cap?.cfg_fixed && num('cfg', cap?.cfg, 0.1, 1, 10)}
        {pick('sampler', `the model’s · ${cap?.sampler ?? 'euler'}`, caps?.samplers ?? [])}
        {pick('scheduler', `the model’s · ${cap?.scheduler ?? 'simple'}`, (caps?.schedulers ?? []).filter((x) => x !== flux2 || cap?.flux_shift !== false))}
        {honoursNegative(cap) && row('negative', <input type="text" aria-label="negative" value={now.negative} onChange={(e) => setLookRedo({ negative: e.target.value })} />)}
        {cap?.flux_shift !== false && <>{num('base_shift', cap?.model_shift, 0.05, 0, 100)}{num('max_shift', cap?.model_shift, 0.05, 0, 100)}</>}
      </details>
      <details><summary>How it is computed</summary>
        {pick('weight_dtype', 'the model’s', caps?.weight_dtypes ?? [])}
        {encoders.length > 1 && row('te_id', <select aria-label={paramOf(params, 'te_id')?.label} value={now.te_id && encoders.some((e) => e.id === now.te_id) ? now.te_id : ''} onChange={(e) => setLookRedo({ te_id: e.target.value || null })}>
          {encoders.map((e) => <option key={e.id} value={e.default ? '' : e.id}>{e.default ? `usual · ${e.label}` : e.label}{e.health === 'missing' ? ' (not on this computer)' : ''}</option>)}</select>)}
        {pick('te_device', gguf ? 'the GPU: this encoder loads there' : 'the usual', caps?.te_devices ?? [], gguf)}
        {tick('tiled_vae')}{now.tiled_vae && num('tile_size', 512, 32, 64, 4096)}
      </details>
    </>
  )
}

export function LookRedoForm({ close }: { close: () => void }) {
  const caps = useSession((s) => s.capabilities), params = caps?.params?.look_redo, { plan: p, error, busy, look } = useLookRedo()
  useLookRedo((s) => s.mine); useCast((s) => `${s.onLook}/${s.tiles.join()}`); useBoard((s) => s.picked.join()); useStudio((s) => `${s.view}/${s.opened?.keyframe}`)
  const board = useBoard((s) => s.view), rev = useLooks((s) => s.rev), all = useLooks((s) => s.view?.looks) ?? []
  const body = asked(), key = JSON.stringify(body), here = lookShown(), now = lookRedoSettings()
  useEffect(() => { const h = setTimeout(() => void plan(), 150); return () => clearTimeout(h) }, [key, rev, board])
  const mid = p?.model_id ?? now.model_id ?? defaultModel('t2i', caps) ?? '', loras = useLoraOptions(mid)
  if (!params) return null
  const models = defaultFirstItems(imageModelItems(caps, (c) => !!c.recipes.t2i && (c.max_refs ?? 0) > 0), defaultModel('t2i', caps)).map((c) => ({ ...c, label: c.label.replace(/ · JSON$/, '') }))
  const items = p?.items ?? [], can = items.filter((i) => !i.why), cannot = items.filter((i) => i.why), first = can[0] ?? items[0], one = lookOf(redoLook()) ?? sameLook(can.map((i) => i.look))
  const why = !body ? 'pick keyframes first' : error ?? (p && !can.length ? cannot[0]?.why ?? null : null), time = p?.estimate?.seconds ? `about ${secs(p.estimate.seconds * Math.max(1, now.count * can.length))}` : undefined
  const sentence = paramOf(params, 'sentence'), plain = declaredDefaults<LookRedoSettings>(params).sentence, told = [...new Set((can.length ? can : items).map((i) => i.told).filter(Boolean))]
  return (
    <div className="st-redo" data-testid="look-redo-form">
      <Head title={one ? `Redo in ${one.name}` : 'Redo in their look'} close={close} />
      <p className="st-facts">{body ? `The whole picture of ${inKeyframes(body.keyframes)}. Each new one stands beside the old one until you use it.` : 'Pick the keyframes at the left.'}</p>
      {!here && <><label htmlFor="st-lr-look">In which look</label><select id="st-lr-look" value={look && lookOf(look) ? look : ''} onChange={(e) => useLookRedo.setState({ look: e.target.value || null })}><option value="">as each keyframe has it</option>{all.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></>}
      <label>What of the look goes <Help text={paramOf(params, 'without')?.help ?? ''} /></label>
      <div className="st-ticks">{PARTS.map((x) => { const kept = x === 'pictures' && !!one?.pictures.length && !one.shown; return <label key={x} className="chk"><input type="checkbox" checked={!kept && !now.without.includes(x)} disabled={kept} onChange={(e) => setLookRedo({ without: e.target.checked ? now.without.filter((y) => y !== x) : [...now.without, x] })} /> {NAMES[x]}{kept ? ': not shown to the models' : ''}</label> })}</div>
      {first && first.pictures.length + first.no_room.length > 0 && <div className="st-with">{first.pictures.map((x) => <span key={x} className="st-with-one goes"><img src={api.thumbUrl(x, 256)} alt="" /></span>)}{first.no_room.map((x) => <span key={x} className="st-with-one room" title={`no room: this model takes ${p?.max_refs}, the keyframe’s own picture among them`}><img src={api.thumbUrl(x, 256)} alt="" /></span>)}</div>}
      {first?.loras_out.map((x) => <p key={x.model_id} className="st-facts">A LoRA file of the look is left out: {x.why}.</p>)}
      <label htmlFor="st-lr-sentence">{sentence?.label} <Help text={sentence?.help ?? ''} /></label>
      <textarea id="st-lr-sentence" rows={4} key={now.sentence} defaultValue={now.sentence} maxLength={2000} onBlur={(e) => { if (e.target.value !== now.sentence) setLookRedo({ sentence: e.target.value }) }} />
      {now.sentence !== plain && <button type="button" className="quiet st-add" title={plain} onClick={() => setLookRedo({ sentence: plain })}>back to the default</button>}
      {told.length > 0 && <details className="st-as-sent" open><summary>As the model gets it</summary>{told.map((w) => <p key={w} className="st-words">{w}</p>)}</details>}
      <RunForm testId="look-redo-settings" models={models} model={mid || null} onModel={(id) => setLookRedo({ model_id: id, te_id: null })} {...rows<LookRedoSettings>(params, MAIN, now, setLookRedo)} cost={time}>
        <button type="button" className="primary" disabled={!!why || busy || !p} title={why ?? undefined} onClick={() => void lookRedo()}>{can.length ? `Redo ${can.length === 1 ? 'one keyframe' : `${can.length} keyframes`}` : 'Redo'}{now.count > 1 ? `, ${now.count} each` : ''} ▶</button>
      </RunForm>
      {why && body && <p className="st-facts" role="alert">{why}</p>}
      {can.length > 0 && cannot.length > 0 && <div className="st-cannot">{[...new Set(cannot.map((i) => i.why!))].map((w) => <p key={w}>{inKeyframes(cannot.filter((i) => i.why === w).map((i) => i.keyframe))}: {w}.</p>)}</div>}
      <Sampling params={params} mid={mid} />
      <LoraSlotsView opts={loras} loras={now.loras.map((l) => ({ model_id: l.model_id, strength: l.strength ?? 1 }))} onChange={(l) => setLookRedo({ loras: l as LookRedoSettings['loras'] })} title={paramOf(params, 'loras')?.label ?? 'LoRA files'} help={paramOf(params, 'loras')?.help} />
      {Object.keys(useLookRedo.getState().mine).length > 0 && <button type="button" className="quiet st-add" onClick={() => useLookRedo.setState({ mine: {} })}>all as it was at first</button>}
      <CommandButton id="studio.look.useNew.all" text />
    </div>
  )
}
