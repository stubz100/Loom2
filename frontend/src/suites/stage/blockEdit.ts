// U5c (D157 G8, G9; proto01_UI2 04 §3.2): the animation editor's verbs on clip blocks and templates — a block moved, trimmed, looped,
// re-timed or toggled (evaluated first, so its new length goes with the edit in one undo step), baked into keys, saved as an animation;
// the project's templates and the author's library (the motion library's *Mine*), a template applied as a block; a motion file imported.
import { create } from 'zustand'
import { http, unwrap } from '../../api/client'
import type { StageDoc } from '../../api/types'
import type { MenuItem } from '../../frame/commands'
import { motionly as w, say } from '../../frame/say'
import { isTauri, pickFiles } from '../../shell/tauri'
import { askText, useSession } from '../../store/session'
import { keyframesOf, sampleFigure, type ObjectKey } from './anim'
import { blockKeys, blockRun, blockRuns, blocksReady, liesOver, WHOLE_BODY, hipOf, templatesChanged, useBlocks, type AnimationTemplate, type MotionBlock } from './blocks'
import { thinKeys } from './motion/bake'
import { nextStart } from './corrections'
import { KEY_PARTS, partsOf, type KeyPart } from './partKeys'
import { endOf, isOwn, newBar, ownKeys } from './motionBars'
import { st } from './stageStore'

const toast = (t: string, kind: 'success' | 'error' | 'info' = 'info') => useSession.getState().toast(t, kind)
const blockOf = (doc: StageDoc | null, oid: string, bid: string) => doc?.tracks?.[oid]?.find((b) => b.id === bid) ?? null
export const newId = (p: string) => `${p}_${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`

/** What of a block is not read when it is worked out (blocks.ts blockKey). */
const HOW_IT_LIES: ReadonlySet<string> = new Set(['parts', 'row', 'lies', 'strength', 'blend_in', 'blend_out', 'keys'])
/** A block changed: evaluated with the change first, then written with its new length (one undo step); a change it cannot be evaluated
 *  with is not made. */
export async function editBlock(oid: string, bid: string, patch: Partial<MotionBlock>): Promise<boolean> {
  const doc = st().current, b = blockOf(doc, oid, bid)
  if (!doc || !b) return false
  if (isOwn(b) || Object.keys(patch).every((k) => HOW_IT_LIES.has(k))) { st().patchBlock(oid, bid, patch); return true }     // S4: nothing to work out again
  const next = { ...b, ...patch }
  const probe = { ...doc, tracks: { ...(doc.tracks ?? {}), [oid]: (doc.tracks?.[oid] ?? []).map((x) => (x.id === bid ? next : x)) } }
  const keys = await blockKeys(probe, oid, bid)
  if (!keys?.length) { toast(`${w('The clip')} was not changed: ${useBlocks.getState().errors[bid] ?? 'it could not be evaluated'}`, 'error'); return false }
  st().patchBlock(oid, bid, { ...patch, length: keys[keys.length - 1].frame - keys[0].frame + 1 })
  return true
}

/** The block's frames per loop and its seconds of clip per frame (to turn a drag into a trim or a loop count). */
const perLoop = (b: MotionBlock) => Math.max(1, Math.round(Math.max(1, b.length) / Math.max(1, b.loops || 1)))

/** A drag on a block's bar as a change to it (04 §3.2): the body moves it, the left edge trims its start, the right edge trims its end —
 *  or, on a looping clip, sets how many times it loops —, Alt slides the clip inside it. `delta` in stage frames. */
