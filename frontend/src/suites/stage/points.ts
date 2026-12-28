// D285: the points a thing is drawn with, one way for all — a figure's floor path and a scatter's place (x, z in the scene), a ground's
// path (x, z in the ground's own frame, so it goes with the ground): read, put, moved, one more between two, one taken out. The view's
// handles and Properties both write through here.
import type { StageObject } from '../../api/types'
import { groundHeight, pathLine, standAt } from './ground'

export type P = [number, number]
export const POINTS_MAX = { path: 200, ground: 200, scatter: 64 }                    // stages.py
const mm = (v: number) => Math.round(v * 1000) / 1000 + 0
const angle = (o: Pick<StageObject, 'transform'>) => (o.transform.rot[1] * Math.PI) / 180

/** The points of `o` — of its path `path` when it is a ground. Null when it has none to give. */
export function pointsOf(o: StageObject, path?: string | null): P[] | null {
  if (o.ground) return (o.ground.paths.find((p) => p.id === path)?.points as P[] | undefined) ?? null
  if (o.kind === 'scatter') return (o.scatter?.points as P[] | undefined) ?? null
  return (o.path as P[] | null | undefined) ?? null
}
export function withPoints(o: StageObject, path: string | null | undefined, pts: P[]): StageObject {
  const points = pts.map((p) => [mm(p[0]), mm(p[1])])
  if (o.ground) return { ...o, ground: { ...o.ground, paths: o.ground.paths.map((p) => (p.id === path ? { ...p, points } : p)) } }
  if (o.kind === 'scatter') return o.scatter ? { ...o, scatter: { ...o.scatter, points } } : o
  return { ...o, path: points.length ? points : null }
}
export const maxPoints = (o: StageObject): number => (o.ground ? POINTS_MAX.ground : o.kind === 'scatter' ? POINTS_MAX.scatter : POINTS_MAX.path)
const closed = (o: StageObject) => o.kind === 'scatter' && o.scatter?.where === 'area'

/** Whether a point can go in after point `i`: there is a next one (an area's last is followed by its first), and room. */
export function canInsert(o: StageObject, path: string | null | undefined, i: number): boolean {
  const pts = pointsOf(o, path)
  return !!pts && pts.length < maxPoints(o) && pts.length >= 2 && i >= 0 && (i < pts.length - 1 || (closed(o) && i === pts.length - 1))
}
/** One more point after point `i`, halfway to the next — on the path's curve where it is curved, so the path keeps its shape. */
export function inserted(o: StageObject, path: string | null | undefined, i: number): StageObject {
  if (!canInsert(o, path, i)) return o
  const pts = pointsOf(o, path)!, a = pts[i], b = pts[(i + 1) % pts.length]
  let q: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const gp = o.ground?.paths.find((p) => p.id === path)
  if (gp?.smooth) {
    const at = pathLine(gp).at, near = (p: P) => at.reduce((k, v, n) => (Math.hypot(v[0] - p[0], v[1] - p[1]) < Math.hypot(at[k][0] - p[0], at[k][1] - p[1]) ? n : k), 0)
    const from = near(a), to = near(b)
    if (to - from > 1) q = at[Math.round((from + to) / 2)]
  }
  return withPoints(o, path, [...pts.slice(0, i + 1), q, ...pts.slice(i + 1)])
}

/** A floor point in the frame `o`'s points are in; on a ground it is kept within the ground. */
export function toOwn(o: StageObject, x: number, z: number): P {
  if (!o.ground) return [x, z]
  const t = o.transform, a = angle(o), dx = x - t.pos[0], dz = z - t.pos[2], within = (v: number, size: number) => Math.min(size / 2, Math.max(-size / 2, v))
  return [within(dx * Math.cos(a) - dz * Math.sin(a), t.scale[0]), within(dx * Math.sin(a) + dz * Math.cos(a), t.scale[2])]
}
/** Where a point of `o` is in the scene, on the shape of the ground it lies on. */
export function inScene(o: StageObject, p: readonly number[], grounds: readonly StageObject[]): [number, number, number] {
  if (!o.ground) return [p[0], o.kind === 'scatter' ? standAt(grounds, p[0], p[1]).y : 0, p[1]]
  const t = o.transform, a = angle(o), [w, k, d] = t.scale
  return [t.pos[0] + p[0] * Math.cos(a) + p[1] * Math.sin(a), t.pos[1] + groundHeight(o.ground, p[0], p[1], w, d) * k, t.pos[2] - p[0] * Math.sin(a) + p[1] * Math.cos(a)]
}
/** The line through a ground path's or a scatter's points, fine enough to lie on a shaped ground (own frame). */
export function lineThrough(o: StageObject, path: string | null | undefined, pts: P[]): P[] {
  const gp = o.ground?.paths.find((p) => p.id === path)
  if (gp?.smooth) return pathLine({ points: pts, smooth: true }).at
  const ring = closed(o) && pts.length > 2 ? [...pts, pts[0]] : pts
  return ring.flatMap((a, i) => {
    const b = ring[i + 1]
    if (!b) return [a]
    const n = Math.min(200, Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5)))
    return Array.from({ length: n }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n] as P)
  })
}
