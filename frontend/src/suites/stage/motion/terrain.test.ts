// D286: a clip laid on uneven ground — each foot as high over the ground under it as it was over the level floor, at the same place (so a
// planted foot stays planted), the hips easy, the foot turned to the slope; and nothing at all changed where the ground is level.
import { describe, expect, it } from 'vitest'
import type { StageDoc, StageObject } from '../../../api/types'
import type { ObjectKey } from '../anim'
import { blockKey, groundsOf, type MotionBlock } from '../blocks'
import type { Joint } from '../builders'
import { standAt } from '../ground'
import type { MotionFrame } from './retarget'
import { followGround, liftOver } from './terrain'
import { feet, fig, ground, keysOf, measure, rising } from './terrain.testing'

/** Four strides at 24 fps, as footlock.test's: the hips swing ±25°, the swinging leg's knee bends. */
function walk(n = 96): MotionFrame[] {
  return Array.from({ length: n }, (_, i) => {
    const ph = (i / 24) * Math.PI * 2, swing = 25 * Math.sin(ph), zero = [0, 0, 0]
    const joints = Object.fromEntries((['root', 'spine', 'neck', 'head', 'r_shoulder', 'r_elbow', 'l_shoulder', 'l_elbow'] as Joint[]).map((j) => [j, zero])) as Record<Joint, number[]>
    joints.r_hip = [-swing, 0, 0]; joints.l_hip = [swing, 0, 0]
    joints.r_knee = [Math.max(0, Math.cos(ph)) * 50, 0, 0]; joints.l_knee = [Math.max(0, -Math.cos(ph)) * 50, 0, 0]
    return { joints, offset: [0, 0, 0] as [number, number, number] }
  })
}
describe('a clip on uneven ground (D286)', () => {
  it('is the same clip where there is no ground, and on a level one', () => {
    const o = fig(), keys = keysOf(walk(), o)
    expect(followGround(o, keys, [], o)).toBe(keys)
    expect(followGround(o, keys, [ground({ shape: 'flat' })], o)).toBe(keys)
  })

  it('puts each foot on a slope, up and down, where the clip puts it — planted feet stay, the hips are easy, the feet turned to it', () => {
    for (const metres of [10, -10]) {                                         // one in four, about 14°
      const o = fig(), g = [rising(metres)], level = keysOf(walk(), o), keys = followGround(o, level, g, o), m = measure(level, keys, g, 0)
      expect(keys.length).toBe(level.length)
      expect(keys[keys.length - 1].transform.pos[1]).toBeCloseTo(keys[keys.length - 1].transform.pos[2] * metres / 40, 0)
      expect(Math.sign(keys[keys.length - 1].transform.pos[1])).toBe(Math.sign(metres))
      expect(m.aside).toBeLessThan(0.02); expect(m.under).toBeLessThan(0.01); expect(m.over).toBeLessThan(0.02); expect(m.jerk).toBeLessThan(0.02)
      const still = feet(level).findIndex((x, i, a) => i > 12 && Math.hypot(x.r.x - a[i - 1].r.x, x.r.z - a[i - 1].r.z) < 0.001)
      expect(still).toBeGreaterThan(0)
      const turned = (keys[still].pose!.extra!.r_ankle ?? [0])[0]
      // the shin's lean and the foot's own turn together: the sole along the slope (toes up on the way up: less than the level clip's)
      const lean = (k: ObjectKey) => (k.pose!.joints!.r_hip[0] + k.pose!.joints!.r_knee[0])
      expect(turned + lean(keys[still]) - lean(level[still])).toBeCloseTo(-Math.sign(metres) * 14.04, 0)
    }
  })

  it('over hills and terraces: no foot under the ground, none sliding', () => {
    for (const shape of ['hills', 'terraces', 'dunes'] as const) for (const seed of [1, 2, 3]) {
      const o = fig(), g = [ground({ shape, strength: 1.5, size_m: 6, seed, steps: 5 })]
      o.transform.pos = [1, standAt(g, 1, -6).y, -6]
      const level = keysOf(walk(), o), keys = followGround(o, level, g, o), m = measure(level, keys, g, o.transform.pos[1])
      expect(m.under, `${shape} ${seed}`).toBeLessThan(0.012); expect(m.aside, `${shape} ${seed}`).toBeLessThan(0.02); expect(m.over, `${shape} ${seed}`).toBeLessThan(0.06)
    }
  })

  it('comes up to the ground it was placed in, keeps its height on a box, reads a saved animation\'s few keys at every frame', () => {
    const g = [rising(10)], at = (y: number) => ({ ...fig(), transform: { pos: [0, y, 4], rot: [0, 0, 0], scale: [1, 1, 1] } }) as StageObject      // the ground is 1 m there
    expect(liftOver(g, [0, 1, 4])).toBe(0); expect(liftOver(g, [0, 0, 4])).toBe(0); expect(liftOver(g, [0, 1.1, 4])).toBe(0); expect(liftOver(g, [0, 1.5, 4])).toBeCloseTo(0.5)
    const end = (y: number) => { const o = at(y), k = followGround(o, keysOf(walk(), o), g, o); return k[0].transform.pos[1] }
    expect(end(0)).toBeCloseTo(end(1), 3); expect(end(1.5) - end(1)).toBeCloseTo(0.5, 3)
    const o = fig(), few = [0, 48].map((frame) => ({ frame, ease: 'linear', transform: { pos: [0, 0, frame / 12], rot: [0, 0, 0], scale: [1, 1, 1] }, pose: { preset: 'stand', joints: {} } })) as unknown as ObjectKey[]
    const k = followGround(o, few, g, o)
    expect(k.map((x) => x.frame)).toEqual(Array.from({ length: 49 }, (_, i) => i)); expect(k[24].transform.pos[1]).toBeCloseTo(0.5, 1)
  })

  it('is evaluated again when the ground\'s shape or place changes — not its paths — and only when it follows', () => {
    const b = { id: 'b', source: { kind: 'library', id: 'm', clip: 'Walk' }, start: 0, loops: 1, speed: 1, follow_ground: true } as unknown as MotionBlock
    const doc = (g: StageObject) => ({ objects: [g], size: { fps: 24 }, tracks: {}, cameras: [], range: { start: 0, end: 10 } }) as unknown as StageDoc
    const key = (g: StageObject, block = b) => blockKey(doc(g), fig(), block, fig(), groundsOf(doc(g)).key), base = ground({ strength: 1 })
    expect(key(base)).toBe(key(ground({ strength: 1 })))
    expect(key(ground({ strength: 2 }))).not.toBe(key(base)); expect(key(ground({ strength: 1 }, { pos: [1, 0, 0] }))).not.toBe(key(base))
    expect(key(ground({ strength: 1, paths: [{ id: 'p' }] as never }))).toBe(key(base))
    expect(key(ground({ strength: 2 }), { ...b, follow_ground: false })).toBe(key(base, { ...b, follow_ground: false }))
  })
})
