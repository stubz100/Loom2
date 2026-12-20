// D268 (the author, 2026-12-20): the Bin in every place's Properties, in place of the Project tab — its homes as a tree (chevrons and guide
// lines, a home's count in brackets after its name: *World (12)*), a home unfolded lists its own things as rows with a small thumbnail. A thing
// here is a thing anywhere: one menu per kind (WD1, the place's likely verbs first), a double-click does the place's likely verb, a drag takes
// it where it is used. Its own folds and its own lists: the Bin layer's tree and page are not moved by it.
import { ChevronDown, ChevronRight, Folder } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { create } from 'zustand'
import { api, http, unwrap } from '../../api/client'
import type { BinNode, BinThing } from '../../api/types'
import { showMenu } from '../../frame/ContextMenu'
import { beginDrag, mediaOf } from '../../frame/drag'
import { useSession } from '../../store/session'
import { thingMenu } from './binMenus'
import { HEADINGS, ROLE_LABEL, shelfLabel, startBin, useBin } from './binStore'
import { verbsHere } from './verbs'
import './bin.css'

const PAGE = 40

interface PanelState {
  open: Record<string, boolean>                                   // the homes unfolded here
  items: Record<string, { list: BinThing[]; total: number | null; next: string | null }>
  toggle: (id: string) => void
  load: (id: string, more?: boolean) => Promise<void>
}

export const useBinPanel = create<PanelState>()((set, get) => ({
  open: {}, items: {},
  toggle: (id) => { const on = !get().open[id]; set({ open: { ...get().open, [id]: on } }); if (on) void get().load(id) },
  load: async (id, more = false) => {
    const was = get().items[id]
    if (more && !was?.next) return
    try {
      const r = await unwrap(http.GET('/bin/homes/{gid}/items', { params: { path: { gid: id }, query: { limit: PAGE, cursor: more ? was?.next ?? undefined : undefined } } }))
      const list = more && was ? [...was.list, ...r.items] : r.items
      set({ items: { ...get().items, [id]: { list, total: r.total ?? null, next: r.next_cursor ?? null } } })
    } catch { /* a home gone meanwhile: the tree's next read drops it */ }
  },
}))

/** A thing's line: its role, else its words, else its kind. */
const nameOf = (it: BinThing): string => it.roles.map((r) => ROLE_LABEL[r]).find(Boolean) ?? (it.asset.prompt_text?.trim() || shelfLabel(it.shelf))

function Thing({ it, depth }: { it: BinThing; depth: number }) {
  const suite = useSession((s) => s.ui.suite)
  const id = it.asset.id
  const picked = useBin((s) => s.selected === id)
  const here = () => verbsHere(it.asset, suite).filter((v) => v.id !== 'edit.open').map((v) => ({ label: v.label, run: v.run }))
  return (
    <div className={`bp-thing${picked ? ' picked' : ''}`} style={{ marginLeft: depth * 12 }} data-id={id} role="treeitem" tabIndex={-1} title={it.asset.prompt_text ?? it.path}
      onClick={() => useBin.getState().adopt(it)}
      onDoubleClick={() => verbsHere(it.asset, suite)[0]?.run()}
      onContextMenu={(e) => { e.preventDefault(); showMenu(e, thingMenu(it, here())) }}
      onPointerDown={(e) => beginDrag(e, () => (it.asset.trashed_at ? null
        : { items: [{ kind: 'asset' as const, id, media: mediaOf(it.asset.kind) }], thumb: api.thumbUrl(id, 256), from: 'bin' }))}>
      {it.asset.kind === 'audio' ? <span className="bp-thumb bp-audio">♪</span> : <img className="bp-thumb" src={api.thumbUrl(id, 256)} alt="" draggable={false} />}
      <span className="bp-name">{nameOf(it)}</span>
    </div>
  )
}

function Home({ n, depth }: { n: BinNode; depth: number }) {
  const open = useBinPanel((s) => !!s.open[n.id])
  const things = useBinPanel((s) => s.items[n.id])
  const holds = !HEADINGS.has(n.path) && !n.gone
  const folds = n.children.length > 0 || (holds && n.count > 0)
  return (
    <div className="bp-home" role="treeitem" aria-expanded={folds ? open : undefined} data-path={n.path}>
      <div className="bp-row" style={{ paddingLeft: depth * 12 }} onClick={() => { if (folds) useBinPanel.getState().toggle(n.id) }} title={n.path}>
        <span className="bp-chev">{folds ? (open ? <ChevronDown size={12} /> : <ChevronRight size={12} />) : null}</span>
        {n.page && <Folder size={12} className="bp-folder" />}
        <span className="bp-label">{n.name}{n.gone ? ' · deleted' : ''} <span className="bp-n">({n.total})</span></span>
      </div>
      {open && <div className="bp-kids" style={{ marginLeft: depth * 12 + 7 }}>
        {n.children.map((k) => <Home key={k.id} n={k} depth={0} />)}
        {holds && things?.list.map((it) => <Thing key={it.asset.id} it={it} depth={0} />)}
        {holds && things?.next && <button type="button" className="link bp-more" onClick={() => void useBinPanel.getState().load(n.id, true)}>
          {`more… (${(things.total ?? things.list.length) - things.list.length})`}</button>}
      </div>}
    </div>
  )
}

/** Properties' Bin tab (D268). */
export function BinPanel() {
  const project = useSession((s) => s.project)
  const homes = useBin((s) => s.homes)
  const [q, setQ] = useState('')
  useEffect(() => (project?.open ? startBin() : undefined), [project?.open])
  // the tree read again (a thing made, moved, trashed): the homes unfolded here read their things again
  useEffect(() => { const p = useBinPanel.getState(); for (const id of Object.keys(p.open)) if (p.open[id]) void p.load(id) }, [homes])
  const shown = useMemo(() => {
    const w = q.trim().toLowerCase()
    if (!w) return homes
    const keep = (n: BinNode): BinNode | null => {
      const kids = n.children.map(keep).filter((x): x is BinNode => !!x)
      return n.name.toLowerCase().includes(w) || kids.length ? { ...n, children: kids } : null
    }
    return homes.map(keep).filter((x): x is BinNode => !!x)
  }, [homes, q])
  if (!project?.open) return null
  return (
    <div className="props-pane bin-panel" data-testid="bin-panel">
      <input type="search" className="bp-search" placeholder="find a home" aria-label="find a home in the Bin" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="bp-tree" role="tree" aria-label="the Bin">
        {shown.map((n) => <Home key={n.id} n={n} depth={0} />)}
        {!homes.length && <span className="hint">Nothing yet</span>}
      </div>
    </div>
  )
}
