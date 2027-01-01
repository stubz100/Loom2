// D286: a figure's clip on uneven ground. A clip knows one level floor — the height the figure stood at when it began; here its evaluated
// keys are laid on the grounds' shape (ground.ts, D276): each foot raised or lowered by what the ground does under it, the hips going with
// the lower of the two, the legs bent onto the feet by the IK the floor contact uses (contact.ts), the feet pitched to the slope along the way
// they point. Nothing moves sideways, so a planted foot stays planted. Pure: forward kinematics on an off-screen figure, no render, no store.
import * as THREE from 'three'
import type { StageObject } from '../../../api/types'
import { sampleObject, type ObjectKey } from '../anim'
import { limbsOf, type Body } from '../body'
import { applyPose, mannequin, POSES } from '../builders'
import { standAt } from '../ground'
import { legTo } from './contact'

type Side = 'r' | 'l'
const SIDES: readonly Side[] = ['r', 'l']
/** A figure that starts higher than this over the ground stands on something else (a step, a box): it keeps that height over the ground. */
const ON_IT_M = 0.15
const EASE = 3                                                              // frames each side the hips' height is eased over, and a step's rise
const STILL_M = 0.0125                                                      // a foot moving less than this from one frame to the next is planted
const STEEPEST = 1.7                                                        // a swinging foot starts rising to a step along this slope (about 60°)
const PITCH_MAX = 35                                                        // degrees a foot turns to a slope
const ANKLE = { up: 50, down: 60 }                                          // degrees an ankle bends at most (further only where the clip itself does)
const SAME_M = 1e-4

const clamp = THREE.MathUtils.clamp, deg = THREE.MathUtils.radToDeg, rad = THREE.MathUtils.degToRad

/** The floor the figure's keys stand on over the ground, metres: 0 on the ground itself. */
export function liftOver(grounds: readonly StageObject[], pos: number[]): number {
  const over = pos[1] - standAt(grounds, pos[0], pos[2]).y
  return over > ON_IT_M ? over : 0
}

/** Keys as many as the ground needs: one a frame (a saved animation keeps few, and the ground between two of them would be missed). */
function everyFrame(o: StageObject, keys: ObjectKey[]): ObjectKey[] {
  const first = keys[0].frame, last = keys[keys.length - 1].frame
  if (keys.length > last - first) return keys
  return Array.from({ length: last - first + 1 }, (_, i) => {
    const s = sampleObject(o, keys, first + i)
    return { frame: first + i, ease: 'linear', transform: s.transform, pose: s.pose ?? null } as ObjectKey
  })
}

/** The keys of a clip laid on the grounds. `at`: where the figure stood when it began (the level floor the clip was made on). No ground, or a
 *  level one at that height: the same keys back. */
