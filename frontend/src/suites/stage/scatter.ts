// K7b (proto03 17 §2.2, 04 §6.1): a Scatter — instances of entities over an area or along a path, by count and seed, each playing one of
// the actions (looped along its heading) at its own offset and speed. The instances are ORDINARY FIGURES: `expanded` adds them to the
// document (an entity's figure bound to it, its floor path, one looping clip block) wherever the scene is read — sampleDoc, blocksReady,
// planFinal — so the viewport, the shells, the clips, the passes and the keypoints are the ones every figure has (G7: nothing downstream
// knows the word crowd). Pure and seeded: the same document gives the same instances on every machine and every frame; none is stored.
import type { StageDoc, StageObject } from '../../api/types'
import * as THREE from 'three'
import { isGround, standAt } from './ground'
import { piecesOf } from './pieces'
import { copiesOf } from './repeat'

export type ScatterSpec = NonNullable<StageObject['scatter']>
type Block = NonNullable<StageDoc['tracks']>[string][number]

/** An instance's id: its scatter's, a tilde, its index (a pick on an instance picks its scatter). */
export const instanceId = (scatterId: string, i: number): string => `${scatterId}~${i}`
export const scatterOfId = (id: string): string => id.split('~')[0]
export const isInstance = (id: string): boolean => id.includes('~')

/** mulberry32: a small seeded generator (the same seed, the same numbers everywhere). */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
function hashId(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return h
}

type P = [number, number]
/** A point inside a polygon on the floor (even-odd rule). */
export function inPolygon(p: P, poly: readonly number[][]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j]
    if ((zi > p[1]) !== (zj > p[1]) && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi || 1e-9) + xi) inside = !inside
  }
  return inside
}
function areaPoint(r: () => number, poly: readonly number[][]): P {
  const xs = poly.map((p) => p[0]), zs = poly.map((p) => p[1])
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]
  for (let k = 0; k < 200; k++) {
    const p: P = [x0 + r() * (x1 - x0), z0 + r() * (z1 - z0)]
    if (inPolygon(p, poly)) return p
  }
  return [xs.reduce((a, b) => a + b, 0) / xs.length, zs.reduce((a, b) => a + b, 0) / zs.length]
}
/** The point and the direction at `t` (0–1) of the way along a path. */
function along(pts: readonly number[][], t: number): { p: P; d: P } {
  const seg = pts.slice(1).map((b, i) => Math.hypot(b[0] - pts[i][0], b[1] - pts[i][1]))
  const total = seg.reduce((a, b) => a + b, 0) || 1
  let left = Math.min(Math.max(t, 0), 1) * total
  for (let i = 0; i < seg.length; i++) {
    if (left <= seg[i] || i === seg.length - 1) {
      const a = pts[i], b = pts[i + 1], f = seg[i] ? Math.min(1, left / seg[i]) : 0
      const d: P = [(b[0] - a[0]) / (seg[i] || 1), (b[1] - a[1]) / (seg[i] || 1)]
      return { p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], d }
    }
    left -= seg[i]
  }
  return { p: [pts[0][0], pts[0][1]], d: [0, 1] }
}
const unit = (v: P): P => { const n = Math.hypot(v[0], v[1]) || 1; return [v[0] / n, v[1] / n] }
const turn = (v: P, deg: number): P => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [v[0] * c + v[1] * s, -v[0] * s + v[1] * c] }

/** PW4 (D276): what scenery the expansion makes — a place's pieces, a scatter's things: on a final's plate, never a layer each. */
export const isSceneryId = (id: string): boolean => /~[pt]/.test(id)

/** PW4 (D276): the things a scatter of things stands for — each one of `things` by the seed, over the area or along the path (evenly when
 *  `jitter` is 0), headed as figures are and turned within `spread`, its size in its range, kept `spacing` apart where there is room, standing
 *  on the grounds' shape (`sink` into it, tilted to its slope by `tilt`). */
