// S4 (D315, .docs/proto05/23 §4): what can be done with a motion on the timeline of the new version: what it moves, how it lies on what is below,
// its row, its ways in and out, copies, keys of its own, and a motion made of keys or begun from nothing. Today's version keeps blockMenu.
import type { StageObject } from '../../api/types'
import type { MenuItem } from '../../frame/commands'
import { useSession } from '../../store/session'
import { keyframesOf, sampleDoc } from './anim'
import { blockRun, liesOver, type MotionBlock } from './blocks'
import { bakeBlock, editBlock, newId, saveBlockAsAnimation } from './blockEdit'
import { barLabel, barOf, barOfKeys, barsOf, barWords, endOf, isOwn, keepsItsKeys, keysOfBar, mirroredBar, moved, newBar, nextRow, ownBar, ownKeys, partsWith, placed, shiftedRow, withBars } from './motionBars'
import { partOf } from './jointNames'
import { inOrder } from './jointTurns'
import { KEY_PARTS, keyPartWord, type KeyPart } from './partKeys'
import { named, pickedJoint, st } from './stageStore'

const toast = (t: string, kind: 'success' | 'error' | 'info' = 'info') => useSession.getState().toast(t, kind)
const ofFigure = (oid: string): StageObject | undefined => st().current?.objects.find((x) => x.id === oid)

/** What a motion moves, a part put in or taken out. A recorded one that is to move a hand brings its fingers. */
export function setPart(oid: string, bid: string, part: KeyPart, on: boolean): void {
  const b = barOf(st().current, oid, bid)
  if (b) setParts(oid, bid, partsWith(b.parts, part, on))
}
export function setParts(oid: string, bid: string, parts: MotionBlock['parts']): void {
  const b = barOf(st().current, oid, bid)
  if (!b) return
  const hands = !isOwn(b) && !b.hands && !!parts?.some((p) => p.endsWith('_hand'))
  void editBlock(oid, bid, { parts, ...(hands ? { hands: true } : {}), ...(parts && !liesOver(b) ? { blend_in: b.blend_in || 6, blend_out: b.blend_out || 6 } : {}) })     // a part comes out of what goes on, and goes back into it
}
/** On top of what is below, or in the place of it: over its full strength only the first. */
export const setLies = (oid: string, bid: string, lies: MotionBlock['lies']): void => { const b = barOf(st().current, oid, bid); if (b) void editBlock(oid, bid, { lies, strength: lies === 'instead' ? Math.min(1, b.strength) : b.strength }) }
export const shiftRow = (oid: string, bid: string, way: 1 | -1): void => st().setBars(oid, (bs) => shiftedRow(bs, bid, way), way > 0 ? 'a row up' : 'a row down')
export const canShift = (oid: string, bid: string, way: 1 | -1): boolean => !!nextRow(barsOf(st().current, oid), bid, way)

/** The same motion again, behind itself, or for somebody else at the same moment. */
export function copyBar(oid: string, bid: string, to = oid): void {
  const b = barOf(st().current, oid, bid), who = ofFigure(to)
  if (!b || !who) return
  const copy = { ...(JSON.parse(JSON.stringify(b)) as MotionBlock), id: newId('blk'), start: to === oid ? endOf(b) + 1 : b.start }
  st().setBars(to, (bs) => (to === oid ? moved([...bs, copy], copy) : placed(bs, copy)), 'copy a motion')               // behind itself it stays on its row
  st().pickBar(to, copy.id)
  if (to !== oid) toast(`${barLabel(b)} is on ${who.name} too`, 'success')
}
export const mirrorBar = (oid: string, bid: string): void => st().setBars(oid, (bs) => bs.map((b) => (b.id !== bid ? b : mirroredBar(b))), 'right for left')

