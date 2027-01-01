// PW4 (D276): a ground's shape, its paths lying on it, heights taken, and things scattered standing on it — pure, seeded, scenery
import { describe, expect, it } from 'vitest'
import type { StageDoc, StageObject } from '../../api/types'
import { GROUND_START, groundGeometry, groundHeight, normalised, onGround, pathGeometry, pathLine, standAt, type GroundSpec } from './ground'
import { asPiece, canBePiece } from './pieces'
import { expanded, isSceneryId, thingsOf } from './scatter'
import { SURFACE_START } from './surface'

const spec = (p: Partial<GroundSpec> = {}): GroundSpec => ({ ...GROUND_START, level_m: 0, level_soft_m: 0, ...p })
const thing = (id: string, extra: object = {}): StageObject => ({ id, kind: 'prop', name: id, preset: 'block', asset_id: null, transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, visible: true, locked: false, parent: null,
  parent_joint: null, view_layer: null, repeat: null, surfaces: {}, pieces: [], curves: null, pieces_out: false, piece_of: null, ground: null, sky: null, scatter: null, ...extra }) as unknown as StageObject
const ground = (g: Partial<GroundSpec>, t: object = {}) => thing('g', { preset: 'ground', ground: spec(g), transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [40, 1, 40], ...t } })
const slope = { shape: 'heights' as const, n: 2, heights: [0, 1, 0, 1], strength: 4 }                                 // 0 on its left edge, 4 m on its right
const scatter = (s: object) => thing('s', { kind: 'scatter', scatter: { entities: [], where: 'area', points: [[-8, 8], [8, 8], [8, -8], [-8, -8]], count: 40, seed: 3, actions: [], heading: 'towards', spread: 180, offset: 0,
  speed: [1, 1], foot_lock: true, what: 'things', things: [thing('rock')], size: [1, 1], spacing: 0, sink: 0, tilt: 0, jitter: 1, across: 0, ...s } })
const doc = (objects: StageObject[]) => ({ objects, cameras: [{ id: 'c', pos: [0, 1.6, 6], target: [0, 1, 0] }], active_camera: 'c', tracks: {}, range: { start: 0, end: 10 }, size: { fps: 24 } }) as unknown as StageDoc

describe('a ground (PW4)', () => {
  it('has the same shape for the same settings, another for another seed, within its height', () => {
    for (const shape of ['hills', 'dunes', 'terraces'] as const) {
      const a = spec({ shape, strength: 3 }), at = (s: GroundSpec) => Array.from({ length: 60 }, (_, i) => groundHeight(s, i * 1.3 - 40, i * 0.7 - 20, 100, 100))
      expect(at(a)).toEqual(at({ ...a }))
      expect(at(a)).not.toEqual(at({ ...a, seed: 9 }))
      expect(Math.max(...at(a)) - Math.min(...at(a))).toBeGreaterThan(0.3)
      expect(at(a).every((y) => Math.abs(y) <= 3)).toBe(true)
    }
    expect(groundHeight(spec({ shape: 'flat' }), 5, 5, 40, 40)).toBe(0)
  })

  it('is level in its middle as far as asked, then rises', () => {
    const s = spec({ strength: 5, level_m: 6, level_soft_m: 2 })
    for (const [x, z] of [[0, 0], [3, 3], [-5, 1]]) expect(groundHeight(s, x, z, 60, 60)).toBe(0)
    expect(Array.from({ length: 40 }, (_, i) => Math.abs(groundHeight(s, 12 + i * 0.4, 3, 60, 60))).some((y) => y > 0.3)).toBe(true)
  })

  it('reads kept heights between their points, smoothed and upside down', () => {
    const g = ground(slope)
    expect(standAt([g], 20, 0).y).toBeCloseTo(2)                                      // its middle is 0: ±2 at the edges
    expect(standAt([g], -10, 5).y).toBeCloseTo(-1)
    expect(standAt([ground({ ...slope, invert: true })], 20, 0).y).toBeCloseTo(-2)
    expect(standAt([g], 0, 0).normal[0]).toBeLessThan(-0.09)                          // leaning back from the rise
    expect(standAt([g], 99, 0)).toEqual({ y: 0, normal: [0, 1, 0] })                  // off it: the floor
    const spike = spec({ shape: 'heights', n: 3, heights: [0, 0, 0, 0, 1, 0, 0, 0, 0], strength: 1 })
    expect(Math.abs(groundHeight({ ...spike, smooth: 3 }, 10, 0, 20, 20))).toBeLessThan(Math.abs(groundHeight(spike, 10, 0, 20, 20)))
  })

  it('turns and stands with its object', () => {
    const g = ground(slope, { pos: [100, 3, 0], rot: [0, 90, 0] })                     // its right side towards −z
    expect(onGround(g, 100, -20)![0]).toBeCloseTo(20)
    expect(standAt([g], 100, -20).y).toBeCloseTo(5)
    expect(standAt([g], 100, 0).normal[2]).toBeGreaterThan(0.09)
  })

  it('draws faces up, its middle at 0, and a path lying on it at its width', () => {
    const s = spec({ ...slope, samples: 9 }), g = groundGeometry(s, 40, 40)
    expect(g.attributes.normal.getY(40)).toBeCloseTo(1 / Math.sqrt(17), 4)              // up, in the unit frame (4 m over a side of 1)
    const p = { id: 'p', name: 'Road', points: [[-10, 0], [10, 0]], width: 2, smooth: false, lift: 0.02, visible: true, surface: SURFACE_START }
    const strip = pathGeometry(s, p, 40, 1, 40)!
    expect(strip.length).toBeCloseTo(20)
    const pos = strip.geometry.attributes.position, zs = Array.from({ length: pos.count }, (_, i) => pos.getZ(i) * 40)
    expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(2)
    for (let i = 0; i < pos.count; i += 5) expect(pos.getY(i)).toBeCloseTo(groundHeight(s, pos.getX(i) * 40, pos.getZ(i) * 40, 40, 40) + 0.02, 4)
    expect(strip.geometry.attributes.normal.getY(10)).toBeCloseTo(1 / Math.sqrt(17), 3)
    expect(pathGeometry(s, { ...p, points: [[0, 0]] }, 40, 1, 40)).toBeNull()          // being drawn
    expect(pathLine({ points: [[0, 0], [5, 5], [10, 0]], smooth: true }).length).toBeGreaterThan(14.1)
  })

  it('keeps heights 0–1 with their metres, a gap taking its neighbour', () => {
    const r = normalised([2, null, 6, 4, 4, 4, 2, 2, 2], 3)
    expect([r.low, r.range, r.heights[0], r.heights[2], r.heights[4]]).toEqual([2, 4, 0, 1, 0.5])
    expect([0, 1]).toContain(r.heights[1])
  })
})

