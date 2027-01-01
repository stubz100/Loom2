// proto01_UIcast CW6 (04 §3–4; D143): a place's set on its Cast version — *Build the set ▶* (MoGe on the set picture, the fit scaled by the
// camera's height), the author's edits (the kind, the sizes, the parts, the overlay's drags), the bake (stage/setBake.ts in this page, the
// faces uploaded) and *Fill ▶* (the server fills face after face). The set's state for the page's status line.
import { create } from 'zustand'
import { api, http, sha256Hex, unwrap, type ApiError } from '../../api/client'
import type { Job, Profile } from '../../api/types'
import { useSession } from '../../store/session'
import { bakeKey, type SourceCam } from '../stage/setOverlay'
import { setFaces, SET_KIND_SIZES, type PlaceSetDoc, type SetKind } from '../stage/placeSet'
import { addBlock, withoutBlock, type BlockPart } from '../stage/setBlocks'
import { setBusyFor, storeProfile, sy, useStory } from './storyStore'
import { adjustKey, ranOn } from '../../frame/adjustLast'
import { plainly, say } from '../../frame/say'

type Version = Profile['versions'][number]
export type PlaceSet = NonNullable<Version['place_set']>
export const EYE_HEIGHT_M = 1.6                                                  // D143: the camera's height a fit is scaled by unless the author says
const toast = (text: string, kind: 'error' | 'info' | 'success' = 'error') => useSession.getState().toast(text, kind)
const detail = (e: unknown) => (e as ApiError).detail ?? String(e)
const busy = (j: Job | undefined) => !!j && !['done', 'failed', 'cancelled'].includes(j.status)

/** The picture a place's set is fitted to: its set picture (the empty place), else its hero. */
export const setPicture = (v: Pick<Version, 'anim_ref_asset_id' | 'hero_asset_id'>) => v.anim_ref_asset_id ?? v.hero_asset_id ?? null
/** The set's camera: the one its picture was matched to. */
export const setCamera = (ps: PlaceSet | null | undefined): SourceCam | null => (ps?.sources[0]?.camera as SourceCam | undefined) ?? null
/** The faces were baked for this set and camera (not for an earlier fit or before an edit). */
export const bakedFresh = (ps: PlaceSet) => { const c = setCamera(ps); return !!c && ps.faces.some((f) => f.baked_asset_id) && ps.baked_key === bakeKey(ps as PlaceSetDoc, c) }
/** The page bakes the set by itself: never baked, or (D180) its picture was cleaned under its things since the bake — the server keeps the Fills. */
export const bakeDue = (ps: PlaceSet) => !!ps.sources.length && (!ps.faces.some((f) => f.baked_asset_id) || !!ps.keep_fills_key)

const jobsOf = (jobs: Record<string, Job>, surface: string, pid: string, vid: string) => Object.values(jobs)
  .filter((j) => j.origin?.surface === surface && j.origin?.ref === pid && (j.origin?.payload as { version?: string } | null)?.version === vid)
  .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
export const latestFitJob = (jobs: Record<string, Job>, pid: string, vid: string) => jobsOf(jobs, 'set_fit', pid, vid)[0]
export const fillBusy = (jobs: Record<string, Job>, pid: string, vid: string) => jobsOf(jobs, 'set_fill', pid, vid).some(busy)
export const fitBusy = (jobs: Record<string, Job>, pid: string, vid: string) => busy(latestFitJob(jobs, pid, vid))
export const cleanBusy = (jobs: Record<string, Job>, pid: string, vid: string) => jobsOf(jobs, 'place_things_clean', pid, vid).some(busy)

