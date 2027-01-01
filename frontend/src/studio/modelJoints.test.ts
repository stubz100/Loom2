// S3 (D316, D317): setting the joints in a 3D body by hand — what a dot pulled in a view does, what goes along, the other side, a skeleton begun
// from the sizes, and what is said of how sure a joint is.
import { describe, expect, it } from 'vitest'
import { DEFAULT_BODY } from '../suites/stage/body'
import { SKELETON } from '../suites/stage/jointNames'
import { measure } from '../suites/stage/modelSkeleton'
import { noseUnits } from '../suites/stage/body'
import { READ } from '../suites/stage/modelSkeleton.testing'
import { across, below, bones, framed, fromSizes, goesWith, hangsOn, namesOf, nearestLast, otherSide, partOfPoint, pointWord, pulled, sureOf, toScreen, whole, zoomed, type Joints, type Look } from './modelJoints'

const J = READ.joints as Joints, look = (x: Partial<Look> = {}): Look => ({ at: [0, 0.5, 0], span: 1, yaw: 0, pitch: 0, ...x })

describe('the points', () => {
  it('each hang on something, and are called what they are', () => {
    expect(Object.keys(J).filter((n) => n !== 'root' && !hangsOn(n))).toEqual([])
    expect(['r_index_tip', 'l_toe', 'r_heel', 'l_ear', 'nose'].map(hangsOn)).toEqual(['r_index3', 'l_ball', 'r_ankle', 'head', 'head'])
    expect(['r_index_tip', 'r_index1', 'l_toe', 'l_small', 'l_heel'].map(pointWord)).toEqual(['right index · tip', 'right index · knuckle', 'left big toe', 'left small toe', 'left heel'])
    expect(['r_index_tip', 'l_toe', 'nose'].map(partOfPoint)).toEqual(['r_hand', 'l_leg', 'head'])
  })
  it('stand in the list part by part, every one once', () => {
    const all = (['head', 'body', 'r_arm', 'r_hand', 'l_arm', 'l_hand', 'r_leg', 'l_leg'] as const).flatMap((p) => namesOf(p, J))
    expect(all.slice().sort()).toEqual(Object.keys(J).sort())
    expect(namesOf('r_hand', J).slice(0, 4)).toEqual(['r_thumb1', 'r_thumb2', 'r_thumb3', 'r_thumb_tip'])
    expect(bones(J).every(([a, b]) => J[a] && J[b])).toBe(true)
  })
})

describe('a dot pulled in a view', () => {
  it('goes where the pointer goes, and never nearer or further', () => {
    for (const l of [look(), look({ yaw: 90 }), look({ yaw: -130, pitch: 35 }), look({ pitch: 85 })]) {
      const p = [0.1, 0.6, -0.05], [x, y] = toScreen(p, l, 400, 800), by = across(30, -50, l, 800), [x2, y2] = toScreen(p.map((v, i) => v + by[i]), l, 400, 800)
      expect(x2 - x).toBeCloseTo(30); expect(y2 - y).toBeCloseTo(-50)
    }
    expect(across(10, 0, look(), 100)[2]).toBeCloseTo(0)                                            // from the front nothing is said about the depth
    expect(across(10, 0, look({ yaw: 90 }), 100)[0]).toBeCloseTo(0)                          // from its left nothing about across; to the right is to the back
    expect(across(10, 0, look({ yaw: 90 }), 100)[2]).toBeCloseTo(-0.1)
  })
  it('is the near one of two that lie over one another, from every side, and the picked one before all', () => {
    const two = { l_knee: [0.06, 0.3, 0], r_knee: [-0.06, 0.3, 0] } as Joints, top = (yaw: number, sel: string | null = null) => nearestLast(['l_knee', 'r_knee'], two, look({ yaw }), sel).at(-1)
    expect([top(90), top(-90)]).toEqual(['l_knee', 'r_knee']); expect(top(90, 'r_knee')).toBe('r_knee')
  })
  it('takes along what hangs on it, or goes alone', () => {
    const along = pulled(J, 'r_wrist', [0.01, 0, 0], true), alone = pulled(J, 'r_wrist', [0.01, 0, 0], false)
    expect(Object.keys(along).sort()).toEqual(below('r_wrist', J).sort()); expect(Object.keys(along).length).toBe(21)
    expect(along.r_index_tip[0]).toBeCloseTo(J.r_index_tip[0] + 0.01); expect(Object.keys(alone)).toEqual(['r_wrist'])
    expect([goesWith('r_wrist'), goesWith('l_ankle'), goesWith('head'), goesWith('r_index1'), goesWith('r_elbow'), goesWith('r_index_tip')]).toEqual([true, true, true, true, false, false])
  })
  it('is made alike on the other side, about the middle of the hips', () => {
    const o = otherSide(J, 'r_elbow'), mid = (J.r_hip[0] + J.l_hip[0]) / 2
    expect(o.l_elbow).toEqual([expect.closeTo(2 * mid - J.r_elbow[0], 4), J.r_elbow[1], J.r_elbow[2]]); expect(Object.keys(o).length).toBe(22)
    expect(otherSide(J, 'chest')).toEqual({})
  })
})

