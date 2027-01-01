// proto05 wave 4d (D304): the clay of a shot out of the clay of its keyframes — one figure for somebody who is in several, keys at the moments,
// one room for arrangements that were read from two pictures, and one of them taken again after a change.
import { describe, expect, it } from 'vitest'
import type { StageDoc, StageObject } from '../api/types'
import { keyframesOf, sampleDoc } from '../suites/stage/anim'
import { propKeysOf } from '../suites/stage/propKeys'
import { lineUp, outOf, put, standing, takeIn, type Making } from './shotClay'

const how: Making = { line_up: 'auto', ease: 'smooth', others: 'while', walls: 'open' }
const T = (x = 0, z = 0, yaw = 0) => ({ pos: [x, 0, z], rot: [0, yaw, 0], scale: [1, 1, 1] })
const fig = (id: string, who: string | null, x: number, z: number, yaw = 0, more: object = {}) => ({ id, kind: 'mannequin', name: who ?? id, profile_id: who, version: 'v1', visible: true, locked: false, parent: null, parent_joint: null, transform: T(x, z, yaw),
  pose: { preset: 'stand', joints: {}, extra: {}, ground: 0, pins: {}, contacts: {}, gaze: null }, ...more }) as unknown as StageObject
const thing = (id: string, kind: string, name: string, x = 0, z = 0, more: object = {}) => ({ id, kind, name, profile_id: null, visible: true, locked: false, parent: null, parent_joint: null, transform: T(x, z), ...more }) as unknown as StageObject
const doc = (id: string, objects: StageObject[], cam: { pos: number[]; target: number[]; focal_mm?: number } = { pos: [0, 1.5, 4], target: [0, 1, 0] }) => ({ id, name: id, revision: 3, size: { w: 1280, h: 720, fps: 24 }, objects, ambient: null, range: { start: 0, end: 119 }, length: 120, passes: [], tracks: {},
  cameras: [{ id: `cam_${id}`, name: 'Camera 1', roll: 0, sensor_mm: 36, focal_mm: 35, ...cam }], active_camera: `cam_${id}`, keyframes: { camera: {}, objects: {} }, from_keyframes: null }) as unknown as StageDoc
const at = [{ keyframe: 'a', frame: 0 }, { keyframe: 'b', frame: 48 }, { keyframe: 'c', frame: 96 }]
const blank = doc('shot', [])
const who = (d: StageDoc, name: string) => d.objects.find((o) => o.name === name)!
const seen = (d: StageDoc, f: number, name: string) => who(sampleDoc(d, f), name)

describe('one figure throughout', () => {
  const a = doc('stg_a', [fig('f1', 'mara', 0, 0), fig('f2', 'peter', 1, 0)]), b = doc('stg_b', [fig('g1', 'peter', 1, 0), fig('g2', 'mara', 0, 0.5, 90, { pose: { preset: 'sit', joints: { neck: [10, 0, 0] }, extra: {}, ground: 0, pins: {}, contacts: {}, gaze: null } })], { pos: [2, 1.5, 4], target: [0, 1, 0], focal_mm: 50 })
  const d = outOf(blank, at, { a, b }, { ...how, line_up: 'as_is' }), k = keyframesOf(d)
  it('and keys at the moments, only for what changes', () => {
    expect(d.objects.map((o) => o.name).sort()).toEqual(['mara', 'peter'])
    expect(Object.keys(k.objects)).toEqual(['f1'])                                              // Peter stands where he stood
    expect(k.objects.f1.map((x) => x.frame)).toEqual([0, 48])
    expect(k.camera.cam_shot.map((x) => [x.frame, x.focal_mm])).toEqual([[0, 35], [48, 50]])
    expect(seen(d, 48, 'mara').transform).toMatchObject({ pos: [0, 0, 0.5], rot: [0, 90, 0] })
    expect(propKeysOf(d)).toEqual({})                                                           // both are in both
    expect(d.from_keyframes!.taken.map((t) => [t.keyframe, t.arrangement, t.revision, t.things])).toEqual([['a', 'stg_a', 3, { f1: 'f1', f2: 'f2' }], ['b', 'stg_b', 3, { g1: 'f2', g2: 'f1' }]])
  })
  it('a pose that is only named has its joints, so it goes over into the next one', () => {
    const [p, q] = k.objects.f1.map((x) => Object.keys(x.pose!.joints).length)
    expect(p).toBe(q); expect(p).toBeGreaterThan(11)
    expect(seen(d, 24, 'mara').pose!.joints!.neck[0]).toBeGreaterThan(0)
    expect(seen(d, 24, 'mara').pose!.joints!.neck[0]).toBeLessThan(10)
  })
  it('a clay that is alone gives no keys at all', () => {
    const one = outOf(blank, at, { b }, how)
    expect(keyframesOf(one)).toMatchObject({ camera: {}, objects: {} })
    expect(one.cameras[0]).toMatchObject({ id: 'cam_shot', pos: [2, 1.5, 4], focal_mm: 50 })
  })
})

