// U3b (D157, proto01_UI2 03 §3): Make's pure parts — the framings per class and an entity version's Make context (makeContext, U1): a
// context never seen is seeded with the entity linked (a character or prop as the subject card, a place as the scene).
import { DEFAULT_PANEL, makeContext, useGenerate, type Tree } from '../../suites/generate/generateStore'
import type { ProfileClass } from '../../suites/story/storyStore'

/** A framing per class (03 §3): the words a picture of the entity needs, not a shot's — the camera and the light are Clay's. */
export const FRAMINGS: Record<ProfileClass, { id: string; label: string; tree: Partial<Tree> }[]> = {
  character: [
    { id: 'portrait', label: 'portrait', tree: { camera: { distance: 'close-up portrait' }, composition: 'head and shoulders' } },
    { id: 'waist', label: 'waist-up', tree: { camera: { distance: 'medium shot' }, composition: 'from the waist up' } },
    { id: 'full', label: 'full body', tree: { camera: { distance: 'full shot' }, composition: 'full body, head to feet in frame' } },
  ],
  prop: [
    { id: 'alone', label: 'on its own', tree: { background: 'a plain light grey studio backdrop', composition: 'the object alone, centred' } },
    { id: 'hand', label: 'in a hand', tree: { composition: 'held in a hand, close' } },
    { id: 'setting', label: 'in its setting', tree: { background: '', composition: 'in its everyday setting' } },
  ],
  place: [
    { id: 'wide', label: 'wide', tree: { camera: { distance: 'wide establishing shot' }, composition: 'the whole place' } },
    { id: 'empty', label: 'empty, eye level', tree: { camera: { distance: 'wide shot', angle: 'eye level' }, composition: 'empty, no people, seen straight on' } },
    { id: 'detail', label: 'a detail', tree: { camera: { distance: 'close-up' }, composition: 'a telling detail of the place' } },
  ],
}

/** D162: a class's reference framing — the words its reference is made with (the server's sentence, `/capabilities.story.references`):
 *  a character's A-pose front and back, a prop's reference view, a place's set picture. With one on, the run is that reference's make. */
export type RefSide = 'front' | 'back' | 'side' | 'hand' | 'feet' | 'sky' | 'side_front' | 'side_left' | 'side_back' | 'side_right'
export interface RefFraming { id: string; label: string; side: RefSide }
export const REF_FRAMINGS: Record<ProfileClass, RefFraming[]> = {
  character: [{ id: 'apose_front', label: 'A-pose front', side: 'front' }, { id: 'apose_back', label: 'A-pose back', side: 'back' }, { id: 'apose_side', label: 'A-pose side', side: 'side' }],   // D175; D230 (SB5): the hand and feet pictures retired
  prop: [{ id: 'reference', label: 'reference view', side: 'front' }, { id: 'side_front', label: 'front side', side: 'side_front' }, { id: 'side_left', label: 'left side', side: 'side_left' },
    { id: 'side_back', label: 'back side', side: 'side_back' }, { id: 'side_right', label: 'right side', side: 'side_right' }],   // D282
  place: [{ id: 'set_picture', label: 'set picture', side: 'front' }, { id: 'sky', label: 'wide sky', side: 'sky' }],   // D281
}
export type References = Partial<Record<string, Partial<Record<RefSide, string>>>>
/** RG1: the part a reference framing makes — a hand or feet picture (its words its own, E62 a) — or null for an A-pose and the rest. */
export const partOf = (framing: string | null | undefined): 'hand' | 'feet' | null => (framing === 'hand' || framing === 'feet' ? framing : null)
/** RG1 (E62 a): a hand or feet picture is square at 1024² — where E62 measured its read. */
export const PART_PX = 1024
/** D282: a framing of one of a prop's four sides — its words are its own, its picture square. */
export const isSide = (side: RefSide | undefined): boolean => !!side?.startsWith('side_')
/** D281: a wide sky's frame — about as wide as a band of 120° over the height a camera sees. */
export const SKY_FRAME: [number, number] = [1536, 640]

/** The tree a reference framing writes: its sentence as the framing words, the camera's distance (a place: wide, at eye level). RG1: a hand
 *  or feet picture's camera is its sentence's (the run sends the words alone). */
