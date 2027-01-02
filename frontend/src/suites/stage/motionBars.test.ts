// S4 (D315, proto05/23 §2-4): the motions of a figure as bars in rows.
import { describe, expect, it } from 'vitest'
import type { StageDoc, StageObject } from '../../api/types'
import { sampleFigure, type BlockRun, type ObjectKey } from './anim'
import { liesOver, type MotionBlock } from './blocks'
import { PLACE } from './jointKeys'
import { jointsOf } from './jointNames'
import { dragPatch } from './blockEdit'
import { barFrames, barLabel, barOfKeys, barWords, endOf, keepsItsKeys, keysOfBar, keysThrough, mirroredBar, moved, newBar, nextRow, ownBar, ownKeys, partsWith, placed, rowBar, shiftedRow, withBar } from './motionBars'
import type { Over } from './motionRows'

const lib = (id: string, start: number, length: number, more: Partial<MotionBlock> = {}) => newBar({ id, source: { kind: 'library', id: 'f', clip: id }, start, length, ...more })
const rows = (bs: MotionBlock[]) => Object.fromEntries(bs.map((b) => [b.id, b.row]))
const ana = { id: 'ana', name: 'Ana', kind: 'mannequin', visible: true, transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, pose: { preset: 'stand', joints: {}, extra: {}, ground: 0, pins: {}, contacts: {}, gaze: null } } as unknown as StageObject
const pose = (joints: Record<string, number[]>) => ({ preset: 'stand', joints })
const arm = { parts: ['r_arm'] as MotionBlock['parts'] }, hand = { parts: ['r_hand'] as MotionBlock['parts'] }

describe('which row a motion is on', () => {
  it('one that moves a part goes above what it meets; the whole figure goes beneath those', () => {
    let bs = placed([], lib('arm', 10, 20, arm)); expect(rows(bs)).toEqual({ arm: 0 })
    bs = placed(bs, lib('walk', 0, 50)); expect(rows(bs)).toEqual({ arm: 1, walk: 0 })
    bs = placed(bs, lib('fist', 15, 10, hand)); expect(rows(bs)).toEqual({ arm: 1, walk: 0, fist: 2 })
    bs = placed(bs, lib('later', 50, 30)); expect(rows(bs)).toEqual({ arm: 1, walk: 0, fist: 2, later: 0 })                // after the walk: beside it
    bs = placed(bs, lib('over', 40, 20)); expect(rows(bs)).toEqual({ arm: 1, walk: 0, fist: 2, later: 0, over: 1 })        // of two for everything the newer one above; the arm is over by then
  })
  it('up and down change places with what it meets, and only with that', () => {
    const bs = [lib('walk', 0, 50), lib('arm', 10, 20, { ...arm, row: 1 }), lib('fist', 15, 10, { ...hand, row: 2 }), lib('wave', 35, 10, { ...arm, row: 1 })]
    expect(nextRow(bs, 'fist', 1)).toBeNull(); expect(nextRow(bs, 'arm', 1)?.id).toBe('fist')
    expect(rows(shiftedRow(bs, 'arm', 1))).toEqual({ walk: 0, arm: 3, fist: 2, wave: 1 })
    const up = shiftedRow([bs[0], bs[1], bs[2]], 'arm', 1); expect(rows(up)).toEqual({ walk: 0, arm: 2, fist: 1 })
    expect(rows(shiftedRow(up, 'arm', -1))).toEqual({ walk: 0, arm: 1, fist: 2 })
    expect(shiftedRow(bs, 'walk', -1)).toBe(bs)
    expect(rows(shiftedRow([bs[0], bs[1]], 'arm', -1))).toEqual({ walk: 1, arm: 0 })                                       // beneath the walk: it is hidden there, as asked
  })
  it('pulled to another time it stays on its row until it meets one there', () => {
    const bs = [lib('walk', 0, 50), lib('a', 0, 10, { ...arm, row: 1 }), lib('b', 20, 10, { ...hand, row: 1 })]
    expect(rows(moved(bs, { ...bs[2], start: 60 }))).toEqual({ walk: 0, a: 1, b: 1 }); expect(rows(moved(bs, { ...bs[2], start: 5 }))).toEqual({ walk: 0, a: 1, b: 2 })
  })
})