describe('the walls of its place', () => {
  const room = (id: string, more: object = {}) => thing(id, 'set', 'room', 0, 0, { profile_id: 'place', place_set: { kind: 'room', sizes: {} }, ...more }), of = (d: StageDoc) => who(d, 'room').walls_open
  const clays = { b: doc('stg_b', [fig('g1', 'mara', 0, 0), room('s1')]) }
  it('are left out from behind, so a camera that comes to stand outside looks in', () => { expect(of(outOf(blank, at, clays, how))).toBe(true) })
  it('or stay as the keyframe has them', () => {
    expect(of(outOf(blank, at, clays, { ...how, walls: 'whole' }))).toBeFalsy()
    expect(of(outOf(blank, at, { b: doc('stg_b', [room('s1', { walls_open: true })]) }, { ...how, walls: 'whole' }))).toBe(true)
  })
})

describe('who is there when', () => {
  const lamp = (id: string) => thing(id, 'mesh', 'lamp', 2, 0)
  const clays = { a: doc('stg_a', [fig('f1', 'mara', 0, 0)]), b: doc('stg_b', [fig('g1', 'mara', 0, 0), fig('g2', 'peter', 1, 0), lamp('m')]), c: doc('stg_c', [fig('h1', 'mara', 0, 0), lamp('n')]) }
  it('from the keyframe that has them until one that has not', () => {
    const d = outOf(blank, at, clays, how)
    expect([0, 47, 48, 95, 96].map((f) => seen(d, f, 'peter').visible)).toEqual([false, false, true, true, false])
    expect([0, 60, 110].map((f) => seen(d, f, 'lamp').visible)).toEqual([false, true, true])
    expect(seen(d, 60, 'mara').visible).toBe(true)
  })
  it('or throughout', () => { expect(propKeysOf(outOf(blank, at, clays, { ...how, others: 'throughout' }))).toEqual({}) })
  it('a place is always there, once', () => {
    const shop = (id: string) => thing(id, 'set', 'shop', 0, 0, { profile_id: 'shop' })
    const d = outOf(blank, at, { a: doc('stg_a', [shop('s'), fig('f', 'mara', 0, 0)]), b: doc('stg_b', [fig('g', 'mara', 0, 0)]), c: doc('stg_c', [shop('t'), fig('h', 'mara', 0, 0)]) }, how)
    expect(d.objects.filter((o) => o.kind === 'set').length).toBe(1)
    expect(propKeysOf(d)).toEqual({}); expect(keyframesOf(d).objects).toEqual({})
  })
  it('what is hidden in a clay is not in it', () => {
    expect(outOf(blank, at, { a: doc('stg_a', [fig('f1', 'mara', 0, 0), fig('f2', 'peter', 1, 0, 0, { visible: false })]) }, how).objects.map((o) => o.name)).toEqual(['mara'])
  })
})

