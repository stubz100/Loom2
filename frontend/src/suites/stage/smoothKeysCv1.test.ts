// CV1 (D242): smooth and held keys — the spline and quaternion steps, and Clay's sampling with them; old keys unchanged.
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import type { StageCamera, StageObject } from '../../api/types'
import { sampleCamera, sampleObject, smoothstep, type CameraKey, type Ease, type ObjectKey } from './anim'
import { eulerOf, hermite, quatOf, squadDeg } from './spline'
import { keysAround } from './stageStore'

const cam = { id: 'c', name: 'cam', pos: [0, 1.5, 5], target: [0, 1, 0], focal_mm: 35 } as unknown as StageCamera
const ckey = (frame: number, x: number, ease: Ease): CameraKey => ({ frame, ease, pos: [x, 1.5, 5], target: [0, 1, 0], focal_mm: 35 })
const fig = { id: 'f', name: 'fig', kind: 'mannequin', transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] },
  pose: { preset: 'stand', joints: {}, extra: {}, ground: 0, pins: {}, contacts: {}, gaze: null } } as unknown as StageObject
const okey = (frame: number, x: number, elbow: number, ease: Ease): ObjectKey => ({ frame, ease, transform: { pos: [x, 0, 0], rot: [0, x * 10, 0], scale: [1, 1, 1] },
  pose: { preset: 'stand', joints: { r_elbow: [elbow, 0, 0] }, extra: {} } })
const camX = (keys: CameraKey[], f: number) => sampleCamera(cam, keys, f).pos[0]

describe('the spline and the turns (spline.ts)', () => {
  it('a Hermite gap starts and ends on its keys, flat at a stop', () => {
    expect(hermite(2, 5, 0, 10, null, null, 0)).toBeCloseTo(2)
    expect(hermite(2, 5, 0, 10, null, null, 1)).toBeCloseTo(5)
    expect(hermite(0, 1, 0, 10, null, null, 0.5)).toBeCloseTo(0.5)          // both ends at rest: smoothstep's middle
    expect(hermite(0, 1, 0, 10, null, null, 0.01)).toBeLessThan(0.01)       // leaves from rest
  })
  it('Euler ↔ quaternion matches three.js in both orders', () => {
    for (const order of ['XYZ', 'YXZ'] as const) {
      const e = [30, -50, 70]
      const q3 = new THREE.Quaternion().setFromEuler(new THREE.Euler(...e.map(THREE.MathUtils.degToRad) as [number, number, number], order))
      const q = quatOf(e, order)
      expect(Math.abs(q[0] * q3.x + q[1] * q3.y + q[2] * q3.z + q[3] * q3.w)).toBeCloseTo(1, 6)
      eulerOf(q, order).forEach((x, i) => expect(x).toBeCloseTo(e[i], 6))
    }
  })
  it('a smooth turn passes through its keys and stays near the plain blend', () => {
    expect(squadDeg([0, 0, 0], [0, 90, 0], [0, -45, 0], [0, 180, 0], 0, 'YXZ').map((x) => Math.round(x))).toEqual([0, 0, 0])
    expect(squadDeg([0, 0, 0], [0, 90, 0], [0, -45, 0], [0, 180, 0], 1, 'YXZ').map((x) => Math.round(x))).toEqual([0, 90, 0])
    const mid = squadDeg([0, 170, 0], [0, -170, 0], null, null, 0.5, 'XYZ')  // the short way round, read near the blend (180), not -180
    expect(mid[1]).toBeCloseTo(180, 4)
  })
  it('a large turn and back goes there, at every size and weight: an arm raised over the head does not jump to the other side', () => {
    for (const order of ['XYZ', 'YXZ'] as const) for (const axis of [0, 1, 2]) for (const top of [60, 120, 150, 175, -60, -120, -150, -175]) for (const w of [0, 1, 1.5]) {
      const on = (x: number) => [0, 1, 2].map((i) => (i === axis ? x : 0)), up = (s: number) => squadDeg(on(0), on(top), null, on(0), s, order, w, w)
      // about one axis the turn is a number, and squad's own formula on numbers says where it has to be: control points a quarter of the way beyond
      const c0 = -top / 4 * w, c1 = top + top / 2 * w, want = (s: number) => { const k = 2 * s * (1 - s); return top * s * (1 - k) + (c0 + (c1 - c0) * s) * k }
      const at = (q: number[]) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...q.map(THREE.MathUtils.degToRad) as [number, number, number], order))
      for (let i = 0; i <= 20; i++) expect(THREE.MathUtils.radToDeg(at(up(i / 20)).angleTo(at(on(want(i / 20)))))).toBeLessThan(0.01)
    }
  })
  it('and about more than one axis it goes on without a jump', () => {
    const at = (q: number[]) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...q.map(THREE.MathUtils.degToRad) as [number, number, number], 'YXZ'))
    for (const [a, b, c] of [[[0, 0, -8], [-150, 0, -20], [4.42, 26.12, -6.91]], [[10, 30, 0], [-140, -50, 35], [20, 10, -60]], [[0, 0, 0], [-90, 80, 0], [0, 0, 0]], [[30, 0, 0], [-145, 20, 10], [30, 0, 0]]]) {
      const way = Array.from({ length: 101 }, (_, i) => at(squadDeg(a, b, null, c, i / 100, 'YXZ'))), whole = THREE.MathUtils.radToDeg(way[0].angleTo(way[100]))
      const steps = way.slice(1).map((q, i) => THREE.MathUtils.radToDeg(q.angleTo(way[i])))
      expect(Math.max(...steps)).toBeLessThan(whole / 100 * 2.5); expect(steps.reduce((x, y) => x + y)).toBeLessThan(whole * 1.35)
    }
  })
})

