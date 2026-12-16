// CV3 (D244, proto04_keys 06 §2): the channels of a figure the Curves view shows — its place (x, y, z), its turn, the picked joint's three
// angles — read from a sampled object or from a key, and written into a key. A joint a key does not carry is its preset's angle there.
import type { StageObject } from '../../api/types'
import type { ObjectKey } from './anim'
import { POSES } from './builders'

/** 'pos.<i>' · 'rot.<i>' · 'joint.<name>.<i>' */
export type Channel = string

export function channelsOf(joint: string | null): { ch: Channel; label: string }[] {
  const out = [{ ch: 'pos.0', label: 'place · x' }, { ch: 'pos.1', label: 'place · y' }, { ch: 'pos.2', label: 'place · z' }, { ch: 'rot.1', label: 'turn' }]
  if (joint) for (const [i, a] of ['x', 'y', 'z'].entries()) out.push({ ch: `joint.${joint}.${i}`, label: `${joint} · ${a}` })
  return out
}

const parse = (ch: Channel) => { const p = ch.split('.'); return p[0] === 'joint' ? { kind: 'joint' as const, name: p[1], i: Number(p[2]) } : { kind: p[0] as 'pos' | 'rot', name: '', i: Number(p[1]) } }
const jointOf = (pose: { preset?: string | null; joints?: Record<string, number[]> } | null | undefined, name: string): number[] =>
  pose?.joints?.[name] ?? (POSES[pose?.preset ?? 'stand'] ?? POSES.stand).j[name as keyof typeof POSES.stand.j] ?? [0, 0, 0]

/** A channel of an object as it stands (a sampled frame). */
export function readChannel(o: StageObject, ch: Channel): number {
  const c = parse(ch)
  if (c.kind === 'pos') return o.transform.pos[c.i] ?? 0
  if (c.kind === 'rot') return o.transform.rot[c.i] ?? 0
  return jointOf(o.pose, c.name)[c.i] ?? 0
}
/** A channel at a key. */
export function keyChannel(k: ObjectKey, ch: Channel): number {
  const c = parse(ch)
  if (c.kind === 'pos') return k.transform.pos[c.i] ?? 0
  if (c.kind === 'rot') return k.transform.rot[c.i] ?? 0
  return jointOf(k.pose, c.name)[c.i] ?? 0
}
/** The key with one channel set (a joint written whole: the key's or the preset's angles, the one changed). */
export function withChannel(k: ObjectKey, ch: Channel, v: number): ObjectKey {
  const c = parse(ch)
  if (c.kind === 'pos' || c.kind === 'rot') {
    const arr = [...k.transform[c.kind]]; arr[c.i] = v
    return { ...k, transform: { ...k.transform, [c.kind]: arr } }
  }
  const j = [...jointOf(k.pose, c.name)]; j[c.i] = v
  const pose = k.pose ?? { preset: 'stand', joints: {}, extra: {} }
  return { ...k, pose: { ...pose, joints: { ...(pose.joints ?? {}), [c.name]: j } } }
}
