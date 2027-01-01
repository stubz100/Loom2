// proto05 wave 2, step 2f (D295, D293): a picture of the clay behind the next picture. The making bar's panel carries it as `clay`: which
// clay, how it is given, what is said about it. The picture itself is drawn when *Make* is pressed (clayPicture.ts), or is the very one an
// earlier picture was made with. Also one member's clay in the Cast, turned to a side: into their basis, or behind a picture.
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { http, unwrap, type ApiError } from '../api/client'
import type { components } from '../api/schema'
import type { StageDoc } from '../api/types'
import { declaredDefaults } from '../frame/params'
import { useSession } from '../store/session'
import { panelModelOf, useGenerate, type Panel } from '../suites/generate/generateStore'
import { FRONT, REACH, showsOf, type Around } from '../suites/stage/around'
import type { Drawn } from '../suites/stage/clayPicture'
import { drawingAt, type SketchLayer } from '../suites/stage/sketch'
import { useStage } from '../suites/stage/stageStore'
import { useStory } from '../suites/story/storyStore'
import { basisWith, memberOf, plain, shown, useCast, versionOf, type Basis, type Member, type MemberVersion } from './castStore'
import { useBoard } from './boardStore'
import { useShots } from './shotStore'
import { leaveOutOnly, namesIn } from './names'
import { hasSide, others, outFor, showsFrom, type Side } from './sides'
import { setBand, useStudio } from './studioStore'

type S = components['schemas']
export type Clay = S['Clay']
export type ClayFrom = S['ClayFrom']
/** What the author sets about it; the rest of the record is which clay, and who is in it. */
export type ClaySettings = Required<Pick<Clay, 'way' | 'sentence' | 'say_pictures' | 'strength' | 'hold' | 'hold_until' | 'ground' | 'behind'>>
/** `keyframe`: its number on the board, of a keyframe's own (D300); 0: one of today's Clay. */
export interface Arrangement { id: string; name: string; keyframe: number; shot?: boolean; cameras: { id: string; name: string }[]; camera: string | null; first: number; last: number; members: string[]; sketch?: SketchLayer[] }

interface ClayState {
  mine: Partial<ClaySettings>                              // what the author set, for the next clay too; the rest is as declared
  arrangements: Arrangement[] | null                       // the keyframes' own in the board's order, then those of the shots, then today's scenes, newest first; null: not read yet
  picture: { url: string; of: string; bare?: number | null } | null   // the drawing in the form and the bar, what it is a drawing of, and how much of it is plain grey (3f)
  drawing: boolean
  error: string | null
  turned: Record<string, Around>                           // in the Cast: how each member's clay was turned, by member/version
  open: boolean                                            // … and whether it is shown there
  hand: 'form' | 'cast'                                    // which of the two is turned when both are in view: the one touched last
}
export const useClay = create<ClayState>()(persist(() => ({ mine: {}, arrangements: null, picture: null, drawing: false, error: null, turned: {}, open: false, hand: 'form' }) as ClayState,
  { name: 'loom2.studio.clay', partialize: (s) => ({ mine: s.mine }) as never }))

const toast = useSession.getState().toast
const says = (e: unknown) => String((e as ApiError).detail ?? (e as Error).message ?? e)
const params = () => useSession.getState().capabilities?.params?.clay
const draws = () => import('../suites/stage/clayPicture')
let first: (() => Promise<void>) | null = null
/** D300: what must be done before a clay is drawn: a keyframe's own, changed a moment ago, is saved. */
export const onBeforeDrawing = (fn: () => Promise<void>): void => { first = fn }
/** D307: what is declared, a hold's strength by what of the clay it is: lines drawn by hand begin lower than its depth (`CLAY_HOLDS`). */
const declared = (shows?: Clay['shows']): ClaySettings => ({ ...declaredDefaults<ClaySettings>(params()), ...useSession.getState().capabilities?.clay_holds?.[shows ?? ''] })
export const claySettings = (shows?: Clay['shows']): ClaySettings => ({ ...declared(shows), ...useClay.getState().mine })
/** Held by something else now: as strongly as that begins with, or as the author set it. */
const heldBy = (shows: Clay['shows']): Pick<Clay, 'hold' | 'hold_until'> => { const { hold, hold_until } = claySettings(shows); return { hold, hold_until } }
/** The clay behind the next picture. */
export const clayNow = (p: Panel = useGenerate.getState().panel): Clay | null => p.clay ?? null
const put = (clay: Clay | null) => useGenerate.getState().set({ clay })