export function dragPatch(b: MotionBlock, mode: 'move' | 'in' | 'out' | 'slip', delta: number, fps: number): Partial<MotionBlock> | null {
  if (!delta) return null
  if (isOwn(b) && mode !== 'move') {                                    // S4: its keys stay at their moments; an end is pulled no further than the key next to it
    const at = (b.keys as unknown as ObjectKey[]).map((k) => k.frame), first = at[0] ?? b.length - 1, last = at[at.length - 1] ?? 0
    const keysBy = (d: number) => (b.keys as unknown as ObjectKey[]).map((k) => ({ ...k, frame: k.frame + d })) as unknown as MotionBlock['keys']
    if (mode === 'out') { const length = Math.max(last + 1, 1, b.length + delta); return length === b.length ? null : { length } }
    const d = mode === 'in' ? Math.max(-b.start, Math.min(first, delta)) : Math.max(-first, Math.min(b.length - 1 - last, delta))
    return !d ? null : mode === 'in' ? { start: b.start + d, length: b.length - d, keys: keysBy(-d) } : { keys: keysBy(d) }
  }
  const spf = b.speed / Math.max(1, fps || 24)                          // seconds of clip a frame of the stage holds
  if (mode === 'move') return { start: Math.max(0, b.start + delta) }
  if (mode === 'in') {
    const d = Math.round(Math.max(-b.start, -b.trim_in / spf, delta))
    return d ? { start: b.start + d, trim_in: Math.max(0, b.trim_in + d * spf) } : null
  }
  if (mode === 'out') {
    if (b.loops !== 1) return { loops: Math.max(1, Math.min(30, Math.round((b.length + delta) / perLoop(b)))) }
    return { trim_out: Math.max(b.trim_in + spf, b.trim_in + (b.length - 1 + delta) * spf) }
  }
  return { trim_in: Math.max(0, b.trim_in - delta * spf), ...(b.trim_out != null ? { trim_out: Math.max(spf, b.trim_out - delta * spf) } : {}) }
}

export function dragBlock(oid: string, bid: string, mode: 'move' | 'in' | 'out' | 'slip', delta: number): void {
  const doc = st().current, b = blockOf(doc, oid, bid)
  const patch = doc && b ? dragPatch(b, mode, delta, doc.size.fps || 24) : null
  if (patch) void editBlock(oid, bid, patch)
}

/** *Bake to keys*: the block's frames become the figure's keys (thinned) and the block goes — one undo step; the range stays. */
export async function bakeBlock(oid: string, bid: string): Promise<void> {
  const doc = st().current
  if (!doc) return
  const keys = await blockKeys(doc, oid, bid)
  if (!keys?.length) { toast(w('The clip could not be evaluated, so it was not baked'), 'error'); return }
  st().bakeBlock(oid, bid, thinKeys(keys))
}

/** S4: what the *Motions* tab says about how a motion is to lie on what is there (motionStore.ts); nothing in today's version. */
export interface Lay { parts: KeyPart[] | null; lies: MotionBlock['lies']; strength: number; blend_in: number; blend_out: number }
let lay: (() => Lay | 'nothing' | null) | null = null
export const setLay = (f: () => Lay | 'nothing' | null): void => { lay = f }

// ---- templates: the project's and the author's library (*Mine*) ----
interface TemplatesState { revision: number; items: AnimationTemplate[]; library: AnimationTemplate[]; loaded: boolean; load: () => Promise<void> }
export const useTemplates = create<TemplatesState>()((set) => ({
  revision: 0, items: [], library: [], loaded: false,
  load: async () => {
    try { const r = await unwrap(http.GET('/stages/animations')); set({ revision: r.revision, items: r.items as unknown as AnimationTemplate[], library: r.library as unknown as AnimationTemplate[], loaded: true }) }
    catch (e) { toast(`Animations: ${(e as { detail?: string }).detail ?? e}`, 'error') }
  },
}))

export async function putTemplates(items: AnimationTemplate[]): Promise<boolean> {
  try {
    const r = await unwrap(http.PUT('/stages/animations', { body: { revision: useTemplates.getState().revision, items } as never }))
    useTemplates.setState({ revision: r.revision, items: r.items as unknown as AnimationTemplate[], library: r.library as unknown as AnimationTemplate[], loaded: true })
    templatesChanged()
    return true
  } catch (e) { toast(`Animations: ${(e as { detail?: string }).detail ?? e}`, 'error'); void useTemplates.getState().load(); return false }
}

