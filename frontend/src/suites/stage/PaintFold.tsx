// proto04_world PW2c (D273, D269): Properties' Paint — a block's faces painted from words by Fill. The words by face, then the run form with
// every setting the job takes (the server's declarations, `/capabilities.params.surface_paint`), the sentence round the words in full, the
// LoRAs, the reference pictures and the encoder. All of it is kept on the block (`StageObject.paint`, `paint_words`).
import { useState } from 'react'
import type { StageObject } from '../../api/types'
import { api } from '../../api/client'
import { CommandButton } from '../../frame/CommandButton'
import { Help } from '../../frame/Help'
import { defaultFirstItems, imageModelItems } from '../../frame/modelCardItems'
import { declaredDefaults, paramFields, paramOf } from '../../frame/params'
import { RunForm } from '../../frame/RunForm'
import { defaultModel } from '../../store/modelCaps'
import { useSession } from '../../store/session'
import { LoraSlotsView, useLoraOptions } from '../generate/LoraSlots'
import { facesToPaint, PAINT_FIELDS as FIELDS, type FaceKey, type SurfacePaint } from './paint'
import { FACE_NAME } from './surface'
import { askPicture } from './surfacePick'

const FACES: FaceKey[] = ['all', 'top', 'bottom', 'front', 'back', 'left', 'right']

export function PaintFold({ o, onChange }: { o: StageObject; onChange: (p: Partial<StageObject>) => void }) {
  const [open, setOpen] = useState(false)                                  // its form (and the LoRAs it asks the server for) only once it is opened
  const named = facesToPaint(o.paint_words ?? {})
  const running = Object.values(o.surfaces ?? {}).filter((s) => s.paint_job_id).length
  return (
    <details className="arrange-fold paint-fold" data-testid="paint-fold" onToggle={(e) => { if (e.target === e.currentTarget) setOpen(e.currentTarget.open) }}>
      <summary>Paint <span className="hint">· {running ? `${running} being painted` : named.length ? `${named.length} face${named.length === 1 ? '' : 's'} named` : 'from words'}</span> <Help text="Say what a face is — worn oak slats, asphalt with white lines — and Fill paints it, a GPU job a face. Words for all its faces paint every face that has none of its own, each at its own size. The faces keep what they show until their paint lands; each picture is in the Bin too." /></summary>
      {open && <PaintForm o={o} onChange={onChange} />}
    </details>
  )
}

