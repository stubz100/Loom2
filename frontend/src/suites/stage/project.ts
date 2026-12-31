// proto04_world PW2b (D273, D269), D283: a picture cast from a camera onto blocks' faces, a shaped ground or a 3D model and baked into them —
// the bookshop photo onto the shelf blocks standing where its shelves are, the street onto its ground, a label onto a bottle. Every setting is
// the author's (Properties' Project fold): the camera it is cast from, what it reaches, the texel, the largest side, what stays where it does
// not reach, how it lies on a model, lit or as the picture is. Baked on the CPU's side of the GPU queue (shapeBake.ts): no job. The bakes become
// Bin pictures (lineage surface-bake ← the picture) and the things' `projected` surfaces, which name every cast so they can be made again.
import * as THREE from 'three'
import { create } from 'zustand'
import { api, http, sha256Hex, unwrap } from '../../api/client'
import type { StageCamera, StageObject } from '../../api/types'
import { useSession } from '../../store/session'
import { cameraThrough } from './cameraThrough'
import { groundGeometry } from './ground'
import { matrixOf } from './held'
import type { Face } from './placeSet'
import type { Reach } from './shapeBake'
import { areas, bakeSide, facePixels, onPatches, ownLayout, patchColumns, triangles, worldGeometry, worldMatrix, type Layout, type ShapePart } from './shapeParts'
import { BOX_FACES, boxFaceSize, SURFACE_START, surfaceOf, tiling, underOf, type BlockFace, type Surface } from './surface'

export type { Reach }
export type SurfaceCast = Surface['casts'][number]

/** A unit box face's centre and its u, v directions (three's BoxGeometry UVs: u × v is the outward normal). */
const LOCAL: Record<BlockFace, { c: [number, number, number]; u: [number, number, number]; v: [number, number, number] }> = {
  right: { c: [0.5, 0, 0], u: [0, 0, -1], v: [0, 1, 0] }, left: { c: [-0.5, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  top: { c: [0, 0.5, 0], u: [1, 0, 0], v: [0, 0, -1] }, bottom: { c: [0, -0.5, 0], u: [1, 0, 0], v: [0, 0, 1] },
  front: { c: [0, 0, 0.5], u: [1, 0, 0], v: [0, 1, 0] }, back: { c: [0, 0, -0.5], u: [-1, 0, 0], v: [0, 1, 0] },
}

/** A block's six faces as world frames (origin at a corner, u and v along its sides, w × h metres), named by face; `m` its place in the world. */
export function blockFaces(m: THREE.Matrix4): Face[] {
  const at = m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.5, 0))      // the unit box stands on its foot
  return BOX_FACES.map((id) => {
    const l = LOCAL[id]
    const c = new THREE.Vector3(...l.c).applyMatrix4(at)
    const hu = new THREE.Vector3(...l.c).addScaledVector(new THREE.Vector3(...l.u), 0.5).applyMatrix4(at).sub(c)
    const hv = new THREE.Vector3(...l.c).addScaledVector(new THREE.Vector3(...l.v), 0.5).applyMatrix4(at).sub(c)
    const w = hu.length() * 2, h = hv.length() * 2
    const u = hu.normalize(), v = hv.normalize()
    return { id, origin: c.clone().addScaledVector(u, -w / 2).addScaledVector(v, -h / 2), u, v, w, h }
  })
}

type Under = 'keep' | 'colour'
export interface Projection { camera: string | null; reach: Reach; angle: number; texel: number; max: number; under: Under; colour: string; layout: 'auto' | Layout; lit: boolean }
/** The Project fold's settings (D269: every one the author's). `camera` null: the scene's active camera. */
export const useProjection = create<Projection & { set: (p: Partial<Projection>) => void }>()(
  (set) => ({ camera: null, reach: 'seen', angle: 85, texel: 0.01, max: 2048, under: 'keep', colour: '#9a9a9a', layout: 'auto', lit: false, set: (p) => set(p) }))

/** A 3D model as the viewport draws it: its meshes, each with its place in the thing's own frame. */
export type DrawnMesh = { mesh: THREE.Mesh; matrix: THREE.Matrix4 }
export type DrawnModel = (id: string) => DrawnMesh[] | null

