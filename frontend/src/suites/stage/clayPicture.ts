// 2f (D295): a picture of the clay in its own colours, for the image models — an arrangement through one of its cameras at a frame, or one
// member of the cast alone from the side the author turned them to. Drawn by the hidden engine (headless.ts) from what is saved, never from
// an open view, and kept as a picture of the project (`POST /clay/pictures`). Loaded only when a clay picture is asked for.
import { api, http, sha256Hex, unwrap } from '../../api/client'
import type { components } from '../../api/schema'
import type { StageCamera, StageDoc, StageObject } from '../../api/types'
import { useStory } from '../story/storyStore'
import { sampleDoc } from './anim'
import { cameraAround, FRONT, type Around, type ClayLook, type Seen } from './around'
import { blocksReady } from './blocks'
import { cameraThrough } from './cameraThrough'
import { withHidden } from './headless'
import { matrixOf } from './held'
import { drawingAt, type SketchLayer } from './sketch'
import type { SourceCam } from './setOverlay'
import { alone, synced } from './stageStore'

type S = components['schemas']
export type ClayFrom = S['ClayFrom']
export type ClayWho = S['ClayWho']
/** `bare`: how much of an arrangement's picture is plain grey although pictures lie on its place (3f); null: none lies there, or one member alone. */
export interface Drawn { blob: Blob; who: ClayWho[]; name: string; revision: number | null; bare?: number | null }

/** An arrangement as it is saved, its characters, props and places as the cast has them now. */
export async function arrangement(id: string): Promise<StageDoc> {
  const [doc] = await Promise.all([unwrap(http.GET('/stages/{st_id}', { params: { path: { st_id: id } } })), useStory.getState().loadProfiles()])
  return { ...doc, objects: doc.objects.map(synced) } as StageDoc
}
/** One member's clay, alone; null when they have none yet. */
export async function memberAlone(member: string, version: string | null): Promise<StageDoc | null> {
  if (!useStory.getState().profiles.some((p) => p.id === member)) await useStory.getState().loadProfiles()
  const p = useStory.getState().profiles.find((x) => x.id === member)
  return p ? alone(p, version) : null
}

/** The names, as the words use them: the cast's own; a figure nobody of the cast stands for by the name it has in the arrangement. */
export function named(doc: StageDoc, seen: Seen[]): ClayWho[] {
  const profiles = useStory.getState().profiles
  return seen.flatMap(({ id, turned, turn, tilt }) => {
    const o = doc.objects.find((x) => x.id === id), p = o?.profile_id ? profiles.find((x) => x.id === o.profile_id) : undefined
    return o && (p || o.kind === 'mannequin') ? [{ name: p?.name ?? o.name, profile_id: p?.id ?? null, turned: turned ?? null, ...(turn === undefined ? {} : { turn, tilt }) }] : []
  })
}

/** The view kept with a clay picture (`ClayFrom.view`), and what it says when a part of it is missing. */
export const viewOf = (v: Record<string, number> | null | undefined): Around => ({ turn: v?.turn ?? FRONT.turn, tilt: v?.tilt ?? FRONT.tilt, reach: v?.reach ?? FRONT.reach })

/** 3e: a view that is a camera in the member's own space, as a place is looked at from within; null: a way round them. */
export const viewCamera = (v: Record<string, number> | null | undefined): StageCamera | null => (v?.x === undefined ? null
  : { id: 'view', name: 'view', pos: [v.x, v.y, v.z], target: [v.to_x, v.to_y, v.to_z], roll: v.roll ?? 0, focal_mm: v.mm ?? 35, sensor_mm: 36 })
export const cameraView = (c: { pos: number[]; target: number[]; roll: number; focal_mm: number; sensor_mm: number }): Record<string, number> =>
  ({ x: c.pos[0], y: c.pos[1], z: c.pos[2], to_x: c.target[0], to_y: c.target[1], to_z: c.target[2], roll: c.roll, mm: +((c.focal_mm * 36) / c.sensor_mm).toFixed(3) })

/** A camera of the arrangement as the thing standing in it has it, in its own space; null: the thing is stretched there, no camera sees it so. */
export const cameraIn = (cam: StageCamera, o: Pick<StageObject, 'transform'>): SourceCam | null =>
  cameraThrough({ pos: [...cam.pos], target: [...cam.target], roll: cam.roll, focal_mm: cam.focal_mm, sensor_mm: cam.sensor_mm }, matrixOf(o.transform).invert())

/** The share of a picture that is plain grey: clay no picture lies on, and the ground behind it. A photograph has no grey that is the same from one
 *  pixel to the next. */