describe('a motion with keys of its own', () => {
  const keys: ObjectKey[] = [{ frame: 0, ease: 'smooth', holds: ['r_shoulder'], transform: ana.transform, pose: pose({ r_shoulder: [-80, 0, 0] }) }, { frame: 10, ease: 'smooth', holds: ['r_shoulder'], transform: ana.transform, pose: pose({ r_shoulder: [-20, 0, 0] }) }]
  const own = newBar({ id: 'own', source: { kind: 'own', id: '', clip: '' }, start: 20, length: 12, ...arm, keys: keys as never })
  it('its keys are changed in the scene’s frames, and it grows with one that is pulled out of it', () => {
    const at = (b: MotionBlock) => [b.start, b.length, b.keys.map((k) => (k as unknown as ObjectKey).frame)]
    expect(at(keysThrough(own, (ks) => ks.map((k) => (k.frame === 30 ? { ...k, frame: 45 } : k))))).toEqual([20, 26, [0, 25]])
    expect(at(keysThrough(own, (ks) => ks.map((k) => (k.frame === 20 ? { ...k, frame: 15 } : k))))).toEqual([15, 17, [0, 15]])
    expect(at(keysThrough(own, (ks) => ks.slice(1)))).toEqual([20, 12, [10]])
    expect(rowBar('bar:ana|own')).toEqual(['ana', 'own']); expect(rowBar('obj:ana')).toBeNull(); expect(barFrames({ tracks: { ana: [own] } } as never)).toEqual([20, 30])
  })
  it('begins with the part as it stands there, or on top with nothing added', () => {
    const b = ownBar(ana, ['r_arm', 'r_hand'], 7, 24, 'instead'), k = b.keys[0] as unknown as ObjectKey
    expect(k.holds).toEqual([...jointsOf('r_arm'), ...jointsOf('r_hand')].sort((x, y) => k.holds!.indexOf(x) - k.holds!.indexOf(y))); expect([b.start, endOf(b), liesOver(b), b.blend_in]).toEqual([7, 30, true, 6])
    expect((ownBar({ ...ana, pose: { ...ana.pose!, joints: { r_shoulder: [1, 2, 3] } } } as never, ['r_arm'], 0, 24, 'on_top').keys[0] as unknown as ObjectKey).pose!.joints.r_shoulder).toEqual([0, 0, 0])
  })
  it('made of somebody’s keys nothing looks different, for a part and for everything', () => {
    const k = (frame: number, x: number, holds?: string[], ease: ObjectKey['ease'] = 'smooth'): ObjectKey => ({ frame, ease, ...(holds ? { holds } : {}), transform: { pos: [x / 50, 0, 0], rot: [0, x, 0], scale: [1, 1, 1] }, pose: pose({ r_shoulder: [-x, x / 3, 0], r_elbow: [-x / 2, 0, 0], head: [0, x / 4, 0] }) })
    const layer = [k(0, 0), k(10, 60, ['r_shoulder', 'r_elbow']), k(16, 20, ['r_shoulder', 'head'], 'linear'), k(24, 90), k(40, 10, ['r_shoulder', PLACE])]
    for (const part of ['r_arm', 'head', PLACE, null] as const) {
      const made = barOfKeys(layer, part)!, run = (b: MotionBlock): BlockRun => ({ id: b.id, row: 0, start: b.start, end: endOf(b), blendIn: 0, keys: b.keys.map((x) => ({ ...(x as unknown as ObjectKey), frame: (x as unknown as ObjectKey).frame + b.start })), over: { parts: b.parts ?? null, lies: 'instead', strength: 1, own: true } })
      for (let f = -2; f < 45; f++) {
        const a = sampleFigure(ana, layer, [], f), b = sampleFigure(ana, made.layer, [run(made.bar)], f)
        b.transform.pos.forEach((v, i) => expect(v).toBeCloseTo(a.transform.pos[i], 9)); expect(b.transform.rot[1]).toBeCloseTo(a.transform.rot[1], 9)
        for (const j of ['r_shoulder', 'r_elbow', 'head']) (b.pose!.joints![j] ?? [0, 0, 0]).forEach((v, i) => expect(v).toBeCloseTo((a.pose!.joints![j] ?? [0, 0, 0])[i], 6))
      }
    }
    for (const part of ['r_arm', 'head', null] as const) {                                                                  // and back again
      const made = barOfKeys(layer, part)!, again = keysOfBar(made.layer, { ...made.bar, start: made.bar.start })
      for (let f = -2; f < 45; f++) { const a = sampleFigure(ana, layer, [], f), b = sampleFigure(ana, again, [], f); for (const j of ['r_shoulder', 'r_elbow', 'head']) (b.pose!.joints![j] ?? [0, 0, 0]).forEach((v, i) => expect(v).toBeCloseTo((a.pose!.joints![j] ?? [0, 0, 0])[i], 6)) }
    }
    expect(barOfKeys(layer.slice(0, 1), null)).toBeNull(); expect(barOfKeys(layer, 'l_arm')!.bar.parts).toEqual(['l_arm'])          // two keys for everything hold it too
  })
  it('right for left', () => { const b = mirroredBar(own); expect(b.parts).toEqual(['l_arm']); expect((b.keys[0] as unknown as ObjectKey).holds).toEqual(['l_shoulder']); expect((b.keys[0] as unknown as ObjectKey).pose!.joints.l_shoulder).toEqual([-80, 0, 0]) })
})