export function thingsOf(o: StageObject, doc: Pick<StageDoc, 'cameras' | 'active_camera'>, grounds: readonly StageObject[]): StageObject[] {
  const spec = o.scatter
  if (o.kind !== 'scatter' || !spec || spec.what !== 'things' || !spec.things.length || spec.points.length < (spec.where === 'area' ? 3 : 2)) return []
  const r = rng((spec.seed * 2654435761) ^ hashId(o.id.split('~p').pop()!))
  const cam = doc.cameras.find((c) => c.id === doc.active_camera) ?? doc.cameras[0]
  const forward = cam ? unit([cam.target[0] - cam.pos[0], cam.target[2] - cam.pos[2]]) : ([0, -1] as P)
  const out: StageObject[] = [], stood: P[] = []
  for (let i = 0; i < spec.count; i++) {
    let p: P = [0, 0], d: P = [0, 1]
    for (let k = 0; k < 24; k++) {
      if (spec.where === 'path') {
        const at = spec.jitter === 0 && spec.count > 1 ? i / (spec.count - 1) : (i + 0.5 + (r() - 0.5) * spec.jitter) / spec.count
        const a = along(spec.points, at), side: P = [-a.d[1], a.d[0]], off = (r() - 0.5) * 2 * spec.across
        p = [a.p[0] + side[0] * off, a.p[1] + side[1] * off]; d = a.d
      } else p = areaPoint(r, spec.points)
      if (!spec.spacing || stood.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) >= spec.spacing)) break
    }
    stood.push(p)
    if (spec.heading === 'towards' || spec.heading === 'away') { const to: P = cam ? unit([cam.pos[0] - p[0], cam.pos[2] - p[1]]) : [0, 1]; d = spec.heading === 'towards' ? to : [-to[0], -to[1]] }
    else if (spec.heading === 'across') d = r() < 0.5 ? [-forward[1], forward[0]] : [forward[1], -forward[0]]
    d = unit(turn(d, (r() - 0.5) * 2 * spec.spread))
    const t = spec.things[Math.floor(r() * spec.things.length)], size = spec.size[0] + r() * (spec.size[1] - spec.size[0])
    const at = standAt(grounds, p[0], p[1])
    const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(d[0], d[1]) + (t.transform.rot[1] * Math.PI) / 180)
    const lean = new THREE.Quaternion().slerp(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...at.normal)), spec.tilt)
    const e = new THREE.Euler().setFromQuaternion(lean.multiply(yaw)), deg = (v: number) => +((v * 180) / Math.PI).toFixed(3) + 0
    out.push({ ...t, id: `${o.id}~t${i}`, name: `${o.name} ${i + 1}`, locked: true, visible: o.visible, parent: null, parent_joint: null, view_layer: o.view_layer, piece_of: null, repeat: null,
      transform: { pos: [+p[0].toFixed(4), +(at.y - spec.sink * size + t.transform.pos[1] * size).toFixed(4), +p[1].toFixed(4)], rot: [deg(e.x), deg(e.y), deg(e.z)], scale: t.transform.scale.map((v) => +(v * size).toFixed(4)) } } as StageObject)
  }
  return out
}

