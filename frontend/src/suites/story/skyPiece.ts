// proto04_world D281: a place's sky — the picture picked put on as one of its pieces (a dome or a wide band), changed and taken off. Loaded
// when used: it brings Clay's things with it (the commands' own module does not).
import { http, unwrap, type ApiError } from '../../api/client'
import type { StageObject } from '../../api/types'
import { useSession } from '../../store/session'
import { SKY_START, type SkySpec } from '../stage/ground'
import { savePieces } from '../stage/placePieces'
import { readHorizon } from '../stage/skyHorizon'
import { thingOf } from '../stage/stageStore'
import { allRound, isSkyPicture, panoOf, settled, useRound, type Made } from './roundStore'
import { useStory } from './storyStore'

const toast = (t: string, kind: 'info' | 'error') => useSession.getState().toast(t, kind)
const here = (): { pid: string; vid: string } | null => { const s = useStory.getState(), p = s.profile(), v = s.version(); return p?.cls === 'place' && v ? { pid: p.id, vid: v.id } : null }

/** Where the sky framing's sentence asks for the horizon — the start value where none can be read from the picture (the models draw it lower). */
export const SKY_HORIZON = 0.75
/** The sky's piece changed as it is when its turn comes; a place without one is left. */
export const changeSky = (pid: string, vid: string, fn: (o: StageObject) => StageObject): Promise<boolean> =>
  savePieces(pid, vid, (cur) => (cur.some((o) => o.sky) ? cur.map((o) => (o.sky ? fn(o) : o)) : cur))
/** D281: a picture put on as the sky — over the one before, whose values stay; else a new piece. A new band starts at the horizon read from it. */
export function withSky(cur: StageObject[], asset: { id: string } & Made, kind: 'dome' | 'band', read: number | null = null): StageObject[] {
  const horizon = read ?? (isSkyPicture(asset) ? SKY_HORIZON : null)
  const put = (s: SkySpec): SkySpec => ({ ...s, kind, asset_id: asset.id, ...(kind === 'band' && s.asset_id !== asset.id && horizon !== null ? { horizon } : {}) })
  return cur.some((o) => o.sky) ? cur.map((o) => (o.sky ? { ...o, sky: put(o.sky) } : o)) : [...cur, thingOf('set', { preset: 'sky', name: 'Sky', sky: put({ ...SKY_START }) })]
}
export async function putSky(kind: 'dome' | 'band'): Promise<void> {
  const at = here()
  if (!at) return
  await settled()
  const id = panoOf(useStory.getState().version(), useSession.getState().capabilities)?.sky_asset_id; if (!id) return
  try {
    const asset = await unwrap(http.GET('/assets/{asset_id}', { params: { path: { asset_id: id } } }))
    if (kind === 'dome' && !allRound(asset)) { toast(`A dome's picture is twice as wide as high (this one is ${asset.w}×${asset.h}): put it on as a wide band`, 'info'); return }
    const read = kind === 'band' ? await readHorizon(id) : null
    if (await savePieces(at.pid, at.vid, (cur) => withSky(cur, asset, kind, read))) useRound.setState({ view: 'look' })
  } catch (e) { toast(`The sky: ${(e as ApiError).detail ?? e}`, 'error') }
}
export const skyOff = (): void => { const at = here(); if (at) void savePieces(at.pid, at.vid, (cur) => cur.filter((o) => !o.sky)) }