/** A recorded motion turned into keys of its own that can be pulled and bent like any others. */
export async function intoOwn(oid: string, bid: string): Promise<void> {
  const doc = st().current, b = barOf(doc, oid, bid), o = ofFigure(oid)
  if (!doc || !b || !o || isOwn(b)) return
  const run = await blockRun(doc, oid, bid)
  if (!run?.keys.length) { toast('The motion could not be worked out, so it stays as it is', 'error'); return }
  const keys = ownKeys(o, run), own = { ...newBar({ source: { kind: 'own', id: '', clip: b.source.clip }, start: b.start, length: endOf(b) - b.start + 1 }), id: b.id, parts: b.parts, row: b.row, lies: b.lies, strength: b.strength, blend_in: b.blend_in, blend_out: b.blend_out, keys: keys as unknown as MotionBlock['keys'] }
  st().setBars(oid, (bs) => bs.map((x) => (x.id === bid ? own : x)), 'keys of its own')
  toast(`${b.source.clip || 'The motion'} has ${keys.length} keys of its own now`, 'success')
}

/** A motion of one's own from the playhead: the parts as they stand there, to be turned at other moments. */
export function ownHere(oid: string, parts: KeyPart[] | null, lies: MotionBlock['lies'], length: number, name = ''): void {
  const frame = st().frame, doc = named(st, oid) ?? st().current, shown = doc && sampleDoc(doc, frame).objects.find((x) => x.id === oid)
  if (!shown || shown.kind !== 'mannequin') return
  const bar = ownBar({ ...shown, pose: shown.pose && { ...shown.pose, joints: inOrder(shown.pose.joints ?? {}) } }, parts, frame, length, lies, name)
  st().addBlock(oid, bar)
  st().pickBar(oid, bar.id)
}
/** The part of the joint that is picked; nothing picked: null. */
export const pickedPart = (): KeyPart | null => { const j = pickedJoint(st()); return j ? partOf(j) : null }

/** Somebody's own keys of a part (none named: of everything) made a motion on the timeline; nothing looks different by it. */
export function keysToBar(oid: string, part: KeyPart | null): void {
  const doc = named(st, oid) ?? st().current, made = doc && barOfKeys(keyframesOf(doc).objects[oid] ?? [], part)
  if (!doc || !made) { toast('There have to be two keys at least', 'info'); return }
  st().setBars(oid, () => { const d = withBars(doc, oid, placed(barsOf(doc, oid), made.bar)), k = keyframesOf(d); return { ...d, keyframes: { ...k, objects: { ...k.objects, [oid]: made.layer } } as never } }, 'keys made a motion')
  st().pickBar(oid, made.bar.id)
}
/** The keys of a motion of one's own given back to the figure, where they say the same (keepsItsKeys). */
export function barToKeys(oid: string, bid: string): void {
  const doc = named(st, oid) ?? st().current, b = barOf(doc, oid, bid)
  if (!doc || !b || keepsItsKeys(barsOf(doc, oid), b)) return
  const layer = keysOfBar(keyframesOf(doc).objects[oid] ?? [], b)
  st().setBars(oid, () => { const d = withBars(doc, oid, barsOf(doc, oid).filter((x) => x.id !== bid)), kf = keyframesOf(d); return { ...d, keyframes: { ...kf, objects: { ...kf.objects, [oid]: layer } } as never } }, 'a motion made keys')
}