describe("Clay's keys reached four ways (anim.ts)", () => {
  it('eased and straight keys sample exactly as before', () => {
    const keys = [ckey(0, 0, 'ease'), ckey(10, 4, 'ease'), ckey(20, 0, 'linear')]
    expect(camX(keys, 5)).toBeCloseTo(4 * smoothstep(0.5))
    expect(camX(keys, 15)).toBeCloseTo(2)
  })
  it('a held key keeps the state before it until its frame', () => {
    const keys = [ckey(0, 0, 'ease'), ckey(10, 4, 'hold')]
    expect(camX(keys, 9)).toBe(0)
    expect(camX(keys, 10)).toBe(4)
  })
  it('smooth keys pass through the middle key without stopping', () => {
    const eased = [ckey(0, 0, 'ease'), ckey(10, 5, 'ease'), ckey(20, 10, 'ease')]
    const smooth = [ckey(0, 0, 'ease'), ckey(10, 5, 'smooth'), ckey(20, 10, 'smooth')]
    const speed = (keys: CameraKey[]) => Math.abs(camX(keys, 10.5) - camX(keys, 9.5))
    expect(speed(eased)).toBeLessThan(0.1)                                    // an eased key is a stop (≈ 0.07 over the frame around it)
    expect(speed(smooth)).toBeGreaterThan(0.4)                                // a smooth key is passed at speed (≈ 0.5 a frame)
    expect(camX(smooth, 10)).toBeCloseTo(5)
    const left = camX(smooth, 10) - camX(smooth, 9.9), right = camX(smooth, 10.1) - camX(smooth, 10)
    expect(left).toBeCloseTo(right, 2)                                        // no kink at the key
  })
  it("a smooth figure's place, turn and joints go through its keys", () => {
    const keys = [okey(0, 0, 0, 'ease'), okey(10, 1, 60, 'smooth'), okey(20, 3, 20, 'smooth')]
    const at = (f: number) => sampleObject(fig, keys, f)
    expect(at(10).transform.pos[0]).toBeCloseTo(1)
    expect(at(10).pose?.joints?.r_elbow?.[0]).toBeCloseTo(60, 4)
    expect(at(10).transform.rot[1]).toBeCloseTo(10, 4)
    const e = at(15).pose?.joints?.r_elbow?.[0] ?? 0
    expect(e).toBeGreaterThan(20); expect(e).toBeLessThan(60)
    expect(Math.abs(at(10.5).transform.pos[0] - at(9.5).transform.pos[0])).toBeGreaterThan(0.05)   // moving through the key
  })
  it('the keys around the playhead (Key between), none on a key', () => {
    const ks = [{ frame: 0 }, { frame: 10 }, { frame: 20 }]
    expect(keysAround(ks, 5)?.map((x) => x.frame)).toEqual([0, 10])
    expect(keysAround(ks, 10)).toBeNull()
    expect(keysAround(ks, 25)).toBeNull()
  })
})
