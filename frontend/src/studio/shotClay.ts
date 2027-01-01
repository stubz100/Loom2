// proto05 wave 4d (D304): the clay of a shot out of the clay of its keyframes, pure. Each keyframe's arrangement is laid over what the others
// gave (by the place, by the people in both, or as it is) and stands in the scene as keys at its moment: where the camera is, where everybody
// stands and in what pose. What is the same everywhere gets no key. The same is done for one keyframe again when its clay was changed.
import type { components } from '../api/schema'
import type { StageDoc, StageObject } from '../api/types'
import { keyframesOf, sampleCamera, sampleObject, withKey, withoutKey, type CameraKey, type Keyframes, type ObjectKey } from '../suites/stage/anim'
import { CALM } from '../suites/stage/calm'
import { matrixOf, transformOf } from '../suites/stage/held'
import type { PropKey } from '../suites/stage/propKeys'
import { effectiveJoints, keyedPose, newId, removedFrom } from '../suites/stage/stageStore'

type S = components['schemas']
export type FromKeyframes = S['FromKeyframes-Output']
export type Taken = S['Taken-Output']
/** What the author sets about it. */
export type Making = Pick<FromKeyframes, 'line_up' | 'ease' | 'others' | 'walls'>
type Transform = StageObject['transform']
/** How an arrangement is laid over the scene: turned about the upright (degrees), then moved. */
export interface Laid { lined: Taken['lined']; turn: number; move: number[] }

const rad = (d: number) => (d * Math.PI) / 180
const tidy = (n: number, places = 4) => +n.toFixed(places) + 0
/** Turned about the upright, then moved. */
export function put(p: number[], l: Pick<Laid, 'turn' | 'move'>): number[] {
  const c = Math.cos(rad(l.turn)), s = Math.sin(rad(l.turn))
  return [p[0] * c + p[2] * s + l.move[0], p[1] + l.move[1], -p[0] * s + p[2] * c + l.move[2]].map((n) => tidy(n))
}
const turned = (t: Transform, l: Laid): Transform => (l.turn || l.move.some(Boolean)
  ? transformOf(matrixOf({ pos: l.move, rot: [0, l.turn, 0], scale: [1, 1, 1] }).multiply(matrixOf(t))) : t)
/** Everything in it that is a point of the floor or the room goes along. */
const over = (o: StageObject, l: Laid): StageObject => {
  const flat = (ps: number[][] | null | undefined) => ps?.map(([x, z]) => { const p = put([x, 0, z], l); return [p[0], p[2]] })
  return { ...o, transform: turned(o.transform, l), ...(o.path ? { path: flat(o.path) } : {}), ...(o.light ? { light: { ...o.light, target: put(o.light.target, l) } } : {}),
    ...(o.scatter ? { scatter: { ...o.scatter, points: flat(o.scatter.points)! } } : {}) } as StageObject
}

/** There whatever the keyframes say, and standing still: the place, the ground, the sky, the lights, what is strewn about. */
const always = (o: StageObject): boolean => o.kind === 'set' || o.kind === 'light' || o.kind === 'scatter' || !!o.ground || !!o.sky
const sort = (o: StageObject): string => (o.ground ? 'ground' : o.sky ? 'sky' : o.kind)
/** The same person or thing: the same member of the cast, or the same thing by the same name. */
const same = (a: StageObject, b: StageObject): boolean => sort(a) === sort(b) && (a.parent_joint ?? null) === (b.parent_joint ?? null)
  && (a.profile_id || b.profile_id ? a.profile_id === b.profile_id : always(a) && a.kind !== 'light' && a.kind !== 'scatter' ? true : a.name === b.name && (a.asset_id ?? null) === (b.asset_id ?? null) && (a.preset ?? null) === (b.preset ?? null))

interface State { transform: Transform; pose: ObjectKey['pose'] }
const stateOf = (o: StageObject): State => ({ transform: o.transform, pose: o.kind === 'mannequin' && o.pose ? { ...keyedPose(o.pose)!, joints: effectiveJoints(o) } : null })
const near = (a: unknown, b: unknown): boolean => {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-3
  if (a == null || b == null || typeof a !== 'object' || typeof b !== 'object') return (a ?? null) === (b ?? null)
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => near(x[k], y[k]))
}