/** Keys re-based to frame 0 (a template's own time). */
const rebased = (keys: ObjectKey[]): ObjectKey[] => { const f0 = keys[0]?.frame ?? 0; return keys.map((k) => ({ ...k, frame: k.frame - f0 })) }

async function saveTemplate(name: string, keys: ObjectKey[], oid: string, from: { start: number; end: number }, lies: MotionBlock['lies'] = 'instead'): Promise<void> {
  const doc = st().current, o = doc?.objects.find((x) => x.id === oid)
  if (!doc || !o || !keys.length) return
  await useTemplates.getState().load()
  const t = { id: newId('anm'), name, rig: 'mannequin', frames: keys[keys.length - 1].frame - keys[0].frame + 1, fps: doc.size.fps || 24, hip: hipOf(o), keys: rebased(keys), ...(lies === 'on_top' ? { lies } : {}),
    source: { stage_id: doc.id, object_id: oid, start: from.start, end: from.end } } as unknown as AnimationTemplate
  if (await putTemplates([...useTemplates.getState().items, t])) toast(`${name} saved — under Mine in the ${say('motion library', 'motions')}; it applies to any figure`, 'success')
}

/** *Save as animation…* from a block: its evaluated frames, re-based to frame 0. */
export async function saveBlockAsAnimation(oid: string, bid: string): Promise<void> {
  const doc = st().current, b = blockOf(doc, oid, bid)
  if (!doc || !b) return
  const name = await askText({ title: say('Save as an animation', 'Save as a motion'), text: say('Kept in the project, in the stage\'s own keys: it applies to any figure, its root scaled to that figure\'s hips.', 'Kept in the project, for anybody: it is fitted to their legs.'), initial: b.source.clip || w('Animation') })
  if (!name?.trim()) return
  if (liesOver(b)) {                                                      // S4: what it moves, and nothing else
    const run = await blockRun(doc, oid, bid), o = doc.objects.find((x) => x.id === oid), own = (k: ObjectKey) => ({ ...k, frame: k.frame })
    const keys = !run || !o ? [] : isOwn(b) ? (b.keys as unknown as ObjectKey[]).map(own) : ownKeys(o, run)
    if (keys.length) await saveTemplate(name.trim(), keys, oid, { start: b.start, end: endOf(b) }, b.lies)
    return
  }
  // D286: as it plays on a level floor — it follows whatever ground it is put on next
  const level = { ...doc, tracks: { ...doc.tracks, [oid]: (doc.tracks?.[oid] ?? []).map((x) => (x.id === bid ? { ...x, follow_ground: false } : x)) } }
  const keys = await blockKeys(level, oid, bid)
  if (keys?.length) await saveTemplate(name.trim(), keys, oid, { start: b.start, end: b.start + b.length - 1 })
}

/** A figure's track across the stage's range — its clips, keys and corrections — as a key a frame (what *Save as animation…* and the
 *  animation bench's *Save* write, thinned). */
export async function rangeKeys(oid: string): Promise<ObjectKey[]> {
  const doc = st().current, o = doc?.objects.find((x) => x.id === oid)
  if (!doc || !o) return []
  await blocksReady(doc)
  const layer = keyframesOf(doc).objects[oid], runs = blockRuns(doc, oid, layer)
  const keys: ObjectKey[] = []
  for (let f = doc.range.start; f <= doc.range.end; f++) { const s = sampleFigure(o, layer, runs, f); keys.push({ frame: f, ease: 'linear', transform: s.transform, pose: s.pose ?? null }) }
  return keys
}

/** *Save as animation…* from a figure's track: everything it does across the shot's range (blocks, keys and corrections), a key a frame. */
export async function saveRangeAsAnimation(oid: string): Promise<void> {
  const doc = st().current, o = doc?.objects.find((x) => x.id === oid)
  if (!doc || !o) return
  const name = await askText({ title: w(`Save ${o.name}'s motion as an animation`), text: say(`Frames ${doc.range.start}–${doc.range.end}: its clips, keys and corrections, kept in the project in the stage's own keys.`, `Everything ${o.name} does from the beginning of the shot to its end, kept in the project, for anybody.`), initial: `${o.name}'s motion` })
  if (!name?.trim()) return
  const keys = await rangeKeys(oid)
  if (keys.length) await saveTemplate(name.trim(), thinKeys(keys), oid, doc.range)
}