it('goes back to the figure’s keys only where it says the same there', () => {
  const own = newBar({ id: 'own', source: { kind: 'own', id: '', clip: '' }, start: 20, length: 12, ...arm, keys: [{ frame: 0, ease: 'smooth', transform: ana.transform, pose: pose({}), holds: ['r_shoulder'] }] as never })
  expect(keepsItsKeys([own], own)).toBeNull(); expect(keepsItsKeys([own, lib('walk', 50, 10)], own)).toBeNull()
  expect(keepsItsKeys([own, lib('walk', 0, 30)], own)).toMatch(/would cover them/); expect(keepsItsKeys([own], { ...own, strength: 0.5 })).toMatch(/full strength/)
  expect(keepsItsKeys([own], { ...own, lies: 'on_top' })).toMatch(/in the place/); expect(keepsItsKeys([own], { ...own, keys: [] })).toMatch(/no keys/)
})
it('the ends of a motion of one’s own stop at its keys, which stay at their moments; Alt pulls them in it', () => {
  const own = newBar({ id: 'own', source: { kind: 'own', id: '', clip: '' }, start: 20, length: 30, ...arm, keys: [5, 12].map((frame) => ({ frame, ease: 'smooth', transform: ana.transform, pose: pose({}), holds: ['r_shoulder'] })) as never })
  const at = (mode: 'move' | 'in' | 'out' | 'slip', by: number) => { const p = dragPatch(own, mode, by, 24), b = { ...own, ...p }; return p && [b.start, b.length, b.keys.map((k) => b.start + (k as unknown as ObjectKey).frame)] }
  expect(at('move', 10)).toEqual([30, 30, [35, 42]]); expect(at('move', -90)).toEqual([0, 30, [5, 12]])
  expect(at('in', 3)).toEqual([23, 27, [25, 32]]); expect(at('in', 9)).toEqual([25, 25, [25, 32]]); expect(at('in', -50)).toEqual([0, 50, [25, 32]])
  expect(at('out', -50)).toEqual([20, 13, [25, 32]]); expect(at('out', 6)).toEqual([20, 36, [25, 32]])
  expect(at('slip', 50)).toEqual([20, 30, [42, 49]]); expect(at('slip', -50)).toEqual([20, 30, [20, 27]]); expect(dragPatch(own, 'in', 0, 24)).toBeNull()
})
it('a recorded motion made keys of its own plays as it did: a part, both legs with the feet where they were, on top', () => {
  const J = ['root', 'spine', 'neck', 'head', 'r_shoulder', 'r_elbow', 'l_shoulder', 'l_elbow', 'r_hip', 'r_knee', 'l_hip', 'l_knee']
  const said = (from: number, n: number, by: number): ObjectKey[] => Array.from({ length: n }, (_, i) => ({ frame: from + i, ease: 'linear', transform: { pos: [i / 30, Math.sin(i / 5) * 0.06, 0], rot: [0, 0, 0], scale: [1, 1, 1] },
    pose: { ...pose(Object.fromEntries(J.map((j, k) => [j, [Math.sin(i / 7 + k) * by, Math.cos(i / 9 + k) * by / 3, Math.sin(i / 11) * by / 4]]))), extra: {}, ground: Math.sin(i / 6) * 0.05, pins: {}, contacts: {}, gaze: null } as ObjectKey['pose'] }))
  const walk: BlockRun = { id: 'walk', start: 0, end: 60, blendIn: 0, keys: said(0, 61, 30), floor: 0 }
  const whole = ownKeys(ana, walk), again: BlockRun = { ...walk, keys: whole, over: { parts: null, lies: 'instead', strength: 1, own: true } }                       // one of everything: the spot too
  for (let f = 0; f <= 60; f++) {
    const a = sampleFigure(ana, [], [walk], f), b = sampleFigure(ana, [], [again], f)
    for (const j of J) (b.pose!.joints![j] ?? [0, 0, 0]).forEach((v, i) => expect(Math.abs(v - a.pose!.joints![j]![i]), `${j} at ${f}`).toBeLessThan(1.5))
    b.transform.pos.forEach((v, i) => expect(Math.abs(v - a.transform.pos[i])).toBeLessThan(0.01)); expect(Math.abs((b.pose!.ground ?? 0) - (a.pose!.ground ?? 0))).toBeLessThan(0.01)
  }
  const cases: Partial<Over>[] = [{ parts: ['r_arm'] }, { parts: ['r_leg', 'l_leg'] }, { parts: ['r_leg', 'l_leg', 'body'], lies: 'on_top' }, { parts: ['body', 'head'], lies: 'on_top' }, { parts: ['r_arm', 'l_arm'], strength: 0.6 }]
  for (const c of cases) {
    const over: Over = { parts: null, lies: 'instead', strength: 1, own: false, ...c }, rec: BlockRun = { id: 'rec', row: 1, start: 15, end: 45, blendIn: 5, blendOut: 5, keys: said(15, 31, 50), floor: 0, over }
    const own = ownKeys(ana, rec), mine: BlockRun = { ...rec, keys: own.map((k) => ({ ...k, frame: k.frame + 15 })), over: { ...over, own: true } }
    expect(own.length).toBeLessThan(31)
    for (let f = 10; f < 50; f++) {
      const a = sampleFigure(ana, [], [walk, rec], f), b = sampleFigure(ana, [], [walk, mine], f)
      for (const j of J) (b.pose!.joints![j] ?? [0, 0, 0]).forEach((v, i) => expect(Math.abs(v - (a.pose!.joints![j] ?? [0, 0, 0])[i]), `${JSON.stringify(c)} ${j} at ${f}`).toBeLessThan(1.5))
      const high = (o: StageObject) => o.transform.pos[1] - (o.pose!.ground ?? 0)
      expect(Math.abs(high(b) - high(a)), `${JSON.stringify(c)} feet at ${f}`).toBeLessThan(0.01)
    }
  }
})

