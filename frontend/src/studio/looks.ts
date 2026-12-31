// proto05 wave 2, step 2g (D295): the looks in the browser, over `/looks` — one light, one palette, one texture for every keyframe. A look has
// words, pictures of what it looks like (shown to the models only where the author says so, D297), LoRA files, and a grade that lies over the
// board without changing a picture. One of them is the board's; a keyframe can have another, or none. The making bar carries the look of the next picture, and each of
// its parts can be left out of that one. Also here: which address a keyframe's picture has with the grade over it.
import { create } from 'zustand'
import { api, http, unwrap, type ApiError } from '../api/client'
import type { components } from '../api/schema'
import { sep, type MenuItem } from '../frame/commands'
import { onRecords } from '../store/records'
import { isTauri, pickFiles } from '../shell/tauri'
import { askConfirm, askText, useSession } from '../store/session'
import { useGenerate, type LookPart, type Panel } from '../suites/generate/generateStore'
import { styleSource } from '../suites/story/storyStore'
import { keyframeOf, useBoard, type Keyframe } from './boardStore'
import { useCast } from './castStore'
import { openForm, useRedo } from './redo'
import { setBand, show, useStudio } from './studioStore'

type S = components['schemas']
export type LooksView = S['LooksView']
export type Look = S['LookView']
export type KeyframeLook = S['KeyframeLook']
export type GradeStep = { type: string; params: Record<string, unknown>; opacity: number; on: boolean }
export type LoraPick = { model_id: string; strength: number }
/** What can be written about a look, field by field. */
export type LookWords = { name?: string; words?: string; sentence?: string; shown?: boolean; loras?: LoraPick[]; grade?: GradeStep[] }
export const NONE = 'none'
export const PARTS: LookPart[] = ['words', 'pictures', 'loras']

interface LooksState {
  view: LooksView | null
  /** Counts what the server's looks have become: whoever shows what a look brings along asks again when it moves. */
  rev: number
  error: string | null
  load: () => Promise<void>
  /** Words, files and the grade: seen at once, sent after a moment (`now`: at once). */
  write: (id: string, words: LookWords, now?: boolean) => Promise<void>
  flush: () => Promise<void>
  /** Any other change: sent at once; the answer is the whole list. False when it was refused (and said why). */
  change: (what: string, fn: () => Promise<LooksView>) => Promise<boolean>
}

