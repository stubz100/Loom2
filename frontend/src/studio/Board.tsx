// proto05 wave 1 (03 §2.2): the board — the kept pictures in the order of the story, laid out like a comic, each showing its framing. And
// the strip: the same board, one row, under an open picture.
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import { api } from '../api/client'
import { runCommand, type MenuItem } from '../frame/commands'
import { showMenu } from '../frame/ContextMenu'
import { assetIds, beginDrag, onlyAssets, useDropTarget, type DragPayload } from '../frame/drag'
import { Eye } from '../frame/PictureViewer'
import { keep, openPicture } from './actions'
import { useBoard, type BoardView, type Keyframe } from './boardStore'
import { framedStyle } from './framing'
import { boardCells, type BoardSize } from './layout'
import { CountNote } from './CountForm'
import { boardPicture, useLooks, type Look } from './looks'
import { keyframeMenu } from './menus'
import { goToShot, useShots, within } from './shotStore'
import { useStudio } from './studioStore'

/** What the film sees of a keyframe's picture, with the grade of its look over it (`look`: of this one). */
export function Framed({ k, view, size = 512, look }: { k: Keyframe; view: BoardView; size?: 0 | 256 | 512 | 1024; look?: Look }) {
  const p = view.pictures[k.picture], looks = useLooks((s) => s.view), grade = useStudio((s) => s.grade)
  if (!p || p.state === 'gone') return <span className="st-gone">its picture is gone</span>
  return <><img src={boardPicture(k, size, looks, grade, look)} alt="" draggable={false} style={{ position: 'absolute', ...framedStyle(k.framing, p.w ?? 16, p.h ?? 9, view.aspect) }} />
    {p.state === 'trashed' && <span className="st-gone">in the Trash</span>}</>
}

/** Keyframes of the board are moved; pictures from anywhere are kept there. */
const fromBoard = (p: DragPayload): string[] | null => (p.from === 'board' ? p.items.map((i) => (i as { keyframe?: string }).keyframe ?? '').filter(Boolean) : null)

/** A picture looked at from keyframe `k` is edited as that keyframe's; another one of the board as its own. */
export const editKey = (k: Keyframe) => (id: string): void => void openPicture(id, (id === k.picture ? k : useBoard.getState().view?.keyframes.find((x) => x.picture === id))?.id ?? null)

/** The same for a new picture beside the keyframe's: that one is a sketch still, also where the keyframe shows it already. */
export const editNew = (fresh: string, k: Keyframe) => (id: string): void => { if (id === fresh) void openPicture(id); else editKey(k)(id) }

/** The shot a keyframe stands in: a line over it, as long as its neighbours belong to the same one, and the name where the line begins. */
function ShotMark({ id }: { id: string }) {
  useShots((s) => s.view)
  const s = within()[id]
  if (!s) return null
  return <span className={`st-in-shot${s.first ? ' first' : ''}${s.last ? ' last' : ''}`} data-shot={s.id} data-nth={s.nth % 5}>{s.first && <button type="button" title={`Open ${s.name}`} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); goToShot(s.id, id) }}>{s.name}</button>}</span>
}

/** `click`, `menu`: what the Shot room does with one instead. */
export function Tile({ k, n, view, style, picked, main, size, click, menu }: { k: Keyframe; n: number; view: BoardView; style?: CSSProperties; picked: boolean; main: boolean; size: 256 | 512 | 1024; click?: (e: MouseEvent) => void; menu?: () => MenuItem[] }) {
  const el = useRef<HTMLDivElement | null>(null)
  const after = (x: number) => { const r = el.current!.getBoundingClientRect(); return x > r.left + r.width / 2 }
  const { ref, over } = useDropTarget((p) => onlyAssets(p), (p, at) => {
    const own = fromBoard(p)
    if (own) void useBoard.getState().move(own, k.id, after(at.x)); else void keep(assetIds(p), { id: k.id, after: after(at.x) })
  }, (p) => ({ ok: true, label: fromBoard(p) ? 'Move here' : 'Keep here' }))
  const pick = useBoard.getState().pick
  return (
    <div ref={(e) => { el.current = e; ref(e) }} className={`st-tile${picked ? ' picked' : ''}${main ? ' main' : ''}${over ? ' over' : ''}`} style={style} data-id={k.id} role="option" aria-selected={picked} title={k.happens || undefined}
      onClick={click ?? ((e) => pick(k.id, e.ctrlKey || e.metaKey ? 'toggle' : e.shiftKey ? 'range' : 'one'))} onDoubleClick={() => void openPicture(k.picture, k.id)}
      onContextMenu={(e) => { if (menu) { if (!useBoard.getState().picked.includes(k.id)) pick(k.id); showMenu(e, menu()); return } if (useStudio.getState().view === 'picture') { e.preventDefault(); return } if (!useBoard.getState().picked.includes(k.id)) pick(k.id); showMenu(e, keyframeMenu()) }}
      onPointerDown={(e) => beginDrag(e, () => { const v = useBoard.getState(), ids = v.picked.includes(k.id) ? v.picked : [k.id]
        return { items: ids.map((id) => ({ kind: 'asset' as const, media: 'image' as const, id: v.view!.keyframes.find((x) => x.id === id)!.picture, keyframe: id })), from: 'board', thumb: api.thumbUrl(k.picture, 256) } })}>
      <Framed k={k} view={view} size={size} />
      <ShotMark id={k.id} /><span className="st-number">{n}</span><CountNote picture={k.picture} /><Eye id={k.picture} among={() => useBoard.getState().view?.keyframes.map((x) => x.picture) ?? []} edit={editKey(k)} />
    </div>
  )
}