/** What takes a cast: a block, a ground, a 3D model. */
export const takesCast = (o: StageObject | undefined | null): boolean => !!o && (o.kind === 'prop' || (o.kind === 'mesh' && !!o.asset_id))

export const loadImage = async (assetId: string): Promise<HTMLImageElement> => {
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.src = api.assetUrl(assetId)
  await img.decode()
  return img
}
const CLAY = '#9a9a9a'

/** One picture to bake: its triangles, its size, what it shows now. */
export interface Target { face: string; parts: ShapePart[]; px: [number, number]; texel: number; grow: boolean; layout: Layout }

/** What a surface shows now, as a bake reads it: its picture laid as the viewport lays it, and its colour (clay where there is none). */
export async function shownNow(s: Surface | null, w: number, h: number): Promise<{ map: THREE.Texture | null; colour: THREE.Color }> {
  if (!s || s.kind === 'colour' || !s.asset_id) return { map: null, colour: new THREE.Color(s?.kind === 'colour' ? s.colour : CLAY) }
  const map = new THREE.Texture(await loadImage(s.asset_id)), t = s.kind === 'picture' ? tiling(s, w, h) : null
  map.colorSpace = THREE.SRGBColorSpace
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  if (t) { map.repeat.set(...t.repeat); map.offset.set(...t.offset); map.center.set(0.5, 0.5); map.rotation = t.rotation }
  return { map, colour: new THREE.Color(s.colour) }
}

/** A quad's two triangles from a face's frame, its layout 0–1 across and up. */
export function quad(f: Face): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(), n = new THREE.Vector3().crossVectors(f.u, f.v), p = [[0, 0], [1, 0], [1, 1], [0, 1]]
  const pos = p.flatMap(([a, b]) => f.origin.clone().addScaledVector(f.u, a * f.w).addScaledVector(f.v, b * f.h).toArray())
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(p.flatMap(() => n.toArray()), 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(p.flat(), 2)); g.setIndex([0, 1, 2, 0, 2, 3])
  return g
}
export const laid = (g: THREE.BufferGeometry, to = 'uv', from = 'uv'): THREE.BufferGeometry => {
  g.setAttribute('uvTo', g.getAttribute(to)); if (g.getAttribute(from)) g.setAttribute('uvFrom', g.getAttribute(from)); return g }

/** A thing's geometry in the world, for what hides what. */
function solid(objects: readonly StageObject[], o: StageObject, drawn: DrawnModel | undefined): THREE.BufferGeometry[] {
  const m = worldMatrix(objects, o)
  if (!m) return []
  if (o.ground) return [worldGeometry(new THREE.Mesh(groundGeometry(o.ground, o.transform.scale[0], o.transform.scale[2])), m)]
  if (o.kind === 'prop') return blockFaces(m).map(quad)
  return (drawn?.(o.id) ?? []).map((x) => worldGeometry(x.mesh, m.clone().multiply(x.matrix)))
}

export type Bake = Pick<Projection, 'texel' | 'max' | 'layout'>
const tooMany = (name: string, count: number, max: number) => new Error(`${name} has ${count.toLocaleString('en')} triangles, more than a picture of ${max} pixels has room for — a larger side, or a model with fewer`)

