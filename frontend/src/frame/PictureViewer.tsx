// D299: a picture looked at large, over whatever is on the screen. The wheel zooms about the pointer and a drag moves it; Fit and 1:1; the one
// before and after; what is known about it; and a window of its own for a second screen (D155). Nothing is changed here. `Eye` is the small
// icon a picture carries in its corner; the element it stands in needs `position: relative` and the class `has-eye`.
import { ChevronLeft, ChevronRight, Expand, ExternalLink, Info, PenLine, X } from 'lucide-react'
import { useEffect, useMemo, useRef } from 'react'
import { api } from '../api/client'
import { useSession } from '../store/session'
import { useZoomPan, xfStyle } from './loupe/view'
import { openDetached } from './loupeLink'
import { PictureInfo } from './PictureInfo'
import { useLastAsset } from './useAsset'
import { beside, look, lookNoMore, step, useViewer } from './viewer'
import './viewer.css'

/** `edit`: how a picture that stands here is edited; with it a pencil stands beside the icon (D301), unless the picture is too small for two (`pen`). */
export function Eye({ id, among, edit, pen = true, inside = false }: { id: string; among?: string[] | (() => string[]); edit?: (id: string) => void; pen?: boolean; /** The tile it stands in is a button itself (the Bin's). */ inside?: boolean }) {
  const stop = (e: React.SyntheticEvent) => e.stopPropagation()
  if (inside) return <span role="button" tabIndex={-1} className="eye" title="Look at it large" aria-label="look at it large" onPointerDown={stop} onDoubleClick={stop}
    onClick={(e) => { e.stopPropagation(); look(id, typeof among === 'function' ? among() : among, edit) }}><Expand size={13} /></span>
  return <><button type="button" className="eye" title="Look at it large" aria-label="look at it large" onPointerDown={stop} onDoubleClick={stop}
    onClick={(e) => { e.stopPropagation(); look(id, typeof among === 'function' ? among() : among, edit) }}><Expand size={13} /></button>
    {edit && pen && <button type="button" className="eye pen" title="Edit the picture (double-click)" aria-label="edit the picture" onPointerDown={stop} onDoubleClick={stop} onClick={(e) => { e.stopPropagation(); edit(id) }}><PenLine size={13} /></button>}</>
}

function Viewer({ id }: { id: string }) {
  const facts = useViewer((s) => s.facts), more = useViewer((s) => s.more), among = useViewer((s) => s.among), edit = useViewer((s) => s.edit ?? s.editor), box = useRef<HTMLDivElement>(null)
  const a = useLastAsset(id, () => { useSession.getState().toast('That picture is gone', 'error'); lookNoMore() })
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
        {facts && a && <aside className="viewer-facts" aria-label="about the picture"><PictureInfo a={a} go={look} more={more && a.kind === 'image' ? () => { lookNoMore(); more(a.id) } : null} /></aside>}
      </div>
    </div>
  </div>
}
export function PictureViewer() { const id = useViewer((s) => s.id); return id ? <Viewer id={id} /> : null }
