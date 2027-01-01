// proto05 wave 1 (D288): what one can do with a picture in the new version — open, keep, make more of it, take it as a basis — over the
// making panel and the picture editor that exist. The commands (studioCommands.ts), the menus and the screens call these; none of it draws.
import { api, http, unwrap, type ApiError } from '../api/client'
import type { Asset, Job, JobOrigin } from '../api/types'
import { settleSuite, navigate } from '../frame/router'
import { maxRefsOf, panelFromRecipe, useGenerate, type Panel, type RefSlot } from '../suites/generate/generateStore'
import { askConfirm, askText, useSession } from '../store/session'
import { isTauri, pickFiles } from '../shell/tauri'
import { keyframeOf, pickedKeyframe, useBoard, type Keyframe } from './boardStore'
import { memberOf, plain, shown, tilesHere, useCast, versionOf } from './castStore'
import { enterKind, isKind } from './kinds'
import { lookAsMade, lookShown, savedWithGrade } from './looks'
import type { Made } from './names'
import { fieldsOf, madeNow } from './runs'
import { keyframeNow } from './shotStore'
import { goHome, homeNow, setBand, show, useStudio, type Kind, type ClayOf } from './studioStore'
import { pickedSketch, useWall } from './wallStore'

const st = () => useStudio.getState()
const toast = useSession.getState().toast
const failed = (what: string, e: unknown) => toast(`${what}: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error')

/** The pictures a command acts on: the open one, the picked keyframes' ones (on the board or in the Cast), a picked basis picture, or the
 *  picked sketches. The last is the main one. */
export function pictures(): string[] {
  const s = st()
  if (s.room !== 'storyboard') return []
  if (s.view === 'picture') return s.opened ? [s.opened.picture] : []
  if (s.view === 'cast' && useCast.getState().pick) return [useCast.getState().pick!]
  if (s.view !== 'sketches') return (s.view === 'board' ? useBoard.getState().picked : useCast.getState().tiles).map((k) => keyframeOf(k)?.picture).filter((x): x is string => !!x)
  return useWall.getState().picked
}
/** The pictures the picked one stands among, in their order: what the large view goes through. */
export function amongHere(): string[] {
  const s = st(), c = useCast.getState(), board = useBoard.getState().view?.keyframes ?? []
  if (s.view === 'sketches') return useWall.getState().items.map((i) => i.asset.id)
  if (s.view === 'cast' && c.pick) return c.onLook ? lookShown()?.pictures.map((p) => p.asset_id) ?? [] : shown()?.v.basis.map((b) => b.asset_id) ?? []
  if (s.view === 'cast') return tilesHere().map((k) => keyframeOf(k)?.picture).filter((x): x is string => !!x)
  return board.map((k) => k.picture)
}
export const picture = (): string | null => pictures().at(-1) ?? null
/** The keyframe a command acts on: the open one or the picked one; in the Shot room the one at the playhead. */
export const keyframe = (): Keyframe | null => (st().room === 'shot' ? keyframeNow() : st().view === 'picture' ? keyframeOf(st().opened?.keyframe) : st().view === 'board' ? pickedKeyframe() : st().view === 'cast' ? keyframeOf(useCast.getState().tiles.at(-1)) : null)
export const keyframes = (): string[] => (st().room === 'shot' ? (keyframe() ? [keyframe()!.id] : []) : st().view === 'board' ? useBoard.getState().picked : st().view === 'cast' ? useCast.getState().tiles : keyframe() ? [keyframe()!.id] : [])
export const assetOf = async (id: string): Promise<Asset> => { const p = pickedSketch(); return p?.id === id ? p : (await unwrap(http.GET('/assets/{asset_id}', { params: { path: { asset_id: id } } }))) as Asset }

// ---- the making panel ------------------------------------------------------------------------------------------------------------------
/** The band open, and the caret in its words: after them when the field is new (a browser begins before them) or something was just added at their `end`, else where it was left. */
export const toWords = (end = false): void => {
  const field = () => document.getElementById('st-words') as HTMLTextAreaElement | null, there = !!field()
  setBand(true)
  requestAnimationFrame(() => { const f = field(); if (!f) return; f.focus(); if (end || !there) f.setSelectionRange(f.value.length, f.value.length) })
}

/** Which of these there is still room for among the ones it has; what is left out is said. */
export function withRoom(had: string[], ids: string[], max: number): string[] {
  const fresh = [...new Set(ids)].filter((x) => !had.includes(x)), go = fresh.slice(0, Math.max(0, max - had.length))
  if (!max) toast('This model takes no basis pictures — pick another model in the settings', 'info')
  else if (fresh.length > go.length) toast(`This model takes ${max} basis pictures — ${fresh.length - go.length} left out`, 'info')
  return go
}
/** Basis pictures added to the bar, up to what the model takes; returns how many went in. */
export function addBasis(ids: string[], first = false): number {
  const g = useGenerate.getState(), slots: RefSlot[] = withRoom(g.panel.refs.map((r) => r.asset_id), ids, maxRefsOf(g.panel)).map((asset_id) => ({ asset_id }))
  if (slots.length) g.set({ refs: first ? [...slots, ...g.panel.refs] : [...g.panel.refs, ...slots] })
  return slots.length
}
export function useAsBasis(ids: string[]): void {
  if (!addBasis(ids)) return
  setBand(true, 'basis'); toWords()
}
/** The nearest size the making takes in the shape of a picture, at about the area the panel has now. */
export function sizeLike(w: number, h: number, area: number): { width: number; height: number } {
  const r = w / h, snap = (n: number) => Math.max(256, Math.round(n / 16) * 16)
  return { width: snap(Math.sqrt(area * r)), height: snap(Math.sqrt(area / r)) }
}
/** What a picture was made as, where the band made it. */
async function madeAs(a: Asset): Promise<Kind> {
  if (!a.job_id) return 'picture'
  try { const k = ((await unwrap(http.GET('/jobs/{job_id}', { params: { path: { job_id: a.job_id } } }))) as Job).origin?.payload?.making; return isKind(k) ? k : 'picture' } catch { return 'picture' }
}
/** The fields as they were when a recipe was made: words, names, basis pictures, model, settings, shape, look and clay. */
export async function bringBack(r: object, kind: Kind, sent?: string | null): Promise<void> {
  enterKind(kind)
  const recipe = r as { seeds?: number[]; mentions?: Made[] }, first = recipe.seeds?.[0] ?? 0, second = recipe.seeds?.[1], { asMade } = await import('./names')
  useGenerate.getState().set({ ...panelFromRecipe(r as Record<string, unknown>), seed_mode: !first ? 'random' : second === first + 1 ? 'increment' : 'fixed', ...(first ? { seed: first } : {}) })
  if (st().view !== 'picture') quiet()
  const p = useGenerate.getState().panel
  useGenerate.getState().set({ mentions: asMade(p.mentions ?? [], recipe.mentions) })
  lookAsMade(p)
  const linked = !!p.tree.scene_link || !!p.tree.subjects?.some((s) => s.profile_id || s.holds)              // cards of today's loom2: their words, as they were sent
  if (p.prompt_mode === 'tree' && linked) useGenerate.getState().set({ prompt_mode: 'text', text: sent ?? p.text })
}
/** Its words, model and shape in the bar again, as what it was made; a picture without them (brought in, painted) becomes the basis instead. */
export async function moreLikeThis(id: string): Promise<void> {
  try {
    const a = await assetOf(id), r = (a.params as { recipe?: { kind?: string } } | null)?.recipe, g = useGenerate.getState()
    if (r?.kind === 't2i') await bringBack(r, await madeAs(a), a.prompt_text)
    else { g.set({ refs: [{ asset_id: id }], ...(a.w && a.h ? sizeLike(a.w, a.h, g.panel.width * g.panel.height) : {}) }) }
    toWords()
  } catch (e) { failed('Not read', e) }
}
/** What a picture was made with, once more, under the clay that is behind the next picture now (3c). */
export async function itsWords(id: string): Promise<void> {
  const g = useGenerate.getState(), clay = g.panel.clay
  try {
    if ((((await assetOf(id)).params ?? {}) as { recipe?: { kind?: string } }).recipe?.kind !== 't2i') { toast('Its picture was not made from words here', 'info'); return }
    await moreLikeThis(id); g.set({ clay })
  } catch (e) { failed('Not read', e) }
}
const SEEDED: (keyof Panel)[] = ['model_id', 'width', 'height', 'tier', 'steps', 'guidance', 'cfg', 'sampler', 'scheduler', 'turbo', 'turbo_strength', 'loras', 'base_shift', 'max_shift', 'weight_dtype']
/** The seed a picture was made with from words here, and whether its model burns a picture that goes on from it with the same one (D305). */
export function seedOf(a: { seed?: number | null; model_id?: string | null; params?: unknown }): { seed: number; label: string; burns: boolean } | null {
  const r = (a.params as { recipe?: { kind?: string } } | null)?.recipe, m = useSession.getState().capabilities?.models[a.model_id ?? '']
  return r?.kind === 't2i' && a.seed ? { seed: a.seed, label: m?.label.replace(/ · JSON$/, '') ?? 'this model', burns: !!m?.inputs?.own_seed } : null
}
/** D302: a place as its picture has it — made with that picture's seed, model, shape and sampling, it stays where it is there (the trial: 3 of 3).
 *  One seed is one picture, so one is made. Words, names and basis pictures stay as they are. */
export async function asItsPicture(name: string, id: string, called = `the picture of ${name}`): Promise<void> {
  try {
    const a = await assetOf(id), of = seedOf(a), r = (a.params as { recipe?: Record<string, unknown> } | null)?.recipe, g = useGenerate.getState(), Called = called[0].toUpperCase() + called.slice(1)
    if (!of || !r) { toast(`${Called} was not made from words here, so it has no seed to use`, 'info'); return }
    if (of.burns) { toast(`${Called} was made with ${of.label}: with the same seed the next one would burn, harder in its edges and colours`, 'info'); return }
    const was = g.panel, back: (keyof Panel)[] = [...SEEDED, 'seed_mode', 'seed', 'count'], had = panelFromRecipe(r)
    g.set({ ...Object.fromEntries(SEEDED.filter((k) => k in had).map((k) => [k, had[k]])), seed_mode: 'fixed', seed: of.seed, count: 1 })
    toast(`The seed, model and shape of ${called}`, 'success', { label: 'Undo', run: () => useGenerate.getState().set(Object.fromEntries(back.map((k) => [k, was[k]]))) })
  } catch (e) { failed('Not read', e) }
}
/** The picture as the only basis, in its shape, and the words empty for what should be different. */
export async function changeByWords(id: string): Promise<void> {
  try {
    const a = await assetOf(id), g = useGenerate.getState()
    if (!maxRefsOf(g.panel)) { toast('This model cannot start from a picture — pick another model', 'info'); setBand(true); return }
    enterKind('picture')
    g.set({ prompt_mode: 'text', text: '', refs: [{ asset_id: id }], ...(a.w && a.h ? sizeLike(a.w, a.h, g.panel.width * g.panel.height) : {}) })
    setBand(true, 'basis'); toWords()
  } catch (e) { failed('Not read', e) }
}
export function anotherAngle(id: string): void { useGenerate.getState().setAngle({ asset_id: id }); useGenerate.setState({ angleOpen: true, angleOrigin: originFor() }) }

/** Where a made picture goes: the open pile (else the Sketches), and the open keyframe's sketches. */
export function originFor(): JobOrigin {
  const w = useWall.getState(), page = w.pile ?? w.home, kf = st().view === 'picture' ? st().opened?.keyframe : null
  return { suite: 'generate', surface: 'sketch', ref: null, payload: { ...(page ? { group_id: page } : {}), ...(kf ? { keyframe_id: kf } : {}), making: st().kind } } as JobOrigin
}
let drawing = false                                                                         // the clay is drawn first: a second press meanwhile is the same wish
export async function make(): Promise<Job[] | null> {
  const g = useGenerate.getState(), p = g.panel, n = p.count ?? 1, origin = originFor()
  if (drawing) return null
  let clay: Partial<Panel> | null | false = null
  if (p.clay) { drawing = true; try { clay = await (await import('./clay')).clayForRun({ width: g.preview?.width ?? p.width, height: g.preview?.height ?? p.height }) } finally { drawing = false } }
  if (clay === false) return null
  const fields = fieldsOf(p), jobs = await g.generate(false, origin, { whole: true, text: n === 1 ? 'The picture is being made' : `${n} pictures are being made` }, { ...p, ...clay })
  madeNow(jobs, fields)
  return jobs
}

// ---- the open picture -------------------------------------------------------------------------------------------------------------------
/** No tool's keys live: the rooms that are not the editor (nothing of `story` is on the new version's screen). */
export const quiet = (): void => settleSuite({ suite: 'story' })
const editor = () => import('../suites/edit/editorStore').then((m) => m.useEditor.getState())

/** A picture in the middle, with its tools. A saved version opens the layers it was saved from. */
export async function openPicture(id: string, kf: string | null = null, basisOf: { member: string; version: string } | null = null, clayOf: ClayOf | null = null): Promise<void> {
  const s = st()
  try {
    const [a, ed] = await Promise.all([assetOf(id), editor()])
    if (a.kind !== 'image') { toast('Only a picture opens here', 'info'); return }
    s.set({ room: 'storyboard', view: 'picture', from: homeNow(), opened: { picture: id, keyframe: kf, basisOf, clayOf }, drawer: false, reframing: false })
    const layers = (a.params as { document_id?: string } | null)?.document_id
    if (layers) {
      const docs = (await unwrap(http.GET('/documents'))).items
      const d = docs.find((x) => x.id === layers) as { id: string; meta?: { last_flatten_asset?: string } } | undefined
      if (d && (d.meta?.last_flatten_asset ?? id) === id) { navigate({ suite: 'edit' }); await ed.openDocument(d.id); return }
    }
    await ed.openFromAsset(id)
  } catch (e) { failed('Not opened', e); goHome(st().from) }
}
/** From the large look: a picture of the board or the Cast opens as what it is there, any other as a sketch. */
export function editLooked(id: string): void {
  const s = st(), c = useCast.getState(), own = s.view === 'cast' && !c.onLook ? shown() : null
  if (s.view === 'picture' && s.opened?.picture === id) return
  const keys = s.view === 'board' ? useBoard.getState().view?.keyframes ?? [] : s.view === 'cast' ? tilesHere().map((k) => keyframeOf(k)) : []
  const k = keys.find((x) => x?.picture === id), basis = !!own?.v.basis.some((b) => b.asset_id === id)
  void openPicture(id, basis && c.pick === id ? null : k?.id ?? null, basis && (c.pick === id || !k) ? { member: own!.m.id, version: own!.v.id } : null)
}
/** Back to where it was opened; the picture stays as it was left. */
export function backFromPicture(): void { const s = st(); goHome(s.from); s.set({ opened: null }) }

/** The picture before or after the open one, where it was opened from. */
export function neighbour(d: 1 | -1): (() => void) | null {
  const s = st()
  if (s.view !== 'picture' || !s.opened) return null
  if (s.opened.keyframe) {
    const o = useBoard.getState().view?.board.order ?? [], k = keyframeOf(o[o.indexOf(s.opened.keyframe) + d])
    return k ? () => { useBoard.getState().pick(k.id); void openPicture(k.picture, k.id) } : null
  }
  if (s.opened.basisOf) {
    const of = s.opened.basisOf, b = versionOf(memberOf(of.member), of.version)?.basis ?? [], n = b[b.findIndex((x) => x.asset_id === s.opened!.picture) + d]
    return n && b.some((x) => x.asset_id === s.opened!.picture) ? () => { useCast.getState().pickBasis(n.asset_id); void openPicture(n.asset_id, null, of) } : null
  }
  if (s.opened.clayOf) return null
  const w = useWall.getState().items, n = w[w.findIndex((i) => i.asset.id === s.opened!.picture) + d]
  return n && w.some((i) => i.asset.id === s.opened!.picture) ? () => { useWall.getState().pick(n.asset.id); void openPicture(n.asset.id) } : null
}
/** The editor saved a version: the open keyframe shows it (what it showed before stays among its sketches) — or it only joins them. A basis
 *  picture's new version takes its place in the basis, so whoever was made from the old one is marked; one of somebody's clay stands there now. */
let onlySketch = false
export function savedVersion(id: string, layers: Parameters<typeof savedWithGrade>[1] = []): void {
  const o = st().opened
  if (st().view !== 'picture') return
  savedWithGrade(id, layers, o?.keyframe)
  if (!o) { st().set({ opened: { picture: id, keyframe: null } }); return }                     // a blank picture is a sketch from its first save on
  if (o.keyframe && onlySketch) { const k = keyframeOf(o.keyframe); if (k) void useBoard.getState().change(k.id, { sketches: [id, ...k.sketches.filter((x) => x !== id)] }, true) }
  else {
    if (o.keyframe && o.picture !== id) void useBoard.getState().change(o.keyframe, { picture: id }, true)
    if (o.basisOf && o.picture !== id) void newBasisPicture(o.basisOf, o.picture, id)
    if (o.clayOf && o.picture !== id) { const of = o.clayOf; void import('./memberClay').then((m) => m.takeFor(of, o.picture, id)) }
    st().set({ opened: { ...o, picture: id } })
  }
}
async function newBasisPicture(of: { member: string; version: string }, old: string, id: string): Promise<void> {
  const m = memberOf(of.member), was = versionOf(m, of.version)?.basis.map(plain)
  if (!m || !was?.some((b) => b.asset_id === old)) return
  if (await useCast.getState().setBasis(of.member, of.version, was.map((b) => (b.asset_id === old ? { ...b, asset_id: id } : b))))
    toast(`${m.name} is drawn from the new one now`, 'success', { label: 'Undo', run: () => void useCast.getState().setBasis(of.member, of.version, was) })
}
export async function saveAsSketch(): Promise<void> { onlySketch = true; try { await (await editor()).saveVersion() } finally { onlySketch = false } }

// ---- keep, piles, files, trash -----------------------------------------------------------------------------------------------------------
export async function keep(ids: string[], at: { id: string; after: boolean } | null = null): Promise<void> {
  const now = await useBoard.getState().keep(ids, at)
  const s = st()
  if (now.length && s.view === 'picture' && s.opened && !s.opened.keyframe) s.set({ opened: { ...s.opened, keyframe: now[0] } })
  else if (now.length && s.view !== 'board') {
    for (const t of useSession.getState().toasts) if (t.text.startsWith('Kept:')) useSession.getState().dismissToast(t.id)          // one of them at a time
    toast(now.length === 1 ? 'Kept: a keyframe on the board' : `Kept: ${now.length} keyframes on the board`, 'success', { label: 'Show the board', run: () => show('board') })
  }
}
export async function trash(ids: string[]): Promise<void> {
  const used = ids.filter((x) => useBoard.getState().view?.keyframes.some((k) => k.picture === x))
  if (used.length) { toast(`${used.length === 1 ? 'It is' : `${used.length} are`} on the board — take ${used.length === 1 ? 'it' : 'them'} off first`, 'info'); return }
  try {
    await unwrap(http.POST('/assets/trash', { body: { ids } }))
    toast(ids.length === 1 ? 'Moved to the Trash' : `${ids.length} pictures moved to the Trash`, 'info', { label: 'Undo', run: () => void unwrap(http.POST('/assets/restore', { body: { ids } })).then(() => useWall.getState().reload(true)) })
    if (st().view === 'picture') backFromPicture()
    await useWall.getState().reload(true)
  } catch (e) { failed('Not moved', e) }
}
/** Pictures from the disk — asked for, or dropped on the window (`given`). */
export async function bringIn(given: string[] = []): Promise<void> {
  let paths = given
  if (given.length) { /* dropped */ } else if (isTauri()) paths = await pickFiles('Bring in pictures')
  else { const t = await askText({ title: 'Bring in pictures', text: 'The full path of a file, one on each line.', multiline: true, okLabel: 'Bring in' }); paths = (t ?? '').split('\n').map((x) => x.trim()).filter(Boolean) }
  if (!paths.length) return
  try {
    const r = await unwrap(http.POST('/assets/import', { body: { paths, to: useWall.getState().pile ?? useWall.getState().home ?? null } }))
    toast(r.items.length === 1 ? 'One picture brought in' : `${r.items.length} brought in`, 'success')
    if (st().view !== 'board') show('sketches')
    await useWall.getState().reload()
  } catch (e) { failed('Not brought in', e) }
}
export async function blankPicture(): Promise<void> {
  const t = await askText({ title: 'New blank picture', text: 'Width × height, in pixels.', initial: '1920 × 1080', okLabel: 'Open' })
  const m = t?.match(/(\d+)\D+(\d+)/)
  if (!m) return
  st().set({ room: 'storyboard', from: homeNow(), view: 'picture', opened: null, drawer: false })
  navigate({ suite: 'edit' })
  await (await editor()).newDocument(Math.min(8192, +m[1]), Math.min(8192, +m[2]), 'Blank picture')
}
export async function newPile(ids: string[] = []): Promise<void> {
  const w = useWall.getState(), name = (await askText({ title: 'New pile', placeholder: 'a name', okLabel: 'Make it' }))?.trim()
  if (!name || !w.home) return
  try {
    const g = await unwrap(http.POST('/groups', { body: { name, parent_id: w.home } }))
    if (ids.length) await intoPile(g.id, ids, name)
    await useWall.getState().loadPiles()
  } catch (e) { failed('No pile made', e) }
}
export async function intoPile(id: string, ids: string[], name = 'the pile'): Promise<void> {
  try {
    await unwrap(http.POST('/bin/move', { body: { ids, to: id, confirm: false } }))
    toast(`${ids.length === 1 ? 'One picture' : `${ids.length} pictures`} in ${name}`, 'success'); await useWall.getState().loadPiles()
  } catch (e) { failed('Not put there', e) }
}
export async function renamePile(): Promise<void> {
  const w = useWall.getState(), p = w.piles.find((x) => x.id === w.pile), name = p && (await askText({ title: 'Rename the pile', initial: p.name, okLabel: 'Rename' }))?.trim()
  if (!p || !name) return
  try { await unwrap(http.PATCH('/groups/{gid}', { params: { path: { gid: p.id } }, body: { name } })); await w.loadPiles() } catch (e) { failed('Not renamed', e) }
}
export async function removePile(): Promise<void> {
  const w = useWall.getState(), p = w.piles.find((x) => x.id === w.pile)
  if (!p || !(await askConfirm({ title: `Remove the pile “${p.name}”?`, text: 'Its pictures stay in the Sketches.', okLabel: 'Remove' }))) return
  try { await unwrap(http.POST('/groups/{gid}/ungroup', { params: { path: { gid: p.id } } })); w.find({ pile: null }); await w.loadPiles() } catch (e) { failed('Not removed', e) }
}

// ---- chapters ------------------------------------------------------------------------------------------------------------------------------
const chapters = () => useBoard.getState().view?.board.chapters ?? []
export const chapterAt = (kf: string | null | undefined) => chapters().find((c) => c.first === kf) ?? null
export async function startChapter(kf: string): Promise<void> {
  const name = (await askText({ title: 'A chapter starts here', placeholder: 'a name', okLabel: 'Start' }))?.trim()
  if (name) await useBoard.getState().arrange({ chapters: [...chapters(), { id: `ch_${Date.now().toString(36)}`, name, first: kf }] })
}
export async function renameChapter(kf: string): Promise<void> {
  const c = chapterAt(kf), name = c && (await askText({ title: 'Rename the chapter', initial: c.name, okLabel: 'Rename' }))?.trim()
  if (c && name) await useBoard.getState().arrange({ chapters: chapters().map((x) => (x.id === c.id ? { ...x, name } : x)) })
}
export const removeChapter = (kf: string): Promise<void> => useBoard.getState().arrange({ chapters: chapters().filter((c) => c.first !== kf) })
export const pictureUrl = (id: string, size: 256 | 512 | 1024 = 512): string => api.thumbUrl(id, size)