/** The right-click of a motion in the new version. */
export function barMenu(oid: string, bid: string): MenuItem[] {
  const doc = st().current, b = barOf(doc, oid, bid), o = ofFigure(oid)
  if (!doc || !b || !o) return []
  const set = (patch: Partial<MotionBlock>) => () => void editBlock(oid, bid, patch), own = isOwn(b), path = !!o.path && o.path.length >= 2
  const flag = (label: string, key: 'mirror' | 'in_place' | 'foot_lock' | 'ground' | 'follow_ground' | 'hands' | 'path'): MenuItem => ({ label, checked: !!b[key], run: set({ [key]: !b[key] } as Partial<MotionBlock>) })
  const frames = (key: 'blend_in' | 'blend_out', none: string) => [0, 6, 12, 24].map((v): MenuItem => ({ label: v ? `over ${v} frames` : none, checked: b[key] === v, run: set({ [key]: v } as Partial<MotionBlock>) }))
  const others = doc.objects.filter((x) => x.kind === 'mannequin' && x.id !== oid)
  return [
    { heading: `${barLabel(b)} · frames ${b.start}–${endOf(b)}` },
    { label: `What it moves: ${barWords(b)}`, items: [{ label: 'Everything', checked: !b.parts, run: () => setParts(oid, bid, null) }, { sep: true }, ...KEY_PARTS.map((p): MenuItem => ({ label: keyPartWord(p)[0].toUpperCase() + keyPartWord(p).slice(1), checked: !b.parts || (b.parts as string[]).includes(p), run: () => setPart(oid, bid, p, !(!b.parts || (b.parts as string[]).includes(p))) }))] },
    { label: 'How it lies on what is below', items: [{ label: 'In its place', checked: b.lies === 'instead', run: () => setLies(oid, bid, 'instead') }, { label: 'On top of it', checked: b.lies === 'on_top', run: () => setLies(oid, bid, 'on_top') }, { sep: true },
      ...[0.25, 0.5, 0.75, 1].map((v): MenuItem => ({ label: `${v * 100} % strong`, checked: b.strength === v, run: set({ strength: v }) })), { sep: true },
      { label: 'A row up', disabled: !canShift(oid, bid, 1), run: () => shiftRow(oid, bid, 1) }, { label: 'A row down', disabled: !canShift(oid, bid, -1), run: () => shiftRow(oid, bid, -1) }] },
    { label: 'In and out', items: [{ label: 'Comes in', items: frames('blend_in', 'at once') }, { label: 'Goes out', items: frames('blend_out', 'at once') }] },
    ...(own ? [{ label: 'Right for left', run: () => mirrorBar(oid, bid) } as MenuItem] : [
      { label: 'Speed and times', items: [...[0.5, 0.75, 1, 1.25, 1.5, 2].map((v): MenuItem => ({ label: `×${v}`, checked: b.speed === v, run: set({ speed: v }) })), { sep: true }, ...[1, 2, 3, 4, 6, 8].map((v): MenuItem => ({ label: v === 1 ? 'once' : `${v} times`, checked: b.loops === v, run: set({ loops: v }) })),
        ...(path ? [{ label: `as far as ${o.name}'s way goes`, checked: b.loops === 0, run: set({ loops: 0, path: true }) } as MenuItem] : [])] },
      { label: 'Feet, way and hands', items: [flag('The planted foot stays put', 'foot_lock'), flag('Feet on the floor', 'ground'), flag("Follows the ground's shape", 'follow_ground'), { sep: true }, flag('On the spot', 'in_place'), ...(path ? [flag(`Along ${o.name}'s way`, 'path')] : []), flag('Right for left', 'mirror'), flag('With its fingers', 'hands')] }] as MenuItem[]),
    { label: 'Copy it', items: [{ label: 'Once more behind it', run: () => copyBar(oid, bid) }, ...others.map((x): MenuItem => ({ label: `For ${x.name} too`, run: () => copyBar(oid, bid, x.id) }))] },
    ...(own ? [{ label: `Into ${o.name}'s own keys`, disabled: !!keepsItsKeys(barsOf(doc, oid), b), run: () => barToKeys(oid, bid) }] as MenuItem[] : [{ label: 'Into keys of its own', run: () => void intoOwn(oid, bid) }, ...(liesOver(b) ? [] : [{ label: `Into ${o.name}'s own keys`, run: () => void bakeBlock(oid, bid) }])] as MenuItem[]),
    { label: 'Save as a motion…', run: () => void saveBlockAsAnimation(oid, bid) },
    { sep: true },
    { label: 'Remove the motion', danger: true, run: () => st().removeBlock(oid, bid) },
  ]
}