// ---- which clay --------------------------------------------------------------------------------------------------------------------------
/** Its form at the right, and its part of the band unfolded; once more, the form goes. */
export function openClay(): void {
  const s = useStudio.getState(), there = s.beside === 'clay' && s.making === 'new'
  useClay.setState({ hand: 'form' }); s.set({ beside: there ? null : 'clay', making: 'new' })
  if (!there) setBand(true, 'clay')
}
/** This clay goes behind the next picture; what is said and set stays. */
export function behind(taken: ClayFrom): void {
  const was = clayNow(), same = !!was && sameClay(was.taken, taken), fits = fitting(was?.way ?? claySettings().way, same || was?.shows !== 'lines' ? was?.shows : undefined), all = claySettings(fits.shows)
  const set = was ? { ...all, way: was.way, sentence: was.sentence, say_pictures: was.say_pictures, strength: was.strength, ...((fits.shows ?? 'clay') === (was.shows ?? 'clay') ? { hold: was.hold ?? all.hold, hold_until: was.hold_until ?? all.hold_until } : heldBy(fits.shows)), ground: was.ground, behind: was.behind } : all
  put({ ...set, ...fits, asset_id: null, taken, who: same ? was.who : [] })
}
/** D307: a hold is its depth, its poses or its lines, the other two ways are the clay itself, with lines or without: what is shown when the way changes. */
const fitting = (way: Clay['way'], shows: Clay['shows']): Pick<Clay, 'shows'> => (way === 'held' ? { shows: shows === 'pose' || shows === 'lines' ? shows : 'depth' }
  : shows === 'depth' || shows === 'pose' ? { shows: 'clay' } : shows ? { shows } : {})
const sameClay = (a: ClayFrom | null | undefined, b: ClayFrom) => !!a && (a.stage_id ?? null) === (b.stage_id ?? null) && (a.member ?? null) === (b.member ?? null)
export function noClay(): void { put(null); useClay.setState({ picture: null, error: null }) }
/** Whether what each basis picture shows is said after the words: as set, else as the way needs it (`clay_picture.says_pictures`). */
export const saysPictures = (c: Pick<Clay, 'way' | 'say_pictures'>): boolean => c.say_pictures ?? c.way !== 'over'
/** How the model is given it, in a few words. */
export const givenAs = (c: Pick<Clay, 'way' | 'shows'>): string => (c.way === 'over' ? 'painted over' : c.way !== 'held' ? 'as a guide' : `held to its ${c.shows === 'pose' ? 'poses' : c.shows === 'lines' ? 'lines' : 'depth'}`)
/** A setting: of this picture, and of the next clay too; one that is as declared again is not kept. */
export function setClay(s: Partial<ClaySettings>): void {
  const c = clayNow(), fits = c && 'way' in s ? fitting(s.way, c.shows) : null, all = declared(fits?.shows ?? c?.shows), mine = { ...useClay.getState().mine, ...s }
  useClay.setState({ mine: Object.fromEntries(Object.entries(mine).filter(([k, v]) => v !== all[k as keyof ClaySettings])) })
  const other = !!c && !!fits && (fits.shows ?? 'clay') !== (c.shows ?? 'clay')
  if (c) put({ ...c, ...(fits && 'way' in s && s.way === 'held' && c.way !== 'held' ? heldBy(fits.shows) : {}), ...s, ...fits, ...('ground' in s || 'behind' in s || other ? { asset_id: null } : {}) })      // another ground, or its depth instead of it, is another picture
}
/** 4e: with the lines drawn over it by hand, without them, or they alone; another picture, and another sentence speaks of it. */
export function showOf(shows: Clay['shows']): void { const c = clayNow(); if (c && (c.shows ?? 'clay') !== shows) put({ ...c, ...(c.way === 'held' ? heldBy(shows) : {}), shows, sentence: null, asset_id: null }) }
/** Which of the declared sentences speaks of it (`clay_picture.sentence_of`); some models need what is drawn over it called an outline. */
export function sentenceOf(c: Pick<Clay, 'way' | 'shows'>, p: Panel = useGenerate.getState().panel): string {
  const key = (c.way ?? 'guide') === 'guide' && c.shows && c.shows !== 'clay' ? c.shows : c.way ?? 'guide', caps = useSession.getState().capabilities
  return key === 'both' && caps?.models[panelModelOf(p, caps)]?.inputs.clay_drawn === 'outline' ? 'both_outline' : key
}
/** Whether anything is drawn over it by hand at the frame it is taken at; of the clay that is open, as it stands now. */
export function linesIn(c: Clay | null): boolean {
  const id = c?.taken?.stage_id, open = useStage.getState().current
  if (!id) return false
  const layers = open?.id === id ? (open as { sketch?: SketchLayer[] }).sketch : useClay.getState().arrangements?.find((a) => a.id === id)?.sketch
  return drawingAt(layers ?? [], c.taken?.frame ?? 0).some((x) => x.key.strokes.length > 0)
}
export function takeFrom(t: Partial<ClayFrom>): void { const c = clayNow(); if (c?.taken) put({ ...c, asset_id: null, taken: { ...c.taken, ...t } }) }
/** Not the picture an earlier one was made with: the clay as it stands now. */
export function drawAgain(): void { const c = clayNow(); if (c) put({ ...c, asset_id: null }) }

