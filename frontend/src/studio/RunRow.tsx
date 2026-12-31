// proto05 (D302): the runs of the picked kind beside the band's selector, one small picture for each press of *Make*, the newest first; and
// the sheet with all of them. A click fills the fields as they were (runs.ts). Nothing stands here before something was made.
import { ChevronUp, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api } from '../api/client'
import { CommandButton } from '../frame/CommandButton'
import { runCommand } from '../frame/commands'
import { showMenu } from '../frame/ContextMenu'
import { beginDrag } from '../frame/drag'
import { Eye } from '../frame/PictureViewer'
import { useSession } from '../store/session'
import { useGenerate } from '../suites/generate/generateStore'
import { KINDS } from './kinds'
import { runMenu } from './menus'
import { fill, loadSheet, openSheet, runNow, saysRun, useRuns, whenMade, type Run, type Which } from './runs'
import { useStudio, type Kind } from './studioStore'

const ONE = 38                                                // a small picture and the gap behind it
/** As many as there is room for, the last place kept for the way to all of them. */
export const fits = (width: number, n: number, one = ONE): number => Math.min(n, Math.max(0, Math.floor(width / one)))

const Icon = ({ kind }: { kind: Kind }) => { const I = KINDS.find((k) => k.id === kind)!.icon; return <I size={15} /> }
const menu = (e: React.MouseEvent, r: Run) => { useRuns.setState({ pick: r.id }); showMenu(e, runMenu()) }
const drag = (e: React.PointerEvent, r: Run) => { if (r.picture && r.pictures.length) beginDrag(e, () => ({ items: [{ kind: 'asset' as const, id: r.picture!, media: 'image' as const }], from: 'runs', thumb: api.thumbUrl(r.picture!, 256) })) }

function Small({ r, on }: { r: Run; on: boolean }) {
  return <button type="button" className={`st-run${on ? ' on' : ''}${r.front ? ' front' : ''}${r.pictures.length ? '' : ' gone'}`} data-run={r.id} aria-pressed={on} aria-label={r.name || r.words || 'made without words'} title={saysRun(r)}
    onClick={() => void fill(r.id)} onContextMenu={(e) => menu(e, r)} onPointerDown={(e) => drag(e, r)}>{r.picture ? <img src={api.thumbUrl(r.picture, 256)} alt="" draggable={false} /> : <Icon kind={r.kind} />}</button>
}
export function RunRow() {
  const kind = useStudio((s) => s.kind), list = useRuns((s) => s.of[kind]), now = useRuns((s) => s.now[kind]), open = useRuns((s) => s.sheet), p = useGenerate((g) => g.panel)
  const host = useRef<HTMLDivElement>(null), [width, setWidth] = useState(0), some = !!list && list.total + list.off + list.thrown > 0
  useLayoutEffect(() => {
    const el = host.current
    if (!el) return
    let f = 0
    const ro = new ResizeObserver(() => { cancelAnimationFrame(f); f = requestAnimationFrame(() => setWidth(el.clientWidth)) })
    ro.observe(el); setWidth(el.clientWidth)
    return () => { ro.disconnect(); cancelAnimationFrame(f) }
  }, [some])
  if (!some) return <span className="spacer" />
  const n = fits(width, list.runs.length), id = runNow(kind, p, now)
  return <>
    <CommandButton id="studio.runs" text label={list.total ? String(list.total) : 'before'} className={`quiet st-runs-all${open ? ' active' : ''}`} />
    <div ref={host} className="st-runs" role="group" aria-label="made before">{list.runs.slice(0, n).map((r) => <Small key={r.id} r={r} on={r.id === id} />)}</div>
  </>
}

const WHICH: [Which, string][] = [['row', 'on the row'], ['thrown', 'with the thrown away'], ['off', 'taken off the row']]
function Large({ r, on }: { r: Run; on: boolean }) {
  const model = useSession((s) => s.capabilities?.models[r.model_id ?? '']?.label.replace(/ · JSON$/, '')) ?? r.model_id
  return <div className={`st-run-large${on ? ' on' : ''}${r.pictures.length ? '' : ' gone'}`} data-run={r.id} onContextMenu={(e) => menu(e, r)}>
    <button type="button" title={`${r.words}\n\nclick: the fields as it was made`} onClick={() => void fill(r.id)} onPointerDown={(e) => drag(e, r)}>{r.picture ? <img src={api.thumbUrl(r.picture, 512)} alt="" draggable={false} loading="lazy" /> : <span className="none"><Icon kind={r.kind} /></span>}
      <b>{r.name || r.words || 'without words'}</b><small>{[model, r.pictures.length === 1 ? 'one picture' : r.pictures.length ? `${r.pictures.length} pictures` : 'thrown away', whenMade(r.made_at)].join(' · ')}</small></button>
    {r.picture && r.pictures.length > 0 && <Eye id={r.picture} among={r.pictures} />}
  </div>
}
/** All of them, over the room above the band. */
export function RunSheet() {
  const kind = useStudio((s) => s.kind), { sheet, which, listed, of, now } = useRuns(), p = useGenerate((g) => g.panel), box = useRef<HTMLElement>(null), row = of[kind]
  useEffect(() => {
    if (!sheet) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); openSheet(false) } }
    const press = (e: PointerEvent) => { const t = e.target as Element | null; if (t && !box.current?.contains(t) && !t.closest('.st-make-row, .menu, .ctx-menu, [role=menu], [role=dialog], .viewer, .modal')) openSheet(false) }
    window.addEventListener('keydown', key, true); window.addEventListener('pointerdown', press, true)
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('pointerdown', press, true) }
  }, [sheet])
  if (!sheet || !listed) return null
  const id = runNow(kind, p, now[kind]), can = (w: Which) => w === 'row' || w === which || (w === 'thrown' ? (row?.thrown ?? 0) > 0 : (row?.off ?? 0) > 0)
  return <section ref={box} className="st-run-sheet" aria-label="all that was made before" data-testid="run-sheet">
    <div className="st-row"><h3>{KINDS.find((k) => k.id === kind)!.label}: made before <small>({listed.total})</small></h3>
      {WHICH.filter(([w]) => can(w)).length > 1 && <div className="segmented" role="group" aria-label="which">{WHICH.filter(([w]) => can(w)).map(([w, label]) => <button key={w} type="button" className={w === which ? 'active' : ''} aria-pressed={w === which} onClick={() => void loadSheet(w)}>{label}</button>)}</div>}
      <span className="spacer" /><button type="button" className="quiet" title="Close it" aria-label="close" onClick={() => runCommand('studio.runs')}><X size={14} /></button></div>
    <div className="st-run-grid">{listed.runs.map((r) => <Large key={r.id} r={r} on={r.id === id} />)}</div>
    {listed.total > listed.runs.length && <button type="button" className="quiet" onClick={() => void loadSheet(which, listed.total)}><ChevronUp size={12} /> the older {listed.total - listed.runs.length} too</button>}
  </section>
}
