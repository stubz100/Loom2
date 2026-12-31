// proto05 wave 3 (D300, step 3e): a picture cast onto a place — a keyframe's, from its arrangement's camera, onto the walls and the ground of
// the place's set and onto its pieces, without whoever stands in it. It is kept with the place's version, so every keyframe the place stands in
// shows it. Everything is worked out in the place's own frame on the hidden engine: no job. What was cast can be taken off again, one by one
// (a surface keeps what it showed before the first), and all of it made again after the place was changed.
import * as THREE from 'three'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { api, fetchRead, http, sha256Hex, unwrap } from '../../api/client'
import type { Profile, StageDoc, StageObject } from '../../api/types'
import { useSession } from '../../store/session'
import { blocksReady } from '../stage/blocks'
import { cameraIn, cameraOf, memberAlone } from '../stage/clayPicture'
import { withHidden } from '../stage/headless'
import { placeOf, savePieces } from '../stage/placePieces'
import { setFaces, type Face, type PlaceSetDoc } from '../stage/placeSet'
import { castsOf, laid, loadImage, quad, shownNow, takesCast, targetsOf, type Bake, type Reach, type SurfaceCast, type Target } from '../stage/project'
import { sourceCamera, type SourceCam } from '../stage/setOverlay'
import type { Cast } from '../stage/shapeBake'
import { facePixels, type Layout } from '../stage/shapeParts'
import { SURFACE_START, surfaceOf, underOf, type BlockFace, type Surface } from '../stage/surface'
import { saveSetOf } from './setBuilder'
import { useStory } from './storyStore'

type Version = Profile['versions'][number]
type PlaceSet = NonNullable<Version['place_set']>
type Surfaces = Record<string, Surface>

/** Every setting of a cast (D269). `margin`: how far what is left out reaches past its outline, per cent of the picture's width. */
export interface PlaceCastSettings { onto: 'both' | 'set' | 'pieces'; outlines: boolean; standing: boolean; margin: number; reach: Reach; angle: number; texel: number; max: number; layout: 'auto' | Layout; lit: boolean }
export const PLACE_CAST: PlaceCastSettings = { onto: 'both', outlines: true, standing: true, margin: 1, reach: 'seen', angle: 85, texel: 0.01, max: 4096, layout: 'auto', lit: false }
export const usePlaceCast = create<PlaceCastSettings & { busy: string | null }>()(persist(() => ({ ...PLACE_CAST, busy: null as string | null }),
  { name: 'loom2.studio.placeCast', partialize: ({ busy: _b, ...s }) => s as never }))

const toast = useSession.getState().toast
const say = (busy: string | null) => usePlaceCast.setState({ busy })
const says = (e: unknown) => String((e as { detail?: string }).detail ?? (e as Error).message ?? e)

// ---- what is left out ----------------------------------------------------------------------------------------------------------------------
/** A picture as the camera sees it: the part a framing shows, in shares of the picture (its top left, its width and height). */
export interface Part { x: number; y: number; width: number; height: number }
export const WHOLE: Part = { x: 0, y: 0, width: 1, height: 1 }
/** Every marked place made wider by `r` pixels each way. */
export function grow(marks: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (r < 1) return marks
  const along = (from: Uint8Array, n: number, lines: number, at: (line: number, i: number) => number) => {
    const to = new Uint8Array(from.length)
    for (let line = 0; line < lines; line++) {
      let until = -1                                                          // marked up to here, going on from the last mark
      for (let i = 0; i < n + r; i++) { if (i < n && from[at(line, i)]) until = i + 2 * r; const k = i - r; if (k >= 0 && k < n && i <= until) to[at(line, k)] = 1 }
    }
    return to
  }
  return along(along(marks, w, h, (y, x) => y * w + x), h, w, (x, y) => y * w + x)
}
/** Whether an id is the place's own: itself, one of its pieces, a copy of one. */
export const ofPlace = (id: string, place: string): boolean => id === place || id.startsWith(`${place}~`)
/** Where a mask pass shows something that is not the place: its colours, by the legend. A blend at an edge counts as nothing; the margin has it. */
export function othersIn(px: Uint8ClampedArray, legend: Record<string, string>, place: string): Uint8Array {
  const out = new Uint8Array(px.length / 4), not = new Set(Object.entries(legend).filter(([, id]) => !ofPlace(id, place)).map(([hex]) => parseInt(hex.slice(1), 16)))
  if (not.size) for (let i = 0; i < out.length; i++) if (not.has((px[i * 4] << 16) | (px[i * 4 + 1] << 8) | px[i * 4 + 2])) out[i] = 1
  return out
}

