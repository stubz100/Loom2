// CV3 (D244, proto04_keys 06 §2): the channels of a figure the Curves view shows — its place (x, y, z), its turn, the picked joint's three
// angles — read from a sampled object or from a key, and written into a key. A joint a key does not carry is its preset's angle there.
import type { StageObject } from '../../api/types'
import { angleOf, type ObjectKey } from './anim'
import { POSES } from './builders'
import { calmOf, calmWords, turnOf } from './calm'
import { holds, PLACE } from './jointKeys'
import { isJoint, jointWord } from './jointNames'
import { isFinger } from './jointTurns'

/** 'pos.<i>' · 'rot.<i>' · 'joint.<name>.<i>' · S3c: 'calm.<name>.<i>', the joint as its calm curves tell it (calm.ts) */
export type Channel = string

/** `words` (S2): the joint by its name in words, a finger's angles by what they do. `calm` (S3c): its three calm curves. */
export function channelsOf(joint: string | null, words = false, calm = false): { ch: Channel; label: string }[] {
  const place = [{ ch: 'pos.0', label: 'place · x' }, { ch: 'pos.1', label: 'place · y' }, { ch: 'pos.2', label: 'place · z' }, { ch: 'rot.1', label: 'turn' }], out: { ch: Channel; label: string }[] = []
  if (joint && calm && isJoint(joint)) calmWords(joint).forEach((a, i) => out.push({ ch: `calm.${joint}.${i}`, label: `${words ? jointWord(joint) : joint} · ${a}` }))
  else if (joint) for (const [i, a] of ['x', 'y', 'z'].entries()) out.push({ ch: `joint.${joint}.${i}`, label: words && isJoint(joint) ? `${jointWord(joint)} · ${isFinger(joint) ? ['bend', 'roll', 'spread'][i] : a}` : `${joint} · ${a}` })
  return words ? [...out, ...place] : [...place, ...out]                          // S3c: in the new version the picked joint's rows stand first, where one looks
}

const parse = (ch: Channel) => { const p = ch.split('.'); return p[0] === 'joint' || p[0] === 'calm' ? { kind: p[0] as 'joint' | 'calm', name: p[1], i: Number(p[2]) } : { kind: p[0] as 'pos' | 'rot', name: '', i: Number(p[1]) } }
const jointOf = (pose: { preset?: string | null; joints?: Record<string, number[]> } | null | undefined, name: string): number[] =>
  isJoint(name) ? angleOf(pose as never, name) : pose?.joints?.[name] ?? (POSES[pose?.preset ?? 'stand'] ?? POSES.stand).j[name as keyof typeof POSES.stand.j] ?? [0, 0, 0]

/** One of a joint's three: an angle of its turn, or its calm value. */
const told = (pose: Parameters<typeof jointOf>[0], c: { kind: string; name: string; i: number }): number => {
  const turn = jointOf(pose, c.name)
  return (c.kind === 'calm' && isJoint(c.name) ? calmOf(c.name, turn) : turn)[c.i] ?? 0
}

/** Whether a key has a say in a channel: a key for a part of the body (S2) has none in the rest of it. */
export function keySays(k: ObjectKey, ch: Channel): boolean { const c = parse(ch); return c.kind === 'pos' || c.kind === 'rot' ? holds(k, PLACE) : !k.holds || k.holds.includes(c.name) }

/** A channel of an object as it stands (a sampled frame). */
export function readChannel(o: StageObject, ch: Channel): number {
  const c = parse(ch)
  if (c.kind === 'pos') return o.transform.pos[c.i] ?? 0
  if (c.kind === 'rot') return o.transform.rot[c.i] ?? 0
  return told(o.pose, c)
}
/** A channel at a key. */
export function keyChannel(k: ObjectKey, ch: Channel): number {
  const c = parse(ch)
  if (c.kind === 'pos') return k.transform.pos[c.i] ?? 0
  if (c.kind === 'rot') return k.transform.rot[c.i] ?? 0
  return told(k.pose, c)
}
/** The key with one channel set (a joint written whole: the key's or the preset's angles, the one changed). */
export function withChannel(k: ObjectKey, ch: Channel, v: number): ObjectKey {
  const c = parse(ch)
  if (c.kind === 'pos' || c.kind === 'rot') {
    const arr = [...k.transform[c.kind]]; arr[c.i] = v
    return { ...k, transform: { ...k.transform, [c.kind]: arr } }
  }
  let j = [...jointOf(k.pose, c.name)]
  if (c.kind === 'calm' && isJoint(c.name)) { const three = calmOf(c.name, j); three[c.i] = v; j = turnOf(c.name, three, j).map((x) => Math.round(x * 1e4) / 1e4 || 0) }
  else j[c.i] = v
  const pose = k.pose ?? { preset: 'stand', joints: {}, extra: {} }
  return { ...k, pose: { ...pose, joints: { ...(pose.joints ?? {}), [c.name]: j } } }
}
