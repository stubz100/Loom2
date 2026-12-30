// D299: a picture looked at large, over whatever is on the screen. The wheel zooms about the pointer and a drag moves it; Fit and 1:1; the one
// before and after; what is known about it; and a window of its own for a second screen (D155). Nothing is changed here. `Eye` is the small
// icon a picture carries in its corner; the element it stands in needs `position: relative` and the class `has-eye`.
import { ChevronLeft, ChevronRight, Copy, Expand, ExternalLink, Info, PenLine, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, http, unwrap } from '../api/client'
import type { Asset } from '../api/types'
import { useSession } from '../store/session'
import { useZoomPan, xfStyle } from './loupe/view'
import { openDetached } from './loupeLink'
import { beside, look, lookNoMore, step, useViewer } from './viewer'
import './viewer.css'

/** `edit`: how a picture that stands here is edited; with it a pencil stands beside the icon (D301), unless the picture is too small for two (`pen`). */
export function Eye({ id, among, edit, pen = true }: { id: string; among?: string[] | (() => string[]); edit?: (id: string) => void; pen?: boolean }) {
  const stop = (e: React.SyntheticEvent) => e.stopPropagation()
  return <><button type="button" className="eye" title="Look at it large" aria-label="look at it large" onPointerDown={stop} onDoubleClick={stop}
    onClick={(e) => { e.stopPropagation(); look(id, typeof among === 'function' ? among() : among, edit) }}><Expand size={13} /></button>
    {edit && pen && <button type="button" className="eye pen" title="Edit the picture (double-click)" aria-label="edit the picture" onPointerDown={stop} onDoubleClick={stop} onClick={(e) => { e.stopPropagation(); edit(id) }}><PenLine size={13} /></button>}</>
}

type Recipe = { seeds?: number[]; steps?: number | null; guidance?: number | null; cfg?: number | null; sampler?: string | null; scheduler?: string | null; refs?: { asset_id?: string }[] }
function Facts({ a }: { a: Asset }) {
  const model = useSession((s) => (a.model_id ? s.capabilities?.models[a.model_id]?.label.replace(/ · JSON$/, '') ?? a.model_id : null))
  const r = (a.params as { recipe?: Recipe } | null)?.recipe, from = [...new Set((r?.refs ?? []).map((x) => x.asset_id).filter((x): x is string => !!x))]
  const rows: [string, string | null | undefined][] = [['size', a.w && a.h ? `${a.w} × ${a.h}` : null], ['model', model], ['seed', a.seed != null ? String(a.seed) : null], ['steps', r?.steps ? String(r.steps) : null],
    ['guidance', r?.guidance != null ? String(r.guidance) : null], ['sampler', [r?.sampler, r?.scheduler].filter(Boolean).join(' · ')], ['made', a.created_at ? new Date(a.created_at).toLocaleString() : null], ['tags', a.tags?.join(', ')]]
  return <aside className="viewer-facts" aria-label="about the picture">
    <dl>{rows.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    {a.prompt_text?.trim() && <><h4>its words <button type="button" className="quiet" title="Copy the words" aria-label="copy the words" onClick={() => void navigator.clipboard?.writeText(a.prompt_text!).then(() => useSession.getState().toast('The words are copied', 'info'))}><Copy size={12} /></button></h4><p>{a.prompt_text}</p></>}
    {from.length > 0 && <><h4>made from</h4><div className="viewer-from">{from.map((x) => <button key={x} type="button" title="Look at this one" onClick={() => look(x, [a.id, ...from])}><img src={api.thumbUrl(x, 256)} alt="" /></button>)}</div></>}
  </aside>
}

function Viewer({ id }: { id: string }) {
  const facts = useViewer((s) => s.facts), among = useViewer((s) => s.among), edit = useViewer((s) => s.edit ?? s.editor), [a, setA] = useState<Asset | null>(null), box = useRef<HTMLDivElement>(null)
  useEffect(() => { let gone = false; unwrap(http.GET('/assets/{asset_id}', { params: { path: { asset_id: id } } })).then((x) => { if (!gone) setA(x as Asset) }).catch(() => { if (!gone) { useSession.getState().toast('That picture is gone', 'error'); lookNoMore() } }); return () => { gone = true } }, [id])
  const here = a?.id === id ? a : null, dims = useMemo(() => (a?.w && a.h ? { w: a.w, h: a.h } : null), [a])
  const { xf, ref, fit, one, by, handlers } = useZoomPan(dims, true)
  useEffect(() => { const was = document.activeElement as HTMLElement | null; box.current?.focus(); return () => was?.focus?.() }, [])
  const key = (e: React.KeyboardEvent) => {
    e.stopPropagation()
    const run = ({ Escape: lookNoMore, ArrowLeft: () => step(-1), ArrowRight: () => step(1), '+': () => by(1.25), '=': () => by(1.25), '-': () => by(0.8), 0: fit, 1: one } as Record<string, () => void>)[e.key]
    if (run && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); run() }
  }
  const i = among.indexOf(id)
  return <div className="viewer-back" onPointerDown={(e) => { if (e.target === e.currentTarget) lookNoMore() }}>
    <div ref={box} className="viewer" role="dialog" aria-modal="true" aria-label="the picture, large" tabIndex={-1} data-id={id} onKeyDown={key}>
      <div className="viewer-bar">
        <button type="button" className="quiet" title="The one before (←)" aria-label="the one before" disabled={!beside(-1)} onClick={() => step(-1)}><ChevronLeft size={16} /></button>
        <span>{among.length > 1 ? `${i + 1} of ${among.length}` : ''}</span>
        <button type="button" className="quiet" title="The one after (→)" aria-label="the one after" disabled={!beside(1)} onClick={() => step(1)}><ChevronRight size={16} /></button>
        <span className="spacer" />
        <button type="button" className="quiet" title="Farther away (−)" aria-label="farther away" onClick={() => by(0.8)}>−</button><span className="viewer-scale">{Math.round(xf.s * 100)} %</span><button type="button" className="quiet" title="Closer (+)" aria-label="closer" onClick={() => by(1.25)}>+</button>
        <button type="button" className="quiet" title="The whole picture (0)" onClick={fit}>Fit</button><button type="button" className="quiet" title="One pixel for one pixel (1)" onClick={one}>1:1</button>
        <span className="spacer" />
        {edit && <button type="button" title="Open it with the tools, layers and masks" onClick={() => { lookNoMore(); edit(id) }}><PenLine size={14} /> Edit</button>}
        <button type="button" className={`quiet${facts ? ' active' : ''}`} aria-pressed={facts} title="What is known about it" onClick={() => useViewer.setState({ facts: !facts })}><Info size={15} /></button>
        <button type="button" className="quiet" title="In a window of its own, for a second screen" aria-label="in a window of its own" onClick={() => { void openDetached(id); lookNoMore() }}><ExternalLink size={15} /></button>
        <button type="button" className="quiet" title="Close (Esc)" aria-label="close the picture" onClick={lookNoMore}><X size={16} /></button>
      </div>
      <div className="viewer-body">
        <div className="viewer-view" ref={ref} {...handlers} onDoubleClick={() => (Math.abs(xf.s - 1) < 0.001 ? fit() : one())}>{here && <img src={api.assetUrl(id)} alt="" style={xfStyle(xf)} draggable={false} />}</div>
        {facts && a && <Facts a={a} />}
      </div>
    </div>
  </div>
}
export function PictureViewer() { const id = useViewer((s) => s.id); return id ? <Viewer id={id} /> : null }