const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', { willReadFrequently: true })!] as const }
const png = (c: HTMLCanvasElement) => new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('it could not be drawn'))), 'image/png'))
const keep = async (b: Blob) => { const sha = await sha256Hex(await b.arrayBuffer()); await api.putBlob(sha, b); return sha }
/** Somebody's outline in a picture, as a picture of its size, white where they are; null: they have none. */
async function outlineOf(picture: string, who: string): Promise<HTMLCanvasElement | null> {
  const b = useSession.getState().backend!, res = await fetchRead(`http://${b.host}:${b.port}/cast/pictures/${picture}/who/${encodeURIComponent(who)}/outline`, { headers: { 'X-Loom-Token': b.token } })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`an outline was not read (${res.status})`)
  const w = Number(res.headers.get('x-loom-width')), h = Number(res.headers.get('x-loom-height')), grey = new Uint8Array(await res.arrayBuffer()), [c, g] = canvas(w, h), px = g.createImageData(w, h)
  for (let i = 0; i < grey.length; i++) { px.data.fill(255, i * 4, i * 4 + 3); px.data[i * 4 + 3] = grey[i] }
  g.putImageData(px, 0, 0)
  return c
}

/** What is cast, and from where: a picture, the part of it the camera sees, who has an outline in it, and the arrangement the place stands in. */
export interface CastFrom { picture: string; part: Part; who: string[]; doc: StageDoc; place: StageObject; camera: string | null }
const SIDE = 1280
/** The picture as the camera sees it with what is left out of it marked (`marks`, one byte a pixel). */
export async function leftOut(f: CastFrom, s: Pick<PlaceCastSettings, 'outlines' | 'standing' | 'margin'>): Promise<{ marks: Uint8Array; w: number; h: number }> {
  const aspect = f.doc.size.w / f.doc.size.h, w = aspect >= 1 ? SIDE : Math.round(SIDE * aspect), h = aspect >= 1 ? Math.round(SIDE / aspect) : SIDE, marks = new Uint8Array(w * h)
  if (s.outlines && f.who.length) {
    const [, g] = canvas(w, h)
    for (const c of await Promise.all(f.who.map((id) => outlineOf(f.picture, id)))) if (c) g.drawImage(c, (-f.part.x / f.part.width) * w, (-f.part.y / f.part.height) * h, w / f.part.width, h / f.part.height)
    const px = g.getImageData(0, 0, w, h).data
    for (let i = 0; i < marks.length; i++) if (px[i * 4 + 3] >= 128) marks[i] = 1
  }
  const cam = cameraOf(f.doc, f.camera)
  if (s.standing && cam && f.doc.objects.some((o) => o.id !== f.place.id && o.visible)) {
    await blocksReady(f.doc)
    const { blobs, legend } = await withHidden((e) => e.renderPasses(cam, w, h, f.doc, 0)), [, g] = canvas(w, h), bmp = await createImageBitmap(blobs.mask, { colorSpaceConversion: 'none' })
    g.drawImage(bmp, 0, 0)
    othersIn(g.getImageData(0, 0, w, h).data, legend, f.place.id).forEach((x, i) => { if (x) marks[i] = 1 })
  }
  return { marks: marks.includes(1) ? grow(marks, w, h, Math.round((s.margin / 100) * w)) : marks, w, h }
}

