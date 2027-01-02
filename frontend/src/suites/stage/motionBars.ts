// S4 (D315, .docs/proto05/23 §2-4): the motions of a figure as bars in rows: which row one is put on, a row up or down, what a bar says in words,
// its own keys pulled along, and a bar made of keys. A motion of the whole figure goes under those that move a part; whatever it would cover
// goes up a row. Pure.
import type { StageDoc, StageObject } from '../../api/types'
import { angleOf, HOW, keyframesOf, withKey, type BlockRun, type ObjectKey } from './anim'
import { liesOver, otherSide, WHOLE_BODY, type MotionBlock } from './blocks'
import { mirrorJoints } from './ik'
import { PLACE, type Held } from './jointKeys'
import { jointsOf, type SkeletonJoint } from './jointNames'
import { thinKeys } from './motion/bake'
import { everything, KEY_PARTS, keyPartWord, keyWith, keyWithout, only, type KeyPart } from './partKeys'
import { addition, aloneAt, movedBy, partOfHeld, type MotionPart } from './motionRows'

export const isOwn = (b: Pick<MotionBlock, 'source'>): boolean => b.source.kind === 'own'
export const endOf = (b: Pick<MotionBlock, 'start' | 'length'>): number => b.start + Math.max(1, b.length) - 1
const meet = (a: MotionBlock, b: MotionBlock): boolean => a.id !== b.id && a.start <= endOf(b) && b.start <= endOf(a)
/** Row numbers without gaps, the order as it is. */
export const close = (bs: MotionBlock[]): MotionBlock[] => { const rows = [...new Set(bs.map((b) => b.row))].sort((a, b) => a - b); return bs.map((b) => (rows.indexOf(b.row) === b.row ? b : { ...b, row: rows.indexOf(b.row) })) }
/** One of them stays on its row; whatever it covers goes up, and what that covers in turn. */
function settled(bs: MotionBlock[], id: string): MotionBlock[] {
  const fixed = bs.find((b) => b.id === id)
  if (!fixed) return close(bs)
  const done = [fixed]
  for (const b of bs.filter((x) => x.id !== id).sort((a, c) => a.row - c.row || a.start - c.start)) {
    let row = b.row
    // only what the one put there touches is moved: two that lay on one row before stay there
    while (done.some((x) => x.row === row && meet(x, b) && (x.id === id || x.row !== (bs.find((y) => y.id === x.id)!.row)))) row++
    done.push(row === b.row ? b : { ...b, row })
  }
  return close(bs.map((b) => done.find((x) => x.id === b.id)!))
}
/** A motion put on a figure, or moved there: above everything it meets, one of the whole figure only above others of the whole figure. */
export function placed(bs: MotionBlock[], b: MotionBlock): MotionBlock[] {
  const others = bs.filter((x) => x.id !== b.id), under = others.filter((x) => meet(x, b) && (liesOver(b) || !liesOver(x)))
  const row = under.length ? Math.max(...under.map((x) => x.row)) + 1 : 0, here = bs.some((x) => x.id === b.id)
  const next = { ...b, row }
  return settled(here ? bs.map((x) => (x.id === b.id ? next : x)) : [...bs, next], b.id)
}
/** A bar after it was pulled to another time: it stays on its row unless it meets another one there. */
export function moved(bs: MotionBlock[], b: MotionBlock): MotionBlock[] {
  const all = bs.map((x) => (x.id === b.id ? b : x))
  return all.some((x) => x.row === b.row && meet(x, b)) ? placed(bs, b) : all
}
/** The next one above it (or beneath) that it meets; null: nothing there to change places with. */
export function nextRow(bs: MotionBlock[], id: string, way: 1 | -1): MotionBlock | null {
  const b = bs.find((x) => x.id === id)
  const met = b ? bs.filter((x) => meet(x, b) && (way > 0 ? x.row > b.row : x.row < b.row)) : []
  return met.sort((p, q) => (p.row - q.row) * way)[0] ?? null
}
/** Above the next one it meets, or beneath it. */
export function shiftedRow(bs: MotionBlock[], id: string, way: 1 | -1): MotionBlock[] {
  const on = nextRow(bs, id, way)
  return on ? settled(bs.map((x) => (x.id === id ? { ...x, row: way > 0 ? on.row + 1 : on.row } : x)), id) : bs
}