/** What the set builder says in a few words (D116: a state, a count). */
export function setStatus(v: Version, jobs: Record<string, Job>, pid: string, baking: boolean): { text: string; warn?: boolean } {
  const fit = latestFitJob(jobs, pid, v.id)
  const ps = v.place_set
  if (busy(fit)) return { text: `fitting the set… ${Math.round((fit!.progress ?? 0) * 100)} %` }
  const err = (fit?.result as { set_error?: string } | null)?.set_error
  if (fit?.status === 'done' && err && (!ps || ps.sources[0]?.made_at < fit.created_at)) return { text: `not fitted: ${err}`, warn: true }
  if (fit?.status === 'failed' && !ps) return { text: `the fit failed: ${fit.error ?? 'see the job'}`, warn: true }
  if (!ps) return { text: setPicture(v) ? 'no set yet' : say('no set picture yet', 'no picture yet') }
  if (baking) return { text: say('baking the faces…', 'casting the picture on the faces …') }
  if (cleanBusy(jobs, pid, v.id)) return { text: say('cleaning the set picture under its things…', 'taking the things out of its picture …') }
  const filling = ps.faces.filter((f) => f.fill_job_id).length
  if (filling || fillBusy(jobs, pid, v.id)) return { text: `${say('filling', 'painting')} ${ps.faces.filter((f) => f.filled).length + 1} of ${ps.faces.filter((f) => f.filled || (f.bad ?? 0) >= 0.002).length} faces…` }
  if (plainly() && !ps.sources.length) { const blank = blankFaces(ps); return { text: blank > 0 ? `laid out of blocks; ${blank} face${blank === 1 ? ' is' : 's are'} blank` : 'laid out of blocks, its faces painted' } }
  if (!ps.faces.some((f) => f.baked_asset_id)) return { text: say('fitted · not baked yet', 'fitted; its picture is not on it yet') }
  if (!bakedFresh(ps)) return { text: say('changed since the bake', 'changed since the picture was cast on it'), warn: true }
  const toFill = ps.faces.filter((f) => !f.filled && (f.bad ?? 0) >= 0.002)
  if (toFill.length) return { text: say(`${toFill.length} face${toFill.length === 1 ? '' : 's'} to fill · ${Math.round(100 * unseenShare(ps))} % of the set`, `the picture does not show ${Math.round(100 * unseenShare(ps))} % of it, on ${toFill.length} face${toFill.length === 1 ? '' : 's'}`) }
  return { text: ps.faces.some((f) => f.filled) ? say('baked and filled', 'its picture is on it, the rest is painted') : say('baked', 'its picture is on it') }
}

/** The faces of a set that show nothing yet: not painted, and nothing of their own laid on them (a colour, a picture, a picture cast on them). */
export const blankFaces = (ps: PlaceSet): number => setFaces(ps as PlaceSetDoc).filter((f) => !ps.surfaces?.[f.id] && !ps.faces.some((x) => x.id === f.id && x.filled)).length

/** The share of the set's area the picture did not see well and no Fill has painted yet. */
export function unseenShare(ps: PlaceSet): number {
  const area = Object.fromEntries(setFaces(ps as PlaceSetDoc).map((f) => [f.id, f.w * f.h]))
  let all = 0, bad = 0
  for (const f of ps.faces) { const a = area[f.id] ?? 0; all += a; bad += (f.filled ? 0 : (f.bad ?? 0)) * a }
  return all ? bad / all : 0
}

const current = () => { const p = sy().profile(); const v = sy().version(); return p && v && p.cls === 'place' ? { p, v } : null }
const put = (p: Profile) => storeProfile(p)                                     // K75: a typed sheet word stays on screen

export async function buildSet(cameraHeight = EYE_HEIGHT_M): Promise<void> {
  const c = current(); if (!c) return
  try {
    await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/set/fit', { params: { path: { pid: c.p.id, vid: c.v.id } }, body: { camera_height_m: cameraHeight } }))
    if (!plainly()) toast(`Fitting ${c.p.name}'s set to its picture — the faces are baked when it lands`, 'info')
  } catch (e) { toast(`Build the set: ${detail(e)}`) }
}

/** K78: an edit made from the set as it is when the edit runs (not as the page drew it). */
export type SetEdit = (cur: PlaceSet) => PlaceSet
let setChain: Promise<unknown> = Promise.resolve()

/** The author's edit of the set (the kind, a size, a part, a drag, a face's material): the faces stay until the next bake. K78: the edits
 *  go one after another, each made from the set the last one left and sent with its revision — a width's blur and a part's click sent
 *  together carried one revision, and the second was refused as "a Fill landed", its toggle lost. */