/** The picture to be cast, kept with the place: the part the camera sees, clear where somebody is left out. The whole picture with nobody left out is itself. */
async function prepared(f: CastFrom, s: PlaceCastSettings, pid: string, vid: string): Promise<{ id: string; share: number }> {
  const { marks, w, h } = await leftOut(f, s), some = marks.reduce((n, x) => n + x, 0), whole = f.part.x === 0 && f.part.y === 0 && f.part.width === 1 && Math.abs(f.part.height - 1) < 1e-3
  if (!some && whole) return { id: f.picture, share: 0 }
  let holes: string | null = null
  if (some) {
    const [c, g] = canvas(w, h), px = g.createImageData(w, h)
    marks.forEach((x, i) => { px.data.fill(x ? 255 : 0, i * 4, i * 4 + 3); px.data[i * 4 + 3] = 255 })
    g.putImageData(px, 0, 0); holes = await keep(await png(c))
  }
  const a = await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/cast-picture', { params: { path: { pid, vid } }, body: { asset_id: f.picture, box: whole ? null : [f.part.x, f.part.y, f.part.width, f.part.height], holes } }))
  return { id: a.id, share: some / marks.length }
}

// ---- what it is cast on ----------------------------------------------------------------------------------------------------------------------
/** One surface of a place: a face of its set (`piece` null), or a piece's face (a model's and a ground's whole). */
export interface Spot { piece: string | null; face: string }
const spotKey = (s: Spot) => `${s.piece ?? ''}/${s.face}`
/** Whether any of a face lies in the camera's picture, on the side it looks at (its hidden parts are not looked for). */
export function inSight(f: Face, cam: THREE.PerspectiveCamera, towards: boolean): boolean {
  const n = new THREE.Vector3().crossVectors(f.u, f.v)
  if (towards && n.dot(cam.position.clone().sub(f.origin)) <= 0) return false
  const m = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse), c = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => { const p = f.origin.clone().addScaledVector(f.u, a * f.w).addScaledVector(f.v, b * f.h); return new THREE.Vector4(p.x, p.y, p.z, 1).applyMatrix4(m) })
  return ([(p) => p.x + p.w, (p) => p.w - p.x, (p) => p.y + p.w, (p) => p.w - p.y, (p) => p.w - 1e-6] as ((p: THREE.Vector4) => number)[]).every((side) => c.some((p) => side(p) > 0))
}
/** What a face of the set shows of itself, without a surface: its own picture where it has one, else clay. */
function ownPicture(ps: PlaceSet, id: string): Surface | null {
  const f = ps.faces.find((x) => x.id === id)
  return f?.texture_asset_id && (f.filled || f.seen !== 0) ? { ...SURFACE_START, kind: 'painted', colour: '#ffffff', asset_id: f.texture_asset_id, texel_m: f.texel_m, lit: false } : null
}
async function faceTarget(ps: PlaceSet, f: Face, pr: Bake): Promise<Target> {
  const now = ps.surfaces?.[f.id] ?? ownPicture(ps, f.id), { px, texel } = facePixels(f.w, f.h, Math.min(pr.texel, now?.texel_m ?? 1), pr.max)       // never coarser than what is there
  return { face: f.id, parts: [{ geometry: laid(quad(f)), ...await shownNow(now, f.w, f.h) }], px, texel, grow: false, layout: 'own' }
}
/** The place's own clay in its own frame, with its surfaces as given. */
const clayOf = (doc: StageDoc): StageObject => doc.objects[0]
const castable = (o: StageObject): StageObject[] => (o.pieces ?? []).filter((p) => p.visible && takesCast(p) && !p.repeat)

/** The surfaces before, and what they are now: a version's own set and pieces. */
export interface Was { set: Surfaces | null; pieces: Record<string, Surfaces> }
export const surfacesOf = (v: Version): Was => ({ set: v.place_set ? (v.place_set.surfaces ?? {}) as Surfaces : null, pieces: Object.fromEntries((v.pieces ?? []).map((p) => [p.id, (p.surfaces ?? {}) as Surfaces])) })
/** Written with the version: the set's, then the pieces'. */
async function write(pid: string, vid: string, next: Was): Promise<boolean> {
  const v = useStory.getState().profiles.find((p) => p.id === pid)?.versions.find((x) => x.id === vid), was = v && surfacesOf(v), other = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b)
  if (!was) return false
  if (next.set && other(next.set, was.set) && !(await saveSetOf(pid, vid, (cur) => ({ ...cur, surfaces: next.set! })))) return false
  if (Object.entries(next.pieces).some(([id, s]) => was.pieces[id] && other(s, was.pieces[id]))) return savePieces(pid, vid, (cur) => cur.map((p) => (next.pieces[p.id] ? { ...p, surfaces: next.pieces[p.id] } : p)))
  return true
}