describe('one room', () => {
  it('by the place both have: the camera goes round, nothing else moves', () => {
    const a = doc('stg_a', [thing('s', 'set', 'shop', 0, 0, { profile_id: 'shop' }), fig('f', 'mara', 1, 0)])
    // the same, but its own floor is turned a quarter and moved
    const l = { turn: 90, move: [3, 0, -2] }, b = doc('stg_b', [thing('t', 'set', 'shop', 0, 0, { profile_id: 'shop', transform: { pos: put([0, 0, 0], l), rot: [0, 90, 0], scale: [1, 1, 1] } }), fig('g', 'mara', 0, 0, 90, { transform: { pos: put([1, 0, 0], l), rot: [0, 90, 0], scale: [1, 1, 1] } })],
      { pos: put([4, 1.5, 0], l), target: put([0, 1, 0], l) })
    const d = outOf(blank, at, { a, b }, how)
    expect(d.from_keyframes!.taken[1]).toMatchObject({ lined: 'place', turn: -90 })
    expect(keyframesOf(d).objects).toEqual({})
    expect(keyframesOf(d).camera.cam_shot[1].pos.map((n) => +n.toFixed(2))).toEqual([4, 1.5, 0])
  })
  it('by the people in both when there is no place: turned for two of them, only moved for one', () => {
    const a = doc('stg_a', [fig('f1', 'mara', 0, 0), fig('f2', 'peter', 2, 0)]), b = doc('stg_b', [fig('g1', 'mara', 5, 5), fig('g2', 'peter', 5, 7)])
    const two = outOf(blank, at, { a, b }, how)
    expect(two.from_keyframes!.taken[1].lined).toBe('people')
    expect(seen(two, 48, 'mara').transform.pos.map((n) => +n.toFixed(2))).toEqual([0, 0, 0])
    expect(seen(two, 48, 'peter').transform.pos.map((n) => +n.toFixed(2))).toEqual([2, 0, 0])
    const one = outOf(blank, at, { a, b: doc('stg_b', [fig('g1', 'mara', 5, 5, 30)]) }, how)
    expect(one.from_keyframes!.taken[1]).toMatchObject({ lined: 'people', turn: 0, move: [-5, 0, -5] })
  })
  it('a copy stands right already, as the one it was copied from was laid', () => {
    const a = doc('stg_a', [fig('f1', 'mara', 0, 0)]), b = doc('stg_b', [fig('g1', 'mara', 5, 0)]), c = { ...b, id: 'stg_c', objects: [fig('g1', 'mara', 5, 1)] } as StageDoc
    const d = outOf(blank, at, { a, b, c }, how)
    expect(d.from_keyframes!.taken[2]).toMatchObject({ lined: 'same', move: [-5, 0, 0] })
    expect(seen(d, 96, 'mara').transform.pos).toEqual([0, 0, 1])
  })
  it('or as it is, when that is asked for or nothing is common', () => {
    const a = doc('stg_a', [fig('f1', 'mara', 0, 0)]), b = doc('stg_b', [fig('g1', 'peter', 5, 0)])
    expect(outOf(blank, at, { a, b }, how).from_keyframes!.taken[1].lined).toBe('as_is')
    expect(lineUp('place', blank, b, {}, 48, [{ t: outOf(blank, at, { a }, how).from_keyframes!.taken[0], frame: 0 }])).toMatchObject({ lined: 'as_is' })
  })
})

