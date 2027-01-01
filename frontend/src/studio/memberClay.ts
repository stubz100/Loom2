// proto05 wave 3 (D300, step 3d): the clay of somebody or something in the cast — its parts in the order they are made, what each has and
// what it still needs, and the one way a part gets a picture (from the basis, the board, the Sketches, the Bin, or made). The records are
// today's: what is made here stands in today's World too. Nothing here starts more than the one job its button names (D269).
import { create } from 'zustand'
import type { Job, Profile } from '../api/types'
import { useSession } from '../store/session'
import { DEFAULT_PANEL, useGenerate } from '../suites/generate/generateStore'
import { panoOf, patchPano, skyOf } from '../suites/story/roundStore'
import { pictureOf, putSide, sideOf, SIDES, sidesWhy, type Side } from '../suites/story/sidesStore'
import { fitBlocked, modelSource, modelStale, useStory } from '../suites/story/storyStore'
import { anotherAngle, openPicture } from './actions'
import { startWith } from './castActions'
import { allWords } from './names'
import { shown } from './castStore'
import { enterKind, sentences, showAs, wayNow, waysOf } from './kinds'
import { setBand, useStudio, type ClayOf } from './studioStore'

export type Clayed = Profile['versions'][number]
type Cls = Profile['cls']
export type PartId = 'standing' | 'sizes' | 'body' | 'skeleton' | 'poses' | 'model' | 'sides' | 'set' | 'round' | 'sky'
export type SlotId = 'front' | 'back' | 'side' | 'model' | `side_${Side}` | 'set' | 'photo' | 'round' | 'sky'
export type From = 'here' | 'basis' | 'board' | 'sketches'                      // here: made for this part

interface MemberClayState {
  on: boolean                                                                 // the Cast shows somebody's clay instead of their pictures
  words: boolean                                                              // … with the words about them at the right instead of its parts (D303)
  part: Partial<Record<Cls, PartId | null>>                                   // the part that is open, for each kind; null: all are closed
  asking: SlotId | null                                                       // a picture is being chosen for this
  from: From                                                                  // … out of these
}
export const useMemberClay = create<MemberClayState>()(() => ({ on: false, words: false, part: {}, asking: null, from: 'basis' }))

const sy = () => useStory.getState()
/** Today's record of the one on the screen, once it is read. */
export function clayed(): { p: Profile; v: Clayed } | null {
  const s = shown(), p = s && sy().profiles.find((x) => x.id === s.m.id), v = p && p.versions.find((x) => x.id === s!.v.id)
  return p && v ? { p, v } : null
}

/** Today's commands and forms act on the one its World has open: that is the one on the screen here. False while the records are read. */
export function follow(): boolean {
  if (!sy().profilesLoaded) { void sy().loadProfiles(); return false }
  const c = clayed()
  if (c && (sy().profileId !== c.p.id || sy().versionId !== c.v.id)) sy().selectProfile(c.p.id, c.v.id)
  return !!c
}

// ---- the parts --------------------------------------------------------------------------------------------------------------------------
export interface Part { id: PartId; label: string; help: string }
const P = (id: PartId, label: string, help: string): Part => ({ id, label, help })
/** The parts of each kind, in the order they are made; a place's are three ways to have it, and it can have all of them. */
export const PARTS: Record<Cls, Part[]> = {
  character: [
    P('standing', 'Standing pictures', 'The whole figure on a plain ground, the arms a little away from the body. The sizes are read from the one from the front and the 3D body is made from it; from behind and from the side are for what the front does not show.'),
    P('sizes', 'Sizes', 'How tall and how broad, and the proportions: read from the picture from the front, or set by hand.'),
    P('body', '3D body', 'Made from the picture from the front. It is what stands in the clay. Its skeleton can be read as soon as it is made.'),
    P('skeleton', 'Skeleton', 'The joints in the 3D body, the fingers and the feet too: read from it and set by hand. The points over the picture and how the surface follows are here as well.'),
    P('poses', 'Poses', 'Poses of their own, fitted to their body. They are offered wherever this one stands in the clay.')],
  prop: [
    P('model', '3D model', 'Made from one picture, from four sides, or brought in as a file. It is what stands in the clay.'),
    P('sides', 'Four sides', 'Pictures from the front, the left, behind and the right. A model made from them knows the sides one picture only guesses; it takes longer, and one wrong side spoils it.')],
  place: [
    P('set', 'Set', 'The place built of flat faces: fitted to a picture of it, or laid out of blocks. It is what stands in the clay, and what stands with it can be added here.'),
    P('round', 'All round', 'The place as one picture all round. Its depth can be read, and it stands as a surface to look about in, beside the set or instead of one.'),
    P('sky', 'Sky', 'What stands behind the place wherever it is shown.')],
}
/** What has to be there before somebody or something stands in the clay as made, in order. */
const FIRST: Record<Cls, PartId[]> = { character: ['standing', 'sizes', 'body'], prop: ['model'], place: ['set'] }
/** The part that shows: the one that was opened, else the first of these that is not done yet, else the last of them. */
export function partNow(cls: Cls, v: Clayed, s: MemberClayState = useMemberClay.getState()): PartId | null {
  const was = s.part[cls]
  return was !== undefined ? was : FIRST[cls].find((x) => !has(x, v)) ?? FIRST[cls].at(-1) ?? null
}
export function openPart(cls: Cls, id: PartId | null): void { useMemberClay.setState((s) => ({ part: { ...s.part, [cls]: id }, words: false, asking: null })) }

