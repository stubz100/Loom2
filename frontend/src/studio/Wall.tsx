// proto05 wave 1 (03 §2.1): the Sketches — every picture of the project, each in its own shape, newest first; what is being made is at the
// front. The kept ones carry their number on the board. Nothing here is asked of a picture: no name, no kind, no place to file it.
import { Star } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { api } from '../api/client'
import { command, runCommand } from '../frame/commands'
import { showMenu } from '../frame/ContextMenu'
import { beginDrag } from '../frame/drag'
import { Eye } from '../frame/PictureViewer'
import { useSession } from '../store/session'
import { listenFileDrop } from '../shell/tauri'
import { amongHere, bringIn, openPicture } from './actions'
import { wallRows } from './layout'
import { CountNote } from './CountForm'
import { pileMenu, sketchMenu } from './menus'
import { useStudio } from './studioStore'
import { making, useWall, type WallItem } from './wallStore'

const GAP = 8
const how = (e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => (e.ctrlKey || e.metaKey ? 'toggle' : e.shiftKey ? 'range' : 'one') as 'toggle' | 'range' | 'one'

function Sketch({ it, w, h, picked, main }: { it: WallItem; w: number; h: number; picked: boolean; main: boolean }) {
  const a = it.asset, pick = useWall.getState().pick
  return (
    <div className={`st-sketch${picked ? ' picked' : ''}${main ? ' main' : ''}`} style={{ width: w, height: h }} data-id={a.id} role="option" aria-selected={picked} title={a.prompt_text || undefined}
      onClick={(e) => pick(a.id, how(e))} onDoubleClick={() => void openPicture(a.id)}
      onContextMenu={(e) => { if (!useWall.getState().picked.includes(a.id)) pick(a.id); showMenu(e, sketchMenu()) }}
      onPointerDown={(e) => beginDrag(e, () => { const ids = useWall.getState().picked.includes(a.id) ? useWall.getState().picked : [a.id]
        return { items: ids.map((id) => ({ kind: 'asset' as const, id, media: 'image' as const })), from: 'sketches', thumb: api.thumbUrl(a.id, 256) } })}>
      <img src={api.thumbUrl(a.id, h > 300 ? 1024 : 512)} alt="" loading="lazy" draggable={false} />
      <CountNote picture={a.id} /><Eye id={a.id} among={amongHere} edit={(id) => void openPicture(id)} />
      {it.numbers.length > 0 && <span className="st-number" title={`on the board: ${it.numbers.join(', ')}`}>{it.numbers.join(' · ')}</span>}
      {!it.numbers.length && <button className="st-keep" title={`${command('studio.keep')?.label} (K)`} aria-label="Keep on the board" onClick={(e) => { e.stopPropagation(); pick(a.id); runCommand('studio.keep') }}><Star size={14} /></button>}
    </div>
  )
}

export function Wall() {
  const { items, cursor, total, read, loading, search, pile, piles, picked } = useWall()
  const row = useStudio((s) => s.row), only = useStudio((s) => s.sketchesOnly)
  const jobs = useSession((s) => s.jobs)
  const host = useRef<HTMLDivElement>(null), end = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0), [typed, setTyped] = useState(search)
  useLayoutEffect(() => {
    const el = host.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth - 2 * GAP))
    ro.observe(el); setWidth(el.clientWidth - 2 * GAP)
    return () => ro.disconnect()
  }, [])
  const [filesOver, setFilesOver] = useState(false)
  useEffect(() => listenFileDrop({ within: () => host.current, over: setFilesOver, drop: (paths) => { setFilesOver(false); void bringIn(paths) } }), [])      // from the Explorer
  useEffect(() => { if (typed === search) return; const t = setTimeout(() => useWall.getState().find({ search: typed }), 300); return () => clearTimeout(t) }, [typed, search])
  useEffect(() => {
    const el = end.current
    if (!el || !cursor) return
    const io = new IntersectionObserver((x) => { if (x.some((y) => y.isIntersecting)) void useWall.getState().more() }, { root: host.current, rootMargin: '800px' })
    io.observe(el)
    return () => io.disconnect()
  }, [cursor, items.length])
  const coming = useMemo(() => (search ? [] : making(jobs)), [jobs, search])
  const ratio = (r: { width?: number; height?: number } | null | undefined) => (r?.width && r.height ? r.width / r.height : 16 / 9)
  const ratios = [...coming.map((j) => ratio(j.recipe as never)), ...items.map((i) => (i.asset.w && i.asset.h ? i.asset.w / i.asset.h : 1))]
  const rows = width > 0 ? wallRows(ratios, width, row, GAP) : []
  const chosen = new Set(picked)
  return (
    <section className="st-wall" aria-label="Sketches">
      <div className="st-wall-head">
        <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Find by its words" aria-label="find sketches" />
        <div className="st-piles" role="tablist" aria-label="piles">
          <button role="tab" aria-selected={!pile} className={pile ? '' : 'active'} onClick={() => useWall.getState().find({ pile: null })}>All{total !== null && !pile ? ` (${total})` : ''}</button>
          {piles.map((p) => <button key={p.id} role="tab" aria-selected={pile === p.id} className={pile === p.id ? 'active' : ''} onClick={() => useWall.getState().find({ pile: p.id })}
            onContextMenu={(e) => { if (pile !== p.id) useWall.getState().find({ pile: p.id }); showMenu(e, pileMenu()) }}>{p.name} ({p.count})</button>)}
          <button className="quiet" onClick={() => runCommand('studio.pile.new')} title="A new pile; what is picked goes into it" aria-label="new pile">+</button>
        </div>
        <label className="chk"><input type="checkbox" checked={only} onChange={() => runCommand('studio.sketchesOnly')} /> not on the board</label>
      </div>
      <div ref={host} className={`st-wall-body${filesOver ? ' over' : ''}`} role="listbox" aria-label="sketches" aria-multiselectable tabIndex={0} onClick={(e) => { if (e.target === e.currentTarget) useWall.getState().pick(null) }}>
        {rows.map((r) => (
          <div key={r.from} className="st-wall-row" style={{ height: r.height, gap: GAP, marginBottom: GAP }}>
            {ratios.slice(r.from, r.to).map((x, n) => {
              const i = r.from + n, j = coming[i], it = items[i - coming.length]
              if (j) return <div key={j.id} className="st-sketch coming" style={{ width: x * r.height, height: r.height }}><i style={{ width: `${Math.round((j.progress ?? 0) * 100)}%` }} /><span>{j.status === 'running' ? `${Math.round((j.progress ?? 0) * 100)} %` : 'waiting'}</span></div>
              return it && <Sketch key={it.asset.id} it={it} w={x * r.height} h={r.height} picked={chosen.has(it.asset.id)} main={picked.at(-1) === it.asset.id} />
            })}
          </div>
        ))}
        {read && !loading && !ratios.length && <div className="st-empty">{search || pile || only ? 'Nothing here.' : <>No pictures yet. Type what you see below, or <button className="quiet" onClick={() => runCommand('studio.bringIn')}>bring some in</button>.</>}</div>}
        <div ref={end} />
      </div>
    </section>
  )
}