type Baked = Spot & { t: Target; blob: Blob; reached: number }
async function bake(todo: (Spot & { t: Target; casts: Cast[] })[]): Promise<Baked[]> {
  const { bakeShape } = await import('../stage/shapeBake'), out: Baked[] = []
  for (const [i, { casts, ...x }] of todo.entries()) {
    say(`casting ${i + 1} of ${todo.length} …`)
    const b = await bakeShape(x.t.parts, casts, x.t.px, 'keep', x.t.grow)
    out.push({ ...x, blob: b.texture, reached: b.reached })
  }
  return out
}
async function store(pid: string, vid: string, source: string, done: Baked[]): Promise<Map<string, string>> {
  const faces = []
  for (const b of done) faces.push({ piece: b.piece, face: b.face, image: await keep(b.blob), texel_m: b.t.texel })
  const { pictures } = await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/surface-bake', { params: { path: { pid, vid } }, body: { source_asset_id: source, faces } }))
  return new Map(done.map((b, i) => [spotKey(b), pictures[i]]))
}
const surfaceNow = (o: StageObject, s: Spot): Surface | null => { if (!s.piece) return (o.place_set?.surfaces?.[s.face] as Surface | undefined) ?? null
  const p = o.pieces?.find((x) => x.id === s.piece); return !p ? null : p.kind === 'mesh' ? p.surfaces?.all ?? null : surfaceOf(p.surfaces, s.face as BlockFace) }
const modelOf = (o: StageObject, s: Spot): string | null => { const p = o.pieces?.find((x) => x.id === s.piece); return p?.kind === 'mesh' ? p.asset_id ?? null : null }
/** The casts of a surface that are the place's own; one that was cast on in a scene before it was a piece has that as what lies under them. */
export function chainOf(s: Surface | null): { casts: SurfaceCast[]; under: Surface | null } {
  const casts = s?.kind === 'projected' ? castsOf(s) : []
  if (!s || casts.every((c) => c.in_place)) return { casts, under: underOf(s) }
  return { casts: [], under: { ...s, kind: 'painted', casts: [], source_asset_id: null, camera: null, under: null } }
}
const surface = (t: Target, id: string, casts: SurfaceCast[], under: Surface | null, lit: boolean, model: string | null): Surface => { const last = casts.at(-1)!
  return { ...SURFACE_START, kind: 'projected', colour: '#ffffff', asset_id: id, lit, source_asset_id: last.source_asset_id, camera: last.camera, texel_m: t.texel, casts: casts.slice(-40), under, layout: t.layout, model_asset_id: model } }
const put = (w: Was, s: Spot, to: Surface | null): void => { const at = s.piece ? (w.pieces[s.piece] ??= {}) : (w.set ??= {}); if (to) at[s.face] = to; else delete at[s.face] }
const copy = (w: Was): Was => structuredClone(w)

/** The place, when it can be changed; why not is said. */
function openPlace(pid: string, vid: string): { p: Profile; v: Version } | null {
  const p = useStory.getState().profiles.find((x) => x.id === pid), v = p?.versions.find((x) => x.id === vid)
  if (!p || !v) return null
  if (v.state === 'open') return { p, v }
  toast(`The look of this version of ${p.name} is fixed: make a new version to cast on it`, 'info')
  return null
}
const undo = (pid: string, vid: string, was: Was) => ({ label: 'Undo', run: () => void write(pid, vid, was) })