export function plainGrey(px: ArrayLike<number>, w: number, h: number): number {
  let n = 0
  const flat = (i: number, j: number) => Math.abs(px[i] - px[j]) <= 1 && Math.abs(px[i + 1] - px[j + 1]) <= 1 && Math.abs(px[i + 2] - px[j + 2]) <= 1
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const i = (y * w + x) * 4, r = px[i], g = px[i + 1], b = px[i + 2]
    if (r >= 100 && r <= 235 && Math.max(r, g, b) - Math.min(r, g, b) <= 2 && flat(i, i + 4) && flat(i, i + w * 4)) n++
  }
  return n / Math.max(1, (w - 1) * (h - 1))
}
/** Whether a picture lies on it: cast on a block or a model, on a face of a place's own set or a piece of it, or the picture its set was built from. */
export const pictured = (o: Pick<StageObject, 'surfaces' | 'pieces' | 'place_set'>): boolean => [...Object.values(o.surfaces ?? {}), ...Object.values(o.place_set?.surfaces ?? {})].some((s) => s.kind === 'projected')
  || !!o.place_set?.sources?.length || !!o.pieces?.some((x) => pictured(x as StageObject))
async function bareIn(blob: Blob): Promise<number | null> {
  const im = await createImageBitmap(blob), k = Math.min(1, 480 / Math.max(im.width, im.height)), w = Math.max(2, Math.round(im.width * k)), h = Math.max(2, Math.round(im.height * k))
  const c = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })
  if (!c) return null
  c.imageSmoothingEnabled = false; c.drawImage(im, 0, 0, w, h); im.close()
  return plainGrey(c.getImageData(0, 0, w, h).data, w, h)
}

/** Whether anything is drawn over the clay by hand at this moment. */
export const drawnAt = (doc: Pick<StageDoc, 'id'>, frame: number): boolean => drawingAt((doc as { sketch?: SketchLayer[] }).sketch ?? [], frame).some((x) => x.key.strokes.length > 0)

/** D307: what a control model is shown of the clay instead of the clay itself. */
const holds = (shows: ClayLook['shows']): boolean => shows === 'depth' || shows === 'pose'
/** A picture of poses with nobody in it is black, and would hold nothing without a word. */
export function stood(look: Pick<ClayLook, 'shows'>, doc: StageDoc, seen: Seen[]): void {
  if (look.shows === 'pose' && !seen.some((s) => doc.objects.find((o) => o.id === s.id)?.kind === 'mannequin')) throw new Error('this camera sees nobody: there are no poses to hold to')
}
/** Draw it, at the size the new picture will have. `stands`: the member as it stands in the 3D view now, instead of as the cast has it. */
export async function drawClay(from: ClayFrom, w: number, h: number, look: ClayLook, stands: StageDoc | null = null): Promise<Drawn> {
  if (from.member) {
    const doc = stands ?? await memberAlone(from.member, from.version ?? null), through = viewCamera(from.view)
    if (!doc) throw new Error('there is no clay of them yet')
    const { blob, seen } = await withHidden((e) => e.clayShot(doc, through ?? ((x) => cameraAround(x.boxOf('alone')!, viewOf(from.view), w / h)), w, h, { ...look, shows: holds(look.shows) ? look.shows : 'clay' }))
    stood(look, doc, seen)
    return { blob, who: named(doc, seen), name: doc.name, revision: null }
  }
  if (!from.stage_id) throw new Error('pick an arrangement first')
  const doc = await arrangement(from.stage_id)
  await blocksReady(doc)
  const at = sampleDoc(doc, from.frame ?? 0), cam = cameraOf(at, from.camera_id ?? null)
  if (!cam) throw new Error('the arrangement has no camera')
  if (look.shows === 'lines' && !drawnAt(doc, from.frame ?? 0)) throw new Error('nothing is drawn over it by hand at this moment')
  const { blob, seen } = await withHidden((e) => e.clayShot(at, cam, w, h, { ...look, frame: from.frame ?? 0 }))
  stood(look, at, seen)
  return { blob, who: named(at, seen), name: doc.name, revision: doc.revision, bare: look.shows !== 'lines' && !holds(look.shows) && at.objects.some(pictured) ? await bareIn(blob).catch(() => null) : null }
}
/** The camera asked for, else the arrangement's own. */
export const cameraOf = (doc: Pick<StageDoc, 'cameras' | 'active_camera'>, id: string | null): StageCamera | null =>
  doc.cameras.find((c) => c.id === (id ?? doc.active_camera)) ?? doc.cameras[0] ?? null

/** Into the project: the same picture is kept once. */
export async function keepClay(d: Drawn, from: ClayFrom, look: ClayLook): Promise<S['AssetRecord']> {
  const sha = await sha256Hex(await d.blob.arrayBuffer())
  await api.putBlob(sha, d.blob)
  return unwrap(http.POST('/clay/pictures', { body: { blob: sha, taken: { ...from, revision: d.revision }, who: d.who, ground: look.ground, behind: look.behind, shows: look.shows ?? 'clay', name: d.name } }))
}