describe('things scattered (PW4)', () => {
  it('stand on the ground in its place, apart, the same each time — scenery', () => {
    const d = doc([ground(slope), scatter({ spacing: 1.5 })]), a = expanded(d).objects.filter((o) => o.id.startsWith('s~'))
    expect(a.length).toBe(40)
    expect(a.every((o) => isSceneryId(o.id) && o.locked && Math.abs(o.transform.pos[1] - standAt([d.objects[0]], o.transform.pos[0], o.transform.pos[2]).y) < 1e-3)).toBe(true)
    let near = 0
    a.forEach((o, i) => a.slice(i + 1).forEach((q) => { if (Math.hypot(o.transform.pos[0] - q.transform.pos[0], o.transform.pos[2] - q.transform.pos[2]) < 1.5) near++ }))
    expect(near).toBe(0)
    expect(expanded(doc([ground(slope), scatter({ spacing: 1.5 })])).objects.map((o) => o.transform.pos)).toEqual(expanded(d).objects.map((o) => o.transform.pos))
  })

  it('are evenly spaced along a path, headed along it, sunk and leaning as asked', () => {
    const path = { where: 'path', points: [[-10, 0], [10, 0]], count: 5, jitter: 0, heading: 'path', spread: 0, sink: 0.5 }
    const even = thingsOf(scatter(path), doc([]), [])
    expect(even.map((o) => o.transform.pos)).toEqual([-10, -5, 0, 5, 10].map((x) => [x, -0.5, 0]))
    expect(even[0].transform.rot[1]).toBeCloseTo(90)
    const lean = (tilt: number) => thingsOf(scatter({ ...path, tilt, sink: 0 }), doc([]), [ground(slope)])[2].transform.rot
    expect(Math.hypot(lean(0)[0], lean(0)[2])).toBeCloseTo(0)
    expect(Math.hypot(lean(1)[0], lean(1)[2])).toBeGreaterThan(5)
  })

  it('go into a place with it: the points in its frame, standing where they stood', () => {
    const s = scatter({ count: 6 }), set = { pos: [30, 0, 10], rot: [0, 90, 0], scale: [1, 1, 1] } as never
    expect(canBePiece(s)).toBe(true)
    expect(canBePiece(scatter({ what: 'figures' }))).toBe(false)
    const place = thing('pl', { kind: 'set', preset: 'built', transform: set, pieces: [asPiece(s, set), asPiece(ground(slope), set)] })
    const inside = expanded(doc([place])).objects.filter((o) => o.id.includes('~t')), outside = expanded(doc([s, ground(slope)])).objects.filter((o) => o.id.includes('~t'))
    expect(inside.length).toBe(6)
    inside.forEach((o, i) => o.transform.pos.forEach((v, k) => expect(v).toBeCloseTo(outside[i].transform.pos[k], 2)))
    expect(inside.every((o) => o.id.split('~')[0] === 'pl')).toBe(true)
  })
})