/** Something in it is keyed or walks a clip: only then is one frame another picture than the next. */
const some = (x: unknown): boolean => (Array.isArray(x) ? x.length > 0 : !!x && typeof x === 'object' && Object.values(x).some(some))
export const moves = (d: Pick<StageDoc, 'keyframes' | 'tracks'>): boolean => some(d.keyframes) || some(d.tracks)
export async function readArrangements(): Promise<void> {
  try {
    const read = async (purpose?: 'keyframe') => (await unwrap(http.GET('/stages', { params: { query: purpose ? { purpose } : {} } }))).items as unknown as StageDoc[]
    const [today, own] = await Promise.all([read(), read('keyframe')]), of = new Map((useBoard.getState().view?.keyframes ?? []).map((k, i) => [k.arrangement, i + 1])), shots = new Map((useShots.getState().view?.shots ?? []).map((b) => [b.scene, b.name]))
    const all = [...own.filter((d) => of.has(d.id)).sort((a, b) => of.get(a.id)! - of.get(b.id)!), ...today.sort((a, b) => Number(shots.has(b.id)) - Number(shots.has(a.id)) || b.updated_at.localeCompare(a.updated_at))]
    useClay.setState({ arrangements: all.map((d) => ({ id: d.id, name: of.has(d.id) ? `Keyframe ${of.get(d.id)}` : shots.get(d.id) ?? d.name, keyframe: of.get(d.id) ?? 0, ...(shots.has(d.id) ? { shot: true } : {}), camera: d.active_camera ?? null,
      cameras: d.cameras.map((c) => ({ id: c.id, name: c.name })), first: d.range?.start ?? 0, last: moves(d) ? d.range?.end ?? 0 : d.range?.start ?? 0, members: d.objects.map((o) => o.profile_id).filter((x): x is string => !!x), sketch: (d as { sketch?: SketchLayer[] }).sketch ?? [] })) })
  } catch (e) { useClay.setState({ error: says(e), arrangements: [] }) }
}
/** An arrangement by its own camera, at its first frame. */
export const ofArrangement = (a: Arrangement): ClayFrom => ({ stage_id: a.id, camera_id: a.camera ?? a.cameras[0]?.id ?? null, frame: a.first })
export const hasClay = (m: Member | null | undefined, v: MemberVersion | null | undefined): boolean => !!m && !!v && (m.cls === 'place' ? v.has_set : !!v.clay)

