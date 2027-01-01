// proto05 wave 4 (D304): the arithmetic of a shot out of keyframes, pure — which one shows at a frame, how long it holds, one moved, the
// length and the rate changed, and where on the board a shot's keyframes lie. The first keyframe stands at 0 and stays there.
import type { components } from '../api/schema'

export type ShotTime = components['schemas']['ShotTime-Output']
export type Moment = ShotTime['moments'][number]

const inOrder = (m: Moment[]): Moment[] => [...m].sort((a, b) => a.frame - b.frame)
/** Which keyframe shows at a frame: the last one that has begun. */
export function atFrame(t: ShotTime, frame: number): number {
  let i = 0
  while (i + 1 < t.moments.length && t.moments[i + 1].frame <= frame) i++
  return i
}
/** How many frames the i-th holds: until the next one stands, the last until the end. */
export const holds = (t: ShotTime, i: number): number => (t.moments[i + 1]?.frame ?? t.frames) - t.moments[i].frame

/** A keyframe put at a frame. The first one stays at the beginning; where another stands, the nearest free frame after it, else before it. */
export function moved(t: ShotTime, keyframe: string, to: number): ShotTime {
  const m = t.moments.find((x) => x.keyframe === keyframe)
  if (!m || m === t.moments[0]) return t
  const taken = new Set(t.moments.filter((x) => x !== m).map((x) => x.frame)), last = t.frames - 1, want = Math.max(1, Math.min(last, Math.round(to)))
  let at = want
  while (at <= last && taken.has(at)) at++
  if (at > last) { at = want; while (at > 0 && taken.has(at)) at-- }
  return at < 1 || at === m.frame ? t : { ...t, moments: inOrder(t.moments.map((x) => (x === m ? { ...x, frame: at } : x))) }
}
/** As long as asked for, but never shorter than its last keyframe. */
export const withLength = (t: ShotTime, frames: number): ShotTime => ({ ...t, frames: Math.max(t.moments.at(-1)!.frame + 1, Math.round(frames) || 1) })
/** Another rate over the same time: every keyframe stands at its second, as near as the frames allow. */
export function withRate(t: ShotTime, fps: number): ShotTime {
  if (fps === t.fps) return t
  let at = -1
  const moments = t.moments.map((m) => ({ ...m, frame: (at = Math.max(at + 1, Math.round((m.frame * fps) / t.fps))) }))
  return { fps, frames: Math.max(at + 1, Math.round((t.frames * fps) / t.fps)), moments }
}
/** The times the board gives them now: each stands where the ones before it have held for their seconds. */
export function asOnBoard(t: ShotTime, seconds: (keyframe: string) => number | null): ShotTime {
  let at = 0
  const moments = t.moments.map((m, i) => { const frame = at; at += Math.max(1, Math.round((seconds(m.keyframe) ?? holds(t, i) / t.fps) * t.fps)); return { ...m, frame } })
  return { ...t, frames: at, moments }
}
export const sameTime = (a: ShotTime, b: ShotTime): boolean => a.fps === b.fps && a.frames === b.frames && a.moments.length === b.moments.length
  && a.moments.every((m, i) => m.keyframe === b.moments[i].keyframe && m.frame === b.moments[i].frame && m.strength === b.moments[i].strength)
/** How fast a shot plays: as it is, half, a quarter. */
export type Pace = 1 | 0.5 | 0.25
/** Where the playhead is after `ms` of playing from `at`, forwards (1) or backwards (-1); it may lie outside the shot. */
export const playedTo = (at: number, ms: number, fps: number, pace: Pace, way: 1 | -1): number => at + way * Math.floor((ms * fps * pace) / 1000 + 1e-6)
/** Where playing begins: from the playhead, but at the end of its way from the other end. */
export const playsFrom = (frame: number, frames: number, way: 1 | -1): number => (way > 0 ? (frame >= frames - 1 ? 0 : frame) : frame <= 0 ? frames - 1 : frame)
/** `5 s`, `4.5 s`, `1.04 s`. */
export const secs = (frames: number, fps: number): string => `${+(frames / fps).toFixed(2)} s`

export interface InShot { id: string; name: string; nth: number; first: boolean; last: boolean }
/** For every keyframe of the board that stands in a shot: which, and whether its run of neighbours begins or ends there. */
export function runsOnBoard(order: string[], shots: { id: string; name: string; time: ShotTime }[]): Record<string, InShot> {
  const of = new Map(shots.flatMap((s, nth) => s.time.moments.map((m) => [m.keyframe, { id: s.id, name: s.name, nth }] as const)))
  const out: Record<string, InShot> = {}
  order.forEach((k, i) => { const s = of.get(k); if (s) out[k] = { ...s, first: of.get(order[i - 1])?.id !== s.id, last: of.get(order[i + 1])?.id !== s.id } })
  return out
}
/** How strongly the clip keeps to a keyframe at its moment; none: as strongly as set for all. */
export const withStrength = (t: ShotTime, keyframe: string, strength: number | null): ShotTime => ({ ...t, moments: t.moments.map((m) => (m.keyframe === keyframe ? { ...m, strength } : m)) })
/** Why no shot can be made of these keyframes, or null. */
export function whyNoShot(ids: string[], order: string[], within: Record<string, InShot>): string | null {
  const at = ids.map((k) => order.indexOf(k)).filter((i) => i >= 0).sort((a, b) => a - b)
  if (!at.length) return 'pick keyframes on the board first'
  const taken = at.map((i) => within[order[i]]).find(Boolean)
  if (taken) return at.length === 1 ? `it stands in ${taken.name}` : `one of them stands in ${taken.name}`
  return at[at.length - 1] - at[0] === at.length - 1 ? null : 'pick keyframes that stand side by side'
}