const pano = (v: Clayed) => panoOf(v, useSession.getState().capabilities)
/** The picture all round stands in the place, as one of its pieces. */
export const roundStands = (v: Clayed): boolean => { const id = pano(v)?.piece_id; return !!id && !!v.pieces?.some((x) => x.id === id) }
const SET_KINDS: Record<string, string> = { room: 'a room', corridor: 'a corridor', street: 'a street', ground: 'open ground' }
const SKY_KINDS: Record<string, string> = { colours: 'three colours', dome: 'all round', band: 'a wide picture' }
const list = (xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(', ')
/** What a part has, in two or three words; null: nothing yet. */
export function has(part: PartId, v: Clayed): string | null {
  switch (part) {
    case 'standing': return list([v.anim_ref_asset_id && 'front', v.anim_ref_back_asset_id && 'behind', v.anim_ref_side_asset_id && 'side']) || null
    case 'sizes': return !v.body ? null : `${v.body.height_m.toFixed(2)} m${!v.body_fit_from ? '' : v.body_fit_from === v.anim_ref_asset_id ? ', read' : ', from an older picture'}`
    case 'body': return !v.shell_asset_id ? null : v.shell_from && v.anim_ref_asset_id && v.shell_from !== v.anim_ref_asset_id ? 'from an older picture' : 'made'
    case 'skeleton': { const s = v.body?.skeleton, n = s?.by_hand.length ?? 0
      return !v.shell_asset_id || !s ? null : s.of !== v.shell_asset_id ? 'from an older 3D body' : list([s.how === 'model' ? 'read' : 'from the sizes', n > 0 && `${n} by hand`]) }
    case 'poses': { const n = Object.keys(v.poses ?? {}).length; return n ? String(n) : null }
    case 'model': return !v.model_asset_id ? null : !v.model_from ? 'from a file' : modelStale(v) ? 'from an older picture' : Object.keys(v.model_sides ?? {}).length ? `from ${Object.keys(v.model_sides!).length} sides` : 'made'
    case 'sides': return list(SIDES.map((s) => pictureOf(v, s.id) && s.label.toLowerCase())) || null
    case 'set': { const n = (v.pieces ?? []).filter((x) => !x.sky && x.id !== pano(v)?.piece_id).length
      return list([v.place_set && (v.place_set.blocks ? 'its own blocks' : SET_KINDS[v.place_set.kind]), n > 0 && `${n} ${n === 1 ? 'piece' : 'pieces'}`]) || null }
    case 'round': { const p = pano(v); return !p ? null : roundStands(v) ? (p.relief_from === p.picture_asset_id ? 'standing' : 'standing, from an older picture') : p.relief_asset_id ? 'its depth is read' : p.picture_asset_id ? 'a picture' : null }
    case 'sky': { const k = skyOf(v)?.sky?.kind; return k ? SKY_KINDS[k] : pano(v)?.sky_asset_id ? 'a picture, not on it yet' : null }
  }
}
/** Why a part cannot be used yet, and the part that comes first; null: it can. */
export interface Need { says: string; first: PartId; label: string }
export function needs(part: PartId, v: Clayed): Need | null {
  const picture = (says: string): Need => ({ says, first: 'standing', label: 'Standing pictures' })
  if (part === 'skeleton') return v.shell_asset_id || v.body_points ? null : { says: 'Its joints are read from the 3D body.', first: 'body', label: '3D body' }
  if (part === 'body') {
    if (!v.anim_ref_asset_id) return picture('It is made from a picture from the front.')
    if (v.anim_ref_note === 'arms_close') return picture('In the picture from the front the arms touch the body, so they would grow together with it.')
    if (fitBlocked(v)) return picture(noteOf(v)!)
    if (!v.body_points || v.body_fit_from !== v.anim_ref_asset_id) return { says: 'The sizes are read from the picture first.', first: 'sizes', label: 'Sizes' }
  }
  return null
}
/** What the reading said about the picture from the front. */
const NOTES: Partial<Record<string, string>> = { arms_close: 'The arms touch the body: take one with the arms a little away from it.', not_whole: 'It does not show the whole figure, head to feet.', several: 'It shows more than one figure.', t_pose: 'The arms are held level. That works; a little lower is better.' }
export const noteOf = (v: Clayed): string | null => (v.anim_ref_note ? NOTES[v.anim_ref_note] ?? null : null)

// ---- what is being made -------------------------------------------------------------------------------------------------------------------
const SURFACE: Partial<Record<PartId, string[]>> = { sizes: ['body_fit'], body: ['character_shell'], skeleton: ['model_joints'], model: ['prop_model'], sides: ['prop_sides'], set: ['set_fit', 'set_fill', 'place_things_clean'], round: ['panorama', 'panorama_depth', 'panorama_lens'], sky: ['panorama'] }
const OVER = ['done', 'failed', 'cancelled']
/** The job of a part: the one that runs, else the first that waits, else the last there was. */
export function jobOf(jobs: Record<string, Job>, part: PartId, pid: string, vid: string): Job | null {
  const surfaces = SURFACE[part], about = (j: Job) => j.origin!.payload as { version?: string; step?: string } | null
  if (!surfaces) return null
  const all = Object.values(jobs).filter((j) => surfaces.includes(j.origin?.surface ?? '') && j.origin!.ref === pid && about(j)?.version === vid && ((part !== 'sky' && part !== 'round') || (about(j)?.step === 'sky') === (part === 'sky')))
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1)), live = all.filter(going)
  return live.find((j) => j.status === 'running') ?? live.at(-1) ?? all[0] ?? null
}
export const going = (j: Job | null): boolean => !!j && !OVER.includes(j.status)
/** … in words, on the closed part and in the open one. */
export const goingSays = (j: Job | null): string | null => (!going(j) ? null : j!.status === 'running' ? `being made, ${Math.round((j!.progress ?? 0) * 100)} %` : 'waits its turn')