it('a motion of everything that now moves a part takes the corrections over it along', () => {
  const fix = (frame: number): ObjectKey => ({ frame, ease: 'ease', correction: true, transform: ana.transform, pose: pose({ head: [0, 30, 0] }) })
  const d = { objects: [ana], tracks: { ana: [lib('walk', 10, 30)] }, keyframes: { camera: {}, objects: { ana: [fix(12), fix(60)] } } } as unknown as StageDoc, next = withBar(d, 'ana', 'walk', { parts: ['head'] })
  expect(next.tracks!.ana[0].keys.map((k) => (k as unknown as ObjectKey).frame)).toEqual([2]); expect((next.keyframes as { objects: Record<string, ObjectKey[]> }).objects.ana.map((k) => k.frame)).toEqual([60])
  expect(withBar(d, 'ana', 'walk', { speed: 2 }).keyframes).toBe(d.keyframes)
})
it('says in words what it moves and how', () => {
  expect(barWords({ parts: ['r_arm', 'l_arm', 'head'] })).toBe('head, both arms'); expect(barWords({ parts: null })).toBe('everything')
  expect(barLabel(lib('Punch', 0, 9, { ...arm, lies: 'on_top', strength: 0.5 }))).toBe('Punch · right arm · on top · 50 %'); expect(barLabel(lib('Walk', 0, 9, { loops: 3 }))).toBe('Walk ×3')
  expect(partsWith(null, 'head', false)).toHaveLength(8); expect(partsWith(partsWith(null, 'head', false), 'head', true)).toBeNull(); expect(partsWith(['head'], 'head', false)).toEqual(['head'])
})