describe('what is looked at', () => {
  it('comes closer about the pointer', () => {
    const l = look({ yaw: 40 }), p = across(120 - 200, 300 - 400, l, 800).map((v, i) => v + l.at[i]), z = zoomed(l, 0.5, 120, 300, 400, 800), [x, y] = toScreen(p, z, 400, 800)
    expect(z.span).toBe(0.5); expect(x).toBeCloseTo(120); expect(y).toBeCloseTo(300)
  })
  it('is whole in a narrow view: a hand, the feet, somebody with an arm up', () => {
    for (const f of ['r_hand', 'feet', 'head'] as const) { const q = look({ ...framed(f, J, 0.6) }), names = Object.keys(J).filter((n) => (f === 'feet' ? /_(ankle|ball|toe|small|heel)$/.test(n) : partOfPoint(n) === f))
      for (const n of names) for (const yaw of [0, 90]) { const [x, y] = toScreen(J[n], { ...q, yaw }, 480, 800); expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(480); expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(800) } }
    const up = { ...J, r_middle_tip: [-0.3, 1.25, 0] }, [, y] = toScreen(up.r_middle_tip, look(whole(up, 0.6)), 480, 800)
    expect(y).toBeGreaterThan(0)
  })
})

describe('a skeleton begun from the sizes', () => {
  it('has every joint and every point, both sides, and one can be built on it', () => {
    const s = fromSizes({ ...DEFAULT_BODY, height_m: 1.7 }, null)
    expect(Object.keys(s.joints).sort()).toEqual(Object.keys(J).sort())
    for (const j of SKELETON) expect(s.joints[j].every(Number.isFinite)).toBe(true)
    for (const n of Object.keys(s.joints).filter((x) => x.startsWith('r_'))) { const o = s.joints[n.replace('r_', 'l_')]; expect(o[0]).toBeCloseTo(-s.joints[n][0], 3); expect(o[1]).toBeCloseTo(s.joints[n][1], 3) }
    expect(s.joints.r_wrist[0]).toBeLessThan(0); expect(s.joints.nose[2]).toBeGreaterThan(0)           // its right at −x, its face to the front
    expect(s.joints.r_thumb_tip[2]).toBeGreaterThan(s.joints.r_pinky_tip[2])                             // an arm hangs: the thumb to the front
    expect(s.joints.r_middle_tip[1]).toBeLessThan(s.joints.r_wrist[1]); expect(s.joints.r_heel[2]).toBeLessThan(s.joints.r_ankle[2]); expect(s.joints.r_toe[2]).toBeGreaterThan(s.joints.r_ball[2])
    const m = measure(s as never, noseUnits({ ...DEFAULT_BODY }))
    expect(m.hands).toEqual(['r', 'l']); expect(m.hip).toBeGreaterThan(0)
  })
})

describe('how sure a joint is', () => {
  const s = { by_hand: ['r_elbow'], of: 'm', how: 'model' as const }, read = { of: 'm', off_cm: { r_knee: 1.24, r_hip: 4, r_index2: 1.4 }, sides: { r_knee: 30, r_hip: 20, r_index2: 20 }, lost: ['l_hand'] }
  it('is told in a few words, and a doubt only where there is one', () => {
    expect(sureOf('r_elbow', s, read)).toEqual({ says: 'by hand', doubt: false })
    expect(sureOf('r_knee', s, read)).toEqual({ says: '± 1.2 cm, 30 sides', doubt: false })
    expect(sureOf('r_hip', s, read).doubt).toBe(true); expect(sureOf('r_index2', s, read).doubt).toBe(true)        // a finger is a small thing
    expect(sureOf('l_index2', s, read)).toEqual({ says: 'not seen, from the other side', doubt: true })
    expect(sureOf('waist', s, read)).toEqual({ says: 'between the others', doubt: false })
  })
  it('never by what was read from another 3D body', () => {
    expect(sureOf('r_hip', s, { ...read, of: 'older' })).toEqual({ says: 'read', doubt: false })
    expect(sureOf('r_hip', { ...s, how: 'picture' as never }, null)).toEqual({ says: 'from the sizes', doubt: true })
  })
})