// ---- the scene's tracks
export const barsOf = (d: Pick<StageDoc, 'tracks'> | null | undefined, oid: string): MotionBlock[] => d?.tracks?.[oid] ?? []
export const barOf = (d: Pick<StageDoc, 'tracks'> | null | undefined, oid: string, bid: string): MotionBlock | null => barsOf(d, oid).find((b) => b.id === bid) ?? null
export function withBars(d: StageDoc, oid: string, bs: MotionBlock[]): StageDoc {
  const { [oid]: _was, ...others } = d.tracks ?? {}
  void _was
  return { ...d, tracks: bs.length ? { ...others, [oid]: bs } : others }
}
/** A change to a motion. One that moved the whole figure and now moves a part of it takes the corrections that lay over it along. */
export function withBar(d: StageDoc, oid: string, bid: string, patch: Partial<MotionBlock>): StageDoc {
  const was = barOf(d, oid, bid)
  if (!was) return d
  let next = { ...was, ...patch }, doc = d
  if (!liesOver(was) && liesOver(next) && !isOwn(next)) {
    const k = keyframesOf(d), layer = k.objects[oid] ?? [], mine = layer.filter((x) => x.correction && x.frame >= was.start && x.frame <= endOf(was))
    if (mine.length) {
      const own = mine.map((x) => ({ ...x, frame: x.frame - was.start, holds: x.holds ?? [...new Set([...Object.keys(x.pose?.joints ?? {})])] }))
      next = { ...next, keys: own.reduce<ObjectKey[]>((ks, x) => withKey(ks, x), next.keys as unknown as ObjectKey[]) as unknown as MotionBlock['keys'] }
      const left = layer.filter((x) => !mine.includes(x)), objects = { ...k.objects, [oid]: left }
      if (!left.length) delete objects[oid]
      doc = { ...d, keyframes: { ...k, objects } as unknown as StageDoc['keyframes'] }
    }
  }
  const bs = barsOf(d, oid).map((b) => (b.id === bid ? next : b))
  return withBars(doc, oid, bs)
}

/** The keys of a motion changed by what changes a figure's keys: in the scene's frames, and back. One's own grows with a key pulled out of it. */
export function keysThrough(b: MotionBlock, edit: (keys: ObjectKey[]) => ObjectKey[]): MotionBlock {
  const keys = edit((b.keys as unknown as ObjectKey[]).map((k) => ({ ...k, frame: k.frame + b.start })))
  const own = isOwn(b), inside = own ? keys : keys.filter((k) => k.frame >= b.start && k.frame <= endOf(b))
  const start = own && inside.length ? Math.max(0, Math.min(b.start, ...inside.map((k) => k.frame))) : b.start
  const length = own && inside.length ? Math.max(endOf(b), ...inside.map((k) => k.frame)) - start + 1 : b.length
  return { ...b, start, length, keys: inside.map((k) => ({ ...k, frame: k.frame - start })) as unknown as MotionBlock['keys'] }
}
/** What a motion of one's own moves, joint by joint. */
export const heldIn = (b: Pick<MotionBlock, 'parts'>): Held[] => heldBy(partsMoved(b))
/** The frames at which motions have keys of their own, or corrections. */
export const barFrames = (d: Pick<StageDoc, 'tracks'>): number[] => Object.values(d.tracks ?? {}).flatMap((bs) => bs.flatMap((b) => (b.keys ?? []).map((k) => (k as { frame: number }).frame + b.start)))
/** `bar:<figure>|<motion>`, as the rows of the timeline are named. */
export const barRow = (oid: string, bid: string): string => `bar:${oid}|${bid}`
export const rowBar = (row: string): [string, string] | null => { const m = /^bar:([^|]+)\|(.+)$/.exec(row); return m && [m[1], m[2]] }

