// D180 (W60): the parts of a built set that move, picked by the author on the place's set picture — the sheet's state (the place version
// it is open for, SAM 3's points, the find in flight and the mask it left on the set picture's document), and the verbs: keep the mask as a
// thing (its card and where it stands are the server's), make a thing's 3D model, clean the set picture under the things, remove one.
// As SC3's thingsStore, for a place's set.
import { create } from 'zustand'
import { ApiError, api, http, unwrap } from '../../api/client'
import { plainly } from '../../frame/say'
import { useSession } from '../../store/session'
import { storeProfile, useStory } from './storyStore'

export interface ThingPoint { x: number; y: number; label: 0 | 1 }
interface Target { pid: string; vid: string }
interface PlaceThingsState {
  target: Target | null
  size: { w: number; h: number } | null                        // the set picture's pixels (the points and the mask are in them)
  points: ThingPoint[]
  mode: 0 | 1
  threshold: number | null                                     // RS9 (A23): how sure SAM 3 must be (none: the segment's default) — kept while the app runs
  setThreshold: (v: number | null) => Promise<void>
  job: string | null                                           // the find in flight
  docId: string | null
  mask: Uint8Array | null                                      // the last find's mask, w·h grey
  open: (target: Target | null) => Promise<void>
  setMode: (m: 0 | 1) => void
  addPoint: (x: number, y: number, label: 0 | 1) => Promise<void>
  clear: () => void
  keep: (name: string) => Promise<boolean>
  model: (pid: string, vid: string, tid: string) => Promise<void>
  clean: (pid: string, vid: string) => Promise<void>
  remove: (pid: string, vid: string, tid: string) => Promise<void>
}

const toast = (text: string, kind: 'info' | 'error' | 'success' = 'error') => useSession.getState().toast(text, kind)
const detail = (e: unknown) => (e as ApiError).detail ?? String(e)
/** The set picture of a place version (its first source), or null. */
export const setPicture = (pid: string, vid: string): string | null =>
  useStory.getState().profiles.find((p) => p.id === pid)?.versions.find((v) => v.id === vid)?.place_set?.sources[0]?.asset_id ?? null

/** K82: where an `object-fit: contain` picture is drawn inside its box, in the box's pixels — letterboxed when the box's shape is not the
 *  picture's (the sheet's picture below ~980 px of window height): the clicks and the overlay map against this, not the box. */
export function containedRect(boxW: number, boxH: number, natW: number, natH: number): { x: number; y: number; w: number; h: number } {
  if (!(boxW > 0 && boxH > 0 && natW > 0 && natH > 0)) return { x: 0, y: 0, w: boxW, h: boxH }
  const k = Math.min(boxW / natW, boxH / natH), w = natW * k, h = natH * k
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h }
}
/** K82: a click on the overlay (laid over the drawn picture) as a point in the picture's pixels. */
export const pointIn = (clientX: number, clientY: number, r: { left: number; top: number; width: number; height: number }, size: { w: number; h: number }): { x: number; y: number } =>
  ({ x: ((clientX - r.left) / r.width) * size.w, y: ((clientY - r.top) / r.height) * size.h })

/** SAM 3 on the points (it needs a point on the thing first), at the sheet's threshold. */
async function findPlace(points: { x: number; y: number; label: 0 | 1 }[]): Promise<void> {
  const { target, threshold } = usePlaceThings.getState()
  if (!target || !points.some((p) => p.label === 1)) return
  try {
    const r = await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/set/things/find', { params: { path: { pid: target.pid, vid: target.vid } }, body: { points, ...(threshold !== null ? { threshold } : {}) } }))
    usePlaceThings.setState({ job: r.job_id, docId: r.document_id })
  } catch (e) { toast(`Find the thing: ${detail(e)}`) }
}

export const usePlaceThings = create<PlaceThingsState>()((set, get) => ({
  target: null, size: null, points: [], mode: 1, job: null, docId: null, mask: null, threshold: null,
  open: async (target) => {
    set({ target, points: [], job: null, mask: null, size: null })
    const pic = target ? setPicture(target.pid, target.vid) : null
    if (!pic) return
    try { const a = await unwrap(http.GET('/assets/{asset_id}', { params: { path: { asset_id: pic } } })); if (get().target === target) set({ size: { w: a.w ?? 0, h: a.h ?? 0 } }) }
    catch (e) { toast(`The set picture: ${detail(e)}`) }
  },
  setMode: (m) => set({ mode: m }),
  addPoint: async (x, y, label) => {
    const { target, points } = get()
    if (!target) return
    const next = [...points, { x: Math.round(x), y: Math.round(y), label }]
    set({ points: next })
    await findPlace(next)
  },
  setThreshold: async (v) => { set({ threshold: v }); await findPlace(get().points) },
  clear: () => set({ points: [], mask: null, job: null }),
  keep: async (name) => {
    const { target, points, mask } = get()
    if (!target || !mask) return false
    try {
      const p = await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/set/things', { params: { path: { pid: target.pid, vid: target.vid } }, body: { name, points } }))
      storeProfile(p)                                                               // K75: a typed sheet word stays on screen
      set({ points: [], mask: null })
      return true
    } catch (e) { toast(`Keep the thing: ${detail(e)}`); return false }
  },
  model: async (pid, vid, tid) => {
    try {
      await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/set/things/{tid}/model', { params: { path: { pid, vid, tid } } }))
      if (!plainly()) toast('Its 3D model is queued — some minutes on the GPU; it lands on the thing, and Clay places it', 'info')
      await useStory.getState().loadProfiles()
    } catch (e) { toast(`Make its 3D model: ${detail(e)}`) }
  },
  clean: async (pid, vid) => {
    try {
      const r = await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/set/things/clean', { params: { path: { pid, vid } } }))
      if (!plainly()) toast(`The set picture is cleaned under ${r.things.length} thing${r.things.length === 1 ? '' : 's'} — about a minute on the GPU; the faces are baked from it again, their Fills kept`, 'info')
      await useStory.getState().loadProfiles()
    } catch (e) { toast(`Clean the set picture: ${detail(e)}`) }
  },
  remove: async (pid, vid, tid) => {
    try {
      const p = await unwrap(http.DELETE('/story/profiles/{pid}/versions/{vid}/set/things/{tid}', { params: { path: { pid, vid, tid } } }))
      storeProfile(p)
    } catch (e) { toast(`Remove the thing: ${detail(e)}`) }
  },
}))

// the find landed: its mask is the set picture's document's selection, read as raw grey bytes
useSession.subscribe((s, prev) => {
  if (s.jobs === prev.jobs) return
  const t = usePlaceThings.getState()
  if (!t.job) return
  const j = s.jobs[t.job]
  if (!j || j.status === 'queued' || j.status === 'running') return
  usePlaceThings.setState({ job: null })
  if (j.status === 'done' && t.docId) {
    const doc = t.docId
    void api.getBytes(`/documents/${doc}/selection`).then((b) => { if (usePlaceThings.getState().docId === doc) usePlaceThings.setState({ mask: new Uint8Array(b) }) })
      .catch((e) => toast(`The mask: ${detail(e)}`))
  } else if (j.status !== 'done') toast(`Find the thing ${j.status}: ${j.error ?? ''}`)
})