/** The figures and their clip blocks a scatter stands for at this document (its camera, its length). */
export function instancesOf(o: StageObject, doc: StageDoc, grounds: readonly StageObject[] = doc.objects.filter(isGround)): { objects: StageObject[]; tracks: Record<string, Block[]> } {
  const spec = o.scatter
  if (spec?.what === 'things') return { objects: thingsOf(o, doc, grounds), tracks: {} }                 // PW4
  if (o.kind !== 'scatter' || !spec || spec.points.length < (spec.where === 'area' ? 3 : 2)) return { objects: [], tracks: {} }   // its place still being drawn
  const r = rng((spec.seed * 2654435761) ^ hashId(o.id))
  const cam = doc.cameras.find((c) => c.id === doc.active_camera) ?? doc.cameras[0]
  const fps = doc.size?.fps || 24
  const frames = Math.max((doc as { length?: number }).length ?? 0, doc.range.end + 1, 24)
  const seconds = frames / fps
  const forward = cam ? unit([cam.target[0] - cam.pos[0], cam.target[2] - cam.pos[2]]) : ([0, -1] as P)
  const objects: StageObject[] = [], tracks: Record<string, Block[]> = {}
  for (let i = 0; i < spec.count; i++) {
    let p: P, d: P
    if (spec.where === 'path') {
      const a = along(spec.points, (i + 0.5 + (r() - 0.5) * 0.8) / spec.count)
      const side: P = [-a.d[1], a.d[0]], off = (r() - 0.5) * 0.6
      p = [a.p[0] + side[0] * off, a.p[1] + side[1] * off]
      d = a.d
    } else {
      p = areaPoint(r, spec.points)
      d = [0, 1]
    }
    if (spec.heading === 'towards' || spec.heading === 'away') {
      const to: P = cam ? unit([cam.pos[0] - p[0], cam.pos[2] - p[1]]) : [0, 1]
      d = spec.heading === 'towards' ? to : [-to[0], -to[1]]
    } else if (spec.heading === 'across') {
      d = r() < 0.5 ? [-forward[1], forward[0]] : [forward[1], -forward[0]]
    }
    d = unit(turn(d, (r() - 0.5) * spec.spread))
    const speed = spec.speed[0] + r() * (spec.speed[1] - spec.speed[0])
    const ent = spec.entities.length ? spec.entities[Math.floor(r() * spec.entities.length)] : null
    const action = spec.actions.length ? spec.actions[Math.floor(r() * spec.actions.length)] : null
    const start = Math.floor(r() * (spec.offset + 1))
    const reach = 1.6 * speed * seconds + 1                                       // a walk at its speed for the whole scene, and some
    const id = instanceId(o.id, i)
    objects.push({
      id, kind: 'mannequin', name: `${o.name} ${i + 1}`, preset: 'adult', asset_id: null,
      transform: { pos: [p[0], standAt(grounds, p[0], p[1]).y, p[1]], rot: [0, Math.round((Math.atan2(d[0], d[1]) * 180) / Math.PI), 0], scale: [1, 1, 1] },
      parent: null, parent_joint: null, locked: true, visible: o.visible, exact: false, colour_id: o.colour_id,
      pose: { preset: 'stand', joints: {}, extra: {}, ground: 0, pins: {}, contacts: {}, gaze: null }, billboard: false,
      profile_id: ent?.profile_id ?? null, version: ent?.version ?? null, body: ent?.body ?? null, detail: ent?.detail ?? (i % 2 ? 'male' : 'female'),
      path: [[p[0], p[1]], [p[0] + d[0] * reach, p[1] + d[1] * reach]], shadow_proxy: ent?.shell ?? null, light: null,
      lens_deg: null, plate_asset_id: null, floor_y: null, plate_camera_id: null, level: null, things: [], things_document_id: null, height_m: null, place_set: null,
      view_layer: (o as { view_layer?: string | null }).view_layer ?? null, scatter: null, repeat: null, surfaces: {}, paint: null, paint_words: {}, pieces: [], walls_open: false, curves: null, pieces_out: false, piece_of: null, ground: null, sky: null,
    } as StageObject)
    tracks[id] = action ? [{ id: `${id}~walk`, source: action, start, trim_in: 0, trim_out: null, loops: 0, speed: Math.round(speed * 100) / 100, blend_in: 0, blend_out: 0,
      in_place: false, foot_lock: spec.foot_lock ?? true, ground: true, follow_ground: spec.follow_ground ?? true, mirror: false, path: true, length: 0, parts: null, row: 0, lies: 'instead', strength: 1, hands: false, keys: [] }] : []
  }
  return { objects, tracks }
}

const seen = new WeakMap<StageDoc, StageDoc>()
/** The document with every scatter's instances in it (the scatter objects stay: they draw their area or path). The same document object
 *  gives the same expanded one (memoised), so a frame's sampling and a render's waits read one set of figures. */
export function expanded(doc: StageDoc): StageDoc {
  if (!doc.objects.some((o) => o.kind === 'scatter' || o.repeat || (o.pieces?.length && !o.pieces_out))) return doc
  const hit = seen.get(doc)
  if (hit) return hit
  const objects = [...doc.objects], tracks = { ...(doc.tracks ?? {}) }
  const pieces = doc.objects.flatMap((o) => (o.pieces?.length ? piecesOf(o) : []))       // PW3 (D275): a place's pieces stand with its set (pieces.ts)
  objects.push(...pieces.filter((o) => o.kind !== 'scatter'))
  const grounds = [...doc.objects, ...pieces].filter(isGround)                             // PW4: what is scattered stands on them
  for (const o of [...doc.objects, ...pieces.filter((x) => x.kind === 'scatter')]) {
    if (o.repeat) { objects.push(...copiesOf(o)); continue }        // PW1 (D272): a repeated thing's copies (repeat.ts)
    if (o.kind !== 'scatter') continue
    const made = instancesOf(o, doc, grounds)
    objects.push(...made.objects)
    Object.assign(tracks, made.tracks)
  }
  const out = { ...doc, objects, tracks } as StageDoc
  seen.set(doc, out)
  seen.set(out, out)
  return out
}