/** The pictures a cast onto a thing bakes — a block's faces, a ground's top, a model's whole. */
export async function targetsOf(objects: readonly StageObject[], o: StageObject, pr: Bake, drawn: DrawnModel | undefined, only?: string | ((f: Face) => boolean)): Promise<Target[]> {
  const m = worldMatrix(objects, o)
  if (!m) throw new Error(`${o.name} is held in a hand — let it go to cast onto it`)
  if (o.ground) {
    const [w, , d] = o.transform.scale, { px, texel } = facePixels(w, d, pr.texel, pr.max)
    const g = laid(worldGeometry(new THREE.Mesh(groundGeometry(o.ground, w, d)), m))
    return [{ face: 'top', parts: [{ geometry: g, ...await shownNow(surfaceOf(o.surfaces, 'top'), w, d) }], px, texel, grow: false, layout: 'own' }]
  }
  if (o.kind === 'prop') return Promise.all(blockFaces(m).filter((f) => !only || (typeof only === 'string' ? f.id === only : only(f))).map(async (f) => {
    const { px, texel } = facePixels(f.w, f.h, pr.texel, pr.max), [w, h] = boxFaceSize(f.id as BlockFace, o.transform.scale)
    return { face: f.id, parts: [{ geometry: laid(quad(f)), ...await shownNow(surfaceOf(o.surfaces, f.id as BlockFace), w, h) }], px, texel, grow: false, layout: 'own' as const }
  }))
  const model = drawn?.(o.id)
  if (!model?.length) throw new Error(`${o.name}'s 3D model is still loading — cast again in a moment`)
  const geos = model.map((x) => worldGeometry(x.mesh, m.clone().multiply(x.matrix))), total = geos.reduce((n, g) => n + triangles(g), 0)
  const own = geos.map(ownLayout), mine = geos.map((g, i) => areas(g, own[i]))
  const usable = own.every((x) => !!x) && mine.every((a) => a.inside && a.flat > 1e-6)
  if (pr.layout === 'own' && !usable) throw new Error(`${o.name} has no texture layout of its own that a picture can be baked on — lay it a patch a triangle`)
  let patches = pr.layout === 'triangles' || !usable
  if (!patches && pr.layout === 'auto') {
    const { sharedShare } = await import('./shapeBake')
    const at = geos.map((g, i) => { const x = new THREE.BufferGeometry(); x.setAttribute('position', g.getAttribute('position')); x.setAttribute('uv', g.getAttribute(own[i]!)); if (g.index) x.setIndex(g.index); return x })
    patches = sharedShare(at, 'uv') > 0.02                                    // parts sharing one place on the texture would share the cast
  }
  let first = 0
  const lay = geos.map((g, i) => {
    if (!patches) return laid(g, own[i]!, 'uv')
    if (g.getAttribute('uv')) g.setAttribute('uvFrom', g.getAttribute('uv'))
    const x = onPatches(g, first, total)
    first += triangles(g)
    return x.setAttribute('uvTo', x.getAttribute('uv'))
  })
  const world = mine.reduce((n, a) => n + a.world, 0), flat = lay.reduce((n, g) => n + areas(g, 'uvTo').flat, 0)
  const maps = model.map((x) => (Array.isArray(x.mesh.material) ? x.mesh.material[0] : x.mesh.material) as THREE.MeshStandardMaterial)
  const have = Math.max(0, ...maps.map((q) => (q.map?.image as { width?: number } | undefined)?.width ?? 0))
  const size = bakeSide(world, flat, pr.texel, have, pr.max, patches ? patchColumns(total) : 0)
  if (!size) throw tooMany(o.name, total, pr.max)
  return [{ face: 'all', parts: lay.map((geometry, i) => ({ geometry, map: maps[i].map ?? null, colour: maps[i].color?.clone() ?? new THREE.Color(CLAY) })), px: [size.side, size.side], texel: size.texel, grow: true, layout: patches ? 'triangles' : 'own' }]
}

const occludersFor = (objects: readonly StageObject[], o: StageObject, behind: string[], drawn: DrawnModel | undefined) =>
  [o, ...objects.filter((x) => x.id !== o.id && behind.includes(x.id))].flatMap((x) => solid(objects, x, drawn))

/** The cast: `assetId` from `cam` onto each thing (per the settings), baked, uploaded, and the surfaces the things take. A thing the picture
 *  does not reach keeps what it has; one that cannot take the cast says why and the others go on. */
