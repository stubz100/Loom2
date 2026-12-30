// proto05 (D298): the basis pictures of the next picture, in the band's third column — the ones chosen, only when there are any, above a compact
// Bin to choose from: its homes as a tree, a home unfolded shows its pictures small. A click puts one in or takes it out; anything can be
// dropped here as well. Under the chosen ones: whoever the words name, with the pictures that go along (WordsBar.tsx).
import { ChevronDown, ChevronRight, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { api } from '../api/client'
import type { BinNode, BinThing } from '../api/types'
import { sep, type MenuItem } from '../frame/commands'
import { showMenu } from '../frame/ContextMenu'
import { assetIds, beginDrag, onlyAssets, useDropTarget } from '../frame/drag'
import { Eye } from '../frame/PictureViewer'
import { useSession } from '../store/session'
import { maxRefsOf, useGenerate } from '../suites/generate/generateStore'
import { useBinPanel } from '../ui2/bin/BinPanel'
import { passes, startBin, useBin } from '../ui2/bin/binStore'
import { addBasis } from './actions'
import { AlongRow } from './WordsBar'
import { takes } from './names'

const READ: [number, string][] = [[512, 'at 512 px'], [768, 'at 768 px'], [1024, 'at 1024 px'], [0, 'at their own size']]
const outOf = (id: string) => { const g = useGenerate.getState(); g.set({ refs: g.panel.refs.filter((r) => r.asset_id !== id) }) }
const move = (i: number, to: number) => useGenerate.getState().moveRef(i, to)

function Chosen() {
  const p = useGenerate((g) => g.panel), max = maxRefsOf(p), ids = p.refs.map((r) => r.asset_id)
  const menu = (i: number): MenuItem[] => [{ label: 'Make it the first', disabled: i === 0, run: () => move(i, 0) }, { label: 'Earlier', disabled: i === 0, run: () => move(i, i - 1) }, { label: 'Later', disabled: i >= ids.length - 1, run: () => move(i, i + 1) },
    sep, { label: 'Take it out', run: () => outOf(ids[i]) }, { label: 'Take all of them out', run: () => useGenerate.getState().set({ refs: [] }) }]
  if (!p.refs.length) return null
  return <div className="st-chosen" aria-label="basis pictures" role="list">
    {p.refs.map((r, i) => <span key={r.asset_id} role="listitem" className={`st-ref${i >= max ? ' off' : ''}`} data-id={r.asset_id} title={i >= max ? (max ? `the model takes ${max}: this one does not go` : 'the model takes no basis pictures') : r.note || undefined} onContextMenu={(e) => showMenu(e, menu(i))}>
      <img src={api.thumbUrl(r.asset_id, 256)} alt={`basis picture ${i + 1}`} /><b>{i + 1}</b><Eye id={r.asset_id} among={ids} />
      <button type="button" aria-label={`remove basis picture ${i + 1}`} title="Take it out" onClick={() => outOf(r.asset_id)}><X size={11} /></button></span>)}
  </div>
}

// ---- the compact Bin ------------------------------------------------------------------------------------------------------------------------
const pictureOf = (it: BinThing) => !it.asset.trashed_at && passes(it, 'pictures')
/** The Bin's homes for choosing a picture: without the heading that only holds other headings, the Sketches first. */
export function homesHere(homes: BinNode[]): BinNode[] {
  const flat = homes.flatMap((h) => (h.path === 'world' ? h.children : [h]))
  return [...flat.filter((h) => h.path.endsWith('/sketches')), ...flat.filter((h) => !h.path.endsWith('/sketches'))].filter((h) => h.total > 0)
}
function Home({ n, depth }: { n: BinNode; depth: number }) {
  const open = useBinPanel((s) => !!s.open[n.id]), things = useBinPanel((s) => s.items[n.id]), refs = useGenerate((g) => g.panel.refs), into = new Set(refs.map((r) => r.asset_id))
  const pics = (things?.list ?? []).filter(pictureOf), ids = pics.map((x) => x.asset.id)
  if (!n.total) return null
  return <div role="treeitem" aria-expanded={open} data-path={n.path}>
    <button type="button" className="st-home" style={{ paddingLeft: depth * 12 }} onClick={() => useBinPanel.getState().toggle(n.id)}>{open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}<span>{n.name} <small>({n.total})</small></span></button>
    {open && <>{n.children.map((k) => <Home key={k.id} n={k} depth={depth + 1} />)}
      {(pics.length > 0 || things?.next) && <div className="st-home-pics" style={{ marginLeft: depth * 12 + 14 }}>
        {pics.map((it) => { const id = it.asset.id, on = into.has(id)
          return <span key={id} className={`st-bin-one${on ? ' on' : ''}`}><button type="button" aria-pressed={on} data-id={id} title={`${on ? 'Take it out' : 'Use as a basis'}${it.asset.prompt_text ? ` — ${it.asset.prompt_text.slice(0, 160)}` : ''}`} onClick={() => { if (on) outOf(id); else addBasis([id]) }}
            onPointerDown={(e) => beginDrag(e, () => ({ items: [{ kind: 'asset', id, media: 'image' }], from: 'bin', thumb: api.thumbUrl(id, 256) }))}><img src={api.thumbUrl(id, 256)} alt="" loading="lazy" draggable={false} /></button><Eye id={id} among={ids} /></span> })}
        {things?.next && <button type="button" className="quiet" onClick={() => void useBinPanel.getState().load(n.id, true)}>more</button>}</div>}</>}
  </div>
}
function SmallBin() {
  const project = useSession((s) => s.project?.open), homes = useBin((s) => s.homes), [q, setQ] = useState('')
  useEffect(() => (project ? startBin() : undefined), [project])
  useEffect(() => { const p = useBinPanel.getState(); for (const id of Object.keys(p.open)) if (p.open[id]) void p.load(id) }, [homes])       // a picture made or moved: the open homes are read again
  const shown = useMemo(() => { const w = q.trim().toLowerCase(), keep = (n: BinNode): BinNode | null => { const kids = n.children.map(keep).filter((x): x is BinNode => !!x); return n.name.toLowerCase().includes(w) || kids.length ? { ...n, children: kids } : null }
    return w ? homesHere(homes).map(keep).filter((x): x is BinNode => !!x) : homesHere(homes) }, [homes, q])
  return <div className="st-small-bin" data-testid="small-bin">
    <input type="search" value={q} placeholder="find in the Bin" aria-label="find in the Bin by name" onChange={(e) => setQ(e.target.value)} />
    <div role="tree" aria-label="the Bin">{shown.map((n) => <Home key={n.id} n={n} depth={0} />)}{!shown.length && <span className="st-facts">{q ? 'Nothing of that name.' : 'No pictures yet.'}</span>}</div>
  </div>
}

export function BasisPart() {
  const p = useGenerate((g) => g.panel), { model, max } = takes(p), any = p.refs.length > 0 || (p.mentions ?? []).length > 0
  const { ref, over } = useDropTarget(onlyAssets, (d) => { addBasis(assetIds(d)) }, () => (max ? { ok: true, label: 'Use as a basis' } : { ok: false, reason: `${model} takes no basis pictures` }))
  return <div ref={ref} className={`st-basis${over ? ' over' : ''}`}>
    <Chosen /><AlongRow />
    {!max && <p className="st-facts">{model} takes no basis pictures{p.refs.length ? '; these stay out of the picture' : ''}.</p>}
    {any && max > 0 && <label className="st-row st-read">read them <select value={p.ref_max_px} aria-label="how large the basis pictures are read" title="smaller ones take less time and less of the card" onChange={(e) => useGenerate.getState().set({ ref_max_px: Number(e.target.value) })}>{READ.map(([n, w]) => <option key={n} value={n}>{w}</option>)}</select></label>}
    {max > 0 && <SmallBin />}
  </div>
}
