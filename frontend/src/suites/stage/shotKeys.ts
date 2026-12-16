// D246 (KY1, proto04_keys): a shot's keys — moments of its blocking taken in Clay at the playhead (the scene's passes there, through the
// shot's camera), kept on the shot's version, on their own lane at the top of the timeline. A key remembers the clay it was taken from (a
// stamp of the sampled scene at its frame: the things, their poses and clips, the camera), so a key whose clay changed since shows out of date.
import type { Shot, ShotKey, StageDoc } from '../../api/types'
import { sampleDoc } from './anim'

/** FNV-1a, 32 bits, as hex — a cheap stamp, not a security hash. */
function fnv(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return h.toString(16).padStart(8, '0')
}

/** The clay at a frame through a camera, as a stamp: each thing's kind, place, turn, scale, visibility, pose, holder and clip blocks, and
 *  the camera's place, aim and lens. A change to any of them at that frame changes the stamp. */
export function clayStamp(doc: StageDoc, frame: number, cameraId: string | null): string {
  const d = sampleDoc(doc, frame)
  const things = d.objects.map((o) => {
    const x = o as unknown as Record<string, unknown>
    return [o.id, o.kind, o.visible, x.transform, x.pose, x.preset, x.parent, x.parent_joint, x.light, (doc.tracks ?? {})[o.id] ?? null]
  })
  const cam = d.cameras.find((c) => c.id === cameraId) as unknown as Record<string, unknown> | undefined
  return fnv(JSON.stringify([things, cam ? [cam.pos, cam.target, cam.roll, cam.focal_mm, cam.sensor_mm] : null]))
}

/** The shot whose version looks at this scene through this camera (the open one first). */
export function shotOfStage(shots: readonly Shot[], openId: string | null, stageId: string, cameraId: string | null): Shot | null {
  const mine = (x: Shot) => { const v = x.versions.find((y) => y.id === x.current) ?? x.versions[0]; return !!cameraId && v?.stage_id === stageId && v.camera_id === cameraId }
  return shots.find((x) => x.id === openId && mine(x)) ?? shots.find(mine) ?? null
}

export const versionOf = (s: Shot | null) => (s ? s.versions.find((v) => v.id === s.current) ?? s.versions[0] ?? null : null)

export type KeyState = 'clay' | 'stale' | 'outside'
/** How a key stands now: taken from the clay as it is (`clay`), the clay at its frame changed since (`stale`), or outside the shot's range. */
export function keyState(doc: StageDoc, k: ShotKey, range: { start: number; end: number }): KeyState {
  if (k.frame < range.start || k.frame > range.end) return 'outside'
  return k.stamp && k.stamp !== clayStamp(doc, k.frame, k.camera_id ?? null) ? 'stale' : 'clay'
}

export const KEY_STATE_WORDS: Record<KeyState, string> = {
  clay: 'taken from the clay as it is',
  stale: 'the clay at its frame changed since it was taken — take it again',
  outside: "outside the shot's range — not used",
}
