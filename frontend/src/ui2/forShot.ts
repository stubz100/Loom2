// D259 (proto04_UI UQ2, WD2; 04 §2.3): material into shots — a picture or a clip of the Bin given to a shot, whatever made it. One submenu,
// *For a shot ▸*, wherever a picture or a clip is right-clicked (the Bin, an entity's bin, Sketches, the Dock's drawer): the still of the open
// shot, a picture of one of its keys, its clip, a new shot from it; several pictures → *Shots from these, in order* (a storyboard from
// drawings). What comes from the Bin is marked so (the take's `source`, the key picture's kind), and the shot says so (`stillFromBin`).
import { http, unwrap, type ApiError } from '../api/client'
import type { Asset, Shot, ShotVersion } from '../api/types'
import type { MenuItem } from '../frame/commands'
import { useSession } from '../store/session'
import { useStory } from '../suites/story/storyStore'
import { useFilmClip } from './bin/filmClipStore'

const toast = (text: string, kind: 'info' | 'success' | 'error' = 'info') => useSession.getState().toast(text, kind)
const fail = (what: string) => (e: unknown) => toast(`${what}: ${(e as ApiError).detail ?? String(e)}`, 'error')

/** A Bin video's clip of the project (one loom2 made has one; imported footage has none yet). */
export const clipOf = (a: Pick<Asset, 'kind' | 'params'>): string | null =>
  a.kind === 'video' ? ((a.params as { clip_id?: string } | undefined)?.clip_id ?? null) : null

/** D287: an imported film — no clip of the project yet; a stretch of it becomes one (`FilmClipSheet`). */
export const isFilm = (a: Pick<Asset, 'kind' | 'params' | 'trashed_at'>): boolean => a.kind === 'video' && !a.trashed_at && !clipOf(a)

/** The material a selection gives a shot, in order: pictures, and videos that are clips; anything else is left out. */
export function material(assets: Pick<Asset, 'id' | 'kind' | 'params' | 'trashed_at'>[]): { kind: 'image' | 'clip'; id: string }[] {
  return assets.flatMap((a): { kind: 'image' | 'clip'; id: string }[] => {
    if (a.trashed_at) return []
    if (a.kind === 'image') return [{ kind: 'image', id: a.id }]
    const c = clipOf(a)
    return c ? [{ kind: 'clip', id: c }] : []
  })
}

/** The shot open now (Story's selection, which Clay and Post follow) and its version in use, when it can still take something. */
export function openShot(): { shot: Shot; version: ShotVersion } | null {
  const st = useStory.getState()
  const shot = st.shot(), version = st.shotVersion()
  return shot && version && version.state === 'open' ? { shot, version } : null
}

/** D259: the shot's still was brought from the Bin (not made from its clay) — the take in use says so. */
export function stillFromBin(v: Pick<ShotVersion, 'frame_asset_id' | 'takes'> | undefined): boolean {
  if (!v?.frame_asset_id) return false
  const t = [...v.takes].reverse().find((x) => x.kind === 'image' && x.id === v.frame_asset_id)
  return t?.source === 'bin'
}

/** A picture or a clip of the Bin as the open shot's still or clip (a take marked "bin", in use). */
export async function giveToShot(sid: string, vid: string, kind: 'image' | 'clip', id: string, name: string): Promise<boolean> {
  try {
    await unwrap(http.POST('/story/shots/{sid}/versions/{vid}/take', { params: { path: { sid, vid } }, body: { kind, id, use: true, source: 'bin' } }))
    await useStory.getState().loadShots()
    toast(kind === 'image' ? `The still of ${name} — Clay › Draft's *From a still* makes a clip from it` : `The clip of ${name}`, 'success')
    return true
  } catch (e) { fail(kind === 'image' ? 'The still' : 'The clip')(e); return false }
}