/** *Cast it*. True: it lies on something. */
export async function castOnPlace(f: CastFrom, s: PlaceCastSettings = usePlaceCast.getState()): Promise<boolean> {
  const at = placeOf(f.place), open = at && openPlace(at.pid, at.vid), cam = cameraOf(f.doc, f.camera)
  if (!at || !open || usePlaceCast.getState().busy) return false
  if (!cam) { toast('The arrangement has no camera to cast from', 'info'); return false }
  const camera = cameraIn(cam, f.place)
  if (!camera) { toast(`${open.p.name} is stretched here: give it one size in every direction to cast on it`, 'info'); return false }
  say('reading the picture …')
  try {
    const pic = await prepared(f, s, at.pid, at.vid), picture = await loadImage(pic.id), eye = sourceCamera(camera, picture.naturalWidth / picture.naturalHeight), towards = s.reach !== 'all'
    const doc = await memberAlone(at.pid, at.vid)
    if (!doc) throw new Error('it has no clay yet')
    const cast: SurfaceCast = { source_asset_id: pic.id, camera, reach: s.reach, angle_deg: s.angle, behind: [], in_place: true }, place = clayOf(doc), ps = place.place_set as PlaceSet | undefined
    const { spots, occluders } = await withHidden((e) => e.standing(doc, async () => {
      const found: (Spot & { t: Target })[] = []
      if (s.onto !== 'pieces' && ps) for (const x of setFaces(ps as PlaceSetDoc)) if (inSight(x, eye, towards)) found.push({ piece: null, face: x.id, t: await faceTarget(ps, x, s) })
      if (s.onto !== 'set') for (const o of castable(place)) for (const t of await targetsOf(place.pieces!, o, s, (id) => e.drawnModel(`${place.id}~p${id}`), (x) => inSight(x, eye, towards))) found.push({ piece: o.id, face: t.face, t })
      return { spots: found, occluders: s.reach === 'seen' ? e.solidsFrom(camera.pos) : [] }
    }))
    const done = (await bake(spots.map((x) => ({ ...x, casts: [{ picture, cam: camera, reach: s.reach, angle: s.angle, occluders }] })))).filter((b) => b.reached > 0)
    if (!done.length) { toast(`The picture reaches nothing of ${open.p.name}: is the camera where the picture was seen from?`, 'info'); return false }
    say('keeping it …')
    const ids = await store(at.pid, at.vid, pic.id, done), was = surfacesOf(open.v), next = copy(was)
    for (const b of done) { const c = chainOf(surfaceNow(place, b)); put(next, b, surface(b.t, ids.get(spotKey(b))!, [...c.casts, cast], c.under, s.lit, modelOf(place, b))) }
    if (!(await write(at.pid, at.vid, next))) return false
    toast(`The picture lies on ${open.p.name}${pic.share ? `, without who stands in it` : ''}`, 'success', undo(at.pid, at.vid, was))
    return true
  } catch (e) { toast(`Not cast: ${says(e)}`, 'error'); return false } finally { say(null) }
}