// ---- a picture for a part -------------------------------------------------------------------------------------------------------------------
export interface Slot {
  label: string
  shows: string
  way: string | null                                                          // how one is shown when it is made for this (kinds.ts); null: any way
  make?: false                                                                // the band cannot make one: the tools of the part do
  get(v: Clayed): string | null | undefined
  own?(v: Clayed): boolean                                                    // chosen for this; false: the first of the basis stands in for it
  put(p: Profile, v: Clayed, id: string | null): Promise<unknown>
  turn?: { from: SlotId; says: string }                                       // it can be a neighbour, turned a quarter
}
const side = (s: Side): Slot => ({ label: sideOf(s).label === 'Back' ? 'Behind' : sideOf(s).label, shows: sideOf(s).shows, way: `side_${s}`, get: (v) => pictureOf(v, s)?.asset_id, put: (p, v, id) => putSide(p.id, v.id, s, id),
  ...(sideOf(s).turn ? { turn: { from: `side_${sideOf(s).turn!.from}` as SlotId, says: `Turn the ${sideOf(s).turn!.from}` } } : {}) })
const ref = (label: string, shows: string, way: string, which: 'front' | 'back' | 'side', get: Slot['get']): Slot => ({ label, shows, way, get, put: (_p, _v, id) => sy().setAnimRef(which, id) })
const of = (label: string, shows: string, way: string | null, key: 'photo_asset_id' | 'picture_asset_id' | 'sky_asset_id'): Slot => ({ label, shows, way, get: (v) => pano(v)?.[key], put: (p, v, id) => patchPano(p.id, v.id, { [key]: id }) })
export const SLOTS: Record<SlotId, Slot> = {
  front: ref('From the front', 'the whole figure, head to feet, the arms a little away from the body, the fingers apart', 'apose_front', 'front', (v) => v.anim_ref_asset_id),
  back: ref('From behind', 'the same stance from behind; for what the front does not show', 'apose_back', 'back', (v) => v.anim_ref_back_asset_id),
  side: ref('From the side', 'the same stance from the side, facing left', 'apose_side', 'side', (v) => v.anim_ref_side_asset_id),
  model: { ...ref('Its picture', 'the thing alone on a plain ground, a little from above, so three of its sides show', 'reference', 'front', (v) => modelSource(v)), own: (v) => !!v.anim_ref_asset_id },
  set: { ...ref('Its picture', 'the place empty, from eye level, with its floor and its walls in view', 'set_picture', 'front', (v) => modelSource(v)), own: (v) => !!v.anim_ref_asset_id },
  photo: of('The photograph', 'a picture of the place; the rest of the circle is painted round it, and it is kept', null, 'photo_asset_id'),
  round: { ...of('The picture', 'twice as wide as high, its two ends meeting', null, 'picture_asset_id'), make: false },
  sky: of('Its picture', 'the sky alone: a wide one, or one all round, twice as wide as high', 'sky', 'sky_asset_id'),
  side_front: side('front'), side_left: side('left'), side_back: side('back'), side_right: side('right'),
}
export const slotsOf = (part: PartId): SlotId[] => (part === 'standing' ? ['front', 'back', 'side'] : part === 'model' ? ['model'] : part === 'sides' ? ['side_front', 'side_left', 'side_back', 'side_right'] : part === 'set' ? ['set'] : part === 'round' ? ['round', 'photo'] : part === 'sky' ? ['sky'] : [])
/** What *info* can tell about these parts (D303; all of them when none is open): what was made first, then the pictures it was made from. */
export function thingsOf(parts: PartId[], v: Clayed): { id: string; label: string }[] {
  const each = parts.map((p) => thingsFor(p, v)), all = [...each.flatMap((x) => x.made), ...each.flatMap((x) => x.from)].filter((x): x is { id: string; label: string } => !!x.id)
  return all.filter((x, i) => all.findIndex((y) => y.id === x.id) === i)
}
function thingsFor(part: PartId, v: Clayed): Record<'made' | 'from', { id: string | null | undefined; label: string }[]> {
  const p = pano(v), slots = (part === 'sizes' || part === 'body' || part === 'skeleton' || part === 'poses' ? ['front' as SlotId] : slotsOf(part)).map((s) => ({ id: SLOTS[s].get(v), label: SLOTS[s].label.toLowerCase() }))
  const made = part === 'body' || part === 'skeleton' || part === 'poses' ? [{ id: v.shell_asset_id, label: '3D body' }] : part === 'model' ? [{ id: v.model_asset_id, label: '3D model' }] : part === 'round' ? [{ id: p?.relief_asset_id, label: 'its depth' }]
    : part === 'set' ? (v.pieces ?? []).filter((x) => !x.sky && x.id !== p?.piece_id).map((x) => ({ id: x.asset_id, label: x.name })) : []
  return { made, from: slots }
}
/** The slots of the one on the screen; the commands of the others cannot be used. */
export const slotsHere = (): SlotId[] => { const s = shown(); return s ? PARTS[s.m.cls].flatMap((x) => slotsOf(x.id)) : [] }
export const partOfSlot = (cls: Cls, id: SlotId): PartId | null => PARTS[cls].find((x) => slotsOf(x.id).includes(id))?.id ?? null

