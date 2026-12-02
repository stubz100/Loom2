// K7c (proto03 17 §2.3, 03 §10): keys on any declared property — a value at a frame, eased to the next (linear, ease, hold). The keyable
// properties of Clay are declared here once (their label, the objects they belong to, how they are read and written), so the Inspector's
// key button and right-click, the timeline's lanes, the Curves view and the sampling all read one table. Transforms, cameras and skeletons
// keep their own keys (anim.ts); these are the properties that had none: a light's intensity, colour and softness, an object's visibility.
import type { StageDoc, StageObject } from '../../api/types'
const smoothstep = (t: number) => t * t * (3 - 2 * t)                     // anim.ts's (kept here: anim.ts reads this module)

export type PropEase = 'linear' | 'ease' | 'hold'
export type PropValue = number | string | boolean
export interface PropKey { frame: number; value: PropValue; ease: PropEase }
export type PropKeys = Record<string, Record<string, PropKey[]>>     // object id → property path → its keys in frame order

type Light = NonNullable<StageObject['light']>
const LIGHT: Light = { intensity: 2.3, colour: '#ffffff', softness: 0.3, shadows: true, target: [0, 1, 0] }   // E23C's key: a light without settings
const lit = (o: StageObject): Light => o.light ?? LIGHT

export interface Keyable { path: string; label: string; kind: 'number' | 'colour' | 'bool'; of: (o: StageObject) => boolean; min?: number; max?: number
  get: (o: StageObject) => PropValue; set: (o: StageObject, v: PropValue) => StageObject }

/** Clay's keyable properties — declared once. */
export const KEYABLE: Keyable[] = [
  { path: 'light.intensity', label: 'intensity', kind: 'number', min: 0, max: 20, of: (o) => o.kind === 'light', get: (o) => lit(o).intensity, set: (o, v) => ({ ...o, light: { ...lit(o), intensity: Number(v) } }) },
  { path: 'light.colour', label: 'colour', kind: 'colour', of: (o) => o.kind === 'light', get: (o) => lit(o).colour, set: (o, v) => ({ ...o, light: { ...lit(o), colour: String(v) } }) },
  { path: 'light.softness', label: 'softness', kind: 'number', min: 0, max: 1, of: (o) => o.kind === 'light', get: (o) => lit(o).softness, set: (o, v) => ({ ...o, light: { ...lit(o), softness: Number(v) } }) },
  { path: 'visible', label: 'visible', kind: 'bool', of: (o) => o.kind !== 'scatter', get: (o) => o.visible, set: (o, v) => ({ ...o, visible: !!v }) },
]
export const keyable = (path: string): Keyable | undefined => KEYABLE.find((k) => k.path === path)

export function propKeysOf(doc: Pick<StageDoc, 'keyframes'>): PropKeys {
  return ((doc.keyframes ?? {}) as { props?: PropKeys }).props ?? {}
}

const hex = (s: string): number[] => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16))
const toHex = (c: number[]): string => '#' + c.map((x) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, '0')).join('')

/** A property's value at a frame from its keys: the first before them, the last after; between two, eased by the later key's ease (a
 *  `hold` keeps the earlier value until the later key); a colour blends channel by channel, a yes/no holds. */
export function valueAt(keys: readonly PropKey[], frame: number, kind: Keyable['kind']): PropValue | undefined {
  if (!keys.length) return undefined
  if (frame <= keys[0].frame) return keys[0].value
  const last = keys[keys.length - 1]
  if (frame >= last.frame) return last.value
  let i = 0
  while (i + 1 < keys.length && keys[i + 1].frame <= frame) i++
  const a = keys[i], b = keys[i + 1]
  if (kind === 'bool' || b.ease === 'hold') return a.value
  const t = (frame - a.frame) / Math.max(1, b.frame - a.frame), w = b.ease === 'ease' ? smoothstep(t) : t
  if (kind === 'colour') { const x = hex(String(a.value)), y = hex(String(b.value)); return toHex(x.map((v, k) => v + (y[k] - v) * w)) }
  return Number(a.value) + (Number(b.value) - Number(a.value)) * w
}

