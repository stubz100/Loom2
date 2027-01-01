// proto05 wave 2 (D295): the cast in the browser — everyone in it with their versions and basis pictures, and who is in which keyframe —
// over `/cast`. A member is the character, place or prop today's loom2 has; the words are its sheet, written by field after a moment (a
// newer answer never puts older words back under the author's hands). Every other change is sent at once and the cast read again.
import { create } from 'zustand'
import { api, http, unwrap, type ApiError } from '../api/client'
import type { components } from '../api/schema'
import { onRecords } from '../store/records'
import { useSession } from '../store/session'
import { mergeProfileBody, type ProfileBody } from '../suites/story/storyStore'

type S = components['schemas']
export type CastView = S['CastView']
export type Member = S['MemberView']
export type MemberVersion = S['VersionView']
export type Basis = S['BasisView']
export type BasisIn = { asset_id: string; shows: string; cut_from: string | null }
export type Who = S['WhoView']
export type KeyframeCast = S['KeyframeCast']
export type PictureCast = S['PictureCastView']
/** A new picture of a keyframe, with somebody made again in it. */
export type Redone = S['RedoneView']
export type Kind = Member['cls']
/** What can be written about a member, and about one version of it. */
export type MemberWords = { name?: string; cls?: Kind; voice_id?: string | null; current?: string }
export type VersionWords = Partial<Pick<MemberVersion, 'label' | 'appearance' | 'outfit' | 'colours' | 'marks' | 'height_m'>>

/** One keyframe a member is in. */
export interface Place { keyframe: string; picture: string; revision: number; who: Who; asked: string | null; redone: Redone[] }

interface CastState {
  view: CastView | null
  error: string | null
  member: string | null                                    // the one shown
  version: string | null                                   // … in this version; null: the one their name means
  tiles: string[]                                          // keyframes picked in Side by side, the last one the main one
  pick: string | null                                      // a basis picture picked (never together with tiles)
  offer: 'sketches' | 'board' | null                       // the row of pictures to add from, open or not
  onLook: string | null                                    // a look on the screen instead of somebody (looks.ts); tiles and pick are then its own
  open: PictureCast | null                                 // who is in the open picture, when no keyframe shows it
  look: (picture: string | null) => Promise<void>
  load: () => Promise<void>
  show: (member: string | null, version?: string | null) => void
  showLook: (id: string) => void
  pickTile: (id: string | null, how?: 'one' | 'toggle' | 'range') => void
  pickBasis: (id: string | null) => void
  /** Words: seen at once, sent after a moment (`now`: at once). */
  write: (member: string, words: MemberWords, version?: { id: string } & VersionWords, now?: boolean) => Promise<void>
  flush: () => Promise<void>
  setBasis: (member: string, version: string, basis: BasisIn[] | null) => Promise<boolean>
  make: (name: string, cls: Kind, pictures?: string[]) => Promise<string | null>
  newVersion: (member: string, label: string) => Promise<string | null>
  remove: (member: string) => Promise<boolean>
  /** This is Mara (`doc`: the open picture, whose selection is her outline), or only that she is in it. */
  say: (picture: string, member: string, version?: string | null, doc?: string | null) => Promise<boolean>
  /** The version somebody in a picture is. */
  itIs: (picture: string, who: string, version: string) => Promise<void>
  notThere: (picture: string, who: string) => Promise<void>
  leave: (at: Place[], leave: boolean) => Promise<void>
  /** *That is not them*: they stay in the picture, their outline there goes. */
  noOutline: (at: { picture: string; who: string }[]) => Promise<void>
  /** New pictures no longer offered beside the old ones; they stay among the sketches. */
  notWanted: (at: Redone[]) => Promise<void>
}