export function refTree(cls: ProfileClass, sentence: string, camera: Tree['camera'], side?: RefSide): Partial<Tree> {
  if (side === 'hand' || side === 'feet' || side === 'sky' || isSide(side)) return { composition: sentence }
  return { composition: sentence, camera: { ...camera, ...(cls === 'place' ? { distance: 'wide shot', angle: 'eye level' } : { distance: 'full shot' }) } }
}

/** The framing on now. D169: a reference framing the author switched on (`chosen`) stays on while its words are edited; `null` is none.
 *  Otherwise the framing whose words these are — a class framing, or (a panel from before D169, `chosen` absent) a reference framing —
 *  else none (the author's own words). */
export function activeFraming(cls: ProfileClass, words: string, refs: References | undefined, chosen?: string | null): { id: string; ref: RefFraming | null } | null {
  const on = chosen ? REF_FRAMINGS[cls].find((f) => f.id === chosen && !!refs?.[cls]?.[f.side]?.trim()) : undefined
  if (on) return { id: on.id, ref: on }                                        // D169: switched on, whatever its words became
  const w = words.trim()
  if (!w) return null
  const r = chosen === undefined ? REF_FRAMINGS[cls].find((f) => refs?.[cls]?.[f.side]?.trim() === w) : undefined   // a panel from before D169
  if (r) return { id: r.id, ref: r }
  const f = FRAMINGS[cls].find((x) => (x.tree.composition ?? '').trim() === w)
  return f ? { id: f.id, ref: null } : null
}

/** D177: an A-pose framing's portrait frame — 2:3 with about the same pixels, each side a multiple of 16 (FLUX.2 at 16:9 cut a standing
 *  figure at the thighs). */
export function to23(width: number, height: number): [number, number] {
  const snap = (x: number) => Math.max(64, Math.round(x / 16) * 16)
  const h = snap(Math.sqrt((width * height * 3) / 2))
  return [snap((h * 2) / 3), h]
}
/** D177: the frame a reference framing sets — a character's A-pose a 2:3 portrait, a prop's view and a set picture 16:9; RG1: a hand or
 *  feet picture square at 1024². */
export const refFrame = (cls: ProfileClass, width: number, height: number, side?: RefSide): [number, number] =>
  (side === 'sky' ? SKY_FRAME : side === 'hand' || side === 'feet' || isSide(side) ? [PART_PX, PART_PX] : cls === 'character' ? to23(width, height) : to169(width, height))

/** The size at 16:9 with about the same pixels (a reference is 16:9), each side a multiple of 16. */
export function to169(width: number, height: number): [number, number] {
  const snap = (x: number) => Math.max(64, Math.round(x / 16) * 16)
  const w = snap(Math.sqrt((width * height * 16) / 9))
  return [w, snap((w * 9) / 16)]
}

/** The context key of an entity version's Make panel. */
export const makeKey = (cls: string, pid: string, vid: string): string => `world/${cls}/${pid}/${vid}`

/** Enter an entity version's Make context; a context never seen is seeded with the entity linked (a subject card, or a place's scene). */
export function enterMake(cls: ProfileClass, pid: string, vid: string): void {
  const key = makeKey(cls, pid, vid)
  const fresh = makeContext.saved(key) === undefined && makeContext.key !== key
  makeContext.enter(key)
  if (!fresh) return
  const g = useGenerate.getState().panel                                  // W15: its own panel — Image's model and settings kept (D160), not the last
  useGenerate.getState().set({ count: DEFAULT_PANEL.count, tree: { ...DEFAULT_PANEL.tree, style: g.tree.style }, json_text: '', text: '', refs: [], ref_framing: null })   // entity's words, references or count
  linkEntity(cls, pid, vid)
}

/** The entity as the panel's subject (a place: its scene) — on entering, and again back in Tree from JSON, which keeps no links (D93 B4). */
export function linkEntity(cls: ProfileClass, pid: string, vid: string): void {
  useGenerate.getState().applyFrame(cls === 'place' ? { text: null, subjects: [], place: pid } : { text: null, subjects: [{ profile_id: pid, version: vid }], place: null })
}