// ---- the picture --------------------------------------------------------------------------------------------------------------------------
/** What a drawing is of: another key, another drawing. */
export const drawingOf = (p: Panel): string => { const c = clayNow(p); return c?.taken ? JSON.stringify([c.taken.stage_id, c.taken.camera_id, c.taken.frame, c.taken.member, c.taken.version, c.taken.view, c.ground, c.behind, c.shows ?? 'clay', (p.width / p.height).toFixed(3)]) : '' }
let asks = 0
/** A small drawing for the form and the bar, and who is in it; an older one that comes late is not taken. */
export async function look(): Promise<void> {
  const p = useGenerate.getState().panel, c = clayNow(p), of = drawingOf(p), n = ++asks
  if (!c?.taken || c.asset_id) return
  useClay.setState({ drawing: true, error: null })
  try {
    await first?.()
    const f = Math.min(1, 640 / Math.max(p.width, p.height)), d = await (await draws()).drawClay(c.taken, Math.round(p.width * f), Math.round(p.height * f), { ground: c.ground!, behind: !!c.behind, shows: c.shows })
    if (n !== asks) return
    show(d, of)
    const now = clayNow()
    if (now && drawingOf(useGenerate.getState().panel) === of && JSON.stringify(now.who) !== JSON.stringify(d.who)) put({ ...now, who: d.who })
  } catch (e) { if (n === asks) useClay.setState({ error: says(e), picture: null }) } finally { if (n === asks) useClay.setState({ drawing: false }) }
}
function show(d: Drawn, of: string): void {
  const old = useClay.getState().picture?.url
  useClay.setState({ picture: { url: URL.createObjectURL(d.blob), of, bare: d.bare } })
  if (old) setTimeout(() => URL.revokeObjectURL(old), 1000)
}
/** At *Make*: the clay drawn at the size of the new picture and kept, as this run needs it. Nothing when there is no clay, or an earlier one is used again;
 *  `false`: it could not be drawn, and that was said. */
export async function clayForRun(size: { width: number; height: number }): Promise<Partial<Panel> | null | false> {
  const c = clayNow()
  if (!c) return null
  if (c.asset_id) return null
  if (!c.taken) { toast('Pick a clay first, or take it away', 'info'); return false }
  try {
    await first?.()
    const m = await draws(), at = { ground: c.ground!, behind: !!c.behind, shows: c.shows }, d = await m.drawClay(c.taken, size.width, size.height, at), a = await m.keepClay(d, c.taken, at)
    return { clay: { ...c, asset_id: a.id, who: d.who, taken: { ...c.taken, revision: d.revision } } }
  } catch (e) { toast(`The clay was not drawn: ${says(e)}`, 'error'); return false }
}

// ---- how a model can be given it ------------------------------------------------------------------------------------------------------------
/** Why the picked model cannot be given the clay this way; null: it can. */
export function cannot(way: Clay['way'], p: Panel = useGenerate.getState().panel): string | null {
  const caps = useSession.getState().capabilities, c = caps?.models[panelModelOf(p, caps)], name = c?.label.replace(/ · JSON$/, '') ?? 'this model'
  if (way === 'over') return c?.recipes.i2i ? null : `${name} cannot start from a picture`
  if (way === 'held') return c?.recipes.control ? null : `${name} has no control model that holds a picture`
  return c?.max_refs ? null : `${name} takes no pictures beside the words`
}
/** Of the cast, in the clay and not named in the words. */
export const notNamed = (p: Panel, all: Member[]): Member[] => {
  const said = new Set(p.prompt_mode === 'text' ? namesIn(p.text, all).map((m) => m.id) : (p.mentions ?? []).map((m) => m.profile_id))
  return [...new Set((clayNow(p)?.who ?? []).map((w) => w.profile_id))].flatMap((id) => all.find((m) => m.id === id && !said.has(m.id)) ?? [])
}
/** Somebody in the clay who is named in the words, from which side the camera sees them, and how their basis pictures fit that (3c, sides.ts). */
export interface Turned { m: Member; v: MemberVersion; side: Side; go: Basis[]; out: Basis[]; lacks: boolean; view: Around }
/** `go`: of another side, and they go along; `out`: of another side, left out; `lacks`: nothing in the basis shows this one. Somebody alone in the clay lacks nothing: the clay is that very view. */
export const seenFrom = (p: Panel, all: Member[]): Turned[] => (clayNow(p)?.who ?? []).flatMap((w) => {
  const r = (p.mentions ?? []).find((x) => x.profile_id === w.profile_id), m = all.find((x) => x.id === w.profile_id), v = r && versionOf(m, r.version), side = w.turned
  if (!r || !m || !v || !side) return []
  const not = others(side, v.basis), left = new Set(r.without ?? [])
  return [{ m, v, side, go: not.filter((b) => !left.has(b.asset_id)), out: not.filter((b) => left.has(b.asset_id)), lacks: clayNow(p)?.taken?.member !== m.id && !hasSide(side, v.basis),
    view: { ...FRONT, turn: w.turn ?? { front: 0, side: 90, behind: 180 }[side], tilt: w.tilt ?? FRONT.tilt } }]
})
/** Only the basis pictures that fit the side they are seen from; `all`: every one again. */
export const onlyTheir = (x: Pick<Turned, 'm' | 'v' | 'side'>, all = false): void => {
  const r = (useGenerate.getState().panel.mentions ?? []).find((y) => y.profile_id === x.m.id), not = others(x.side, x.v.basis).map((b) => b.asset_id)
  leaveOutOnly(x.m.id, all ? (r?.without ?? []).filter((id) => !not.includes(id)) : outFor(x.side, x.v.basis, r?.without ?? []))
}

