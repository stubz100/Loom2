// proto05 (D298): what the band at the foot makes — a whole picture, a place, a character or a prop. Each keeps a panel of its own (words,
// basis pictures, shape, settings), and shows the fields of the Tree that belong to it. A way of showing one ("from the waist up", "from
// behind") writes into those fields and sets the shape; nothing is added to the words unseen (D269).
import { Box, Image as ImageIcon, MapPin, User, type LucideIcon } from 'lucide-react'
import { useSession } from '../store/session'
import { DEFAULT_PANEL, makeContext, useGenerate, type Panel, type Subject, type Tree } from '../suites/generate/generateStore'
import type { ProfileClass } from '../suites/story/storyStore'
import { FRAMINGS, REF_FRAMINGS, refFrame, refTree, to169, to23, type References } from '../ui2/world/make'
import { setBand, useStudio, type Kind } from './studioStore'

export const KINDS: { id: Kind; label: string; icon: LucideIcon; hint: string }[] = [
  { id: 'picture', label: 'Picture', icon: ImageIcon, hint: 'a whole picture of the story: the place, and whoever is in it' },
  { id: 'place', label: 'Place', icon: MapPin, hint: 'the background only, without people' },
  { id: 'character', label: 'Character', icon: User, hint: 'somebody, alone' },
  { id: 'prop', label: 'Prop', icon: Box, hint: 'a thing, alone' },
]
export const isKind = (x: unknown): x is Kind => KINDS.some((k) => k.id === x)
/** A character or a prop is one subject; a picture has any number, a place none. */
export const alone = (kind: Kind): boolean => kind === 'character' || kind === 'prop'

// ---- a panel for each ---------------------------------------------------------------------------------------------------------------------
const keyOf = (kind: Kind) => (kind === 'picture' ? 'studio' : `studio/${kind}`)
/** The shape a kind starts with, at about the area the panel has: the film's, upright for somebody, square for a thing. */
export function shapeOf(kind: Kind, width: number, height: number): [number, number] {
  if (kind === 'character') return to23(width, height)
  if (kind === 'prop') { const n = Math.round(Math.sqrt(width * height) / 16) * 16; return [n, n] }
  return to169(width, height)
}
/** Its own panel comes to the band. One never used before starts empty, on the model and the settings used last. */
export function enterKind(kind: Kind = useStudio.getState().kind): void {
  const key = keyOf(kind), was = useGenerate.getState().panel, first = makeContext.key === null
  const fresh = makeContext.saved(key) === undefined && makeContext.key !== key
  makeContext.enter(key)
  if (fresh) {
    const [width, height] = kind === 'picture' ? [DEFAULT_PANEL.width, DEFAULT_PANEL.height] : shapeOf(kind, was.width, was.height)
    useGenerate.getState().set({ ...(first || kind === 'picture' ? { ...structuredClone(DEFAULT_PANEL), model_id: was.model_id } : structuredClone(was)), prompt_mode: kind === 'picture' ? 'text' : 'tree', text: '', json_text: '',
      tree: structuredClone(DEFAULT_PANEL.tree), refs: [], mentions: [], clay: null, ref_framing: null, count: was.count, ...(kind === 'picture' ? {} : { width, height, tier: 'custom' as const }) })
  }
  if (useStudio.getState().kind !== kind) useStudio.setState({ kind })
  void useGenerate.getState().refreshPreview()
}
/** A click on the selector: the band opens on that kind, or folds when it was open on it. */
export function pickKind(kind: Kind, open: boolean): void {
  if (open && useStudio.getState().kind === kind) { setBand(false); return }
  enterKind(kind); setBand(true)
}

