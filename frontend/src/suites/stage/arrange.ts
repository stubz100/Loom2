// proto04_world PW1 (D272): arranging several things picked at once — aligned on an axis, or spread along it. Pure (arrange.test.ts): the
// positions in, the new positions out; the store writes them as one edit. Every setting is the author's (D269): the axis, what they align to,
// the gap between them (or evenly between the first and the last). Positions are the things' own (their pivots), as the gizmo moves them.
import { create } from 'zustand'

export type Axis = 0 | 1 | 2
export type AlignTo = 'active' | 'min' | 'centre' | 'max'
export interface Placed { id: string; pos: number[] }

export const AXIS_NAME: Record<Axis, string> = { 0: 'x (across)', 1: 'y (up)', 2: 'z (depth)' }
export const ALIGN_NAME: Record<AlignTo, string> = { active: 'the one picked first', min: 'the lowest', centre: 'their middle', max: 'the highest' }

const r3 = (v: number) => +v.toFixed(3)

/** Each thing moved on `axis` to one value: the active one's, the lowest, the middle of their span or the highest. */
export function aligned(things: Placed[], active: string | null, axis: Axis, to: AlignTo): Record<string, number[]> {
  if (things.length < 2) return {}
  const vals = things.map((t) => t.pos[axis])
  const lo = Math.min(...vals), hi = Math.max(...vals)
  const v = to === 'min' ? lo : to === 'max' ? hi : to === 'centre' ? (lo + hi) / 2 : (things.find((t) => t.id === active) ?? things[0]).pos[axis]
  const out: Record<string, number[]> = {}
  for (const t of things) { const p = [...t.pos]; p[axis] = r3(v); out[t.id] = p }
  return out
}

/** The things spread on `axis` in their order along it: evenly between the first and the last (`gap` null), or each `gap` metres after the
 *  one before it from the first. */
export function distributed(things: Placed[], axis: Axis, gap: number | null): Record<string, number[]> {
  if (things.length < 2 || (gap === null && things.length < 3)) return {}
  const order = [...things].sort((a, b) => a.pos[axis] - b.pos[axis])
  const first = order[0].pos[axis], last = order[order.length - 1].pos[axis]
  const step = gap ?? (last - first) / (order.length - 1)
  const out: Record<string, number[]> = {}
  order.forEach((t, i) => { const p = [...t.pos]; p[axis] = r3(first + step * i); out[t.id] = p })
  return out
}

/** The arranging tools' settings — Properties' Arrange fold (D269: every one reachable). */
export const useArrange = create<{ axis: Axis; to: AlignTo; gap: number | null; set: (p: Partial<{ axis: Axis; to: AlignTo; gap: number | null }>) => void }>()((set) => ({
  axis: 0, to: 'active', gap: null, set: (p) => set(p),
}))

/** PW1 (D269): Snap's steps — the author's, not baked in (before: 0.25 m, 15°, 0.1). Kept on this machine between sessions. */
export interface SnapSteps { move: number; turn: number; scale: number }
export const SNAP_DEFAULT: SnapSteps = { move: 0.25, turn: 15, scale: 0.1 }
const SNAP_KEY = 'loom2.stage.snapSteps'
function readSteps(): SnapSteps {
  try { const v = JSON.parse(localStorage.getItem(SNAP_KEY) ?? 'null'); if (v && typeof v === 'object') return { ...SNAP_DEFAULT, ...v } } catch { /* none kept */ }
  return SNAP_DEFAULT
}
export const useSnapSteps = create<SnapSteps & { set: (p: Partial<SnapSteps>) => void }>()((set, get) => ({
  ...readSteps(),
  set: (p) => { set(p); const { move, turn, scale } = get(); try { localStorage.setItem(SNAP_KEY, JSON.stringify({ move, turn, scale })) } catch { /* not kept */ } },
}))
/** A value on the move step (Snap on), or as it is. */
export const onStep = (v: number, on: boolean): number => { const m = useSnapSteps.getState().move; return on && m > 0 ? +(Math.round(v / m) * m).toFixed(4) : v }