// ---- what it says, in words
/** The parts a motion moves: what it says, or what its keys hold; null: everything. */
export const partsMoved = (b: Pick<MotionBlock, 'parts'>): KeyPart[] | null => (b.parts ? KEY_PARTS.filter((p) => (b.parts as string[]).includes(p)) : null)
export function barWords(b: Pick<MotionBlock, 'parts'>): string {
  const ps = partsMoved(b)
  if (!ps) return 'everything'
  const both = (what: 'arm' | 'hand' | 'leg') => ps.includes(`r_${what}`) && ps.includes(`l_${what}`)
  const out: string[] = []
  for (const p of ps) {
    const m = /^([rl])_(arm|hand|leg)$/.exec(p), what = m?.[2] as 'arm' | 'hand' | 'leg' | undefined
    if (what && both(what)) { if (m![1] === 'r') out.push(`both ${what}s`) } else out.push(keyPartWord(p))
  }
  return out.join(', ')
}
/** What a bar is called on the timeline. */
export function barLabel(b: MotionBlock): string {
  const name = b.source.clip || (isOwn(b) ? barWords(b) : 'motion'), what = b.parts && b.source.clip ? ` · ${barWords(b)}` : ''
  return `${name}${what}${b.loops > 1 && !isOwn(b) ? ` ×${b.loops}` : b.loops === 0 ? ' · along its path' : ''}${b.lies === 'on_top' ? ' · on top' : ''}${b.strength !== 1 ? ` · ${Math.round(b.strength * 100)} %` : ''}`
}
/** What it moves with a part put in or taken out: null is everything; the last one stays. */
export function partsWith(parts: MotionBlock['parts'], part: KeyPart, on: boolean): MotionBlock['parts'] {
  const now = (parts ?? KEY_PARTS) as MotionPart[], next = KEY_PARTS.filter((p) => (p === part ? on : now.includes(p)))
  return next.length === KEY_PARTS.length ? null : next.length ? next : parts ?? null
}

// ---- bars of one's own
export const newBar = (patch: Partial<MotionBlock> & Pick<MotionBlock, 'source' | 'start' | 'length'>): MotionBlock => ({ id: `blk_${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`, trim_in: 0, trim_out: null, loops: 1, speed: 1,
  blend_in: 0, blend_out: 0, in_place: false, foot_lock: true, ground: true, follow_ground: false, mirror: false, path: false, ...WHOLE_BODY, ...patch })
const heldBy = (parts: readonly KeyPart[] | null): Held[] => (parts ?? KEY_PARTS).flatMap((p): Held[] => (p === PLACE ? [PLACE] : jointsOf(p)))
/** A motion of one's own from a frame on, with the parts as they stand there as its first key (on top of what is below: nothing added yet). */
export function ownBar(o: StageObject, parts: KeyPart[] | null, start: number, length: number, lies: MotionBlock['lies'], name = ''): MotionBlock {
  const now = lies === 'on_top' ? { transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: o.transform.scale }, pose: { preset: 'stand', joints: Object.fromEntries(heldBy(parts).filter((h) => h !== PLACE).map((h) => [h, [0, 0, 0]])), extra: {}, ground: 0, pins: {}, contacts: {}, gaze: null } } : o
  const key = only({ frame: 0, ease: 'smooth', transform: now.transform, pose: now.pose as ObjectKey['pose'] }, heldBy(parts))
  return newBar({ source: { kind: 'own', id: '', clip: name }, start, length: Math.max(1, length), parts: parts as MotionBlock['parts'], lies, blend_in: 6, blend_out: 6, keys: [JSON.parse(JSON.stringify(key))] as MotionBlock['keys'] })
}
/** A figure's own keys of a part (or of everything) made a motion: it holds them all; the first and the last stay with the figure as well, so
 *  that nothing looks different until the bar is moved. Null: fewer than two such keys. */