/** How `arr` lies over the scene. `which`: which of its things is which in the scene; `at`: the moments of what is taken already. */
export function lineUp(want: FromKeyframes['line_up'], doc: StageDoc, arr: StageDoc, which: Record<string, string>, frame: number, others: { t: Taken; frame: number }[]): Laid {
  const none: Laid = { lined: 'as_is', turn: 0, move: [0, 0, 0] }
  if (!others.length || want === 'as_is') return none
  const copied = others.find(({ t }) => arr.objects.some((o) => o.id in t.things && !o.parent))
  if (want === 'auto' && copied) return { lined: 'same', turn: copied.t.turn, move: copied.t.move }                          // a copy: it stands where the other one was laid
  const its = (id: string) => doc.objects.find((o) => o.id === which[id])
  const place = arr.objects.find((o) => o.kind === 'set' && !!its(o.id))
  if (want !== 'people' && place) {
    const m = matrixOf({ ...its(place.id)!.transform, scale: [1, 1, 1] }).multiply(matrixOf({ ...place.transform, scale: [1, 1, 1] }).invert()), e = m.elements
    return { lined: 'place', turn: tidy((Math.atan2(e[8], e[10]) * 180) / Math.PI), move: [e[12], e[13], e[14]].map((n) => tidy(n)) }
  }
  if (want === 'place') return none
  const keys = keyframesOf(doc).objects, by = [...others].sort((a, b) => Math.abs(a.frame - frame) - Math.abs(b.frame - frame))
  const both = arr.objects.filter((o) => o.kind === 'mannequin' && !o.parent && o.visible).flatMap((o) => {
    const x = its(o.id), then = by.find(({ t }) => Object.values(t.things).includes(which[o.id]))
    return x && then ? [{ here: o.transform.pos, there: sampleObject(x, keys[x.id], then.frame).transform.pos }] : []
  })
  if (!both.length) return none
  const mid = (ps: number[][]) => [0, 1, 2].map((i) => ps.reduce((n, p) => n + p[i], 0) / ps.length), h = mid(both.map((b) => b.here)), t = mid(both.map((b) => b.there))
  let c = 0, s = 0                                                                                                              // two or more: turned so that they stand as nearly as they can where they stood
  if (both.length > 1) for (const b of both) { const [qx, , qz] = b.here.map((n, i) => n - h[i]), [px, , pz] = b.there.map((n, i) => n - t[i]); c += px * qx + pz * qz; s += px * qz - pz * qx }
  const turn = Math.hypot(c, s) > 1e-6 ? tidy((Math.atan2(s, c) * 180) / Math.PI) : 0, m = put(h, { turn, move: [0, 0, 0] })
  return { lined: 'people', turn, move: [tidy(t[0] - m[0]), 0, tidy(t[2] - m[2])] }
}

/** Which thing of the arrangement is which of the scene: as when it was taken before, as in a copy, or by who and what it is. */
function whichIs(doc: StageDoc, arr: StageDoc, taken: Taken[], old: Taken | undefined): Record<string, string> {
  const out: Record<string, string> = {}, used = new Set<string>()
  const fits = (o: StageObject, id: string | undefined) => { const x = doc.objects.find((y) => y.id === id)
    return x && !used.has(x.id) && (o.parent ? out[o.parent] === x.parent : !x.parent) && sort(o) === sort(x) && (o.parent_joint ?? null) === (x.parent_joint ?? null) && (o.profile_id ?? null) === (x.profile_id ?? null) ? x.id : null }
  const parents = parentsFirst(arr.objects.filter((o) => o.visible))
  for (const known of [old, ...taken]) for (const o of parents) { const id = known && !out[o.id] ? fits(o, known.things[o.id]) : null; if (id) { out[o.id] = id; used.add(id) } }
  for (const o of parents) if (!out[o.id]) { const x = doc.objects.find((y) => same(o, y) && fits(o, y.id)); if (x) { out[o.id] = x.id; used.add(x.id) } }
  return out
}
function parentsFirst(objects: StageObject[]): StageObject[] {
  const by = new Map(objects.map((o) => [o.id, o])), depth = (o: StageObject): number => { let n = 0; for (let p = o.parent && by.get(o.parent); p && n < 99; p = p.parent ? by.get(p.parent) : undefined) n++; return n }
  return objects.filter((o) => !o.parent || by.has(o.parent)).map((o) => ({ o, d: depth(o) })).sort((a, b) => a.d - b.d).map((x) => x.o)
}