/** An object with its keyed properties at a frame. */
export function sampleProps(o: StageObject, keys: Record<string, PropKey[]> | undefined, frame: number): StageObject {
  if (!keys) return o
  let out = o
  for (const [path, ks] of Object.entries(keys)) {
    const k = keyable(path)
    const v = k && k.of(o) ? valueAt(ks, frame, k.kind) : undefined
    if (k && v !== undefined) out = k.set(out, v)
  }
  return out
}

function withProps(doc: StageDoc, props: PropKeys): StageDoc {
  const clean = Object.fromEntries(Object.entries(props).map(([id, ps]) => [id, Object.fromEntries(Object.entries(ps).filter(([, ks]) => ks.length))]).filter(([, ps]) => Object.keys(ps).length))
  return { ...doc, keyframes: { ...(doc.keyframes ?? {}), props: clean } } as StageDoc
}
const sorted = (ks: PropKey[]) => [...ks].sort((a, b) => a.frame - b.frame)

/** A key written at its frame (replacing one there; a new key takes the ease the property's keys have, else `ease`). */
export function withPropKey(doc: StageDoc, id: string, path: string, frame: number, value: PropValue): StageDoc {
  const p = propKeysOf(doc), ks = p[id]?.[path] ?? []
  const was = ks.find((k) => k.frame === frame)
  const key: PropKey = { frame, value, ease: was?.ease ?? ks[0]?.ease ?? 'ease' }
  return withProps(doc, { ...p, [id]: { ...(p[id] ?? {}), [path]: sorted([...ks.filter((k) => k.frame !== frame), key]) } })
}
export function withoutPropKey(doc: StageDoc, id: string, path: string, frame: number): StageDoc {
  const p = propKeysOf(doc)
  return withProps(doc, { ...p, [id]: { ...(p[id] ?? {}), [path]: (p[id]?.[path] ?? []).filter((k) => k.frame !== frame) } })
}
/** A key moved in time (refused onto a frame that has one) — and, for a number, in value (the Curves view's drag). */
export function withPropKeyMoved(doc: StageDoc, id: string, path: string, from: number, to: number, value?: PropValue): StageDoc {
  const p = propKeysOf(doc), ks = p[id]?.[path] ?? []
  const key = ks.find((k) => k.frame === from)
  if (!key || to < 0 || (to !== from && ks.some((k) => k.frame === to))) return doc
  return withProps(doc, { ...p, [id]: { ...(p[id] ?? {}), [path]: sorted(ks.map((k) => (k === key ? { ...k, frame: to, value: value ?? k.value } : k))) } })
}
export function withPropEase(doc: StageDoc, id: string, path: string, frame: number, ease: PropEase): StageDoc {
  const p = propKeysOf(doc)
  return withProps(doc, { ...p, [id]: { ...(p[id] ?? {}), [path]: (p[id]?.[path] ?? []).map((k) => (k.frame === frame ? { ...k, ease } : k)) } })
}
/** Every property key at a frame removed (the transport's *Remove keys here*). */
export function withoutPropKeysAt(doc: StageDoc, frame: number): StageDoc {
  const p = propKeysOf(doc)
  return withProps(doc, Object.fromEntries(Object.entries(p).map(([id, ps]) => [id, Object.fromEntries(Object.entries(ps).map(([path, ks]) => [path, ks.filter((k) => k.frame !== frame)]))])))
}
/** An object's keys gone with it. */
export function withoutPropsOf(doc: StageDoc, ids: readonly string[]): StageDoc {
  const p = propKeysOf(doc)
  return withProps(doc, Object.fromEntries(Object.entries(p).filter(([id]) => !ids.includes(id))))
}
