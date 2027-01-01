// S2c (D315, .docs/proto05/19 §3): a key gets what was moved, its part of the body or everything; a part of it is moved or taken away by itself.
import { describe, expect, it } from 'vitest'
import type { StageObject } from '../../api/types'
import { sampleObject, type ObjectKey } from './anim'
import { jointsOf } from './jointNames'
import { heldWords, jointRemoved, keyWithout, partGone, partKey, partMoved, partRemoved, partsOf, touched } from './partKeys'

const T = (x = 0) => ({ pos: [x, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] })
const pose = (joints: Record<string, number[]> = {}, more: object = {}) => ({ preset: 'stand', joints, extra: {}, ground: 0, pins: {}, contacts: {}, gaze: null, ...more })
const at = (joints: Record<string, number[]> = {}, x = 0, more: object = {}) => ({ id: 'f', kind: 'mannequin', transform: T(x), pose: pose(joints, more) }) as unknown as StageObject
const key = (frame: number, holds?: string[], joints: Record<string, number[]> = {}, x = 0): ObjectKey => ({ frame, ease: 'linear', transform: T(x), pose: pose(joints), ...(holds ? { holds } : {}) })

describe('what an edit changed', () => {
  it('the joints turned, not those that say the same turn in other angles', () => {
    expect(touched(at({ r_elbow: [-20, 0, 0] }), at({ r_elbow: [-60, 0, 0], head: [0, 0.05, 0] }))).toEqual(['r_elbow'])
    expect(touched(at({ r_hip: [100, 180, 180] }), at({ r_hip: [80, 0, 0] }))).toEqual([])
    expect(touched(at({}, 0), at({}, 1))).toEqual(['place'])
  })
  it('where somebody looks is the head’s, what a hand holds the arm’s, how far it is let down the legs’', () => {
    expect(touched(at(), at({}, 0, { gaze: { camera: true } }))).toEqual(['neck', 'head'])
    expect(touched(at(), at({}, 0, { pins: { l_hand: [1, 1, 0] } }))).toEqual(jointsOf('l_arm'))
    expect(touched(at(), at({}, 0, { ground: 0.3 }))).toEqual([...jointsOf('r_leg'), ...jointsOf('l_leg')])
  })
})

describe('the key it writes', () => {
  const now = at({ r_shoulder: [-90, 0, 0], r_elbow: [-20, 0, 0], head: [0, 30, 0] }, 2, { gaze: { camera: true }, pins: { r_hand: [0, 1, 0], l_foot: [1, 0, 0] } })
  it('holds what was moved, its whole part, or everything', () => {
    const k = partKey('moved', 12, 'smooth', now, ['r_shoulder'], undefined)
    expect(k.holds).toEqual(['r_shoulder']); expect(k.pose!.joints).toEqual({ r_shoulder: [-90, 0, 0] })
    expect(k.pose!.pins).toEqual({ r_hand: [0, 1, 0] }); expect(k.pose!.gaze).toBeNull()                       // what hangs on the arm, and nothing of the rest
    const p = partKey('part', 12, 'smooth', now, ['r_shoulder'], undefined)
    expect(p.holds).toEqual(jointsOf('r_arm')); expect(p.pose!.joints.r_elbow).toEqual([-20, 0, 0]); expect(p.pose!.joints.r_wrist).toEqual([0, 0, 0])
    const w = partKey('all', 12, 'smooth', now, ['r_shoulder'], undefined)
    expect('holds' in w).toBe(false); expect(w.pose).toBe(now.pose)
  })
  it('is added to the one there; a key for everything there stays one', () => {
    const first = partKey('moved', 12, 'smooth', now, ['r_shoulder'], undefined), k = partKey('moved', 12, 'smooth', now, ['head'], first)
    expect(k.holds).toEqual(['head', 'r_shoulder']); expect(k.pose!.gaze).toEqual({ camera: true })
    expect('holds' in partKey('moved', 12, 'smooth', now, ['head'], key(12))).toBe(false)
    const kept = partKey('moved', 12, 'smooth', now, ['head'], key(12, ['place'], {}, 7))
    expect(kept.transform.pos[0]).toBe(7)                                                                     // its place was keyed, and nobody moved it since
    expect(partKey('moved', 12, 'smooth', now, ['place'], undefined)).toMatchObject({ holds: ['place'], pose: null, transform: T(2) })
  })
  it('an arm raised over a walk that was keyed leaves the legs to the walk', () => {
    const walk = [0, 12, 24].map((f) => key(f, undefined, { r_hip: [f, 0, 0], r_shoulder: [f / 2, 0, 0] }, f / 12))
    const shown = sampleObject(at(), walk, 6), raised = { ...shown, pose: { ...shown.pose!, joints: { ...shown.pose!.joints, r_shoulder: [-120, 0, 0] } } } as StageObject
    const keys = [walk[0], partKey('moved', 6, 'linear', raised, touched(shown, raised), undefined), ...walk.slice(1)]
    expect(keys[1].holds).toEqual(['r_shoulder'])
    for (const f of [3, 6, 9, 18]) { const a = sampleObject(at(), keys, f), b = sampleObject(at(), walk, f); expect(a.pose!.joints.r_hip).toEqual(b.pose!.joints.r_hip); expect(a.transform).toEqual(b.transform) }
    expect(sampleObject(at(), keys, 6).pose!.joints.r_shoulder[0]).toBeCloseTo(-120, 4)
  })
})

