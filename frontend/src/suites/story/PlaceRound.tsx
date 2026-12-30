// proto04_world D277, D279: World › a place › Clay › All round — Properties' forms, one a tool, each its own button and every setting it runs
// with (D269): made from words, painted round a photograph, a band painted again, turned, its depth read, stood in the place. The rows come
// from the server's declarations (`/capabilities.params.pano`, `.pano_depth`, `.pano_stand`); all of it is kept on the place's version (`pano`).
import { useState, type ReactNode } from 'react'
import { api } from '../../api/client'
import type { Profile } from '../../api/types'
import { CommandButton } from '../../frame/CommandButton'
import { Help } from '../../frame/Help'
import { say } from '../../frame/say'
import { imageModelItems } from '../../frame/modelCardItems'
import { paramFields, paramOf, type Over } from '../../frame/params'
import { RunForm } from '../../frame/RunForm'
import { useSession } from '../../store/session'
import { useWorld } from '../../ui2/world/worldStore'
import { LoraSlotsView, useLoraOptions } from '../generate/LoraSlots'
import { askPicture } from '../stage/surfacePick'
import { allRound, panoCaps, panoOf, patchPano, patchStep, roundBusy, useRound, wrap, type PanoRun, type PanoStep, type PlacePano } from './roundStore'
import './round.css'

type Version = Profile['versions'][number]

/** The rows of each painting step, in the form's order: what is its own first, then what every one has. The words, the sentence, the LoRAs, the
 *  references, the encoder and the sampler (`seed` is the recipe's `seeds`; `prompt_text`, `lead`, `loras`, `refs`, `te_id`, `sampler`, `scheduler`) are drawn below them. */
const OWN: Record<PanoStep, readonly string[]> = {
  words: [],
  around: ['lens_deg', 'heading_deg', 'tilt_deg', 'edge_px', 'source_ref'],
  seam: ['band_at_deg', 'band_px', 'band_soft_px', 'source_ref'],
  sky: [],                                                                   // D281: as from words
}
const EVERY = ['width', 'steps', 'cfg', 'pano_strength', 'seed', 'negative', 'ref_max_px', 'te_device'] as const
const NONE_AS_0 = ['steps', 'cfg', 'lens_deg', 'scale']
const DEPTH = ['relief', 'cut_at', 'decimation', 'merge_resolution', 'split_resolution', 'resolution_level', 'batch_size', 'refine_steps'] as const
const STAND = ['eye_m', 'turn_deg', 'scale'] as const

type Values = Record<string, number | string | boolean>
const shown = (rec: object, keys: readonly string[]): Values => Object.fromEntries(keys.map((k) => [k, (rec as Record<string, unknown>)[k] ?? (k === 'te_device' ? 'default' : 0)])) as Values
const kept = (k: string, v: number | string | boolean) => (NONE_AS_0.includes(k) && Number(v) === 0 ? null : k === 'te_device' && v === 'default' ? null : v)

export function Fold({ id, title, note, help, open = false, children }: { id: string; title: string; note?: string; help: string; open?: boolean; children: ReactNode }) {
  const [on, setOn] = useState(open)                                       // its form (and the LoRAs it asks the server for) only once it is opened
  return (
    <details className="round-fold" data-testid={`round-${id}`} open={open} onToggle={(e) => { if (e.target === e.currentTarget) setOn(e.currentTarget.open) }}>
      <summary>{title}{note ? <span className="hint"> · {note}</span> : null} <Help text={help} /></summary>
      {on && children}
    </details>
  )
}