/** A template applied as a block to a figure (the selected one) — after its last clip, or at `start` when dropped on its track (C2, P10). */
export async function applyTemplate(t: AnimationTemplate, oid?: string, start?: number): Promise<void> {
  const doc = st().current, o = oid ? doc?.objects.find((x) => x.id === oid) : st().object(st().selected)
  if (!doc || !o || o.kind !== 'mannequin') { toast(say('Select a figure to apply the animation to', 'Pick somebody to apply the motion to'), 'info'); return }
  const had = (keyframesOf(doc).objects[o.id]?.length ?? 0) > 0 || (doc.tracks?.[o.id]?.length ?? 0) > 0
  const from = lay?.() ?? null
  if (from === 'nothing') return
  const held = t.keys.every((k) => k.holds) ? new Set(t.keys.flatMap((k) => partsOf(k)!)) : null                 // S4: one of a part of the body, or that lies on top
  const saved = held && KEY_PARTS.filter((p) => held.has(p)), parts = (from?.parts ? from.parts.filter((p) => !saved || saved.includes(p)) : saved) as MotionBlock['parts']
  const over = { parts: parts?.length ? parts : saved as MotionBlock['parts'], lies: t.lies ?? from?.lies ?? 'instead', strength: from?.strength ?? 1, blend_out: from?.blend_out ?? 0 } as const, lies = !!over.parts || over.lies === 'on_top' || over.strength !== 1
  if (t.lies === 'on_top') {                                               // what it adds is its own: kept as keys, from the moment it is put on
    st().addBlock(o.id, newBar({ source: { kind: 'own', id: '', clip: t.name }, start: start ?? nextStart(doc, o.id), length: t.frames, ...over, blend_in: from?.blend_in ?? 6, keys: JSON.parse(JSON.stringify(t.keys)) as MotionBlock['keys'] }))
    toast(`${t.name} on ${o.name}`, 'success')
    return
  }
  const block: MotionBlock = { id: newId('blk'), source: { kind: 'template', id: t.id, clip: t.name }, start: start ?? nextStart(doc, o.id), trim_in: 0, trim_out: null, loops: 1, speed: 1,
    blend_in: had ? 6 : 0, blend_out: 0, in_place: false, foot_lock: true, ground: true, follow_ground: true, mirror: false, path: false, length: 0, ...WHOLE_BODY, ...(lies ? { ...over, blend_in: from?.blend_in ?? 6 } : {}) }
  const probe = { ...doc, tracks: { ...(doc.tracks ?? {}), [o.id]: [...(doc.tracks?.[o.id] ?? []), block] } }
  const keys = await blockKeys(probe, o.id, block.id)
  if (!keys?.length) { toast(`${t.name} was not applied: ${useBlocks.getState().errors[block.id] ?? 'it could not be evaluated'}`, 'error'); return }
  st().addBlock(o.id, { ...block, length: keys[keys.length - 1].frame - keys[0].frame + 1 })
  toast(`${t.name} on ${o.name}: frames ${keys[0].frame}–${keys[keys.length - 1].frame}`, 'success')
}

export async function templateToLibrary(t: AnimationTemplate): Promise<void> {
  try {
    const r = await unwrap(http.POST('/stages/animations/{aid}/library', { params: { path: { aid: t.id } } }))
    useTemplates.setState({ revision: r.revision, items: r.items as unknown as AnimationTemplate[], library: r.library as unknown as AnimationTemplate[] })
    templatesChanged()
    toast(`${t.name} is in your library — every project has it under Mine`, 'success')
  } catch (e) { toast(`Library: ${(e as { detail?: string }).detail ?? e}`, 'error') }
}

