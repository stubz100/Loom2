// proto05 wave 1 (D288): the Sketches — every finished picture of the project, newest first, a page at a time (`/board/wall`), with its
// numbers on the board, the piles made by hand (pages of the Bin's Sketches) and what is picked.
import { create } from 'zustand'
import { http, unwrap, type ApiError } from '../api/client'
import type { Asset, BinNode, Job } from '../api/types'
import type { components } from '../api/schema'
import { onRecords } from '../store/records'
import { useSession } from '../store/session'
import { useStudio } from './studioStore'

export type WallItem = components['schemas']['WallItem']
export interface Pile { id: string; name: string; count: number }
const PAGE = 120

interface WallState {
  items: WallItem[]; cursor: string | null; total: number | null; loading: boolean; read: boolean
  search: string; pile: string | null; piles: Pile[]; home: string | null       // home: the Bin's Sketches, where new pictures go
  picked: string[]
  reload: (keep?: boolean) => Promise<void>
  more: () => Promise<void>
  find: (p: { search?: string; pile?: string | null }) => void
  loadPiles: () => Promise<void>
  pick: (id: string | null, how?: 'one' | 'toggle' | 'range') => void
  pickAll: () => void
}

let seq = 0
export const useWall = create<WallState>()((set, get) => {
  const page = (cursor: string | null, limit: number) => unwrap(http.GET('/board/wall', { params: { query: { limit, sketches_only: useStudio.getState().sketchesOnly,
    ...(cursor ? { cursor } : {}), ...(get().pile ? { page: get().pile! } : {}), ...(get().search ? { search: get().search } : {}) } } }))
  return {
    items: [], cursor: null, total: null, loading: false, read: false, search: '', pile: null, piles: [], home: null, picked: [],
    reload: async (keep = false) => {
      const n = ++seq
      set({ loading: true })
      try {
        const r = await page(null, keep ? Math.min(500, Math.max(PAGE, get().items.length)) : PAGE)
        if (n !== seq) return
        const ids = new Set(r.items.map((i) => i.asset.id))
        set({ items: r.items, cursor: r.next_cursor, total: r.total, picked: get().picked.filter((x) => ids.has(x)) })
      } catch (e) { if (n === seq) useSession.getState().toast(`The sketches could not be read: ${(e as ApiError).detail ?? e}`, 'error') }
      finally { if (n === seq) set({ loading: false, read: true }) }
    },
    more: async () => {
      const { cursor, loading } = get()
      if (!cursor || loading) return
      const n = ++seq
      set({ loading: true })
      try {
        const r = await page(cursor, PAGE)
        if (n !== seq) return
        const have = new Set(get().items.map((i) => i.asset.id))
        set({ items: [...get().items, ...r.items.filter((i) => !have.has(i.asset.id))], cursor: r.next_cursor })
      } catch { /* the end of the page asks again */ }
      finally { if (n === seq) set({ loading: false }) }
    },
    find: (p) => { set({ ...p, picked: [] }); void get().reload() },
    loadPiles: async () => {
      try {
        const home = get().home ?? (await unwrap(http.POST('/bin/homes', { body: { path: 'world/sketches' } }))).id
        const all = (await unwrap(http.GET('/bin/tree'))).homes
        const seek = (ns: BinNode[]): BinNode | null => { for (const n of ns) { if (n.id === home) return n; const x = seek(n.children); if (x) return x } return null }
        const piles = (seek(all)?.children ?? []).filter((c) => c.page).map((c) => ({ id: c.id, name: c.name, count: c.count }))
        set({ home, piles, ...(get().pile && !piles.some((p) => p.id === get().pile) ? { pile: null } : {}) })
      } catch { /* no piles yet: the wall works without them */ }
    },
    pick: (id, how = 'one') => {
      if (!id) { set({ picked: [] }); return }
      const { picked, items } = get(), last = picked.at(-1)
      if (how === 'toggle') set({ picked: picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id] })
      else if (how === 'range' && last) {
        const o = items.map((i) => i.asset.id), [a, b] = [o.indexOf(last), o.indexOf(id)].sort((x, y) => x - y)
        set({ picked: [...o.slice(Math.max(0, a), b + 1).filter((x) => x !== id), id] })
      } else set({ picked: [id] })
    },
    pickAll: () => set({ picked: get().items.map((i) => i.asset.id) }),
  }
})

/** The picture picked last on the wall. */
export const pickedSketch = (): Asset | null => { const s = useWall.getState(), id = s.picked.at(-1); return s.items.find((i) => i.asset.id === id)?.asset ?? null }

/** Pictures being made now, the first to come first: they show on the wall before they exist. */
export const PICTURE_JOBS = new Set(['t2i', 'reangle', 'stage_shot', 'i2i', 'instruct'])
export function making(jobs: Record<string, Job>): Job[] {
  return Object.values(jobs).filter((j) => (j.status === 'running' || j.status === 'queued') && PICTURE_JOBS.has(j.kind) && !(j.recipe as { document_id?: string }).document_id)
    .sort((a, b) => (a.status === b.status ? a.created_at.localeCompare(b.created_at) : a.status === 'running' ? -1 : 1))
}

export function followWall(): () => void {
  let t: ReturnType<typeof setTimeout> | null = null, piles = false
  const soon = (withPiles = false) => { piles ||= withPiles; t ??= setTimeout(() => { t = null; const p = piles; piles = false; void useWall.getState().reload(true); if (p) void useWall.getState().loadPiles() }, 350) }
  const off = onRecords('studio.wall', ['asset.created', 'asset.updated', 'asset.deleted', 'group.changed', 'story.changed', 'resync'], (f) => {
    const d = f.data as { kind?: string } | undefined
    if (f.type === 'story.changed') { if (d?.kind === 'board') soon() } else soon(f.type === 'group.changed' || f.type === 'resync')
  })
  const only = useStudio.subscribe((s, was) => { if (s.sketchesOnly !== was.sketchesOnly) void useWall.getState().reload() })
  return () => { off(); only(); if (t) clearTimeout(t) }
}