describe('one of them again', () => {
  const a = doc('stg_a', [fig('f1', 'mara', 0, 0)]), b = doc('stg_b', [fig('g1', 'mara', 0, 1), fig('g2', 'peter', 1, 0)]), asIs: Making = { ...how, line_up: 'as_is' }
  const made = outOf(blank, at, { a, b }, asIs)
  it('puts what it is now at its moment and leaves the rest', () => {
    const own = { ...made, keyframes: { ...made.keyframes, objects: { ...keyframesOf(made).objects, f1: [...keyframesOf(made).objects.f1, { ...keyframesOf(made).objects.f1[0], frame: 20, transform: T(9, 9) }] } } } as unknown as StageDoc
    const d = takeIn(own, at, 'b', { ...b, revision: 4, objects: [fig('g1', 'mara', 0, 3)] } as StageDoc, asIs)
    expect(keyframesOf(d).objects.f1.map((x) => [x.frame, x.transform.pos[2]])).toEqual([[0, 0], [20, 9], [48, 3]])
    expect(d.objects.map((o) => o.name)).toEqual(['mara'])                                      // Peter was only in this one, and is in it no more
    expect(d.from_keyframes!.taken.map((t) => t.revision)).toEqual([3, 4])
  })
  it('somebody the author gave a motion stays', () => {
    const d = takeIn({ ...made, tracks: { [who(made, 'peter').id]: [{ id: 'b1' }] } } as unknown as StageDoc, at, 'b', { ...b, objects: [fig('g1', 'mara', 0, 3)] } as StageDoc, asIs)
    expect(d.objects.map((o) => o.name)).toEqual(['mara', 'peter'])
  })
  it('everybody new in it goes by calm curves; who was there goes on as they went (D318)', () => {
    expect(made.objects.filter((o) => o.kind === 'mannequin').map((o) => o.curves)).toEqual([{ calm: true, stop: true, limits: {} }, { calm: true, stop: true, limits: {} }])
    const before = { ...made, objects: made.objects.map((o) => ({ ...o, curves: null })) } as unknown as StageDoc      // a shot's clay from before
    const d = takeIn(before, at, 'b', { ...b, objects: [fig('g1', 'mara', 0, 3), fig('g9', 'jo', 2, 0)] } as StageDoc, asIs)
    expect([who(d, 'mara').curves, who(d, 'jo').curves]).toEqual([null, { calm: true, stop: true, limits: {} }])
    const own = { calm: true, stop: false, limits: { head: [[0, 1], [0, 1], [0, 1]] } }                                // and who says it in the keyframe's clay already, as they say it
    expect(who(takeIn(before, at, 'b', { ...b, objects: [fig('g9', 'jo', 2, 0, 0, { curves: own })] } as StageDoc, asIs), 'jo').curves).toEqual(own)
  })
  it('is said, not done: in it, changed since, not in it, no clay', () => {
    const t = made.from_keyframes!.taken[1]
    expect([standing(t, 'stg_b', 3), standing(t, 'stg_b', 4), standing(t, 'stg_x', 1), standing(undefined, 'stg_b', 3), standing(undefined, null, undefined)]).toEqual(['in', 'changed', 'changed', 'out', 'none'])
  })
})

it('a hand on a thing and a look at somebody go by the names they have here', () => {
  const pose = { preset: 'stand', joints: {}, extra: {}, ground: 0, pins: { r_hand: [0, 1, 0] }, contacts: { r_hand: { object_id: 'm2', joint: null } }, gaze: { object_id: 'g2', joint: null, camera: false } }
  const a = doc('stg_a', [fig('f1', 'mara', 0, 0), fig('f2', 'peter', 2, 0), thing('m1', 'prop', 'table')]), b = doc('stg_b', [fig('g1', 'mara', 0, 0, 0, { pose }), fig('g2', 'peter', 2, 0), thing('m2', 'prop', 'table')])
  const d = outOf(blank, at, { a, b }, how)
  expect(keyframesOf(d).objects.f1[1].pose).toMatchObject({ contacts: { r_hand: { object_id: 'm1' } }, gaze: { object_id: 'f2' } })
  expect(outOf(blank, at, { b }, how).objects.find((o) => o.id === 'g1')!.pose).toMatchObject({ contacts: { r_hand: { object_id: 'm2' } } })
})