export function PlaceRound({ p, v }: { p: Profile; v: Version }) {
  const caps = useSession((s) => s.capabilities)
  const jobs = useSession((s) => s.jobs)
  const heading = useRound((s) => s.heading)
  const pano = panoOf(v, caps), known = panoCaps(caps)
  if (!pano || !known) return <section className="place-round" data-testid="place-round"><span className="hint">No model in this build makes a picture all round.</span></section>
  const busy = roundBusy(jobs, p.id, v.id)
  const on = (s: string) => (busy.includes(s as never) ? 'on its way' : undefined)
  const setPic = v.place_set?.sources[0]?.asset_id ?? v.anim_ref_asset_id ?? v.hero_asset_id
  const stale = !!pano.relief_asset_id && pano.relief_from !== pano.picture_asset_id
  const stands = !!v.pieces?.some((x) => x.id === pano.piece_id)
  return (
    <section className="place-round" data-testid="place-round" data-busy={busy.join(' ') || undefined}>
      <h3>All round <Help text="The place as one picture all round you, twice as wide as high, its two ends meeting — then its depth read into a surface you can stand in. Each fold is one tool with its own settings: make the picture from words, or paint round a photograph (or pick any such picture); paint a band again where its ends do not meet; read its depth; stand it. The surface is one picture's depth: look round and take a step or two — behind what stands in the room it stretches." /></h3>
      <Fold id="words" title="Make it from words" note={on('words')} open={!pano.picture_asset_id} help="The whole circle painted from words. The result lands as a new picture beside the others; nothing is written over.">
        <PanoForm key={v.id} p={p} v={v} pano={pano} step="words"><CommandButton id="cast.place.round.words" className="primary" text /></PanoForm>
      </Fold>
      <Fold id="around" title="Paint round a photograph" note={on('around') ?? (pano.photo_asset_id ? undefined : 'no photograph yet')}
        help="The photograph laid into the circle as its camera saw it, and the rest of the place painted round it. The photograph itself is kept. Its lens says how much of the circle it takes: too wide and the place comes out warped at its edges.">
        <div className="round-pick" data-testid="round-photo">
          {pano.photo_asset_id ? <img src={api.thumbUrl(pano.photo_asset_id, 256)} alt="the photograph" /> : <span className="hint">photograph: none yet</span>}
          <span className="verbs"><button type="button" className="cmd-btn text" disabled={v.state !== 'open'} onClick={() => askPicture(`${p.name}: the photograph`, (id) => void patchPano(p.id, v.id, { photo_asset_id: id }), 'the place is painted round it')}>Photograph…</button>
            {setPic && setPic !== pano.photo_asset_id && <button type="button" className="cmd-btn text" disabled={v.state !== 'open'} title="The picture the place's set is built from" onClick={() => void patchPano(p.id, v.id, { photo_asset_id: setPic })}>The set picture</button>}
            <CommandButton id="cast.place.round.lens" text label={busy.includes('lens') ? 'Reading its lens…' : undefined} /></span>
        </div>
        <PanoForm key={v.id} p={p} v={v} pano={pano} step="around"><CommandButton id="cast.place.round.around" className="primary" text /></PanoForm>
      </Fold>
      <Fold id="seam" title="Paint a band again" note={on('seam')} help="A band of the picture painted again from what stands on either side of it — where its two ends do not meet (180°), or anywhere else. Drag the picture until the fault is in the middle, take the middle as the band, and say what runs through it.">
        <div className="verbs"><CommandButton id="cast.place.round.band" text label={`Take the middle (${heading}°)`} /></div>
        <PanoForm key={v.id} p={p} v={v} pano={pano} step="seam"><CommandButton id="cast.place.round.seam" className="primary" text /></PanoForm>
      </Fold>
      <Fold id="turn" title="Turn or edit it" help="Turn: what you dragged to the middle of the view becomes the picture's middle, a new picture beside the old one; nothing is painted. Edit: the picture in World › Edit with every tool there — save it and it stands among the place's pictures.">
        <label className="kv"><span>middle °</span><input type="number" key={heading} defaultValue={heading} min={-180} max={180} step={1} aria-label="what comes to the middle, in degrees"
          onBlur={(e) => { const x = Number(e.target.value); if (Number.isFinite(x)) useRound.setState({ heading: wrap(x) }) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /></label>
        <div className="verbs"><CommandButton id="cast.place.round.turn" text /><CommandButton id="cast.place.round.edit" text /></div>
      </Fold>
      <Fold id="depth" title="Read its depth" note={on('depth') ?? (stale ? 'read from another picture' : pano.relief_asset_id ? 'read' : undefined)}
        help="How far everything stands from the middle, read from twelve flat views of the picture and made into a surface with the picture on it. Read it again when the picture changes.">
        <DepthForm p={p} v={v} pano={pano}><CommandButton id="cast.place.round.depth" className="primary" text /></DepthForm>
      </Fold>
      <Fold id="stand" title="Stand it in the place" note={stale ? 'its picture changed since' : stands ? 'standing' : undefined}
        help="The surface becomes one of the place's pieces, its ground on the floor and its middle ahead, sized by the eye height. Every scene that shows the place shows it. Standing it again moves the same piece.">
        <StandForm p={p} v={v} pano={pano}><CommandButton id="cast.place.round.stand" className="primary" text label={stands ? 'Stand it again' : undefined} /></StandForm>
      </Fold>
    </section>
  )
}

/** How the depth of the picture is read, and how the surface stands: each with its own button inside. */
type Step = { p: Profile; v: Version; pano: PlacePano; children: ReactNode }
export function DepthForm({ p, v, pano, children }: Step) {
  const caps = useSession((s) => s.capabilities), dep = panoCaps(caps)?.depth_model
  return (
    <RunForm testId="round-depth-form" models={dep ? [{ id: dep.id, label: dep.short, hint: dep.hint }] : []} model={dep?.id ?? null} onModel={() => undefined}
      fields={paramFields(caps?.params?.pano_depth, DEPTH, pano.depth.relief === 'sheet' ? { cut_at: { fixed: 'a sheet is not cut' } } : {})} values={shown(pano.depth, DEPTH)} cost="≈ 1 min"
      onChange={(k, x) => void patchStep(p.id, v.id, 'depth', { [k]: x })}>{children}</RunForm>
  )
}
export function StandForm({ p, v, pano, children }: Step) {
  const caps = useSession((s) => s.capabilities)
  return (
    <RunForm testId="round-stand-form" models={[]} model={null} onModel={() => undefined} fields={paramFields(caps?.params?.pano_stand, STAND)} values={shown(pano.stand, STAND)}
      onChange={(k, x) => void patchStep(p.id, v.id, 'stand', { [k]: kept(k, x) })}>{children}</RunForm>
  )
}

/** One painting step's form: the words, its rows, then the sentence, the references, the sampler, the LoRAs and the encoder. */
export function PanoForm({ p, v, pano, step, children }: { p: Profile; v: Version; pano: PlacePano; step: PanoStep; children: ReactNode }) {
  const caps = useSession((s) => s.capabilities)
  const known = panoCaps(caps)!
  const params = caps?.params?.pano
  const run = pano[step] as PanoRun, base = known.defaults[step] as PanoRun
  const def = known.default_model[step] ?? null
  const items = imageModelItems(caps, (_, id) => known.models.some((m) => m.id === id)).map((m) => ({ ...m, seconds: known.models.find((x) => x.id === m.id)?.seconds ?? null }))
  const model = run.model_id && items.some((m) => m.id === run.model_id) ? run.model_id : def
  const cap = model ? caps?.models?.[model] : undefined
  const loras = useLoraOptions(model)
  const encoders = cap?.te_options ?? []
  const gguf = !!(encoders.find((e) => e.id === run.te_id) ?? encoders.find((e) => e.default))?.gguf
  const maxRefs = (cap?.max_refs ?? 0) - (step !== 'words' && run.source_ref ? 1 : 0)
  const put = (patch: Partial<PanoRun>) => void patchStep(p.id, v.id, step, patch)
  const label = (k: string) => say(paramOf(params, k)?.label ?? k), help = (k: string) => say(paramOf(params, k)?.help ?? '')
  const keys = [...OWN[step], ...EVERY]
  const over: Record<string, Over> = {
    ...(cap?.distilled ? { steps: { fixed: `${cap.steps}, fixed — a distilled model` }, cfg: { fixed: `${cap.cfg}, fixed — a distilled model` }, negative: { fixed: 'this model reads none' } } : cap ? { steps: { note: `This model's own: ${cap.steps}.` }, cfg: { note: `This model's own: ${cap.cfg}.` } } : {}),
    ...(gguf ? { te_device: { fixed: 'the GPU — this encoder is a GGUF, it loads on the default device' } } : {}) }
  const picks = (k: 'sampler' | 'scheduler', own: string | null | undefined, all: string[] | undefined) => (
    <label className="kv"><span>{label(k)} <Help text={help(k)} /></span><select data-round={k} value={run[k] ?? ''} onChange={(e) => put({ [k]: e.target.value || null })}>
      <option value="">{`the model's own (${own ?? '—'})`}</option>{(all ?? []).map((x) => <option key={x}>{x}</option>)}</select></label>)
  const text = (k: 'prompt_text' | 'lead', rows: number, placeholder?: string) => (
    <label className="round-words" data-word={k}><span>{label(k)} <Help text={help(k)} /></span>
      <textarea rows={rows} key={run[k]} defaultValue={run[k]} maxLength={k === 'lead' ? 1000 : 4000} aria-label={`${label(k)} (${step})`} placeholder={placeholder}
        onBlur={(e) => { const t = e.target.value.trim(); const next = t || (k === 'lead' ? base.lead : ''); if (next !== run[k]) put({ [k]: next }); else e.target.value = next }} />
      {k === 'lead' && run.lead !== base.lead && <button type="button" className="quiet" title={base.lead} onClick={() => put({ lead: base.lead })}>back to the default</button>}</label>)
  const cost = known.models.find((m) => m.id === model)?.seconds
  return (
    <fieldset className="round-form" disabled={v.state !== 'open'}>
      {text('prompt_text', 3, step === 'seam' ? 'what runs through the band: the same shelves, the same floor' : step === 'sky' ? 'towering storm clouds at dusk, a red line of light in the west' : `the place's own words, unless you write some here`)}
      <RunForm testId={`round-${step}-form`} models={items} model={model} onModel={(id) => put({ model_id: id === def ? null : id })} fields={paramFields(params, keys, over)} values={shown(run, keys)}
        onChange={(k, x) => put({ [k]: kept(k, x) } as Partial<PanoRun>)} cost={cost ? `≈ ${cost < 90 ? `${Math.round(cost)} s` : `${Math.round(cost / 60)} min`} at its own steps` : undefined}>{children}</RunForm>
      <details className="round-more"><summary>{say('Sentence, references, sampler, LoRAs', 'The sentence before the words, pictures it looks at, sampler, LoRA files')}</summary>
        {text('lead', 2)}
        {maxRefs > 0 && <div className="round-refs"><span>{label('refs')} <Help text={help('refs')} /></span>
          {(run.refs ?? []).map((r, i) => <span key={`${r.asset_id}:${i}`} className="round-ref">{r.asset_id && <img src={api.thumbUrl(r.asset_id, 256)} alt="" />}
            <input type="text" defaultValue={r.note ?? ''} placeholder="what it shows" aria-label={say(`reference ${i + 1}: what it shows`)} onBlur={(e) => put({ refs: run.refs.map((x, j) => (j === i ? { ...x, note: e.target.value.trim() || null } : x)) })} />
            <button type="button" className="quiet" aria-label={say(`remove reference ${i + 1}`)} onClick={() => put({ refs: run.refs.filter((_, j) => j !== i) })}>✕</button></span>)}
          {(run.refs ?? []).length < maxRefs && <button type="button" className="cmd-btn text" onClick={() => askPicture(say(`A reference for ${p.name}`), (id) => put({ refs: [...(run.refs ?? []), { asset_id: id, blob: null, note: null, mention: null }] }), 'the picture follows its look')}>{say('Add a reference…', 'Add a picture…')}</button>}</div>}
        {picks('sampler', cap?.sampler, caps?.samplers)}{picks('scheduler', cap?.scheduler, caps?.schedulers)}
        <LoraSlotsView opts={loras} loras={(run.loras ?? []).map((l) => ({ model_id: l.model_id, strength: l.strength ?? 1 }))} onChange={(l) => put({ loras: l as PanoRun['loras'] })} title={label('loras').toUpperCase()} help={help('loras')} />
        {encoders.length > 1 && <label className="kv"><span>{label('te_id')} <Help text={help('te_id')} /></span>
          <select data-round="te_id" value={run.te_id && encoders.some((e) => e.id === run.te_id) ? run.te_id : ''} onChange={(e) => put({ te_id: e.target.value || null })}>
            {encoders.map((e) => <option key={e.id} value={e.default ? '' : e.id}>{e.default ? `the model's own · ${e.label}` : e.label}{e.health === 'missing' ? ' (not fetched)' : ''}</option>)}</select></label>}
      </details>
    </fieldset>
  )
}

/** Clay's left column on All round: the place's pictures all round, the one worked on marked; any other 2:1 picture of the Bin. */
export function RoundPictures({ p, v }: { p: Profile; v: Version }) {
  const caps = useSession((s) => s.capabilities)
  const bin = useWorld((s) => s.bin)
  const picked = panoOf(v, caps)?.picture_asset_id ?? null
  const list = (bin?.items ?? []).filter((x) => allRound(x.asset))
  const take = (id: string) => { if (v.state === 'open' && id !== picked) void patchPano(p.id, v.id, { picture_asset_id: id }) }
  return (
    <section className="round-pictures" data-testid="round-pictures">
      <h4>Pictures all round <span className="hint">({list.length})</span> <Help text="Every picture of this place that is twice as wide as high: made here, painted, turned, or edited and saved. Click one to work on it: the band, the turn, the edit and the depth take it." /></h4>
      {list.map(({ asset }) => <button key={asset.id} type="button" className={`round-tile${asset.id === picked ? ' active' : ''}`} aria-pressed={asset.id === picked} data-asset={asset.id} disabled={v.state !== 'open'}
        title={asset.prompt_text ?? asset.id} onClick={() => take(asset.id)}><img src={api.thumbUrl(asset.id, 256)} alt="" loading="lazy" /></button>)}
      <button type="button" className="cmd-btn text" disabled={v.state !== 'open'} onClick={() => askPicture(`${p.name}: a picture all round`, take, 'it has to be twice as wide as high')}>One from the Bin…</button>
    </section>
  )
}