function PaintForm({ o, onChange }: { o: StageObject; onChange: (p: Partial<StageObject>) => void }) {
  const caps = useSession((s) => s.capabilities)
  const params = caps?.params?.surface_paint
  const defaults = declaredDefaults<SurfacePaint>(params)
  const paint: SurfacePaint = { ...defaults, ...(o.paint ?? {}) }
  const words = o.paint_words ?? {}
  const put = (p: Partial<SurfacePaint>) => onChange({ paint: { ...paint, ...p } })
  const def = defaultModel('inpaint', caps)
  const models = defaultFirstItems(imageModelItems(caps, (c) => Array.isArray(c.recipes.inpaint) && c.recipes.inpaint.includes('fill')), def)
  const model = paint.model_id && models.some((m) => m.id === paint.model_id) ? paint.model_id : def
  const loras = useLoraOptions(model)
  const cap = model ? caps?.models?.[model] : undefined
  const encoders = cap?.te_options ?? []
  const gguf = !!(encoders.find((e) => e.id === paint.te_id) ?? encoders.find((e) => e.default))?.gguf
  const maxRefs = cap?.max_refs ?? 0
  const scale = (k: string) => paramOf(params, k)?.scale ?? 1
  const shown = Object.fromEntries(FIELDS.map((k) => { const v = paint[k]; return [k, typeof v === 'number' ? +(v * scale(k)).toFixed(4) : v ?? 'default'] })) as Record<string, number | string | boolean>
  const named = facesToPaint(words)
  const setWords = (f: FaceKey, t: string) => { const next = { ...words }; if (t.trim()) next[f] = t.trim(); else delete next[f]; onChange({ paint_words: next }) }
  return (<>
      {(o.ground ? (['top'] as const) : FACES).map((f) => (
        <div key={f} className="kv paint-face" data-face={f}><span>{o.ground ? 'the ground' : FACE_NAME[f]}</span><span className="range-row">
          <input type="text" key={`${o.id}:${words[f] ?? ''}`} defaultValue={words[f] ?? ''} maxLength={1000} aria-label={`${FACE_NAME[f]}: its words`} disabled={!!(f !== 'all' && o.surfaces?.[f]?.paint_job_id)}
            placeholder={f === 'all' ? 'what they are: worn oak slats' : words.all ? 'as all its faces' : ''} onBlur={(e) => { if (e.target.value.trim() !== (words[f] ?? '')) setWords(f, e.target.value) }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
          {f !== 'all' && <CommandButton id={`stage.surface.paint.${f}`} />}</span></div>
      ))}
      <RunForm testId="paint-form" models={models} model={model ?? null} onModel={(id) => put({ model_id: id === def ? null : id })} fields={paramFields(params, FIELDS, gguf ? { te_device: { fixed: 'the GPU — this encoder is a GGUF, it loads on the default device' } } : {})} values={shown}
        onChange={(k, v) => put({ [k]: typeof v === 'number' ? (k === 'max_pixels' ? Math.round(v / scale(k)) : +(v / scale(k)).toFixed(5)) : k === 'te_device' && v === 'default' ? null : v } as Partial<SurfacePaint>)}>
        <CommandButton id="stage.surface.paint" className="primary" text label={named.length > 1 ? `Paint ${named.length} faces ▶` : named.length ? `Paint the ${FACE_NAME[named[0].face]} ▶` : 'Paint its faces ▶'} />
      </RunForm>
      {(['sentence', 'sentence_level'] as const).map((k) => <label key={k} className="set-word" data-word={k}><span>{paramOf(params, k)?.label} <Help text={paramOf(params, k)?.help ?? ''} /></span>
        <textarea rows={3} key={paint[k]} defaultValue={paint[k]} maxLength={1000} aria-label={`the ${paramOf(params, k)?.label} round the words`} onBlur={(e) => { const t = e.target.value.trim() || '{what}'; if (t !== paint[k]) put({ [k]: t }) }} />
        {paint[k] !== defaults[k] && <button type="button" className="quiet" title={defaults[k]} onClick={() => put({ [k]: defaults[k] })}>back to the default</button>}</label>)}
      {maxRefs > 0 && <div className="paint-refs"><span>{paramOf(params, 'refs')?.label} <Help text={paramOf(params, 'refs')?.help ?? ''} /></span>
        {(paint.refs ?? []).map((r, i) => <span key={`${r.asset_id}:${i}`} className="surface-pic">{r.asset_id && <img src={api.thumbUrl(r.asset_id, 256)} alt="" />}
          <input type="text" defaultValue={r.note ?? ''} placeholder="what it shows" aria-label={`reference ${i + 1}: what it shows`} onBlur={(e) => put({ refs: paint.refs.map((x, j) => (j === i ? { ...x, note: e.target.value.trim() || null } : x)) })} />
          <button type="button" className="quiet" aria-label={`remove reference ${i + 1}`} onClick={() => put({ refs: paint.refs.filter((_, j) => j !== i) })}>✕</button></span>)}
        {(paint.refs ?? []).length < maxRefs && <button type="button" className="cmd-btn text" onClick={() => askPicture(`A reference for ${o.name}`, (id) => put({ refs: [...(paint.refs ?? []), { asset_id: id, blob: null, note: null, mention: null }] }), 'the paint follows its look')}>Add a reference…</button>}</div>}
      <LoraSlotsView opts={loras} loras={(paint.loras ?? []).map((l) => ({ model_id: l.model_id, strength: l.strength ?? 1 }))} onChange={(l) => put({ loras: l as SurfacePaint['loras'] })} title={(paramOf(params, 'loras')?.label ?? 'LoRA slots').toUpperCase()} help={paramOf(params, 'loras')?.help} />
      {encoders.length > 1 && <label className="kv"><span>{paramOf(params, 'te_id')?.label} <Help text={paramOf(params, 'te_id')?.help ?? ''} /></span>
        <select data-paint="te_id" value={paint.te_id && encoders.some((e) => e.id === paint.te_id) ? paint.te_id : ''} onChange={(e) => put({ te_id: e.target.value || null })}>
          {encoders.map((e) => <option key={e.id} value={e.default ? '' : e.id}>{e.default ? `preset · ${e.label}` : e.label}{e.health === 'missing' ? ' (not fetched)' : ''}</option>)}</select></label>}
  </>)
}
