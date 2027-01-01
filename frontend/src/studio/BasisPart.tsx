// proto05 (D298): the basis pictures of the next picture, in the band's third column — the ones chosen, only when there are any, above a compact
// Bin to choose from: its homes as a tree, a home unfolded shows its pictures small. A click puts one in or takes it out; anything can be
// dropped here as well. Under the chosen ones: whoever the words name, with the pictures that go along (WordsBar.tsx). D301: the same for a
// change of the open picture (ChangeBasis.tsx); whose basis pictures they are is handed in as `Holder`.
import { ChevronDown, ChevronRight, Sprout, X } from 'lucide-react'
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from '../api/client'
import type { BinNode, BinThing } from '../api/types'
import { sep, type MenuItem } from '../frame/commands'
import { showMenu } from '../frame/ContextMenu'
import { assetIds, beginDrag, onlyAssets, useDropTarget } from '../frame/drag'
import { Eye } from '../frame/PictureViewer'
import { useSession } from '../store/session'
import { useGenerate } from '../suites/generate/generateStore'
import { useBinPanel } from '../ui2/bin/BinPanel'
import { passes, startBin, useBin } from '../ui2/bin/binStore'
import { addBasis, asItsPicture, assetOf, seedOf } from './actions'
import { AlongRow } from './WordsBar'
import { takes } from './names'

const READ: [number, string][] = [[512, 'at 512 px'], [768, 'at 768 px'], [1024, 'at 1024 px'], [0, 'at their own size']]
/** Whose basis pictures these are: how many the model takes, and what can be done with them. */
export interface Holder { refs: { asset_id: string; note?: string | null }[]; model: string; max: number; px: number; /** The next picture made with the seed of one of them (D311). */ seed?: (id: string, called: string) => void; add: (ids: string[]) => void; out: (id: string) => void; clear: () => void; move: (from: number, to: number) => void; read: (px: number) => void; says?: string; /** The number the words call the first one by (D305). */ first?: number }
const Held = createContext<Holder | null>(null)
const useHeld = () => useContext(Held)!

function Chosen() {
  const { refs, max, move, out, clear, seed, first = 1 } = useHeld(), ids = refs.map((r) => r.asset_id)
  const menu = (i: number): MenuItem[] => [{ label: 'Make it the first', disabled: i === 0, run: () => move(i, 0) }, { label: 'Earlier', disabled: i === 0, run: () => move(i, i - 1) }, { label: 'Later', disabled: i >= ids.length - 1, run: () => move(i, i + 1) },
    ...(seed ? [sep, { label: 'Made with its seed, model and shape', run: () => seed(ids[i], `image ${i + first}`) }] : []),
    sep, { label: 'Take it out', run: () => out(ids[i]) }, { label: 'Take all of them out', run: clear }]
  if (!refs.length) return null
  return <div className="st-chosen" aria-label="basis pictures" role="list">
    {refs.map((r, i) => <span key={r.asset_id} role="listitem" className={`st-ref${i >= max ? ' off' : ''}`} data-id={r.asset_id} title={i >= max ? (max ? `the model takes ${max}: this one does not go` : 'the model takes no basis pictures') : [r.note, first > 1 ? `image ${i + first} in your words: image 1 is the open picture` : ''].filter(Boolean).join(' · ') || undefined} onContextMenu={(e) => showMenu(e, menu(i))}>
      <img src={api.thumbUrl(r.asset_id, 256)} alt={`basis picture ${i + first}`} /><b>{i + first}</b><Eye id={r.asset_id} among={ids} />
      <button type="button" aria-label={`remove basis picture ${i + first}`} title="Take it out" onClick={() => out(r.asset_id)}><X size={11} /></button></span>)}
  </div>
}

/** D311: what the words do not speak of stays where it was, when the next picture is made with the seed, the model and the shape of the one it starts from
 *  (measured, proto05 13 §3). Offered for the first basis picture alone, and only when it was made from words here with a model that bears it. */
function FirstSeed() {
  const { refs, max, seed } = useHeld(), id = max > 0 ? refs[0]?.asset_id : undefined, caps = useSession((s) => s.capabilities)
  const [has, setHas] = useState<{ id: string; seed: number } | null>(null)
  useEffect(() => {
    let live = true
    if (id && caps) void assetOf(id).then((a) => { const s = seedOf(a); if (live) setHas(s && !s.burns ? { id, seed: s.seed } : null) }).catch(() => undefined)
    return () => { live = false }
  }, [id, caps])
  const on = useGenerate((g) => g.panel.seed_mode === 'fixed' && g.panel.seed === has?.seed)
  if (!seed || !has || has.id !== id) return null
  return <button type="button" className={`quiet st-seed${on ? ' on' : ''}`} aria-pressed={on} title="Made with the seed, the model and the shape of image 1: what your words do not speak of stays where it is there. One seed is one picture; other words give another." onClick={() => seed(id, 'image 1')}><Sprout size={12} /> with image 1’s seed</button>
}