const tell = (what: string, e: unknown) => useSession.getState().toast(`${what}: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error')
const waiting = new Map<string, LookWords>()
let timer: ReturnType<typeof setTimeout> | null = null, asks = 0
let line: Promise<unknown> = Promise.resolve()
const inLine = <T>(fn: () => Promise<T>): Promise<T> => { const p = line.then(fn, fn); line = p.catch(() => undefined); return p }

/** The server's looks with what is still under the author's hands laid over them. */
export function withWords(v: LooksView, typed: Map<string, LookWords>): LooksView {
  if (!typed.size) return v
  return { ...v, looks: v.looks.map((l) => { const t = typed.get(l.id); return t ? { ...l, ...t, ...(t.sentence !== undefined ? { own_sentence: true } : {}) } as Look : l }) }
}

export const useLooks = create<LooksState>()((set, get) => {
  let had = ''
  const take = (fresh: LooksView) => {
    const now = JSON.stringify([fresh.board, fresh.looks])
    set({ view: withWords(fresh, waiting), error: null, ...(now === had ? {} : { rev: get().rev + 1 }) })
    had = now
    const c = useCast.getState()
    if (c.onLook && !fresh.looks.some((l) => l.id === c.onLook)) c.show(c.member)                            // the one on the screen is gone
  }
  return {
    view: null, rev: 0, error: null,
    load: async () => {
      const n = ++asks
      try { const v = await inLine(() => unwrap(http.GET('/looks'))); if (n === asks) take(v) } catch (e) { if (n === asks) set({ error: (e as ApiError).detail ?? String(e) }) }
    },
    write: async (id, words, now = false) => {
      waiting.set(id, { ...waiting.get(id), ...words })
      const v = get().view
      if (v) set({ view: withWords(v, waiting) })
      if (timer) clearTimeout(timer)
      if (now) { await get().flush(); return }
      timer = setTimeout(() => void get().flush(), 'grade' in words ? 250 : 600)                              // a grade is looked at while it is set
    },
    flush: async () => {
      if (timer) { clearTimeout(timer); timer = null }
      for (const id of [...waiting.keys()]) {
        const body = waiting.get(id)!
        const { name, ...rest } = body, send = { ...rest, ...(name?.trim() ? { name: name.trim() } : {}) }    // no name is not a name
        try { const v = await inLine(() => unwrap(http.PATCH('/looks/{sid}', { params: { path: { sid: id } }, body: send as S['LookPatch'] }))); if (waiting.get(id) === body) waiting.delete(id); take(v) }
        catch (e) { if (waiting.get(id) === body) waiting.delete(id); tell('Not written', e); await get().load() }
      }
    },
    change: async (what, fn) => {
      await get().flush()
      try { await inLine(async () => { const v = await fn(); asks++; take(v) }); return true } catch (e) { tell(what, e); await get().load(); return false }
    },
  }
})

const v = () => useLooks.getState().view
const toast = useSession.getState().toast
export const lookOf = (id: string | null | undefined): Look | null => (id ? v()?.looks.find((l) => l.id === id) ?? null : null)
/** The look on the Cast's screen. */
export const lookShown = (): Look | null => (useStudio.getState().view === 'cast' ? lookOf(useCast.getState().onLook) : null)
/** The look a keyframe has: its own, none, or the board's. */
export function ofKeyframe(k: Keyframe | null | undefined, view: LooksView | null = v()): Look | null {
  if (!view || k?.look === NONE) return null
  const one = (id: string | null | undefined) => view.looks.find((l) => l.id === id) ?? null
  return one(k?.look) ?? one(view.board)
}
export const placeOf = (kid: string): KeyframeLook | null => v()?.keyframes.find((k) => k.keyframe === kid) ?? null

// ---- the grade over a picture -------------------------------------------------------------------------------------------------------------
type Size = 256 | 512 | 1024
/** A keyframe's picture as the board shows it: with its look's grade over it, unless the grade is switched off or is in the picture already.
 *  `look`: with this one's grade, whatever it has (a look's own page). Size 0: the picture itself, as large as it is. */
export function boardPicture(k: Keyframe, size: Size | 0, view: LooksView | null, grade: boolean, look?: Look): string {
  const l = look ?? ofKeyframe(k, view)
  if (!grade || !l?.grade_key || k.graded.includes(k.picture)) return size ? api.thumbUrl(k.picture, size) : api.assetUrl(k.picture)
  return gradedUrl(l, k.picture, size)
}
export const gradedUrl = (l: Pick<Look, 'id' | 'grade_key'>, picture: string, size: Size | 0): string => api.fileUrl(`/looks/${l.id}/graded/${picture}/${size}?v=${l.grade_key}`)
export const someGrade = (view: LooksView | null = v()): boolean => !!view?.looks.some((l) => l.grade_key)
/** The look whose grade lies over the open keyframe on the board. */
export const gradeHere = (): Look | null => { const s = useStudio.getState(), k = s.view === 'picture' ? keyframeOf(s.opened?.keyframe) : null, l = k ? ofKeyframe(k) : null; return l?.grade_key ? l : null }

/** The adjustments a grade is, as layers of the open picture: the first step lies on the picture, the last on top. Their ids begin alike, so a
 *  saved picture that has them is known to hold the grade. */
export const GRADE_LAYER = 'grade_'
export const asLayers = (l: Look): { type: string; params: Record<string, unknown>; opacity: number }[] =>
  l.grade.filter((g) => g.on).map((g) => ({ type: g.type, params: structuredClone(g.params), opacity: g.opacity ?? 1 }))
export async function gradeIntoPicture(): Promise<void> {
  const l = gradeHere()
  if (!l) return
  const [{ useEditor }, { typeLabel }] = await Promise.all([import('../suites/edit/editorStore'), import('../suites/edit/labels')])
  const n = useEditor.getState().addOnTop(asLayers(l).map((g) => ({ ...g, name: `${l.name} · ${typeLabel(g.type)}` })), `grade of ${l.name}`, GRADE_LAYER)
  if (n) toast(`${n === 1 ? 'One layer' : `${n} layers`} on top of the picture. Once it is saved, the board lays no grade over it any more.`, 'info')
}
/** A picture saved with the grade's layers seen in it: the board lays none over it. */
type Seen = { id: string; visible?: boolean; children?: Seen[] | null }
const holdsGrade = (ls: Seen[]): boolean => ls.some((n) => n.visible !== false && (n.id.startsWith(GRADE_LAYER) || holdsGrade(n.children ?? [])))
export function savedWithGrade(id: string, layers: Seen[], kid: string | null | undefined): void {
  const k = keyframeOf(kid)
  if (!k) return
  const has = holdsGrade(layers), was = k.graded.includes(id)
  if (has !== was) void useBoard.getState().change(k.id, { graded: has ? [...k.graded, id] : k.graded.filter((x) => x !== id) }, true)
}
export const setGraded = (k: Keyframe, none: boolean): void => void useBoard.getState().change(k.id, { graded: none ? [...new Set([...k.graded, k.picture])] : k.graded.filter((x) => x !== k.picture) }, true)

// ---- the look of the next picture ---------------------------------------------------------------------------------------------------------
/** What the bar takes when nothing was picked: the open keyframe's look, else the board's. */
export const usualLook = (view: LooksView | null = v()): Look | null => { const s = useStudio.getState(); return ofKeyframe(s.view === 'picture' ? keyframeOf(s.opened?.keyframe) : null, view) }
/** The look the next picture gets: the one picked for it (one that is gone since: the usual), none, or the usual. */
export function nextLook(p: Pick<Panel, 'style_id'>, view: LooksView | null = v()): Look | null {
  if (p.style_id === null) return null
  return (p.style_id ? view?.looks.find((l) => l.id === p.style_id) : null) ?? usualLook(view)
}
/** `undefined`: the usual one, and it goes on following it; null: none. */
export const takeLook = (id: string | null | undefined): void => useGenerate.getState().set({ style_id: id, style_without: [] })
export const leavePart = (part: LookPart, out: boolean): void => {
  const now = (useGenerate.getState().panel.style_without ?? []).filter((x) => x !== part)
  useGenerate.getState().set({ style_without: out ? [...now, part] : now })
}
/** A picture's look in the bar again: the usual one stays the usual, one that is gone is the usual too. */
export function lookAsMade(p: Pick<Panel, 'style_id'>): void {
  if (p.style_id && (p.style_id === usualLook()?.id || !lookOf(p.style_id))) useGenerate.getState().set({ style_id: undefined })
}
/** The look's part of the band, unfolded and in view. */
export function openLook(): void { setBand(true, 'look'); requestAnimationFrame(() => document.getElementById('st-part-look')?.scrollIntoView({ block: 'start' })) }
/** The making in the new version reads its look from here. */
export function lookFromHere(): () => void {
  styleSource.of = (choice) => nextLook({ style_id: choice })?.id ?? null
  return () => { styleSource.of = null }
}

// ---- what one can do with a look ----------------------------------------------------------------------------------------------------------
export function showLook(id: string): void { if (useRedo.getState().form) openForm(null); useCast.getState().showLook(id); show('cast') }
export async function newLook(copy: Look | null = null): Promise<string | null> {
  const name = (await askText({ title: copy ? `A copy of ${copy.name}` : 'New look', placeholder: 'rainy night, old film, ink …', okLabel: 'Make it' }))?.trim()
  if (!name) return null
  const had = new Set(v()?.looks.map((l) => l.id))
  if (!(await useLooks.getState().change('No new look', () => unwrap(http.POST('/looks', { body: { name, copy_of: copy?.id ?? null } }))))) return null
  const id = v()?.looks.find((l) => !had.has(l.id))?.id ?? null
  if (id) showLook(id)
  return id
}
export async function removeLook(l: Look): Promise<void> {
  if (!(await askConfirm({ title: `Delete the look “${l.name}”?`, text: `Its words and its grade go. The pictures in it stay, and so do the pictures made with it.${v()?.board === l.id ? ' The board has no look then.' : ' A keyframe that had it has the board’s again.'}`, okLabel: 'Delete', danger: true }))) return
  if (await useLooks.getState().change('Not deleted', () => unwrap(http.DELETE('/looks/{sid}', { params: { path: { sid: l.id } } })))) toast(`${l.name} is deleted`, 'info')
}
/** This look for the board, or none when it is the board's already. */
export async function forBoard(id: string | null): Promise<void> {
  const was = v()?.board ?? null, put = (look: string | null) => useLooks.getState().change('Not changed', () => unwrap(http.PUT('/looks/board', { body: { look } })))
  if (await put(id)) toast(id ? `${lookOf(id)?.name} is the board’s look now` : 'The board has no look now', 'info', { label: 'Undo', run: () => void put(was) })
}

/** What its pictures become is worked out when its turn comes, from those it has by then: two quick clicks put two pictures in. */
const setPictures = (l: Look, next: (now: string[]) => string[]) => useLooks.getState().change('Its pictures were not changed', () => unwrap(http.PATCH('/looks/{sid}', { params: { path: { sid: l.id } }, body: { pictures: next((lookOf(l.id) ?? l).pictures.map((p) => p.asset_id)), propose_sentence: false } })))
/** Pictures put in before one of them (`at`), after it, or at the end; one that is in it moves there. */
export function picturesWith(now: string[], ids: string[], at: string | null = null, after = false): string[] {
  if (at !== null && ids.includes(at)) return now
  if (at === null && ids.every((x) => now.includes(x))) return now
  const rest = now.filter((x) => !ids.includes(x)), i = at === null ? -1 : rest.indexOf(at), n = i < 0 ? rest.length : after ? i + 1 : i
  return [...rest.slice(0, n), ...new Set(ids), ...rest.slice(n)]
}
export async function intoLook(ids: string[], id = lookShown()?.id ?? null, at: string | null = null, after = false): Promise<void> {
  const l = lookOf(id)
  if (!l || !ids.length) return
  const now = l.pictures.map((p) => p.asset_id), next = picturesWith(now, ids, at, after)
  if (next.join() === now.join()) { if (at === null) toast('It is in the look already', 'info'); return }
  if (await setPictures(l, (have) => picturesWith(have, ids, at, after)) && useStudio.getState().view !== 'cast') toast(`${ids.length === 1 ? 'It is' : 'They are'} in ${l.name}`, 'success', { label: 'Show', run: () => showLook(l.id) })
}
export async function outOfLook(id: string): Promise<void> {
  const l = lookShown(), now = l?.pictures.map((p) => p.asset_id) ?? []
  if (!l || !now.includes(id)) return
  if (await setPictures(l, (have) => have.filter((x) => x !== id))) toast('Out of the look — the picture is kept', 'info', { label: 'Undo', run: () => void setPictures(l, () => now) })
}
export function shiftPicture(d: 1 | -1): void {
  const l = lookShown(), id = useCast.getState().pick ?? '', now = l?.pictures.map((p) => p.asset_id) ?? []
  const moved = (have: string[]) => { const i = have.indexOf(id), to = i + d, next = [...have]; if (i >= 0 && to >= 0 && to < have.length) next.splice(to, 0, ...next.splice(i, 1)); return next }
  if (!l || moved(now).join() === now.join()) return
  void setPictures(l, moved)
}
/** Files from the disk, brought into the project and into the look. */
export async function lookFromDisk(): Promise<void> {
  const id = lookShown()?.id
  let paths: string[]
  if (isTauri()) paths = await pickFiles('Pictures for the look')
  else { const t = await askText({ title: 'Pictures for the look', text: 'The full path of a file, one on each line.', multiline: true, okLabel: 'Bring in' }); paths = (t ?? '').split('\n').map((x) => x.trim()).filter(Boolean) }
  if (!paths.length || !id) return
  try { await intoLook((await unwrap(http.POST('/assets/import', { body: { paths, to: null } }))).items.filter((a) => a.kind === 'image').map((a) => a.id), id) }
  catch (e) { tell('Not brought in', e) }
}
export const ownWords = (l: Look): Promise<boolean> => useLooks.getState().change('Not changed', () => unwrap(http.PATCH('/looks/{sid}', { params: { path: { sid: l.id } }, body: { propose_sentence: true } })))

// ---- the grade's steps --------------------------------------------------------------------------------------------------------------------
export const setGrade = (l: Look, grade: GradeStep[], now = false): void => void useLooks.getState().write(l.id, { grade }, now)
export const gradeOf = (l: Look): GradeStep[] => l.grade.map((g) => ({ type: g.type, params: g.params as Record<string, unknown>, opacity: g.opacity ?? 1, on: g.on ?? true }))

// ---- the look a keyframe has ---------------------------------------------------------------------------------------------------------------
export function giveLook(kids: string[], look: string | null): void { for (const k of kids) if (keyframeOf(k) && keyframeOf(k)!.look !== look) void useBoard.getState().change(k, { look }, true) }
/** *Look ▸* on keyframes: the board's, none, or another. */
export function lookItems(kids: () => string[]): MenuItem[] {
  const all = v()?.looks ?? [], ids = kids(), one = keyframeOf(ids.at(-1)), board = lookOf(v()?.board)
  if (!all.length) return [{ label: 'There is no look yet', disabled: true, run: () => undefined }]
  return [{ label: board ? `The board’s: ${board.name}` : 'The board’s: none yet', disabled: !ids.length, checked: !!one && !one.look, run: () => giveLook(ids, null) },
    { label: 'None', disabled: !ids.length, checked: one?.look === NONE, run: () => giveLook(ids, NONE) },
    ...all.filter((l) => l.id !== board?.id).map((l) => ({ label: l.name, disabled: !ids.length, checked: one?.look === l.id, run: () => giveLook(ids, l.id) }))]
}
/** Pictures into a look, from anywhere: *Add to the cast ▸*. */
export const intoLookItems = (ids: () => string[]): MenuItem[] => { const all = v()?.looks ?? []
  return all.length ? [sep, { heading: 'One more picture of the look' }, ...all.map((l) => ({ label: l.name, disabled: !ids().length, run: () => void intoLook(ids(), l.id) }))] : [] }
/** What a keyframe's picture was made with, in words; '' when it is the look it has. */
export function madeWith(k: KeyframeLook | null, look: Look | null): string {
  if (!k) return ''
  if (k.made === 'this') return ''
  if (k.made === 'older') return look ? `made with an older ${look.name}` : ''
  if (k.made === 'other') return k.made_name ? `made with ${k.made_name}` : 'made with another look'
  return look ? 'made without a look' : ''
}
/** The one look all of these have, or null. */
export const sameLook = (ids: (string | null | undefined)[]): Look | null => (ids.length && ids.every((x) => x === ids[0]) ? lookOf(ids[0]) : null)
/** The keyframes whose picture was not made with this look as it is now. */
export const notIn = (l: Look, view: LooksView | null = v()): string[] => (view?.keyframes ?? []).filter((k) => !(k.look === l.id && k.made === 'this')).map((k) => k.keyframe)

/** Changes made elsewhere: read again, at most every 300 ms. */
export function followLooks(): () => void {
  let t: ReturnType<typeof setTimeout> | null = null
  const soon = () => { t ??= setTimeout(() => { t = null; void useLooks.getState().load() }, 300) }
  const off = onRecords('studio.looks', ['story.changed', 'asset.deleted', 'asset.updated', 'resync'], (f) => {
    const d = f.data as { kind?: string; id?: string } | undefined, now = v(), type: string = f.type
    if (type === 'story.changed') { if (!d?.kind || ['world', 'keyframe', 'board'].includes(d.kind)) soon() }
    else if (type !== 'asset.updated' || now?.looks.some((l) => l.pictures.some((p) => p.asset_id === d?.id))) soon()
  })
  const stop = lookFromHere(), leave = () => void useLooks.getState().flush()
  window.addEventListener('pagehide', leave)
  return () => { off(); stop(); if (t) clearTimeout(t); window.removeEventListener('pagehide', leave); leave() }
}