export async function castOnto(stageId: string, objects: readonly StageObject[], things: StageObject[], assetId: string, cam: StageCamera, pr: Projection, drawn?: DrawnModel): Promise<Record<string, Record<string, Surface>>> {
  const picture = await loadImage(assetId), { bakeShape } = await import('./shapeBake'), toast = useSession.getState().toast
  const up = async (b: Blob) => { const sha = await sha256Hex(await b.arrayBuffer()); await api.putBlob(sha, b); return sha }
  const camera = { pos: [...cam.pos], target: [...cam.target], roll: cam.roll, focal_mm: cam.focal_mm, sensor_mm: cam.sensor_mm }
  const out: Record<string, Record<string, Surface>> = {}, missed: string[] = []
  for (const o of things) {
    const cast: SurfaceCast = { source_asset_id: assetId, camera, reach: pr.reach, angle_deg: pr.angle, in_place: false, behind: things.filter((x) => x.id !== o.id).map((x) => x.id) }
    try {
      const occluders = pr.reach === 'seen' ? occludersFor(objects, o, cast.behind, drawn) : [], baked = []
      for (const t of await targetsOf(objects, o, pr, drawn)) {
        const b = await bakeShape(t.parts, [{ picture, cam: camera, reach: pr.reach, angle: pr.angle, occluders }], t.px, pr.under === 'keep' ? 'keep' : { colour: pr.colour }, t.grow)
        if (b.reached > 0) baked.push({ t, image: await up(b.texture) })
      }
      if (!baked.length) { missed.push(o.name); continue }
      const r = await unwrap(http.POST('/stages/{st_id}/surface-bake', { params: { path: { st_id: stageId } }, body: { object_id: o.id, source_asset_id: assetId, faces: baked.map(({ t, image }) => ({ face: t.face as BlockFace, image, texel_m: t.texel })) } }))
      const next: Record<string, Surface> = { ...(o.surfaces ?? {}) }
      for (const { t } of baked) {
        const id = r.faces[t.face], was = pr.under === 'keep' ? (o.kind === 'mesh' ? next.all : surfaceOf(o.surfaces, t.face as BlockFace)) : null
        if (id) next[t.face] = { kind: 'projected', colour: '#ffffff', asset_id: id, tile_m: [1, 1], offset_m: [0, 0], rotation_deg: 0, lit: pr.lit, source_asset_id: assetId, camera, texel_m: t.texel, words: '', paint_job_id: null,
          casts: [...(was?.kind === 'projected' ? castsOf(was) : []), cast].slice(-40), under: pr.under === 'keep' ? underOf(was) : { ...SURFACE_START, colour: pr.colour, lit: pr.lit }, layout: t.layout, model_asset_id: o.kind === 'mesh' ? o.asset_id : null }
      }
      out[o.id] = next
    } catch (e) { toast((e as { detail?: string }).detail ?? (e as Error).message ?? String(e), 'error') }
  }
  if (missed.length) toast(`The picture reaches nothing of ${missed.join(', ')} — another camera, or another reach in Properties' Project`, 'info')
  return out
}

/** Every cast a projected surface holds (one from before D283: the whole of what the camera's frame covers). */
export const castsOf = (s: Surface): SurfaceCast[] => s.casts.length ? s.casts : s.source_asset_id && s.camera ? [{ source_asset_id: s.source_asset_id, camera: s.camera, reach: 'all', angle_deg: 90, behind: [], in_place: false }] : []

/** PW2c: a face's casts made again, clear where none of them reaches — what a paint fills. */
export async function castAgain(objects: readonly StageObject[], o: StageObject, face: string, s: Surface, pr: Bake, drawn?: DrawnModel): Promise<{ blob: Blob; texel: number }> {
  const { bakeShape } = await import('./shapeBake'), [t] = await targetsOf(objects, o, pr, drawn, face)
  const at = o.piece_of ? objects.find((x) => x.id === o.piece_of) : undefined                          // D300: a piece taken apart here, cast on as part of its place
  const casts = await Promise.all(castsOf(s).map(async (c) => ({ picture: await loadImage(c.source_asset_id), cam: c.in_place && at ? cameraThrough(c.camera, matrixOf(at.transform)) ?? c.camera : c.camera, reach: c.reach, angle: c.angle_deg, occluders: c.reach === 'seen' ? occludersFor(objects, o, c.behind, drawn) : [] })))
  return { blob: (await bakeShape(t.parts, casts, t.px, 'clear', false)).texture, texel: t.texel }
}