/** A picture of the Bin as one of the open shot's keys' pictures (added to its versions, in use). */
export async function keyPicture(sid: string, vid: string, kid: string, frame: number, assetId: string): Promise<boolean> {
  try {
    await unwrap(http.POST('/story/shots/{sid}/versions/{vid}/keys/{kid}/picture', { params: { path: { sid, vid, kid } }, body: { asset_id: assetId, from_bin: true } }))
    await useStory.getState().loadShots()
    toast(`The picture of the key at frame ${frame}`, 'success')
    return true
  } catch (e) { fail("The key's picture")(e); return false }
}

/** D259: one new shot per item, in order, after `after` (a Flow node; none: a chain of their own). One shot opens in Clay › Draft; several
 *  open Story's storyboard, which plays them. */
export async function shotsFrom(items: { kind: 'image' | 'clip'; id: string }[], after: string | null = null): Promise<string[]> {
  if (!items.length) return []
  try {
    const r = await unwrap(http.POST('/story/flow/shots/from', { body: { items, after } }))
    const st = useStory.getState()
    await Promise.all([st.loadShots(), st.loadFlow()])
    const ids = r.items.map((n) => n.shot_id).filter((x): x is string => !!x)
    if (ids.length === 1) {
      const { useClay } = await import('./clay/clayStore')
      await useClay.getState().openShot(ids[0], 'draft')
      toast(items[0].kind === 'image' ? 'A new shot, the picture its still — pick a starter in Draft' : 'A new shot, the clip its clip', 'success')
    } else if (ids.length) {
      const { navigate } = await import('../frame/router')
      navigate({ suite: 'story', tab: 'flow' })                                       // Story's storyboard strip shows the route's shots
      void st.loadBoard()
      toast(`${ids.length} shots, in order — the storyboard plays them`, 'success')
    }
    return ids
  } catch (e) { fail('New shots')(e); return [] }
}

const short = (s: string, n = 28) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** *For a shot ▸* for a selection of the Bin (one or several things): null when nothing in it can go to a shot. */
export function forShotMenu(assets: Pick<Asset, 'id' | 'kind' | 'params' | 'trashed_at'>[]): MenuItem | null {
  const mat = material(assets)
  if (assets.length === 1 && isFilm(assets[0])) {                          // D287: the sheet first (which stretch, how); what it is for is picked here
    const o = openShot(), film = assets[0]
    const sheet = (use: 'shot' | 'new') => () => useFilmClip.getState().open(film.id, use)
    return { label: 'For a shot', items: [...(o ? [{ label: `The clip of ${short(o.shot.name)}…`, run: sheet('shot') }] : []),
      { label: o ? `A new shot from it, after ${short(o.shot.name)}…` : 'A new shot from it…', run: sheet('new') }] }
  }
  if (!mat.length) return null
  const items: MenuItem[] = []
  const open = openShot()
  const pics = mat.filter((m) => m.kind === 'image'), clips = mat.filter((m) => m.kind === 'clip')
  const after = open?.shot.owner_node ?? null
  if (mat.length === 1) {
    const m = mat[0]
    if (open) {
      const name = short(open.shot.name)
      if (m.kind === 'image') {
        items.push({ label: `The still of ${name}`, run: () => void giveToShot(open.shot.id, open.version.id, 'image', m.id, open.shot.name) })
        const keys = open.version.keys ?? []
        if (keys.length) items.push({ label: `A picture of a key of ${name}`, items: keys.map((k): MenuItem => ({ label: `The key at frame ${k.frame}`, run: () => void keyPicture(open.shot.id, open.version.id, k.id, k.frame, m.id) })) })
      } else items.push({ label: `The clip of ${name}`, run: () => void giveToShot(open.shot.id, open.version.id, 'clip', m.id, open.shot.name) })
    }
    items.push({ label: open ? `A new shot from it, after ${short(open.shot.name)}` : 'A new shot from it', run: () => void shotsFrom([m], after) })
  } else {
    items.push({ label: `${mat.length} shots from these, in order${open ? `, after ${short(open.shot.name)}` : ''}`, run: () => void shotsFrom(mat, after) })
    if (pics.length && clips.length) items.push({ label: pics.length === 1 ? 'A shot from the picture only' : `${pics.length} shots from the pictures only`, run: () => void shotsFrom(pics, after) })
  }
  return { label: 'For a shot', items }
}