export async function removeTemplate(t: AnimationTemplate, from: 'project' | 'library'): Promise<void> {
  if (from === 'project') { await putTemplates(useTemplates.getState().items.filter((x) => x.id !== t.id)); return }
  try {
    const r = await unwrap(http.DELETE('/stages/animations/library/{aid}', { params: { path: { aid: t.id } } }))
    useTemplates.setState({ library: r.library as unknown as AnimationTemplate[] })
    templatesChanged()
  } catch (e) { toast(`Library: ${(e as { detail?: string }).detail ?? e}`, 'error') }
}

/** *Import…* (04 §3.2): a motion file copied into the local motion folder (the OS picker in the app; a path typed in a browser). */
export async function importMotion(refresh: () => Promise<void>): Promise<void> {
  const paths = isTauri() ? await pickFiles('Import a motion file', [{ name: 'Motion files', extensions: ['glb', 'gltf', 'fbx'] }])
    : [await askText({ title: 'Import a motion file', text: 'The path of a .glb, .gltf or .fbx file: it is copied into the local motion folder.', placeholder: 'C:\\motion\\Walk.fbx' })].filter((p): p is string => !!p?.trim())
  for (const path of paths) {
    try { await unwrap(http.POST('/motion/import', { body: { path } })); toast(`${path.split(/[\\/]/).pop()} imported into the local motion folder`, 'success') }
    catch (e) { toast(`Import: ${(e as { detail?: string }).detail ?? e}`, 'error') }
  }
  if (paths.length) await refresh()
}

/** A block's right-click (04 §3.2): speed, loops, blend, mirror, in place, foot lock, the feet on the floor; bake; save; remove. */
export function blockMenu(oid: string, bid: string): MenuItem[] {
  const doc = st().current, b = blockOf(doc, oid, bid), o = doc?.objects.find((x) => x.id === oid)
  if (!doc || !b || !o) return []
  const set = (patch: Partial<MotionBlock>) => () => void editBlock(oid, bid, patch)
  const flag = (label: string, key: 'mirror' | 'in_place' | 'foot_lock' | 'ground' | 'follow_ground'): MenuItem => ({ label, checked: !!b[key], run: set({ [key]: !b[key] } as Partial<MotionBlock>) })
  const hasPath = !!o.path && o.path.length >= 2
  return [
    { heading: `${b.source.clip || w('animation')} · frames ${b.start}–${b.start + Math.max(1, b.length) - 1}` },
    { label: 'Speed', items: [0.5, 0.75, 1, 1.25, 1.5, 2].map((v): MenuItem => ({ label: `×${v}`, checked: b.speed === v, run: set({ speed: v }) })) },
    { label: 'Loops', items: [...[1, 2, 3, 4, 6, 8].map((v): MenuItem => ({ label: `${v}×`, checked: b.loops === v, run: set({ loops: v }) })),
      ...(hasPath ? [{ label: `As far as ${o.name}'s path goes`, checked: b.loops === 0, run: set({ loops: 0, path: true }) } as MenuItem] : [])] },
    { label: 'Blend in', items: [0, 6, 12, 24].map((v): MenuItem => ({ label: v ? `${v} frames` : 'none (a cut)', checked: b.blend_in === v, run: set({ blend_in: v }) })) },
    { sep: true },
    flag('Mirror', 'mirror'), flag('In place', 'in_place'), flag('Foot lock', 'foot_lock'), flag('Feet on the floor', 'ground'), flag('Follow the ground\'s shape', 'follow_ground'),
    ...(hasPath ? [{ label: `Along ${o.name}'s path`, checked: b.path, run: set({ path: !b.path }) } as MenuItem] : []),
    { sep: true },
    { label: say('Bake to keys', 'Into keys, one for each frame'), run: () => void bakeBlock(oid, bid) },
    { label: w('Save as animation…'), run: () => void saveBlockAsAnimation(oid, bid) },
    { sep: true },
    { label: w('Remove the clip'), danger: true, run: () => st().removeBlock(oid, bid) },
  ]
}