// ---- one member's clay, turned ----------------------------------------------------------------------------------------------------------------
/** The clay in view: the form's, when it is about one member, or the Cast's; with both in view, the one touched last. */
export function inHand(): { member: string; version: string | null; view: Around; set: (v: Around) => void } | null {
  const s = useStudio.getState(), t = clayNow()?.taken, own = s.view === 'cast' && useClay.getState().open ? shown() : null, c = own && hasClay(own.m, own.v) ? own : null
  if (s.beside === 'clay' && s.making === 'new' && t?.member && !(c && useClay.getState().hand === 'cast')) return { member: t.member, version: t.version ?? null, view: aroundFrom(t.view), set: (view) => takeFrom({ view: { ...view } }) }
  if (!c) return null
  const key = `${c.m.id}/${c.v.id}`
  return { member: c.m.id, version: c.v.id, view: useClay.getState().turned[key] ?? FRONT, set: (view) => useClay.setState({ turned: { ...useClay.getState().turned, [key]: view } }) }
}
export const aroundFrom = (v: Record<string, number> | null | undefined): Around => ({ ...FRONT, ...v })
export function turnClay(a: Partial<Around>): void { const h = inHand(); h?.set({ ...h.view, ...a }) }
/** From the side; once more, from the other side. */
export function sideways(): void { const h = inHand(); h?.set({ ...h.view, turn: h.view.turn === 90 ? -90 : 90, tilt: FRONT.tilt }) }
export function nearer(d: 1 | -1): void { const h = inHand(); h?.set({ ...h.view, reach: +Math.min(REACH.max, Math.max(REACH.min, h.view.reach * (d > 0 ? 1 / REACH.step : REACH.step))).toFixed(3) }) }

