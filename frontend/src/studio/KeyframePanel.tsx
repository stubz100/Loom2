// proto05 wave 1 (03 §2.2): the right side — what the picked thing is. Of a keyframe: what happens, its lines, its time, its framing, notes,
// its sketches. Of a sketch: how it was made.
import { Plus, X } from 'lucide-react'
import { api } from '../api/client'
import { CommandButton } from '../frame/CommandButton'
import { Eye } from '../frame/PictureViewer'
import { useSession } from '../store/session'
import { openPicture } from './actions'
import { Framed } from './Board'
import { keyframeOf, numberOf, useBoard, type Keyframe } from './boardStore'
import { BasisPanel, CastSide } from './Cast'
import { pastEdge } from './framing'
import { KeyframeLookPart } from './LookForm'
import { useStudio } from './studioStore'
import { useWall } from './wallStore'
import { WhoIsIn } from './WhoIsIn'

export function KeyframePanel({ k }: { k: Keyframe }) {
  const view = useBoard((s) => s.view)!
  const inPicture = useStudio((s) => s.view === 'picture')
  const change = useBoard.getState().change, p = view.pictures[k.picture]
  const line = (i: number, patch: Partial<Keyframe['lines'][number]>) => void change(k.id, { lines: k.lines.map((l, n) => (n === i ? { ...l, ...patch } : l)) })
  return (
    <div className="st-panel" data-testid="keyframe-panel">
      <h3>Keyframe {numberOf(k.id)}</h3>
      {!inPicture && <button className="st-shown" style={{ aspectRatio: String(view.aspect) }} title="Edit the picture" aria-label="edit the picture" onClick={() => void openPicture(k.picture, k.id)}><Framed k={k} view={view} /></button>}
      <label htmlFor="st-happens">What happens</label>
      <textarea id="st-happens" rows={4} value={k.happens} onChange={(e) => void change(k.id, { happens: e.target.value })} />
      <WhoIsIn picture={k.picture} k={k} />
      <label>Lines</label>
      {k.lines.map((l, i) => (
        <div key={i} className="st-line">
          <input type="text" value={l.who} placeholder="who" aria-label={`line ${i + 1}: who`} onChange={(e) => line(i, { who: e.target.value })} />
          <textarea rows={1} value={l.text} placeholder="says" aria-label={`line ${i + 1}: words`} onChange={(e) => line(i, { text: e.target.value })} />
          <button className="quiet" title="Remove the line" aria-label={`remove line ${i + 1}`} onClick={() => void change(k.id, { lines: k.lines.filter((_, n) => n !== i) })}><X size={12} /></button>
        </div>
      ))}
      <button className="quiet st-add" onClick={() => void change(k.id, { lines: [...k.lines, { who: '', text: '' }] })}><Plus size={12} /> line</button>
      <label htmlFor="st-seconds">Holds for</label>
      <span><input id="st-seconds" type="number" min={0.1} max={600} step={0.5} value={k.seconds} onChange={(e) => { const v = Number(e.target.value); if (v >= 0.1) void change(k.id, { seconds: v }) }} /> s</span>
      <label>Framing</label>
      <div className="st-row">
        {inPicture && <CommandButton id="studio.framing.move" text label="Move" />}<CommandButton id="studio.framing.inside" text label="As large as fits" /><CommandButton id="studio.framing.around" text label="Whole picture" />
      </div>
      {p?.w && p.h && pastEdge(k.framing, p.w, p.h, view.aspect) ? <div className="st-row"><label className="st-bars">bars <input type="color" value={k.framing.bars} aria-label="the bars' colour" onChange={(e) => void change(k.id, { framing: { ...k.framing, bars: e.target.value } })} /></label>
        {inPicture && <CommandButton id="studio.framing.extend" text label="Extend the picture…" />}</div> : null}
      <label htmlFor="st-notes">Notes</label>
      <textarea id="st-notes" rows={2} value={k.notes} onChange={(e) => void change(k.id, { notes: e.target.value })} />
      <KeyframeLookPart k={k} open={inPicture} />
      {k.sketches.length > 0 && <><label>Its sketches</label><div className="st-its">
        {k.sketches.map((id) => <span key={id} className="has-eye"><button title="Show this one in the keyframe" onClick={() => { void change(k.id, { picture: id }, true); if (inPicture) void openPicture(id, k.id) }}><img src={api.thumbUrl(id, 256)} alt="" /></button><Eye id={id} among={[k.picture, ...k.sketches]} /></span>)}</div></>}
    </div>
  )
}

export function SketchPanel({ id }: { id: string }) {
  const it = useWall((s) => s.items.find((i) => i.asset.id === id))
  const model = useSession((x) => (it?.asset.model_id ? x.capabilities?.models[it.asset.model_id]?.label ?? it.asset.model_id : ''))
  const a = it?.asset
  if (!a) return null
  const r = (a.params as { recipe?: { refs?: { asset_id?: string }[]; model_id?: string } } | null)?.recipe
  const basis = (r?.refs ?? []).map((x) => x.asset_id).filter((x): x is string => !!x)
  return (
    <div className="st-panel" data-testid="sketch-panel">
      <h3>Sketch</h3>
      <p className="st-facts">{a.w} × {a.h}{model ? ` · ${model}` : ''}{a.tags.length ? ` · ${a.tags.join(', ')}` : ''}</p>
      {!!it?.numbers.length && <p className="st-facts">On the board: {it.numbers.join(', ')}</p>}
      {a.prompt_text && <><label>Its words</label><p className="st-words">{a.prompt_text}</p></>}
      {basis.length > 0 && <><label>Made from</label><div className="st-its">{basis.map((x) => <span key={x} className="has-eye"><button title="Edit it" onClick={() => void openPicture(x)}><img src={api.thumbUrl(x, 256)} alt="" /></button><Eye id={x} among={[a.id, ...basis]} /></span>)}</div></>}
      <div className="st-col">{['studio.keep', 'studio.moreLike', 'studio.changeWords', 'studio.basis', 'studio.angle'].map((c) => <CommandButton key={c} id={c} text />)}</div>
    </div>
  )
}

export function Side() {
  const view = useStudio((s) => s.view), opened = useStudio((s) => s.opened)
  const board = useBoard((s) => s.view), kid = useBoard((s) => s.picked.at(-1)), sketch = useWall((s) => s.picked.at(-1))
  const id = view === 'picture' ? opened?.keyframe : view === 'board' ? kid : null
  const k = board && id ? keyframeOf(id) : null
  if (view === 'cast') return <CastSide />
  if (k) return <KeyframePanel key={k.id} k={k} />
  if (view === 'picture' && opened?.basisOf) return <BasisPanel id={opened.picture} of={opened.basisOf} />
  const s = view === 'picture' ? opened?.picture : view === 'sketches' ? sketch : null
  return s ? <SketchPanel id={s} /> : <div className="st-panel st-none">{view === 'board' ? 'Pick a keyframe.' : view === 'sketches' ? 'Pick a picture.' : ''}</div>
}