describe('a part of a key by itself', () => {
  const k = key(10, ['place', 'head', 'r_shoulder', 'r_elbow'], { head: [0, 10, 0], r_shoulder: [1, 0, 0], r_elbow: [2, 0, 0] }, 3)
  it('is named in words', () => {
    expect(heldWords(k)).toBe('its spot, head, right shoulder, right elbow'); expect(heldWords(key(0))).toBe('everything')
    expect(heldWords(key(0, jointsOf('l_hand')))).toBe('the left hand'); expect(partsOf(k)).toEqual(['place', 'head', 'r_arm'])
  })
  it('goes to another moment, into the key there if there is one', () => {
    const alone = partMoved([k], 'r_arm', 10, 14)
    expect(alone.map((x) => [x.frame, x.holds])).toEqual([[10, ['place', 'head']], [14, ['r_shoulder', 'r_elbow']]])
    expect(alone[0].pose!.joints).toEqual({ head: [0, 10, 0] })
    const into = partMoved([k, key(14, ['l_knee'], { l_knee: [40, 0, 0] })], 'r_arm', 10, 14)
    expect(into[1].pose!.joints).toEqual({ r_shoulder: [1, 0, 0], r_elbow: [2, 0, 0], l_knee: [40, 0, 0] })
    const whole = partMoved([k, key(14, undefined, { r_elbow: [9, 0, 0], l_knee: [5, 0, 0] })], 'r_arm', 10, 14)[1]
    expect('holds' in whole).toBe(false); expect(whole.pose!.joints).toEqual({ r_shoulder: [1, 0, 0], r_elbow: [2, 0, 0], l_knee: [5, 0, 0] })
    expect(partMoved([k], 'place', 10, 14).map((x) => x.transform.pos[0])).toEqual([3, 3])
  })
  it('is taken away; the last of it takes the key along', () => {
    expect(partRemoved([k], 'r_arm', 10)[0].holds).toEqual(['place', 'head'])
    expect(partRemoved([key(10, ['head'])], 'head', 10)).toEqual([])
    expect(jointRemoved([k], 'r_elbow', 10)[0].holds).toEqual(['place', 'head', 'r_shoulder'])
    expect(partGone([k, key(12, ['r_wrist']), key(20)], 'r_arm').map((x) => x.frame)).toEqual([10, 20])
  })
  it('a key for everything gives one joint up and is then told one by one, with a finger only where it spoke of it', () => {
    const r = keyWithout(key(4, undefined, { r_elbow: [7, 0, 0], r_index1: [30, 0, 0] }), (h) => h === 'head')!
    expect(r.holds).toContain('place'); expect(r.holds).toContain('l_knee'); expect(r.holds).toContain('r_index1'); expect(r.holds).not.toContain('head'); expect(r.holds).not.toContain('r_index2')
    expect(r.pose!.joints.r_elbow).toEqual([7, 0, 0])
  })
})