/** The member on the screen, as their clay is turned now, behind the next picture. */
export function memberBehind(): void {
  const c = shown()
  if (!c || !hasClay(c.m, c.v)) return
  useClay.setState({ hand: 'form' })
  behind({ member: c.m.id, version: c.v.id, view: { ...(useClay.getState().turned[`${c.m.id}/${c.v.id}`] ?? FRONT) } })
  useStudio.getState().set({ beside: 'clay', making: 'new' }); setBand(true, 'clay')
}
/** Their clay from there as a picture of their basis. True: it is one more. */
async function intoBasis(...a: Parameters<typeof keptInBasis>): Promise<boolean> { const k = await keptInBasis(...a); if (k && !k.more) toast('It is in the basis already', 'info'); return !!k?.more }
/** The same, with the picture: `more` false when they had it already; null: it could not be taken. */
async function keptInBasis(c: { m: Member; v: MemberVersion }, view: Around | Record<string, number>, shows: string, size = { width: 832, height: 1024 }, stands: StageDoc | null = null): Promise<{ id: string; blob: Blob; more: boolean } | null> {
  const s = claySettings(), from: ClayFrom = { member: c.m.id, version: c.v.id, view: { ...view } }
  try {
    const m = await draws(), at = { ground: s.ground!, behind: s.behind! }, drawn = await m.drawClay(from, size.width, size.height, at, stands), a = await m.keepClay(drawn, from, at)
    const v = versionOf(memberOf(c.m.id), c.v.id)
    if (!v) return null
    if (v.basis.some((b) => b.asset_id === a.id)) return { id: a.id, blob: drawn.blob, more: false }
    return (await useCast.getState().setBasis(c.m.id, c.v.id, basisWith(v.basis.map(plain), [a.id]).map((b) => (b.asset_id === a.id ? { ...b, shows } : b)))) ? { id: a.id, blob: drawn.blob, more: true } : null
  } catch (e) { toast(`Not taken: ${says(e)}`, 'error'); return null }
}
/** The view as a picture of their basis, saying what it shows. */
export async function memberIntoBasis(): Promise<void> {
  const c = shown()
  if (!c || !hasClay(c.m, c.v) || c.v.final) return
  const view = useClay.getState().turned[`${c.m.id}/${c.v.id}`] ?? FRONT
  await intoBasis(c, view, showsOf(view) ?? '')
}
/** The side they are seen from, taken from their own clay just as the camera sees it; the Cast shows their clay turned that way too. */
export async function sideIntoBasis(x: Turned): Promise<void> {
  const had = x.v.basis, chosen = x.v.chosen
  if (!hasClay(x.m, x.v) || x.v.final || !(await intoBasis(x, x.view, showsFrom[x.side]))) return
  useClay.setState({ turned: { ...useClay.getState().turned, [`${x.m.id}/${x.v.id}`]: x.view } })
  oneMore(x, had, chosen)
}

// ---- a basis picture as a camera sees them (step 3e) ----------------------------------------------------------------------------------------------
/** A picture of about a megapixel, of this shape. */
export function sizeFor(aspect: number): { width: number; height: number } {
  const w = Math.sqrt(1_048_576 * aspect), to = (n: number) => Math.max(256, Math.round(n / 16) * 16)
  return { width: to(w), height: to(w / aspect) }
}
const oneMore = (c: { m: Member; v: MemberVersion }, had: Basis[], chosen: boolean) => toast(`One more basis picture of ${c.m.name}`, 'success', { label: 'Undo', run: () => void useCast.getState().setBasis(c.m.id, c.v.id, chosen ? had.map(plain) : null) })
/** From where a camera stands, as one looks at a thing: how far round from its front, how far above its middle. */
export function roundFrom(pos: number[], target: number[]): Around {
  const [x, y, z] = [0, 1, 2].map((i) => pos[i] - target[i]), whole = (r: number) => Math.round((r * 180) / Math.PI) + 0
  return { ...FRONT, turn: whole(Math.atan2(x, z)), tilt: whole(Math.atan2(y, Math.hypot(x, z))) }
}
/** The Cast's 3D view as it is looked at now, of the member alone: a picture of their basis with the view's own shape. */
export async function viewIntoBasis(): Promise<void> {
  const [m, { viewport }] = await Promise.all([draws(), import('../suites/stage/stageCommands')]), c = shown(), at = viewport.freeView?.(), doc = useStage.getState().current
  if (!c || !at || !doc || c.v.final) return
  const objects = doc.objects.filter((o) => o.profile_id === c.m.id), had = c.v.basis, chosen = c.v.chosen
  if (objects.length && await intoBasis(c, m.cameraView({ ...at, roll: 0, focal_mm: at.mm, sensor_mm: 36 }), c.m.cls === 'place' ? '' : showsOf(roundFrom(at.pos, at.target)) ?? '', sizeFor(at.aspect), { ...doc, objects })) oneMore(c, had, chosen)
}
/** Somebody or something of an arrangement as its camera sees them, alone, into their basis: a place from where the camera stands in it, anybody
 *  else whole and from that side. `grey` (D311): a place's picture is opened as well, with all that is plain grey in it picked, for painting there. */