export function followGround(o: StageObject, keys: ObjectKey[], grounds: readonly StageObject[], at: Pick<StageObject, 'transform'>): ObjectKey[] {
  if (!grounds.length || !keys.length) return keys
  const floor = at.transform.pos[1], lift = liftOver(grounds, at.transform.pos)
  const all = everyFrame(o, keys), body = o.body as unknown as Body | null
  const fig = mannequin(new THREE.MeshBasicMaterial(), POSES.stand, undefined, body)
  const holder = new THREE.Group(); holder.add(fig.root)
  const pose = (k: ObjectKey, up = 0) => {
    const { pos, rot, scale } = k.transform
    applyPose(fig.joints, POSES[k.pose?.preset ?? 'stand'] ?? POSES.stand, k.pose?.joints, k.pose?.ground ?? 0)
    holder.position.set(pos[0], pos[1] + up, pos[2])
    holder.rotation.set(rad(rot[0] ?? 0), rad(rot[1] ?? 0), rad(rot[2] ?? 0))
    holder.scale.set(scale[0] ?? 1, scale[1] ?? 1, scale[2] ?? 1)
    holder.updateMatrixWorld(true)
  }
  const knee = (s: Side) => fig.joints[s === 'r' ? 'r_knee' : 'l_knee'], hip = (s: Side) => fig.joints[s === 'r' ? 'r_hip' : 'l_hip']
  const ankle = (s: Side) => new THREE.Vector3(0, -limbsOf(fig.limbs, s).shin, 0).applyMatrix4(knee(s).matrixWorld)
  const axis = (s: Side, c: 0 | 1 | 2) => new THREE.Vector3().setFromMatrixColumn(knee(s).matrixWorld, c).normalize()
  const shin = (s: Side) => deg(Math.atan2(axis(s, 2).y, axis(s, 1).y))       // the shin's lean about its own side-to-side axis: toes up +

  // what each foot does on the level floor, and the ground under it
  pose({ ...all[0], pose: null })
  const sole = ankle('r').y - all[0].transform.pos[1]                         // an ankle's height over what its foot stands on
  const flat = all.map((k) => {
    pose(k)
    return Object.fromEntries(SIDES.map((s) => {
      const a = ankle(s), g = standAt(grounds, a.x, a.z), x = axis(s, 0), way = new THREE.Vector2(-x.z, x.x)   // x × up: the way the foot points
      way.normalize()
      const rise = clamp(deg(Math.atan(-(g.normal[0] * way.x + g.normal[2] * way.y) / Math.max(0.05, g.normal[1]))), -PITCH_MAX, PITCH_MAX)
      return [s, { a, hip: hip(s).getWorldPosition(new THREE.Vector3()), shin: shin(s), rise, tilt: g.normal[1],
        off: g.y + lift - floor }]
    })) as Record<Side, { a: THREE.Vector3; hip: THREE.Vector3; shin: number; rise: number; tilt: number; off: number }>
  })
  if (flat.every((f) => SIDES.every((s) => Math.abs(f[s].off) < SAME_M && Math.abs(f[s].rise) < 0.05))) return keys

  const n = all.length, shift: Record<Side, number[]> = { r: [], l: [] }, turn: Record<Side, number[]> = { r: [], l: [] }
  const eased = (v: number[], i: number, by: number) => { let sum = 0, c = 0; for (let k = Math.max(0, i - by); k <= Math.min(n - 1, i + by); k++) { sum += v[k]; c++ } return sum / c }
  for (const s of SIDES) {
    const moved = (i: number, k: number) => Math.hypot(flat[i][s].a.x - flat[k][s].a.x, flat[i][s].a.z - flat[k][s].a.z)
    const still = flat.map((_, i) => (i > 0 && moved(i, i - 1) < STILL_M) || (i < n - 1 && moved(i, i + 1) < STILL_M))
    const raw = flat.map((f) => f[s].off)
    for (let i = 0; i < n; i++) {
      let far = 0                                                            // frames to the nearest one it is planted in
      while (far < EASE && !still[i - far] && !still[i + far]) far++
      const w = far / EASE
      // over a step's edge the foot rises before it, never through it; on any slope gentler than that this is the ground's own height
      let up = raw[i]
      for (let k = Math.max(0, i - 12); k <= Math.min(n - 1, i + 12); k++) up = Math.max(up, raw[k] - STEEPEST * moved(i, k))
      // a foot standing on a slope touches it square: its ankle a little higher than over level ground, the steeper the more
      shift[s].push(raw[i] + (up - raw[i]) * w + sole * (1 / Math.max(0.5, flat[i][s].tilt) - 1))
      turn[s].push(eased(flat.map((f) => f[s].rise), i, Math.min(EASE, far)))
    }
  }
  const low = flat.map((_, i) => Math.min(shift.r[i], shift.l[i]))
  const deg2 = (v: number) => Math.round(v * 100) / 100
  // the hips: as high as both legs reach from — never lower than the lower foot takes them for that — and easy: they start down before a
  // foot needs it and come up after (the lowest of the frames around, then their mean: at or under what every frame allows)
  const most = all.map((k, i) => {
    const long = (fig.limbs.thigh + fig.limbs.shin) * (k.transform.scale[1] ?? 1) * 0.999
    const reach = Math.min(...SIDES.map((s) => { const f = flat[i][s], h = Math.hypot(f.a.x - f.hip.x, f.a.z - f.hip.z); return f.a.y + shift[s][i] + Math.sqrt(Math.max(0, long * long - h * h)) - f.hip.y }))
    return Math.min(eased(low, i, EASE), Math.max(reach, low[i]))
  })
  const least = most.map((_, i) => Math.min(...most.slice(Math.max(0, i - 2), i + 3)))

  return all.map((k, i) => {
    const up = eased(least, i, 2)
    const joints = { ...(k.pose?.joints ?? {}) }, extra = { ...(k.pose?.extra ?? {}) } as Record<string, number[]>
    pose(k, up)
    for (const s of SIDES) {
      if (Math.abs(shift[s][i] - up) > SAME_M) {
        const t = legTo(fig, s, flat[i][s].a.y + shift[s][i])
        joints[`${s}_hip`] = t.hip; joints[`${s}_knee`] = t.knee
      }
      const by = shin(s) - flat[i][s].shin - turn[s][i], own = extra[`${s}_ankle`] ?? [0, 0, 0]     // toes down +: what the shin's new lean took, less the slope
      if (Math.abs(by) > 0.05) extra[`${s}_ankle`] = [deg2(clamp(own[0] + (((by + 540) % 360) - 180), Math.min(own[0], -ANKLE.up), Math.max(own[0], ANKLE.down))), own[1] ?? 0, own[2] ?? 0]
    }
    const pos = [k.transform.pos[0], Math.round((k.transform.pos[1] + up) * 1e4) / 1e4, k.transform.pos[2]]
    return { ...k, transform: { ...k.transform, pos }, pose: { ...(k.pose ?? { preset: 'stand', ground: 0, pins: {}, contacts: {}, gaze: null }), joints, extra } } as ObjectKey
  })
}