// ---- the compact Bin ------------------------------------------------------------------------------------------------------------------------
const pictureOf = (it: BinThing) => !it.asset.trashed_at && passes(it, 'pictures')
/** The Bin's homes for choosing a picture: without the heading that only holds other headings, the Sketches first. */
export function homesHere(homes: BinNode[]): BinNode[] {
  const flat = homes.flatMap((h) => (h.path === 'world' ? h.children : [h]))
  return [...flat.filter((h) => h.path.endsWith('/sketches')), ...flat.filter((h) => !h.path.endsWith('/sketches'))].filter((h) => h.total > 0)
}
function Home({ n, depth }: { n: BinNode; depth: number }) {
  const open = useBinPanel((s) => !!s.open[n.id]), things = useBinPanel((s) => s.items[n.id]), { refs, add, out, says = 'Use as a basis' } = useHeld(), into = new Set(refs.map((r) => r.asset_id))
  const pics = (things?.list ?? []).filter(pictureOf), ids = pics.map((x) => x.asset.id)
  if (!n.total) return null
  return <div role="treeitem" aria-expanded={open} data-path={n.path}>
    <button type="button" className="st-home" style={{ paddingLeft: depth * 12 }} onClick={() => useBinPanel.getState().toggle(n.id)}>{open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}<span>{n.name} <small>({n.total})</small></span></button>
    {open && <>{n.children.map((k) => <Home key={k.id} n={k} depth={depth + 1} />)}
      {(pics.length > 0 || things?.next) && <div className="st-home-pics" style={{ marginLeft: depth * 12 + 14 }}>
        {pics.map((it) => { const id = it.asset.id, on = into.has(id)
          return <span key={id} className={`st-bin-one${on ? ' on' : ''}`}><button type="button" aria-pressed={on} data-id={id} title={`${on ? 'Take it out' : says}${it.asset.prompt_text ? ` — ${it.asset.prompt_text.slice(0, 160)}` : ''}`} onClick={() => { if (on) out(id); else add([id]) }}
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

/** One picture out of the Bin: a click takes it, the same click again takes none. */
export function PickOne({ now, says, onPick }: { now: string | null; says: string; onPick: (id: string | null) => void }) {
  const none = () => undefined
  return <Held.Provider value={{ refs: now ? [{ asset_id: now }] : [], model: '', max: 1, px: 0, add: (ids) => onPick(ids[0]), out: () => onPick(null), clear: () => onPick(null), move: none, read: none, says }}><SmallBin /></Held.Provider>
}
/** Several of them: a click puts one in, another takes it out. */
export function PickSome({ ids, max, says, add, out }: { ids: string[]; max: number; says: string; add: (ids: string[]) => void; out: (id: string) => void }) {
  const none = () => undefined
  return <Held.Provider value={{ refs: ids.map((asset_id) => ({ asset_id })), model: '', max, px: 0, add, out, clear: none, move: none, read: none, says }}><SmallBin /></Held.Provider>
}

/** `named`: somebody comes along by their name, so the size counts without a picture chosen here. */
export function BasisOf({ held, named, children }: { held: Holder; named: boolean; children?: ReactNode }) {
  const { refs, model, max, px, add, read } = held
  const { ref, over } = useDropTarget(onlyAssets, (d) => add(assetIds(d)), () => (max ? { ok: true, label: 'Use as a basis' } : { ok: false, reason: `${model} takes no basis pictures` }))
  return <Held.Provider value={held}><div ref={ref} className={`st-basis${over ? ' over' : ''}`}>
    <Chosen /><FirstSeed />{children}
    {!max && <p className="st-facts">{model} takes no basis pictures{refs.length ? '; these stay out of the picture' : ''}.</p>}
    {(refs.length > 0 || named) && max > 0 && <label className="st-row st-how-large">read them <select value={px} aria-label="how large the basis pictures are read" title="smaller ones take less time and less of the card" onChange={(e) => read(Number(e.target.value))}>{READ.map(([n, w]) => <option key={n} value={n}>{w}</option>)}</select></label>}
    {max > 0 && <SmallBin />}
  </div></Held.Provider>
}
/** Those of the next picture, in the band. */
export function BasisPart() {
  const p = useGenerate((g) => g.panel), g = useGenerate.getState()
  const held: Holder = { refs: p.refs, ...takes(p), px: p.ref_max_px, seed: (id, called) => void asItsPicture(called, id, called), add: (ids) => { addBasis(ids) }, out: (id) => g.set({ refs: useGenerate.getState().panel.refs.filter((r) => r.asset_id !== id) }), clear: () => g.set({ refs: [] }), move: (i, to) => g.moveRef(i, to), read: (n) => g.set({ ref_max_px: n }) }
  return <BasisOf held={held} named={(p.mentions ?? []).length > 0}><AlongRow /></BasisOf>
}