export async function cameraIntoBasis(member: string, version: string | null, at: ClayFrom, grey = false): Promise<void> {
  try {
    await first?.()
    const d = await draws(), doc = at.stage_id ? await d.arrangement(at.stage_id) : null, o = doc?.objects.find((x) => x.profile_id === member), cam = doc && d.cameraOf(doc, at.camera_id ?? null)
    const m = memberOf(member), v = versionOf(m, version ?? o?.version)
    if (!doc || !o || !cam || !m || !v) { toast('It does not stand in this clay any more', 'info'); return }
    if (v.final) { toast(`The look of this version of ${m.name} is fixed: its basis stays as it is`, 'info'); return }
    const mine = d.cameraIn(cam, o), had = v.basis, chosen = v.chosen, c = { m, v }
    if (m.cls === 'place') {
      if (!mine) { toast(`${m.name} is stretched here: give it one size in every direction first`, 'info'); return }
      const kept = await keptInBasis(c, d.cameraView(mine), '', sizeFor(doc.size.w / doc.size.h))
      if (kept?.more) oneMore(c, had, chosen); else if (kept && !grey) toast('It is in the basis already', 'info')
      if (kept && grey) await withItsGrey(kept, { member: m.id, version: v.id })
      return
    }
    const seen = m.cls === 'character' ? (await d.drawClay(at, 320, Math.round((320 * doc.size.h) / doc.size.w), { ground: '#b8b8b8', behind: false })).who.find((w) => w.profile_id === member) : null
    const high = useStory.getState().profiles.find((p) => p.id === member)?.versions.find((x) => x.id === v.id)?.height_m ?? 1
    const view: Around = seen?.turn != null ? { ...FRONT, turn: seen.turn, tilt: seen.tilt ?? FRONT.tilt } : roundFrom(mine?.pos ?? cam.pos, mine ? [0, high / 2, 0] : cam.target)
    if (await intoBasis(c, view, showsOf(view) ?? '')) oneMore(c, had, chosen)
  } catch (e) { toast(`Not taken: ${says(e)}`, 'error') }
}
/** The picture opened, its plain grey picked: from there it is *Change it…*, saved, and cast on the place. */
async function withItsGrey(kept: { id: string; blob: Blob }, of: { member: string; version: string }): Promise<void> {
  const [{ openPicture }, { greyMask }, { useEditor }] = await Promise.all([import('./actions'), import('../suites/edit/plainGrey'), import('../suites/edit/editorStore')])
  await openPicture(kept.id, null, of)
  const doc = useEditor.getState().doc, im = await createImageBitmap(kept.blob), c = new OffscreenCanvas(im.width, im.height).getContext('2d', { willReadFrequently: true })
  if (!doc || !c || doc.w !== im.width || doc.h !== im.height) { im.close(); return }                                    // another picture was opened meanwhile, or its layers have grown
  c.drawImage(im, 0, 0); im.close()
  const m = greyMask(c.getImageData(0, 0, doc.w, doc.h).data, doc.w, doc.h)
  if (m) useEditor.getState().applySelectionShape(m, 'replace', 'the plain grey')
  toast(m ? 'Its plain grey is picked: paint it with Change it…, save it, and cast the picture on the place' : 'There is no plain grey in it', 'info')
}
/** The places of the arrangement behind the picture that have a set, whoever the words name (D311). */
export const placesThere = (p: Panel, all: Member[], arrangements = useClay.getState().arrangements): { m: Member; v: MemberVersion }[] => {
  const t = clayNow(p)?.taken, a = t?.stage_id ? arrangements?.find((x) => x.id === t.stage_id) : null
  return !a ? [] : all.flatMap((m) => { const v = versionOf(m, (p.mentions ?? []).find((r) => r.profile_id === m.id)?.version); return v && m.cls === 'place' && a.members.includes(m.id) && hasClay(m, v) ? [{ m, v }] : [] })
}
/** The places and props the words name that stand in the arrangement behind the picture: each can have a basis picture from there. */
export const standThere = (p: Panel, all: Member[], arrangements = useClay.getState().arrangements): { m: Member; v: MemberVersion }[] => {
  const t = clayNow(p)?.taken, a = t?.stage_id ? arrangements?.find((x) => x.id === t.stage_id) : null
  return !a ? [] : (p.mentions ?? []).flatMap((r) => { const m = all.find((x) => x.id === r.profile_id), v = versionOf(m, r.version); return m && v && m.cls !== 'character' && a.members.includes(m.id) && hasClay(m, v) ? [{ m, v }] : [] })
}
