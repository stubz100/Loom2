// 2f (D295): a picture of the clay in its own colours, for the image models — an arrangement through one of its cameras at a frame, or one
// member of the cast alone from the side the author turned them to. Drawn by the hidden engine (headless.ts) from what is saved, never from
// an open view, and kept as a picture of the project (`POST /clay/pictures`). Loaded only when a clay picture is asked for.
import { api, http, sha256Hex, unwrap } from '../../api/client'
import type { components } from '../../api/schema'
import type { StageCamera, StageDoc } from '../../api/types'
import { useStory } from '../story/storyStore'
import { sampleDoc } from './anim'
import { cameraAround, FRONT, type Around, type ClayLook, type Seen } from './around'
import { blocksReady } from './blocks'
import { withHidden } from './headless'
import { alone, synced } from './stageStore'

type S = components['schemas']
export type ClayFrom = S['ClayFrom']
export type ClayWho = S['ClayWho']
export interface Drawn { blob: Blob; who: ClayWho[]; name: string; revision: number | null }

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

/** Draw it, at the size the new picture will have. */
export async function drawClay(from: ClayFrom, w: number, h: number, look: ClayLook): Promise<Drawn> {
  if (from.member) {
    const doc = await memberAlone(from.member, from.version ?? null)
    if (!doc) throw new Error('there is no clay of them yet')
    const { blob, seen } = await withHidden((e) => e.clayShot(doc, (x) => cameraAround(x.boxOf('alone')!, viewOf(from.view), w / h), w, h, look))
    return { blob, who: named(doc, seen), name: doc.name, revision: null }
  }
  if (!from.stage_id) throw new Error('pick an arrangement first')
  const doc = await arrangement(from.stage_id)
  await blocksReady(doc)
  const at = sampleDoc(doc, from.frame ?? 0), cam = cameraOf(at, from.camera_id ?? null)
  if (!cam) throw new Error('the arrangement has no camera')
  const { blob, seen } = await withHidden((e) => e.clayShot(at, cam, w, h, look))
  return { blob, who: named(at, seen), name: doc.name, revision: doc.revision }
}
/** The camera asked for, else the arrangement's own. */
export const cameraOf = (doc: Pick<StageDoc, 'cameras' | 'active_camera'>, id: string | null): StageCamera | null =>
  doc.cameras.find((c) => c.id === (id ?? doc.active_camera)) ?? doc.cameras[0] ?? null

/** Into the project: the same picture is kept once. */
export async function keepClay(d: Drawn, from: ClayFrom, look: ClayLook): Promise<S['AssetRecord']> {
  const sha = await sha256Hex(await d.blob.arrayBuffer())
  await api.putBlob(sha, d.blob)
  return unwrap(http.POST('/clay/pictures', { body: { blob: sha, taken: { ...from, revision: d.revision }, who: d.who, ground: look.ground, behind: look.behind, name: d.name } }))
}
