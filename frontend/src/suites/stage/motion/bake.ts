// CA1 (proto01_animate 01 step 5: "bake to Stage keys at 24 fps, thinned"): a retargeted clip as the figure's object keys — placed where
// the figure stands and facing its way, one key per frame, then thinned to the keys the linear in-between cannot rebuild within a tolerance.
import type { ObjectKey } from '../anim'
import { feetExtra, type MotionFrame } from './retarget'
import { along, measure, type P2 } from './path'

export interface Placement { pos: number[]; rot: number[]; scale: number[] }

/** RG2b: a key's pose gains the frame's foot turns as `extra` (none without them). */
export const withFeet = (f: Pick<MotionFrame, 'feet'>): { extra?: Record<string, number[]> } => { const extra = feetExtra(f); return extra ? { extra } : {} }

/** A frame's joints as a key has them (hundredths of a degree); S4: its wrists and fingers too, when it has them. */
export const jointsIn = (f: Pick<MotionFrame, 'joints' | 'hands'>): Record<string, number[]> =>
  Object.fromEntries([...Object.entries(f.joints), ...Object.entries(f.hands ?? {})].map(([j, e]) => [j, e!.map((v) => Math.round(v * 100) / 100)]))

/** One key per frame from `start`: the root motion turned by the figure's yaw and scaled with it, the joints as retargeted. */
export function bakeKeys(frames: MotionFrame[], base: Placement, start: number): ObjectKey[] {
  const yaw = ((base.rot[1] ?? 0) * Math.PI) / 180
  const c = Math.cos(yaw), s = Math.sin(yaw), k = base.scale[1] ?? 1
  return frames.map((f, i) => {
    const [x, y, z] = f.offset
    return {
      frame: start + i, ease: 'linear',
      transform: { pos: [base.pos[0] + (x * c + z * s) * k, base.pos[1] + y * k, base.pos[2] + (-x * s + z * c) * k], rot: [...base.rot], scale: [...base.scale] },
      pose: { preset: 'stand', joints: jointsIn(f), ...withFeet(f) },
    }
  })
}

/** CA1: the keys laid along a floor path — each frame as far along it as the clip's (foot-locked) travel has carried the figure, measured
 *  along the clip's own way of travel (its net displacement: a walk forward, a jog backwards, a side-step), facing the path's way turned by
 *  that way (a backward walk faces away from where it goes); the clip's height kept; frames past the path's end dropped. */
export function bakeAlongPath(frames: MotionFrame[], base: Placement, start: number, path: P2[]): ObjectKey[] {
  const m = measure(path)
  const k = base.scale[1] ?? 1
  const out: ObjectKey[] = []
  const nx = frames[frames.length - 1].offset[0] - frames[0].offset[0], nz = frames[frames.length - 1].offset[2] - frames[0].offset[2]
  const net = Math.hypot(nx, nz)
  const [ux, uz] = net > 1e-6 ? [nx / net, nz / net] : [0, 1]                    // the clip's way of travel (+Z when it stays put)
  const turn = (Math.atan2(ux, uz) * 180) / Math.PI
  let dist = 0
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i]
    if (i > 0) dist += ((f.offset[0] - frames[i - 1].offset[0]) * ux + (f.offset[2] - frames[i - 1].offset[2]) * uz) * k
    const a = along(m, Math.max(0, dist))
    out.push({ frame: start + i, ease: 'linear', transform: { pos: [a.pos[0], base.pos[1] + f.offset[1] * k, a.pos[1]], rot: [base.rot[0] ?? 0, a.yaw - turn, base.rot[2] ?? 0], scale: [...base.scale] },
      pose: { preset: 'stand', joints: jointsIn(f), ...withFeet(f) } })
    if (dist >= m.length) break
  }
  return out
}

/** CA1 (01 step 5: "a blend from one clip into the next"): the first `n` keys ease from what the figure was doing (`before(frame)`: its
 *  joints there, or null) into the clip; the placement is the clip's (it already starts where the figure stands). */
export function blendIn(keys: ObjectKey[], before: (frame: number) => Record<string, number[]> | null, n: number): ObjectKey[] {
  return keys.map((key, i) => {
    if (i >= n || !key.pose) return key
    const prev = before(key.frame)
    if (!prev) return key
    const w = (i + 1) / (n + 1)
    const joints = Object.fromEntries(Object.entries(key.pose.joints).map(([j, e]) => [j, prev[j] ? e.map((v, c) => Math.round(lerpDeg(prev[j][c], v, w) * 100) / 100) : e]))
    return { ...key, pose: { ...key.pose, joints } }
  })
}

/** CA1: a loop repeated `times` over, its travel continuing (an in-place loop's offsets stay where they are). */
export function repeatLoop(frames: MotionFrame[], times: number): MotionFrame[] {
  const out = [...frames]
  const step = frames[frames.length - 1].offset
  for (let c = 1; c < times; c++) for (let i = 1; i < frames.length; i++) {
    const f = frames[i]
    out.push({ ...f, offset: [f.offset[0] + step[0] * c, f.offset[1], f.offset[2] + step[2] * c] })
  }
  return out
}

const angleGap = (a: number, b: number) => { let d = (b - a) % 360; if (d > 180) d -= 360; if (d < -180) d += 360; return Math.abs(d) }
const lerpDeg = (a: number, b: number, w: number) => { let d = (b - a) % 360; if (d > 180) d -= 360; if (d < -180) d += 360; return a + d * w }

/** Whether the linear in-between of `a` and `b` rebuilds `m` (joints within `deg`, position within `m` metres). */
function rebuilt(a: ObjectKey, b: ObjectKey, m: ObjectKey, deg: number, metres: number): boolean {
  const w = (m.frame - a.frame) / (b.frame - a.frame)
  for (let i = 0; i < 3; i++) if (Math.abs(a.transform.pos[i] + (b.transform.pos[i] - a.transform.pos[i]) * w - m.transform.pos[i]) > metres) return false
  const down = [a, b, m].map((k) => k.pose?.ground ?? 0)
  if (Math.abs(down[0] + (down[1] - down[0]) * w - down[2]) > metres) return false
  for (const field of ['joints', 'extra'] as const) {                        // RG2b: the feet's turns too — a thinned walk keeps its heel-to-toe roll
    const ja = a.pose?.[field] ?? {}, jb = b.pose?.[field] ?? {}, jm = m.pose?.[field] ?? {}
    for (const n of Object.keys(jm)) {
      const ea = ja[n], eb = jb[n], em = jm[n]
      if (!ea || !eb) return false
      for (let i = 0; i < 3; i++) if (angleGap(lerpDeg(ea[i] ?? 0, eb[i] ?? 0, w), em[i] ?? 0) > deg) return false
    }
  }
  return true
}

/** The fewest keys that rebuild every baked frame within the tolerance: from each kept key, reach as far as the in-between still holds. */
export function thinKeys(keys: ObjectKey[], deg = 1.0, metres = 0.005): ObjectKey[] {
  if (keys.length <= 2) return keys
  const out = [keys[0]]
  let a = 0
  while (a < keys.length - 1) {
    let b = a + 1
    while (b + 1 < keys.length) {
      const next = b + 1
      let ok = true
      for (let m = a + 1; m < next; m++) if (!rebuilt(keys[a], keys[next], keys[m], deg, metres)) { ok = false; break }
      if (!ok) break
      b = next
    }
    out.push(keys[b])
    a = b
  }
  return out
}