export function Board() {
  const { view, picked, off, error } = useBoard()
  const unit = useStudio((s) => s.unit)
  const host = useRef<HTMLElement | null>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = host.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el); setWidth(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  const { ref: drop, over } = useDropTarget((p) => onlyAssets(p) && !fromBoard(p), (p) => void keep(assetIds(p)), () => ({ ok: true, label: 'Keep at the end' }))
  const gap = 10, cols = Math.max(6, Math.floor((width - 24 + gap) / (unit / 2 + gap)))
  const parts = useMemo(() => {
    if (!view) return []
    const out: { name: string | null; ks: Keyframe[] }[] = [{ name: null, ks: [] }]
    for (const k of view.keyframes) { const c = view.board.chapters.find((x) => x.first === k.id); if (c) out.push({ name: c.name, ks: [] }); out[out.length - 1].ks.push(k) }
    return out.filter((p) => p.ks.length)
  }, [view])
  if (!view) return <section className="st-board" ref={(e) => { host.current = e }}><div className="st-empty">{error ?? ''}</div></section>
  const chosen = new Set(picked), side = (width - 24 - gap * (cols - 1)) / cols, high = side / view.aspect, vgap = gap
  let n = 0
  return (
    <section ref={(e) => { host.current = e; drop(e) }} className={`st-board${over ? ' over' : ''}`} aria-label="Board" onClick={(e) => { if (e.target === e.currentTarget) useBoard.getState().pick(null) }}>
      {parts.map((p, i) => {
        const { cells, rows } = boardCells(p.ks.map((k) => (view.board.sizes[k.id] ?? 'normal') as BoardSize), cols)
        return (
          <div key={p.ks[0].id} className="st-chapter">
            {p.name !== null ? <h3 onDoubleClick={() => { useBoard.getState().pick(p.ks[0].id); runCommand('studio.chapter.rename') }}>{p.name}</h3> : i === 0 && parts.length > 1 ? <h3 className="none">Before the first chapter</h3> : null}
            <div className="st-cells" role="listbox" aria-label={p.name ?? 'keyframes'} aria-multiselectable style={{ height: rows * (high + vgap) }}>
              {p.ks.map((k, j) => { const c = cells[j]; n++
                return <Tile key={k.id} k={k} n={n} view={view} picked={chosen.has(k.id)} main={picked.at(-1) === k.id} size={side * c.size > 520 ? 1024 : 512}
                  style={{ position: 'absolute', left: c.col * (side + gap), top: c.row * (high + vgap), width: c.size * side + (c.size - 1) * gap, height: c.size * high + (c.size - 1) * vgap }} /> })}
            </div>
          </div>
        )
      })}
      {!view.keyframes.length && <div className="st-empty">Nothing kept yet. In the <button className="quiet" onClick={() => runCommand('studio.sketches')}>Sketches</button>, press the star on a picture that belongs to the story.</div>}
      {off.length > 0 && <details className="st-off"><summary>Taken off ({off.length})</summary><div>
        {off.map((k) => <button key={k.id} title={`Put back${k.happens ? ` — ${k.happens}` : ''}`} onClick={() => void useBoard.getState().putBack(k.id)}><img src={api.thumbUrl(k.picture, 256)} alt="" /><span>Put back</span></button>)}</div></details>}
    </section>
  )
}

export function BoardStrip() {
  const { view } = useBoard()
  const open = useStudio((s) => s.opened?.keyframe ?? null)
  if (!view?.keyframes.length) return null
  return (
    <div className="st-strip" role="listbox" aria-label="the board">
      {view.keyframes.map((k, i) => <div key={k.id} className="st-strip-cell" style={{ aspectRatio: String(view.aspect) }} onClick={() => { if (k.id !== open) void openPicture(k.picture, k.id) }}>
        <Tile k={k} n={i + 1} view={view} picked={k.id === open} main={k.id === open} size={256} /></div>)}
    </div>
  )
}