// ---- what was cast on it -----------------------------------------------------------------------------------------------------------------------
/** One picture that was cast on the place, and every surface it lies on. */
export interface CastOn { key: string; picture: string; camera: SourceCam; on: Spot[] }
export const castKey = (c: Pick<SurfaceCast, 'source_asset_id' | 'camera'>): string => JSON.stringify([c.source_asset_id, c.camera.pos, c.camera.target, c.camera.roll, c.camera.focal_mm])
/** Newest first. */
export function castsOn(v: Version): CastOn[] {
  const all = new Map<string, CastOn>(), was = surfacesOf(v), spots: [Spot, Surface][] = [...Object.entries(was.set ?? {}).map(([face, s]) => [{ piece: null, face }, s] as [Spot, Surface]),
    ...Object.entries(was.pieces).flatMap(([piece, ss]) => Object.entries(ss).map(([face, s]) => [{ piece, face }, s] as [Spot, Surface]))]
  for (const [spot, s] of spots) for (const c of chainOf(s).casts) { const k = castKey(c), x = all.get(k) ?? { key: k, picture: c.source_asset_id, camera: c.camera as SourceCam, on: [] }; x.on.push(spot); all.delete(k); all.set(k, x) }
  return [...all.values()].reverse()
}
/** Every surface with a cast that `wants` names baked anew from what lies under it, with the casts that stay. */
async function anew(pid: string, vid: string, wants: (casts: SurfaceCast[]) => boolean, stays: (c: SurfaceCast) => boolean): Promise<Was | null> {
  const open = openPlace(pid, vid)
  if (!open || usePlaceCast.getState().busy) return null
  const was = surfacesOf(open.v), next = copy(was), s = usePlaceCast.getState(), todo: (Spot & { casts: SurfaceCast[]; was: Surface })[] = []
  for (const [piece, ss] of [[null, was.set ?? {}], ...Object.entries(was.pieces)] as [string | null, Surfaces][]) for (const [face, x] of Object.entries(ss)) {
    const c = chainOf(x)
    if (!c.casts.length || !wants(c.casts)) continue
    const of = piece ? was.pieces[piece] : {}, same = !!c.under && face !== 'all' && JSON.stringify(c.under) === JSON.stringify(underOf(of.all))      // it showed what all its faces show
    put(next, { piece, face }, same ? null : c.under)
    const left = c.casts.filter(stays)
    if (left.length) todo.push({ piece, face, casts: left, was: x })
  }
  say('reading the pictures …')
  try {
    if (todo.length) {
      const doc = await memberAlone(pid, vid)
      if (!doc) throw new Error('it has no clay yet')
      const o = clayOf(doc), bare = { ...o, place_set: o.place_set ? { ...o.place_set, surfaces: next.set ?? {} } : o.place_set, pieces: o.pieces?.map((p) => ({ ...p, surfaces: next.pieces[p.id] ?? p.surfaces })) } as StageObject, ps = bare.place_set as PlaceSet | undefined
      const pictures = new Map(await Promise.all([...new Set(todo.flatMap((x) => x.casts.map((c) => c.source_asset_id)))].map(async (id) => [id, await loadImage(id)] as const)))
      const { spots, hidden } = await withHidden((e) => e.standing({ ...doc, objects: [bare] }, async () => {
        const found: (typeof todo[number] & { t: Target })[] = [], hide = new Map<string, THREE.BufferGeometry[]>(), faces = ps ? setFaces(ps as PlaceSetDoc) : []
        for (const x of todo) {
          const pr: Bake = { texel: Math.min(s.texel, x.was.texel_m ?? 1), max: s.max, layout: x.was.layout }, p = x.piece ? bare.pieces?.find((y) => y.id === x.piece) : null, f = x.piece ? null : faces.find((y) => y.id === x.face)
          const t = f ? await faceTarget(ps!, f, pr) : p ? (await targetsOf(bare.pieces!, p, p.kind === 'mesh' && modelOf(bare, x) !== x.was.model_asset_id ? { ...pr, layout: s.layout } : pr, (id) => e.drawnModel(`${bare.id}~p${id}`), x.face)).find((y) => y.face === x.face) : undefined
          if (t) found.push({ ...x, t })                                                                       // a wall that is gone has nothing to cast on
          for (const c of x.casts) if (c.reach === 'seen') { const k = c.camera.pos.join(); if (!hide.has(k)) hide.set(k, e.solidsFrom(c.camera.pos)) }
        }
        return { spots: found, hidden: hide }
      }))
      const done = (await bake(spots.map(({ piece, face, t, casts }) => ({ piece, face, t, casts: casts.map((c) => ({ picture: pictures.get(c.source_asset_id)!, cam: c.camera as SourceCam, reach: c.reach, angle: c.angle_deg, occluders: c.reach === 'seen' ? hidden.get(c.camera.pos.join())! : [] })) })))).filter((b) => b.reached > 0)
      say('keeping it …')
      const ids = done.length ? await store(pid, vid, todo[0].casts.at(-1)!.source_asset_id, done) : new Map<string, string>()
      for (const b of done) { const x = spots.find((y) => spotKey(y) === spotKey(b))!; put(next, b, surface(b.t, ids.get(spotKey(b))!, x.casts, chainOf(x.was).under, x.was.lit, modelOf(bare, b))) }
    }
    return (await write(pid, vid, next)) ? was : null
  } catch (e) { toast(`Not changed: ${says(e)}`, 'error'); return null } finally { say(null) }
}
/** One picture off the place again: what lay under it comes back, the other casts stay. */
export async function takeOff(pid: string, vid: string, c: CastOn): Promise<void> {
  const was = await anew(pid, vid, (cs) => cs.some((x) => castKey(x) === c.key), (x) => castKey(x) !== c.key)
  if (was) toast('The picture is taken off', 'info', undo(pid, vid, was))
}
/** Every picture cast anew, on the place as it stands now. */
export async function makeAgain(pid: string, vid: string): Promise<void> {
  const was = await anew(pid, vid, () => true, () => true)
  if (was) toast('Every picture is cast on it again', 'success', undo(pid, vid, was))
}