/** The scene with one keyframe's clay in it, at its moment. What that keyframe gave before is replaced; everything else in the scene stays:
 *  what the author added, other keys, motions. `moments`: where the keyframes of the shot stand. */
export function takeIn(scene: StageDoc, moments: { keyframe: string; frame: number }[], keyframe: string, arr: StageDoc, how: Making): StageDoc {
  const at = new Map(moments.map((m) => [m.keyframe, m.frame])), frame = at.get(keyframe)
  if (frame === undefined) return scene
  const had = scene.from_keyframes?.taken ?? [], old = had.find((t) => t.keyframe === keyframe), rest = had.filter((t) => t.keyframe !== keyframe && at.has(t.keyframe))
  const others = rest.map((t) => ({ t, frame: at.get(t.keyframe)! })), which = whichIs(scene, arr, rest, old), laid = lineUp(how.line_up, scene, arr, which, frame, others)
  const k = keyframesOf(scene), keys: Keyframes = { ...k, camera: { ...k.camera }, objects: { ...k.objects } }
  const key = (s: State, f: number): ObjectKey => ({ frame: f, ease: how.ease, transform: s.transform, pose: s.pose })
  let objects = [...scene.objects]

  // the camera
  const seen = arr.cameras.find((c) => c.id === arr.active_camera) ?? arr.cameras[0], cam = scene.cameras.find((c) => c.id === scene.active_camera) ?? scene.cameras[0]
  let cameras = scene.cameras
  if (seen && cam) {
    const now = { pos: put(seen.pos, laid), target: put(seen.target, laid), focal_mm: seen.focal_mm }, was = { pos: cam.pos, target: cam.target, focal_mm: cam.focal_mm }, own = withoutKey(keys.camera[cam.id], frame)
    const row = (s: typeof now, f: number): CameraKey => ({ frame: f, ease: how.ease, ...s })
    if (!others.length && !own.length) { cameras = cameras.map((c) => (c.id === cam.id ? { ...c, ...now, roll: seen.roll, sensor_mm: seen.sensor_mm } : c)); delete keys.camera[cam.id] }
    else if (own.length || !near(was, now)) keys.camera[cam.id] = withKey(own.length ? own : others.reduce<CameraKey[]>((ks, o) => withKey(ks, row(was, o.frame)), []), row(now, frame))
    else delete keys.camera[cam.id]
  }

  // everybody and everything
  const things: Record<string, string> = {}
  for (const o of parentsFirst(arr.objects.filter((x) => x.visible))) {
    const moved = o.parent ? o : over(o, laid), x = objects.find((y) => y.id === which[o.id])
    if (!x) {
      const id = objects.some((y) => y.id === o.id) ? newId(o.kind === 'mannequin' ? 'fig' : o.kind) : o.id
      things[o.id] = id
      objects.push({ ...moved, ...(o.place_set && how.walls === 'open' ? { walls_open: true } : {}), ...(o.kind === 'mannequin' && !o.curves ? { curves: { ...CALM } } : {}), id, parent: o.parent ? things[o.parent] ?? null : null, view_layer: null } as StageObject)
      continue
    }
    things[o.id] = x.id
    if (always(o)) continue
    const now = stateOf(moved), was = stateOf(x), own = withoutKey(keys.objects[x.id], frame), there = others.filter(({ t }) => Object.values(t.things).includes(x.id))
    if (!own.length && (!there.length || near(was, now))) {
      delete keys.objects[x.id]
      if (!there.length) objects = objects.map((y) => (y.id === x.id ? { ...y, ...now, pose: now.pose ? { ...y.pose, ...now.pose } : y.pose } as StageObject : y))
    } else keys.objects[x.id] = withKey(own.length ? own : there.reduce<ObjectKey[]>((ks, t) => withKey(ks, key(was, t.frame)), []), key(now, frame))
  }
  // a hand on a thing, a look at somebody: by the names they have here
  const named = <P extends StageObject['pose'] | ObjectKey['pose']>(p: P): P => (!p ? p : { ...p,
    contacts: Object.fromEntries(Object.entries(p.contacts ?? {}).map(([e, c]) => [e, c && things[c.object_id] ? { ...c, object_id: things[c.object_id] } : c])),
    gaze: p.gaze?.object_id && things[p.gaze.object_id] ? { ...p.gaze, object_id: things[p.gaze.object_id] } : p.gaze ?? null } as P)
  const mine = new Set(Object.values(things))
  objects = objects.map((o) => (mine.has(o.id) && o.pose && (!scene.objects.some((x) => x.id === o.id) || !keys.objects[o.id]) ? { ...o, pose: named(o.pose) } : o))
  for (const id of mine) if (keys.objects[id]) keys.objects[id] = keys.objects[id].map((x) => (x.frame === frame ? { ...x, pose: named(x.pose) } : x))

  // who is there when
  const taken: Taken[] = [...rest, { keyframe, arrangement: arr.id, revision: arr.revision ?? 0, ...laid, things }].sort((a, b) => at.get(a.keyframe)! - at.get(b.keyframe)!)
  const props = { ...keys.props }, times = new Set(taken.map((t) => at.get(t.keyframe)!)), all = new Set(taken.flatMap((t) => Object.values(t.things)))
  for (const o of objects) {
    if (always(o) || !all.has(o.id)) continue
    const own = ((props[o.id]?.visible ?? []) as PropKey[]).filter((x) => !times.has(x.frame)), row = taken.map((t) => ({ frame: at.get(t.keyframe)!, value: Object.values(t.things).includes(o.id) }))
    const said: PropKey[] = how.others === 'throughout' || row.every((x) => x.value) ? [] : row.filter((x, i) => !i || x.value !== row[i - 1].value).map((x) => ({ ...x, ease: 'hold' }))
    const { visible: _gone, ...more } = props[o.id] ?? {}, now = [...own, ...said].sort((a, b) => a.frame - b.frame)
    if (now.length) props[o.id] = { ...more, visible: now }
    else if (Object.keys(more).length) props[o.id] = more
    else delete props[o.id]
  }
  let doc = { ...scene, objects, cameras, ambient: rest.length || old ? scene.ambient : arr.ambient ?? scene.ambient, keyframes: { ...keys, props }, from_keyframes: { ...how, taken } } as unknown as StageDoc
  for (const id of Object.values(old?.things ?? {})) if (!all.has(id) && !(doc.tracks?.[id] ?? []).length) doc = removedFrom(doc, id)          // only this one had them, and it has them no more
  return doc
}

/** The scene out of all of them, one after the other in the order of the shot. `blank`: an empty floor with a camera. */
export const outOf = (blank: StageDoc, moments: { keyframe: string; frame: number }[], clays: Record<string, StageDoc>, how: Making): StageDoc =>
  moments.reduce((d, m) => (clays[m.keyframe] ? takeIn(d, moments, m.keyframe, clays[m.keyframe], how) : d), blank)

/** How the clay of a keyframe stands to the shot's: `none`: it has no clay; `out`: it is not in it; `changed`: it was changed since; `in`: it is in it. */
export type Standing = 'none' | 'out' | 'changed' | 'in'
export function standing(taken: Taken | undefined, arrangement: string | null | undefined, revision: number | undefined): Standing {
  if (!arrangement) return 'none'
  return !taken ? 'out' : taken.arrangement !== arrangement || taken.revision !== (revision ?? taken.revision) ? 'changed' : 'in'
}
/** What the camera sees at a frame, for a line about it. */
export const lensAt = (d: StageDoc, frame: number): number => { const c = d.cameras.find((x) => x.id === d.active_camera) ?? d.cameras[0]; return c ? Math.round(sampleCamera(c, keyframesOf(d).camera[c.id], frame).focal_mm) : 0 }