/** One was chosen for this (not only the first of the basis, which stands in for some). */
export const chosen = (id: SlotId, v: Clayed): boolean => (SLOTS[id].own ? SLOTS[id].own!(v) : !!SLOTS[id].get(v))

/** Choose a picture for it: the row of pictures opens under the middle. The same again closes it. */
export function ask(id: SlotId): void {
  const c = clayed(), part = c && partOfSlot(c.p.cls, id)
  if (!c || !part) return
  const again = useMemberClay.getState().asking === id
  showClay(); openPart(c.p.cls, part)
  if (!again) useMemberClay.setState({ asking: id, from: id === 'round' || id === 'sky' ? 'here' : shown()!.v.basis.length ? 'basis' : 'sketches' })
}
/** This picture stands there now; nothing is made from it by itself. */
export async function take(id: SlotId, picture: string | null): Promise<void> {
  const c = clayed()
  if (!c || c.v.state !== 'open' || !follow()) return
  const was = (chosen(id, c.v) && SLOTS[id].get(c.v)) || null
  if (was === picture) { useMemberClay.setState({ asking: null }); return }
  await SLOTS[id].put(c.p, c.v, picture)
  useMemberClay.setState({ asking: null })
  if (!picture && was) useSession.getState().toast('Taken out; the picture is kept', 'info', { label: 'Undo', run: () => void take(id, was) })
}
/** A sky shows nothing of its place, so the place is not named: the words that stand in the band are put aside for it, one Undo away. */
function skyWords(): void {
  const { panel: p, set } = useGenerate.getState(), sky = waysOf('place', sentences(), p).find((w) => w.id === 'sky')
  if (sky && p.prompt_mode === 'tree' && wayNow([sky], p.tree)) return                                             // a sky's words already
  const was = { prompt_mode: p.prompt_mode, text: p.text, json_text: p.json_text, tree: p.tree, refs: p.refs, mentions: p.mentions, width: p.width, height: p.height, tier: p.tier }
  set({ prompt_mode: 'tree', text: '', json_text: '', tree: structuredClone(DEFAULT_PANEL.tree), refs: [], mentions: [] })
  if (allWords(p).trim() || p.refs.length) useSession.getState().toast('The words in the band are for a sky now', 'info', { label: 'Undo', run: () => useGenerate.getState().set(was) })
}
/** The band opens on one shown the way this needs it, with their name in the words. Only *Make* there starts anything. */
export function makeOne(id: SlotId): void {
  const s = shown(), c = clayed()
  if (!s || !c) return
  enterKind(s.m.cls)
  if (id === 'sky') skyWords(); else startWith(s.m, s.v.id)
  const g = useGenerate.getState(), way = waysOf(s.m.cls, sentences(), g.panel).find((w) => w.id === SLOTS[id].way)
  if (way && wayNow([way], g.panel.tree) === null) showAs(way)
  const front = id.startsWith('side_') && id !== 'side_front' ? SLOTS.side_front.get(c.v) : null                 // a side is drawn beside the front: a basis picture like any other
  if (front && !useGenerate.getState().panel.refs.some((r) => r.asset_id === front)) useGenerate.getState().addRef(front)
  setBand(true)
  useMemberClay.setState({ asking: id, from: 'sketches' })                                                          // what is made lands among the Sketches: they lie ready to choose from
}
/** The neighbour a quarter turned: the sheet with its model and settings opens, and its pictures land among the Sketches. */
export function turnTo(id: SlotId): void {
  const c = clayed(), t = SLOTS[id].turn, from = c && t && SLOTS[t.from].get(c.v), move = id.startsWith('side_') ? sideOf(id.slice(5) as Side).turn?.move : undefined
  if (!from || !move) return
  anotherAngle(from)
  useGenerate.getState().setAngle({ asset_id: from, move })
  useMemberClay.setState({ asking: id, from: 'sketches' })
}
/** The picture with its tools; a version saved there stands here after. */
export const openSlot = (id: SlotId): void => { const c = clayed(), x = c && SLOTS[id].get(c.v); if (x) void openPicture(x, null, null, c.v.state === 'open' ? { member: c.p.id, version: c.v.id, slot: id, label: SLOTS[id].label } : null) }
export async function takeFor(of: ClayOf, old: string, id: string): Promise<void> {
  const p = sy().profiles.find((x) => x.id === of.member), v = p?.versions.find((x) => x.id === of.version), s = SLOTS[of.slot as SlotId]
  if (!p || !v || v.state !== 'open' || s?.get(v) !== old) return                                                   // another one stands there by now
  const put = (to: string) => { sy().selectProfile(p.id, v.id); return s.put(p, v, to) }
  await put(id)
  useSession.getState().toast(`${of.label}: ${p.name} has the new one now`, 'success', { label: 'Undo', run: () => void put(old) })
}
export const sidesMissing = (v: Clayed): string | null => { const why = sidesWhy(v); return !why ? null : pictureOf(v, 'front') ? 'choose at least one other side' : 'choose the front first' }

// ---- the switch ------------------------------------------------------------------------------------------------------------------------------
export function showClay(on = true): void {
  if (on && useStudio.getState().view !== 'cast') useStudio.setState({ room: 'storyboard', view: 'cast', from: 'cast' })
  useMemberClay.setState({ on, words: false, asking: null })
  if (on && useStudio.getState().column === 'info') useStudio.setState({ column: 'about' })                          // what was asked for are its parts
}
/** Somebody's clay is on the screen (a look, or a place, has no parts here). */
export const clayOnScreen = (): boolean => { const s = shown(); return useStudio.getState().view === 'cast' && useMemberClay.getState().on && !!s && PARTS[s.m.cls].length > 0 }
