// proto05 wave 1 (D288): the board in the browser — the keyframes in the order of the story, their chapters and sizes — over `/board`.
// A change of words waits a moment and goes out by field, so two fields never overwrite each other; a change of the order names the
// revision it was made on. Every reply is the whole board; an older one never replaces a newer.
import { create } from 'zustand'
import { ApiError, http, unwrap } from '../api/client'
import type { components } from '../api/schema'
import { onRecords } from '../store/records'
import { useSession } from '../store/session'
import { reordered, type BoardSize } from './layout'

type S = components['schemas']
export type Keyframe = S['Keyframe']
export type BoardView = S['BoardView']
export type Chapter = BoardView['board']['chapters'][number]
export type Changes = Partial<Pick<Keyframe, 'happens' | 'lines' | 'seconds' | 'notes' | 'picture' | 'framing' | 'sketches' | 'cast' | 'look' | 'graded' | 'passed' | 'arrangement'>>

interface BoardState {
  view: BoardView | null
  error: string | null
  picked: string[]                                         // the keyframes picked, the last one the main one
  off: Keyframe[]                                          // taken off the board
  load: () => Promise<void>
  loadOff: () => Promise<void>
  pick: (id: string | null, how?: 'one' | 'toggle' | 'range') => void
  keep: (pictures: string[], at?: { id: string; after: boolean } | null) => Promise<string[]>
  takeOff: (ids: string[]) => Promise<void>
  putBack: (id: string) => Promise<void>
  move: (ids: string[], at: string, after: boolean) => Promise<void>
  arrange: (p: { order?: string[]; chapters?: Chapter[]; sizes?: Record<string, BoardSize> }) => Promise<void>
  /** Words and times: seen at once, sent after a moment (`now`: at once). */
  change: (id: string, changes: Changes, now?: boolean) => Promise<void>
  /** D300: the keyframe's own clay made in one of the ways to begin; what is said about it comes back. Not possible: it throws why. */
  beginClay: (id: string, start: S['BeginClayBody']['start']) => Promise<S['Begun']>
  flush: () => Promise<void>
}