export function saveSet(next: PlaceSet | SetEdit | null): Promise<boolean> {
  const c = current(); if (!c) return Promise.resolve(false)
  return saveSetOf(c.p.id, c.v.id, next)
}
/** PW2a: the same for any place's version (Clay's viewport puts a picture on a face of a place's set there). */
export function saveSetOf(pid: string, vid: string, next: PlaceSet | SetEdit | null): Promise<boolean> {
  const run = setChain.then(async (): Promise<boolean> => {
    const p = useStory.getState().profiles.find((x) => x.id === pid), cur = p?.versions.find((v) => v.id === vid)?.place_set ?? null
    if (!p) return false
    const ps = typeof next === 'function' ? (cur ? next(cur) : null) : next
    if (typeof next === 'function' && (!ps || ps === cur)) return false                                      // nothing to change
    try {
      put(ps === null ? await unwrap(http.DELETE('/story/profiles/{pid}/versions/{vid}/set', { params: { path: { pid, vid } } }))
        : await unwrap(http.PUT('/story/profiles/{pid}/versions/{vid}/set', { params: { path: { pid, vid } }, body: { revision: p.revision, place_set: ps } })))
      return true
    } catch (e) {
      if ((e as ApiError).status === 409) { await sy().loadProfiles(); toast(say('The set changed meanwhile (a Fill landed) — shown as it is now; edit again', 'The set changed meanwhile: a face was painted. This is how it is now; change it again.'), 'info') }
      else toast(`The set: ${detail(e)}`)
      return false
    }
  })
  setChain = run.catch(() => false)
  return run
}

export const useSetBuilder = create<{ baking: boolean; block: string | null }>(() => ({ baking: false, block: null }))   // K8d: the block whose row is open
/** The noun a face's Fill names when the author gave no material (place_sets.py NOUN). */
const NOUN: Record<string, string> = { floor: 'the floor', ceiling: 'the ceiling', wall: 'a wall', road: "the road's surface", pavement: 'the pavement', facade: "the buildings' fronts",
  end: 'the far end of the street', backdrop: 'the land and the sky in the distance' }
export const faceNoun = (fid: string) => NOUN[fid.split('_')[0]] ?? 'the surface'

const tried = new Set<string>()
/** A fit just landed (a set with its source and no baked face), or its picture was cleaned (D180): baked once, here, while the page shows it. */
export function autoBake(pid: string, vid: string, ps: PlaceSet): void {
  const key = `${pid}/${vid}/${ps.sources[0]?.made_at ?? ''}/${ps.sources[0]?.asset_id ?? ''}`
  if (!bakeDue(ps) || tried.has(key) || useSetBuilder.getState().baking) return
  tried.add(key)
  void bakeSet()
}

/** The set was taken out while its faces were on their way: nothing is wrong, so nothing is said. */
async function takenOut(pid: string, vid: string): Promise<boolean> {
  try {
    const p = await unwrap(http.GET('/story/profiles/{pid}', { params: { path: { pid } } }))
    return !p.versions.find((v) => v.id === vid)?.place_set
  } catch { return false }
}

/** The picture projected onto every face from its camera, at the kind's texel (D143), uploaded: the faces become the version's. */
export async function bakeSet(): Promise<boolean> {
  const c = current(); const ps = c?.v.place_set; const cam = setCamera(ps)
  if (!c || !ps || useSetBuilder.getState().baking) return false
  if (!cam) return bakeBlankSet()                                      // K8d-2: a starter with no picture is baked blank
  useSetBuilder.setState({ baking: true })
  try {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.src = api.assetUrl(ps.sources[0].asset_id)
    await img.decode()
    const { bakeSet: bake, texelOf } = await import('../stage/setBake')
    const doc = ps as PlaceSetDoc
    const rack = (c.v.set_run ?? null) as import('../stage/setBake').BakeRack & { texel_m?: number | null } | null   // D235: the set's rack
    const texel = rack?.texel_m || texelOf(ps.kind, rack)                    // RS2c (G2): the form's texel, else the kind's (D143, the rack's)
    const faces = await bake(doc, img, cam, texel, 2048, rack)
    const up = async (b: Blob) => { const sha = await sha256Hex(await b.arrayBuffer()); await api.putBlob(sha, b); return sha }
    const body = { key: bakeKey(doc, cam), faces: [] as { id: string; image: string; coverage: string; texel_m: number; seen: number; bad: number }[] }
    for (const f of faces) body.faces.push({ id: f.id, image: await up(f.texture), coverage: await up(f.coverage), texel_m: f.texel_m, seen: f.seen, bad: f.bad })
    put(await unwrap(http.PUT('/story/profiles/{pid}/versions/{vid}/set/bake', { params: { path: { pid: c.p.id, vid: c.v.id } }, body })))
    return true
  } catch (e) { if (!await takenOut(c.p.id, c.v.id)) toast(`${say('Bake the set', 'Casting its picture on it')}: ${detail(e)}`); return false }
  finally { useSetBuilder.setState({ baking: false }) }
}