const tell = (what: string, e: unknown) => useSession.getState().toast(`${what}: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error')
/** The words not sent yet, by member; and those on their way. */
const waiting = new Map<string, ProfileBody>(), sending = new Map<string, ProfileBody>()
/** A basis on its way, by member/version: shown at once, so the next change starts from it and not from the one before. */
const newBasis = new Map<string, BasisIn[]>()
let timer: ReturnType<typeof setTimeout> | null = null, asked = 0, looksAt: string | null = null
let line: Promise<unknown> = Promise.resolve()
const inLine = <T>(fn: () => Promise<T>): Promise<T> => { const p = line.then(fn, fn); line = p.catch(() => undefined); return p }

/** The server's cast with the words still under the author's hands laid over it. */
export function withWords(v: CastView, ...typed: Map<string, ProfileBody>[]): CastView {
  if (!typed.some((t) => t.size)) return v
  return { ...v, members: v.members.map((m) => typed.reduce((now, t) => {
    const b = t.get(now.id)
    if (!b) return now
    const { versions, ...own } = b
    return { ...now, ...own, versions: now.versions.map((x) => ({ ...x, ...versions?.find((y) => y.id === x.id) })) } as Member
  }, m)) }
}

/** … and with each basis that is on its way. */
export function withBasis(v: CastView, news: Map<string, BasisIn[]>): CastView {
  if (!news.size) return v
  return { ...v, members: v.members.map((m) => ({ ...m, versions: m.versions.map((x) => {
    const b = news.get(`${m.id}/${x.id}`)
    return b ? { ...x, chosen: true, basis: b.map((n) => ({ w: null, h: null, state: 'here' as const, copy_of_basis: false, ...x.basis.find((o) => o.asset_id === n.asset_id), ...n })) } : x
  }) })) }
}

const KINDS: Kind[] = ['character', 'prop', 'place']
/** Characters, then props, then places, each by name. */
export const inOrder = (ms: Member[]): Member[] => [...ms].sort((a, b) => KINDS.indexOf(a.cls) - KINDS.indexOf(b.cls) || a.name.localeCompare(b.name))

export const useCast = create<CastState>()((set, get) => {
  const take = (fresh: CastView) => set((s) => {
    const v = withBasis(fresh, newBasis)
    const m = s.member && v.members.some((x) => x.id === s.member) ? s.member : inOrder(v.members)[0]?.id ?? null
    const now = v.members.find((x) => x.id === m), version = m === s.member && now?.versions.some((x) => x.id === s.version) ? s.version : null
    const on = new Set(v.keyframes.filter((k) => k.who.some((w) => w.member === m)).map((k) => k.keyframe))
    const basis = now?.versions.find((x) => x.id === (version ?? now.current))?.basis ?? []
    return { view: withWords(v, sending, waiting), error: null, member: m, version, ...(s.onLook ? {} : { tiles: s.tiles.filter((k) => on.has(k)), pick: basis.some((b) => b.asset_id === s.pick) ? s.pick : null }) }
  })
  /** Do it, then read the cast again; false when it was refused (and said why). */
  const change = async (what: string, fn: () => Promise<unknown>): Promise<boolean> => {
    try { await inLine(fn) } catch (e) { tell(what, e); await get().load(); return false }
    await get().load()
    return true
  }
  /** Who is in the open picture; a picture that is gone has nobody in it. */
  const openAgain = async () => {
    const id = looksAt
    if (!id) return
    const v = await inLine(() => unwrap(http.GET('/cast/pictures/{aid}', { params: { path: { aid: id } } }))).catch(() => null)
    if (looksAt === id) set({ open: v })
  }
  return {
    view: null, error: null, member: null, version: null, tiles: [], pick: null, offer: null, onLook: null, open: null,
    look: async (picture) => { if (picture !== looksAt) set({ open: null }); looksAt = picture; await openAgain() },
    load: async () => {
      const n = ++asked
      try { const v = await inLine(() => unwrap(http.GET('/cast'))); if (n === asked) take(v) } catch (e) { if (n === asked) set({ error: (e as ApiError).detail ?? String(e) }) }
      await openAgain()
    },
    show: (member, version = null) => set({ member, version, tiles: [], pick: null, offer: null, onLook: null }),
    showLook: (id) => set({ onLook: id, tiles: [], pick: null, offer: null }),
    pickTile: (id, how = 'one') => {
      if (!id) { set({ tiles: [] }); return }
      const { tiles } = get(), last = tiles.at(-1)
      if (how === 'toggle') set({ tiles: tiles.includes(id) ? tiles.filter((x) => x !== id) : [...tiles, id], pick: null })
      else if (how === 'range' && last) {
        const o = tilesHere(), [a, b] = [o.indexOf(last), o.indexOf(id)].sort((x, y) => x - y)
        set({ tiles: [...o.slice(Math.max(0, a), b + 1).filter((x) => x !== id), id], pick: null })
      } else set({ tiles: [id], pick: null })
    },
    pickBasis: (pick) => set({ pick, tiles: [] }),
    write: async (member, words, version, now = false) => {
      const body: ProfileBody = { ...words, ...(version ? { versions: [version] } : {}) }
      waiting.set(member, waiting.has(member) ? mergeProfileBody(waiting.get(member)!, body) : body)
      const v = get().view
      if (v) set({ view: withWords(v, waiting) })
      if (timer) clearTimeout(timer)
      if (now) { await get().flush(); return }
      timer = setTimeout(() => void get().flush(), 600)
    },
    flush: async () => {
      if (timer) { clearTimeout(timer); timer = null }
      for (const pid of [...waiting.keys()]) await inLine(async () => {
        const { name, ...rest } = waiting.get(pid) ?? {}
        waiting.delete(pid)
        const body: ProfileBody = { ...rest, ...(name?.trim() ? { name: name.trim() } : {}) }                   // no name is not a name
        if (!Object.keys(body).length) return
        sending.set(pid, body)
        try { await unwrap(http.PATCH('/story/profiles/{pid}', { params: { path: { pid } }, body: body as never })) } catch (e) { tell('Not written', e); void get().load() } finally { sending.delete(pid) }
      })
    },
    setBasis: async (pid, vid, basis) => {
      const key = `${pid}/${vid}`, v = get().view
      if (basis) { newBasis.set(key, basis); if (v) set({ view: withBasis(v, new Map([[key, basis]])) }) } else newBasis.delete(key)
      return change('The basis was not changed', async () => {
        try { await unwrap(http.PUT('/cast/{pid}/versions/{vid}/basis', { params: { path: { pid, vid } }, body: { basis } })) } finally { if (newBasis.get(key) === basis) newBasis.delete(key) }
      })
    },
    make: async (name, cls, pictures = []) => {
      let id: string | null = null
      await change('Nobody new', async () => {
        const p = await unwrap(http.POST('/story/profiles', { body: { name, cls } as never }))
        id = p.id
        if (pictures.length) await unwrap(http.PUT('/cast/{pid}/versions/{vid}/basis', { params: { path: { pid: p.id, vid: p.current } }, body: { basis: pictures.map((asset_id) => ({ asset_id, shows: '', cut_from: null })) } }))
      })
      if (id) get().show(id)
      return id
    },
    newVersion: async (pid, label) => {
      let id: string | null = null
      await get().flush()                                                                                   // it starts as a copy of the words as they are now
      await change('No new version', async () => {
        const p = await unwrap(http.POST('/story/profiles/{pid}/versions', { params: { path: { pid } } }))
        id = p.current
        if (label.trim()) await unwrap(http.PATCH('/story/profiles/{pid}', { params: { path: { pid } }, body: { versions: [{ id, label: label.trim() }] } as never }))
      })
      if (id) get().show(pid)
      return id
    },
    remove: async (pid) => { waiting.delete(pid); return change('Not taken out', () => unwrap(http.DELETE('/story/profiles/{pid}', { params: { path: { pid } } }))) },
    say: (aid, member, version = null, doc = null) => change('Not noted', () => unwrap(http.POST('/cast/pictures/{aid}/who', { params: { path: { aid } }, body: { member, version, document_id: doc } }))),
    itIs: async (aid, eid, version) => { await change('Not noted', () => unwrap(http.PATCH('/cast/pictures/{aid}/who/{eid}', { params: { path: { aid, eid } }, body: { version } }))) },
    notThere: async (aid, eid) => { await change('Not noted', () => unwrap(http.DELETE('/cast/pictures/{aid}/who/{eid}', { params: { path: { aid, eid } } }))) },
    noOutline: async (at) => { await change('Not changed', async () => { for (const p of at) await unwrap(http.PATCH('/cast/pictures/{aid}/who/{eid}', { params: { path: { aid: p.picture, eid: p.who } }, body: { outline: false } })) }) },
    notWanted: async (at) => { await change('Not changed', async () => { for (const p of at) await unwrap(http.PATCH('/cast/pictures/{aid}/who/{eid}', { params: { path: { aid: p.picture, eid: p.who } }, body: { offer: false } })) }) },
    leave: async (at, leave) => { await change('Not marked', async () => {
      for (const p of at) await unwrap(http.PATCH('/cast/pictures/{aid}/who/{eid}', { params: { path: { aid: p.picture, eid: p.who.id }, query: { keyframe: p.keyframe } }, body: { leave } }))
    }) },
  }
})

export const memberOf = (id: string | null | undefined): Member | null => (id ? useCast.getState().view?.members.find((m) => m.id === id) ?? null : null)
/** Whether anything is written about them; without it their words are their name. */
export const wordsOf = (v: MemberVersion): boolean => !!(v.appearance.trim() || v.outfit.trim() || v.marks.trim() || v.colours.length)
export const versionOf = (m: Member | null | undefined, vid?: string | null): MemberVersion | null => m?.versions.find((v) => v.id === (vid ?? m.current)) ?? null
/** The member and version on the screen. */
export const shown = (): { m: Member; v: MemberVersion } | null => { const s = useCast.getState(), m = s.onLook ? null : memberOf(s.member), v = versionOf(m, s.version); return m && v ? { m, v } : null }
/** The keyframes a member is in, in the order of the board. */
export function whereIs(member: string | null, view: CastView | null = useCast.getState().view): Place[] {
  return (view?.keyframes ?? []).flatMap((k) => k.who.filter((w) => w.member === member).map((who) => ({ keyframe: k.keyframe, picture: k.picture, revision: k.revision, who, asked: k.asked[who.member] ?? null, redone: k.redone[who.member] ?? [] })))
}
/** The keyframes side by side on the screen: those they are in, or every one on a look's page. */
export const tilesHere = (): string[] => { const s = useCast.getState(); return (s.onLook ? s.view?.keyframes.map((k) => k.keyframe) : whereIs(s.member).map((p) => p.keyframe)) ?? [] }
/** Who is in a picture: as the keyframe has it that shows it, else as the picture itself says. */
export function whoIn(picture: string | null, keyframe: string | null = null): Who[] {
  const s = useCast.getState(), k = keyframe ? s.view?.keyframes.find((x) => x.keyframe === keyframe && x.picture === picture) : null
  return k?.who ?? (picture && s.open?.picture === picture ? s.open.who : [])
}
export const pickedPlaces = (): Place[] => { const s = useCast.getState(); return s.onLook ? [] : whereIs(s.member).filter((p) => s.tiles.includes(p.keyframe)) }

/** Why a picture shows an older one of them, in words. */
const WHY: Record<Who['older'][number], string> = { version: 'the keyframe asks for another version', basis: 'a basis picture it was made from is no longer used', words: 'the words about them have changed since' }
export const olderWhy = (w: Who): string => w.older.map((o) => WHY[o]).join('; ')
/** … and in short, on the picture: the version it should show, or that it was made with an older one. */
export const olderShort = (m: Member, w: Who, asked: string | null | undefined): string => (w.older.includes('version') ? `should be: ${versionOf(m, asked)?.label ?? asked}` : `made with an older ${m.name}`)

/** What a basis picture shows: the words the author sees for the five usual ones, else their own. */
export const SHOWS: [string, string][] = [['face', 'The face'], ['front', 'From the front'], ['side', 'From the side'], ['back', 'From behind'], ['detail', 'A detail']]
export const showsWords = (s: string): string => SHOWS.find(([k]) => k === s)?.[1] ?? s
export const showsKey = (words: string): string => SHOWS.find(([, w]) => w.toLowerCase() === words.trim().toLowerCase())?.[0] ?? words
/** The basis as it is sent: only what is kept of each picture. */
export const plain = (b: BasisIn): BasisIn => ({ asset_id: b.asset_id, shows: b.shows, cut_from: b.cut_from })
/** Pictures put in before one of the basis (`at`), or at its end; one that is in it already moves there. */
export function basisWith(now: BasisIn[], ids: string[], at: string | null = null, after = false): BasisIn[] {
  const had = new Map(now.map((b) => [b.asset_id, plain(b)])), put = [...new Set(ids)].map((id) => had.get(id) ?? { asset_id: id, shows: '', cut_from: null })
  const rest = now.map(plain).filter((b) => !ids.includes(b.asset_id)), i = at === null || ids.includes(at) ? -1 : rest.findIndex((b) => b.asset_id === at)
  const n = i < 0 ? rest.length : after ? i + 1 : i
  return at !== null && ids.includes(at) ? now.map(plain) : [...rest.slice(0, n), ...put, ...rest.slice(n)]
}

/** The member cut out of a keyframe's picture (the whole picture while nobody has said where they are). */
export const tileUrl = (p: { picture: string; revision: number; who: { id: string } }, high: number): string =>
  api.fileUrl(`/cast/pictures/${p.picture}/who/${encodeURIComponent(p.who.id)}/tile?h=${high}&aspect=0.8&r=${p.revision}`)

/** Changes made elsewhere: read again, at most every 300 ms. */
export function followCast(): () => void {
  let t: ReturnType<typeof setTimeout> | null = null
  const soon = () => { t ??= setTimeout(() => { t = null; void useCast.getState().load() }, 300) }
  const off = onRecords('studio.cast', ['story.changed', 'asset.deleted', 'asset.updated', 'resync'], (f) => {
    const d = f.data as { kind?: string; id?: string } | undefined, v = useCast.getState().view, type: string = f.type
    if (type === 'story.changed') { if (!d?.kind || ['cast', 'profile', 'keyframe', 'board'].includes(d.kind)) soon() }
    else if (type !== 'asset.updated' || v?.members.some((m) => m.versions.some((x) => x.basis.some((b) => b.asset_id === d?.id))) || v?.keyframes.some((k) => k.picture === d?.id)) soon()
  })
  const leave = () => void useCast.getState().flush()
  window.addEventListener('pagehide', leave)
  return () => { off(); if (t) clearTimeout(t); window.removeEventListener('pagehide', leave); leave() }
}