const say = (what: string, e: unknown) => useSession.getState().toast(`${what}: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error')
const waiting = new Map<string, Changes>()
let timer: ReturnType<typeof setTimeout> | null = null
let line: Promise<unknown> = Promise.resolve()
/** One request after the other, so each answer is newer than the one before. */
function inLine<T>(fn: () => Promise<T>): Promise<T> {
  const p = line.then(fn, fn)
  line = p.catch(() => undefined)
  return p
}

export const useBoard = create<BoardState>()((set, get) => {
  /** The server's board, with the words still waiting to be sent laid over it. */
  const take = (v: BoardView) => set((s) => {
    const on = new Set(v.board.order)
    return { view: { ...v, keyframes: v.keyframes.map((k) => ({ ...k, ...waiting.get(k.id) })) }, error: null, picked: s.picked.filter((k) => on.has(k)) }
  })
  const send = async (id: string, changes: Changes) => take(await inLine(() => unwrap(http.PATCH('/board/keyframes/{kid}', { params: { path: { kid: id } }, body: { changes } }))))
  return {
    view: null, error: null, picked: [], off: [],
    load: async () => {
      try { take(await inLine(() => unwrap(http.GET('/board')))) } catch (e) { set({ error: (e as ApiError).detail ?? String(e) }) }
    },
    loadOff: async () => { try { set({ off: (await unwrap(http.GET('/board/off'))).items }) } catch { /* the list stays as it was */ } },
    pick: (id, how = 'one') => {
      if (!id) { set({ picked: [] }); return }
      const { picked, view } = get(), last = picked[picked.length - 1]
      if (how === 'toggle') set({ picked: picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id] })
      else if (how === 'range' && last && view) {
        const o = view.board.order, [a, b] = [o.indexOf(last), o.indexOf(id)].sort((x, y) => x - y)
        set({ picked: [...o.slice(a, b + 1).filter((x) => x !== id), id] })
      } else set({ picked: [id] })
    },
    keep: async (pictures, at = null) => {
      const before = new Set(get().view?.board.order ?? [])
      try {
        const order = get().view?.board.order ?? [], i = at ? order.indexOf(at.id) : -1
        const after = !at || i < 0 ? null : at.after ? at.id : order[i - 1] ?? null
        const v = await inLine(() => unwrap(http.POST('/board/keep', { body: { ids: pictures, after, first: !!at && i === 0 && !at.after, again: false } })))
        take(v)
        void get().loadOff()
        const now = v.board.order.filter((k) => !before.has(k))
        if (now.length) set({ picked: now })
        else useSession.getState().toast(pictures.length > 1 ? 'They are on the board already' : 'It is on the board already', 'info')
        return now
      } catch (e) { say('Not kept', e); return [] }
    },
    takeOff: async (ids) => {
      const order: string[] = get().view?.board.order ?? [], at = Math.min(...ids.map((k) => order.indexOf(k)))
      try {
        await get().flush()
        take(await inLine(() => unwrap(http.POST('/board/take-off', { body: { ids } }))))
        void get().loadOff()
        const back = async () => { for (const k of [...ids].sort((a, b) => order.indexOf(b) - order.indexOf(a))) await put(k, order.slice(0, order.indexOf(k)).filter((x) => !ids.includes(x)).pop() ?? null) }
        useSession.getState().toast(`${ids.length === 1 ? 'Keyframe' : `${ids.length} keyframes`} taken off the board — ${ids.length === 1 ? 'its' : 'their'} words are kept`, 'info', { label: 'Undo', run: () => void back() })
        const next = get().view?.board.order[Math.max(0, at)]
        if (next) set({ picked: [next] })
      } catch (e) { say('Not taken off', e) }
    },
    putBack: (id) => put(id, get().view?.board.order.at(-1) ?? null),
    move: async (ids, at, after) => {
      const v = get().view
      if (!v) return
      const order = reordered(v.board.order, ids, at, after)
      if (order.join() !== v.board.order.join()) await get().arrange({ order })
    },
    arrange: async (p) => {
      const v = get().view
      if (!v) return
      const by = new Map(v.keyframes.map((k) => [k.id, k]))
      set({ view: { ...v, board: { ...v.board, ...p }, keyframes: (p.order ?? v.board.order).map((k) => by.get(k)!).filter(Boolean) } })
      try { take(await inLine(() => unwrap(http.PUT('/board', { body: { ...p, revision: get().view!.board.revision } })))) }
      catch (e) { say('The board was not changed', e); await get().load() }
    },
    change: async (id, changes, now = false) => {
      const v = get().view
      if (v) set({ view: { ...v, keyframes: v.keyframes.map((k) => (k.id === id ? { ...k, ...changes } : k)) } })
      waiting.set(id, { ...waiting.get(id), ...changes })
      if (timer) clearTimeout(timer)
      if (now) { await get().flush(); return }
      timer = setTimeout(() => void get().flush(), 600)
    },
    beginClay: async (id, start) => {
      await get().flush()
      const r = await inLine(() => unwrap(http.POST('/board/keyframes/{kid}/clay', { params: { path: { kid: id } }, body: { start } })))
      take(r.view)
      return r.begun
    },
    flush: async () => {
      if (timer) { clearTimeout(timer); timer = null }
      for (const [id, changes] of [...waiting]) {
        waiting.delete(id)
        try { await send(id, changes) } catch (e) { say('The keyframe was not changed', e); await get().load() }
      }
    },
  }
  async function put(id: string, after: string | null): Promise<void> {
    try {
      take(await inLine(() => unwrap(http.POST('/board/keyframes/{kid}/put-back', { params: { path: { kid: id } }, body: { after, first: after === null } }))))
      set({ picked: [id] }); void get().loadOff()
    } catch (e) { say('Not put back', e) }
  }
})

export const keyframeOf = (id: string | null | undefined): Keyframe | null => (id ? useBoard.getState().view?.keyframes.find((k) => k.id === id) ?? null : null)
/** Its number on the board, or 0. */
export const numberOf = (id: string): number => (useBoard.getState().view?.board.order.indexOf(id) ?? -1) + 1
export const pickedKeyframe = (): Keyframe | null => keyframeOf(useBoard.getState().picked.at(-1))
/** The board's changes made elsewhere: read again, at most every 300 ms. */
export function followBoard(): () => void {
  let t: ReturnType<typeof setTimeout> | null = null
  const soon = () => { t ??= setTimeout(() => { t = null; void useBoard.getState().load() }, 300) }
  const off = onRecords('studio.board', ['story.changed', 'asset.deleted', 'asset.updated', 'resync'], (f) => {
    const d = f.data as { kind?: string; revision?: number; id?: string } | undefined
    const v = useBoard.getState().view, type: string = f.type
    if (type === 'story.changed') {
      const has = d?.kind === 'board' ? v?.board.revision : d?.kind === 'keyframe' ? v?.keyframes.find((k) => k.id === d.id)?.revision : Infinity
      if ((has ?? -1) < (d?.revision ?? 0)) soon()
    } else if (type === 'asset.updated' ? !!d?.id && !!v?.pictures[d.id] : true) soon()
  })
  const leave = () => void useBoard.getState().flush()
  window.addEventListener('pagehide', leave)
  return () => { off(); if (t) clearTimeout(t); window.removeEventListener('pagehide', leave); leave() }
}
