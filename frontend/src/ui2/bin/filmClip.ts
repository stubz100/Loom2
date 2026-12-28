// D287: what the film sheet (FilmClipSheet) runs — its values, the recipe and the origin it queues, and what it says before the click.
import { http, unwrap } from '../../api/client'
import { paramDefaults } from '../../frame/params'
import { FOR_SHOT } from '../../store/origin'
import { useSession } from '../../store/session'
import { openShot } from '../forShot'
import { useFilmClip, type FilmUse, type FilmValues } from './filmClipStore'

export const ROWS = ['start_s', 'end_s', 'fps', 'size', 'w', 'h', 'sound'] as const
const BYTES_PER_PIXEL = 1.5                                                // a film’s frame as a PNG, measured (D287: 3.1 MB at 1920×1080)

/** What runs: the declared defaults, the project's own rate and format over them, then what the author set. */
export function filmValues(): FilmValues {
  const s = useSession.getState(), f = s.project?.format as { width?: number; height?: number; fps?: number } | undefined
  const { values, stretch } = useFilmClip.getState()
  return { ...paramDefaults(s.capabilities?.params?.film_clip, ROWS), ...(f?.fps ? { fps: f.fps } : {}), ...(f?.width && f?.height ? { w: f.width, h: f.height } : {}), ...values, ...stretch }
}

export const filmRecipe = (asset: string, v: FilmValues): Record<string, unknown> => ({
  kind: 'film_clip', asset_id: asset, start_s: v.start_s, end_s: v.end_s, fps: v.fps, size: v.size, w: v.w, h: v.h, sound: v.sound })

/** Where the job's clip goes (the server hands it over when it is done). */
export function filmOrigin(asset: string, use: FilmUse): Record<string, unknown> {
  const o = openShot()
  if (use === 'shot' && o) return { suite: 'catalogue', surface: FOR_SHOT, ref: asset, payload: { shot_id: o.shot.id, version: o.version.id } }
  return { suite: 'catalogue', surface: 'film_clip', ref: asset, payload: use === 'new' ? { use: 'new', after: o?.shot.owner_node ?? null } : {} }
}

/** The clip's frames for a film of `seconds` (null: the film's length is not known). */
export function filmFrames(v: FilmValues, seconds: number | null): number | null {
  const ends = [Number(v.end_s) || null, seconds].filter((x): x is number => x != null)
  return ends.length ? Math.max(0, Math.round((Math.min(...ends) - Number(v.start_s)) * Number(v.fps))) : null
}

/** What the clip will be, before the click. */
export function filmCost(v: FilmValues, frames: number | null, own: { w: number; h: number } | null): string {
  const size = v.size === 'own' ? own : { w: Number(v.w), h: Number(v.h) }
  const even = size && { w: size.w - (size.w % 2), h: size.h - (size.h % 2) }
  const mb = even && frames ? (frames * even.w * even.h * BYTES_PER_PIXEL) / 1e6 : 0
  return [frames != null ? `${frames} frames · ${(frames / Number(v.fps)).toFixed(1)} s` : null, even ? `${even.w}×${even.h}` : null,
    mb ? `≈ ${mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${Math.max(1, Math.round(mb))} MB`} on the disk` : null].filter(Boolean).join(' · ')
}

export async function queueFilmClip(): Promise<boolean> {
  const { asset, use, busy } = useFilmClip.getState()
  if (!asset || busy) return false
  useFilmClip.setState({ busy: true })
  try {
    await unwrap(http.POST('/jobs', { body: { recipe: filmRecipe(asset, filmValues()) as never, stage: false, origin: filmOrigin(asset, use) as never } }))
    useFilmClip.setState({ asset: null })
    return true
  } catch (e) {
    useSession.getState().toast(`The clip: ${(e as { detail?: string }).detail ?? e}`, 'error')
    return false
  } finally { useFilmClip.setState({ busy: false }) }
}