/** D143: the faces' Fill, most seen first, each with its material named — about 45 s a face on Klein (E38). K9f: `target` — a place other
 *  than the open one (adjust last's ▶ runs on the place it ran on). */
export async function fillSet(faces: string[] | null = null, target?: { pid: string; vid: string; name: string }): Promise<void> {
  const cur = current()
  const c = target ?? (cur ? { pid: cur.p.id, vid: cur.v.id, name: cur.p.name } : null)
  if (!c) return
  if (setBusyFor(c.pid, c.vid)) { toast(say(`Fill the set: ${c.name}'s set is still being fitted, filled or cleaned — wait for it`, `${c.name}: something is still being made on this set`)); return }   // JF4 (review J12)
  try {
    const r = await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/set/fill', { params: { path: { pid: c.pid, vid: c.vid } }, body: { faces } }))
    if (!plainly()) toast(`${r.faces.length} face${r.faces.length === 1 ? '' : 's'} of ${c.name}'s set to fill, one after another — about ${Math.max(1, Math.round(r.faces.length * 45 / 60))} min`, 'info')
    ranOn(adjustKey.setPaint(c.pid, c.vid), r.faces)                              // JF4 (review J13, J14): remembered once it ran, with the faces it filled
  } catch (e) { toast(`${say('Fill the set', 'Painting the set')}: ${detail(e)}`) }
}

/** K8d (D215): a block added to the set (its own blocks from now on), picked so its row shows. */
export async function addSetBlock(part: BlockPart): Promise<void> {
  let id = ''
  const ok = await saveSet((cur) => { const r = addBlock(cur, part); id = r.id; return r.ps })
  if (ok && id) useSetBuilder.setState({ block: id })
}
/** K8d: a block and its face taken out of the set. */
export async function removeSetBlock(id: string): Promise<void> {
  await saveSet((cur) => withoutBlock(cur, id))
  if (useSetBuilder.getState().block === id) useSetBuilder.setState({ block: null })
}

/** K8d-2 (D215): a camera only to key the blank bake by (a starter has no picture). */
const BLANK_CAM: SourceCam = { pos: [0, 0, 0], target: [0, 0, -1], roll: 0, focal_mm: 0, sensor_mm: 36 }
/** K8d-2: the set baked blank — every face clear and unseen, so *Fill ▶* paints each whole from its material's words. */
export async function bakeBlankSet(): Promise<boolean> {
  const c = current(); const ps = c?.v.place_set
  if (!c || !ps || useSetBuilder.getState().baking) return false
  useSetBuilder.setState({ baking: true })
  try {
    const { bakeBlank, texelOf } = await import('../stage/setBake')
    const doc = ps as PlaceSetDoc
    const rack = (c.v.set_run ?? null) as import('../stage/setBake').BakeRack & { texel_m?: number | null } | null
    const texel = rack?.texel_m || texelOf(ps.kind, rack)
    const faces = await bakeBlank(doc, texel)
    const up = async (b: Blob) => { const sha = await sha256Hex(await b.arrayBuffer()); await api.putBlob(sha, b); return sha }
    const body = { key: bakeKey(doc, BLANK_CAM), faces: [] as { id: string; image: string; coverage: string; texel_m: number; seen: number; bad: number }[] }
    for (const f of faces) body.faces.push({ id: f.id, image: await up(f.texture), coverage: await up(f.coverage), texel_m: f.texel_m, seen: f.seen, bad: f.bad })
    put(await unwrap(http.PUT('/story/profiles/{pid}/versions/{vid}/set/bake', { params: { path: { pid: c.p.id, vid: c.v.id } }, body })))
    return true
  } catch (e) { if (!await takenOut(c.p.id, c.v.id)) toast(`${say('Bake the set', 'Casting its picture on it')}: ${detail(e)}`); return false }
  finally { useSetBuilder.setState({ baking: false }) }
}

/** K8d-2 (D215, Q9): a starter laid from a kind on a place with no set — blocks only, no picture — and baked blank, ready for *Fill ▶*. */
export async function layStarter(kind: SetKind): Promise<boolean> {
  const ok = await saveSet({ kind, sizes: { ...SET_KIND_SIZES[kind] }, parts: {}, faces: [], sources: [], baked_key: null, things: [], things_document_id: null,
    clean_job_id: null, keep_fills_key: null, model_id: null, blocks: null, surfaces: {} })
  return ok ? bakeBlankSet() : false
}