// ---- the Tree's fields ---------------------------------------------------------------------------------------------------------------------
export type TreeKey = 'scene' | 'subjects' | 'lighting' | 'mood' | 'style' | 'background' | 'composition' | 'color_palette' | 'camera'
const OF: Record<Kind, ReadonlySet<TreeKey>> = {
  picture: new Set(['scene', 'subjects', 'lighting', 'mood', 'style', 'background', 'composition', 'color_palette', 'camera']),
  place: new Set(['scene', 'lighting', 'mood', 'style', 'composition', 'color_palette', 'camera']),
  character: new Set(['subjects', 'lighting', 'mood', 'style', 'background', 'composition', 'color_palette', 'camera']),
  prop: new Set(['subjects', 'lighting', 'mood', 'style', 'background', 'composition', 'color_palette', 'camera']),
}
const says = (v: unknown): boolean => (Array.isArray(v) ? v.some(says) : v && typeof v === 'object' ? Object.entries(v).some(([k, x]) => k !== 'color_match' && says(x)) : typeof v === 'string' && !!v.trim())
/** A field is shown when it belongs to the kind — or when it says something, since that goes to the model. */
export const showsField = (kind: Kind, t: Tree, key: TreeKey): boolean => OF[kind].has(key) || says(t[key])
/** How many of these fields say something: on a fold, so nothing acts unseen. */
export const filled = (t: Tree, keys: TreeKey[]): number => keys.reduce((n, k) => n + (k === 'camera' ? Object.values(t.camera ?? {}).filter(says).length : says(t[k]) ? 1 : 0), 0)

/** The first field of the prompt as it is written now: the one box, the place, the one who is alone in the picture, or the JSON. */
export function mainOf(p: Panel, kind: Kind = useStudio.getState().kind): string {
  return p.prompt_mode === 'text' ? p.text : p.prompt_mode === 'json' ? p.json_text : alone(kind) ? p.tree.subjects?.[0]?.description ?? '' : p.tree.scene ?? ''
}
export function writeMain(text: string): void {
  const g = useGenerate.getState(), p = g.panel
  if (p.prompt_mode === 'text') g.set({ text })
  else if (p.prompt_mode === 'json') g.set({ json_text: text })
  else if (alone(useStudio.getState().kind)) writeSubject(0, { description: text })
  else g.setTree({ scene: text })
}
export function writeSubject(i: number, patch: Partial<Subject>): void {
  const subjects = [...(useGenerate.getState().panel.tree.subjects ?? [])]
  while (subjects.length <= i) subjects.push({ description: '', color_match: 'exact' })
  subjects[i] = { ...subjects[i], ...patch }
  useGenerate.getState().setTree({ subjects })
}

// ---- how one is shown -----------------------------------------------------------------------------------------------------------------------
export interface Way { id: string; label: string; tree: Partial<Tree>; size: [number, number] | null }
/** What today's loom2 calls them, where that is another word here. */
const NAMED: Record<string, string> = { reference: 'three-quarter view', set_picture: 'for a set' }
/** The ways to show a place, a character or a prop: the plain ones, and those a body, a model or a set can be made from. */
export function waysOf(kind: Kind, refs: References | undefined, p: Pick<Panel, 'tree' | 'width' | 'height'>): Way[] {
  if (kind === 'picture') return []
  const cls: ProfileClass = kind
  return [...FRAMINGS[cls].map((f) => ({ id: f.id, label: f.label, tree: f.tree, size: null })),
    ...REF_FRAMINGS[cls].flatMap((f) => { const sentence = refs?.[cls]?.[f.side]?.trim()
      return sentence ? [{ id: f.id, label: NAMED[f.id] ?? f.label, tree: refTree(cls, sentence, p.tree.camera, f.side), size: refFrame(cls, p.width, p.height, f.side) }] : [] })]
}
/** The one whose words stand in the fields now. */
export const wayNow = (ways: Way[], t: Tree): string | null => { const w = (t.composition ?? '').trim(); return w ? ways.find((x) => (x.tree.composition ?? '').trim() === w)?.id ?? null : null }
/** Its words into the fields, over what was there; the same one again takes its sentence out. */
export function showAs(way: Way): void {
  const g = useGenerate.getState(), t = g.panel.tree
  if (wayNow([way], t)) { g.setTree({ composition: '' }); return }
  g.setTree({ ...way.tree, camera: { ...t.camera, ...way.tree.camera } })
  if (way.size && (way.size[0] !== g.panel.width || way.size[1] !== g.panel.height)) g.set({ width: way.size[0], height: way.size[1], tier: 'custom' })
}
export const sentences = (): References | undefined => useSession.getState().capabilities?.story?.references as References | undefined