export function barOfKeys(layer: ObjectKey[], part: KeyPart | null, name = ''): { bar: MotionBlock; layer: ObjectKey[] } | null {
  const mine = (h: Held) => !part || partOfHeld(h) === part, of = (k: ObjectKey) => (k.holds ? (k.holds as Held[]) : everything(k)).filter(mine)
  const share = (k: ObjectKey) => only(k, of(k))
  const keys = layer.filter((k) => !k.correction && (!k.holds || (k.holds as Held[]).some(mine)))
  if (keys.length < 2) return null
  const first = keys[0].frame, last = keys[keys.length - 1].frame
  const bar = newBar({ source: { kind: 'own', id: '', clip: name }, start: first, length: last - first + 1, parts: part ? [part] as MotionBlock['parts'] : null, keys: keys.map((k) => ({ ...share(k), frame: k.frame - first })) as unknown as MotionBlock['keys'] })
  const ends = new Map<Held, [number, number]>()                                                          // of each joint by itself: a key may hold only some
  for (const k of keys) for (const h of of(k)) ends.set(h, [ends.get(h)?.[0] ?? k.frame, k.frame])
  const left = layer.flatMap((k) => { const r = keys.includes(k) ? keyWithout(k, (h) => mine(h) && !ends.get(h)!.includes(k.frame)) : k; return r ? [r] : [] })
  return { bar, layer: left }
}
/** The other way: a motion's own keys among the figure's. What it moves has only these keys while it lasts. */
export function keysOfBar(layer: ObjectKey[], b: MotionBlock): ObjectKey[] {
  const keys = (b.keys as unknown as ObjectKey[]).map((k) => ({ ...k, frame: k.frame + b.start })), held = new Set<Held>(keys.flatMap((k) => (k.holds as Held[] | undefined) ?? everything(k)))
  const left = layer.flatMap((k) => { const r = k.frame >= b.start && k.frame <= endOf(b) && !k.correction ? keyWithout(k, (h) => held.has(h)) : k; return r ? [r] : [] })
  return keys.reduce((ks, k) => withKey(ks, keyWith(k, ks.find((x) => x.frame === k.frame))), left)
}
/** Why a motion's own keys would not show the same as keys of the figure; null: they would. */
export function keepsItsKeys(bs: MotionBlock[], b: MotionBlock): string | null {
  return !b.keys.length ? 'It has no keys yet' : b.lies === 'on_top' ? 'Only a motion that lies in the place of what is below' : b.strength !== 1 ? 'Only a motion at its full strength'
    : bs.some((x) => meet(x, b) && !liesOver(x)) ? 'A motion of everything lies beneath it and would cover them' : null
}
/** A recorded motion as keys of its own, in its own frames: what it makes of the figure by itself, its corrections in it, only what it moves. One
 *  that lies on top: how far it goes from where it begins. */
export function ownKeys(o: StageObject, r: BlockRun): ObjectKey[] {
  const held = movedBy(r), legs = held.includes('r_hip') && held.includes('l_hip') && !held.includes(PLACE), top = r.over?.lies === 'on_top', size = o.transform.scale[1] || 1, out: ObjectKey[] = []
  const from = top ? HOW.sample(o, r.keys, r.start) : null, high = (at: StageObject) => at.transform.pos[1] - (from ? from.transform.pos[1] : r.floor ?? 0)
  for (let f = r.start; f <= r.end; f++) {
    const at = aloneAt(o, r, f, HOW), turn = (j: SkeletonJoint) => (from ? addition(angleOf(from.pose, j), angleOf(at.pose, j)) : angleOf(at.pose, j))
    const joints = Object.fromEntries(held.filter((h): h is SkeletonJoint => h !== PLACE).map((j) => [j, turn(j)]))
    const transform = from ? { pos: at.transform.pos.map((v, i) => v - from.transform.pos[i]), rot: at.transform.rot.map((v, i) => v - from.transform.rot[i]), scale: at.transform.scale } : at.transform
    out.push({ frame: f - r.start, ease: 'linear', transform, pose: { ...at.pose, preset: 'stand', joints, extra: {}, ground: (at.pose?.ground ?? 0) - (from?.pose?.ground ?? 0) - (legs ? high(at) / size : 0) } as ObjectKey['pose'] })
  }
  return thinKeys(out, 0.5, 0.003).map((k) => JSON.parse(JSON.stringify(only(k, held))) as ObjectKey)
}
/** Right for left: what it moves, and its keys. */
export function mirroredBar(b: MotionBlock): MotionBlock {
  const keys = (b.keys as unknown as ObjectKey[]).map((k) => ({ ...k, ...(k.holds ? { holds: k.holds.map(otherSide) } : {}), pose: k.pose ? { ...k.pose, joints: mirrorJoints(k.pose.joints ?? {}), pins: {}, contacts: {} } : k.pose }))   // a hand held to something is not held there on the other side
  return { ...b, parts: b.parts ? KEY_PARTS.filter((p) => (b.parts as string[]).map(otherSide).includes(p)) as MotionBlock['parts'] : null, keys: keys as unknown as MotionBlock['keys'] }
}
