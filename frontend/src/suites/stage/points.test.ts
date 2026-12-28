// D285: the points of a figure's path, a ground's paths and a scatter, moved, added and taken out by one set of rules.
import { describe, expect, it } from 'vitest'
import type { StageObject } from '../../api/types'
import { GROUND_START, groundHeight, onGround, type GroundPath } from './ground'
import { canInsert, inScene, inserted, lineThrough, pointsOf, toOwn, withPoints, type P } from './points'

const path = (points: P[], smooth = false) => ({ id: 'p1', name: 'Path', points, width: 1, smooth, lift: 0.02, visible: true, surface: {} }) as unknown as GroundPath
const ground = (points: P[], smooth = false) => ({ id: 'g', kind: 'prop', transform: { pos: [3, 1, -2], rot: [0, 30, 0], scale: [20, 2, 10] }, ground: { ...GROUND_START, level_m: 0, level_soft_m: 0, paths: [path(points, smooth), { ...path([[0, 0]]), id: 'p2' }] } }) as unknown as StageObject
const scatter = (points: P[], where = 'area') => ({ id: 's', kind: 'scatter', transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, scatter: { where, points } }) as unknown as StageObject

describe('points', () => {
  it('goes between the scene and a turned ground and back, on its shape', () => {
    const g = ground([[2, 1]]), at = inScene(g, [2, 1], [])
    expect(toOwn(g, at[0], at[2])[0]).toBeCloseTo(2); expect(toOwn(g, at[0], at[2])[1]).toBeCloseTo(1)
    expect(onGround(g, at[0], at[2])![0]).toBeCloseTo(2)                                      // the way a click puts a point
    expect(at[1]).toBeCloseTo(1 + 2 * groundHeight(g.ground!, 2, 1, 20, 10))
  })
  it('keeps a point on its ground', () => {
    const [x, z] = toOwn(ground([]), 500, -400)
    expect(Math.abs(x)).toBeLessThanOrEqual(10); expect(Math.abs(z)).toBeLessThanOrEqual(5)
    expect(toOwn(scatter([]), 500, -400)).toEqual([500, -400])
  })
  it('changes one path of a ground only', () => {
    const g = withPoints(ground([[0, 0], [4, 0]]), 'p1', [[1, 1]])
    expect(pointsOf(g, 'p1')).toEqual([[1, 1]]); expect(pointsOf(g, 'p2')).toEqual([[0, 0]]); expect(pointsOf(g, 'gone')).toBeNull()
  })
  it('lays a scatter on the ground under it', () => {
    const g = ground([])
    expect(inScene(scatter([]), [3, -2], [g])[1]).toBeCloseTo(1)
    expect(inScene(scatter([]), [300, 0], [g])[1]).toBe(0)
  })
  it('adds a point between two, round an area, not past the end of a path', () => {
    expect(pointsOf(inserted(ground([[0, 0], [4, 0]]), 'p1', 0), 'p1')).toEqual([[0, 0], [2, 0], [4, 0]])
    expect(canInsert(ground([[0, 0], [4, 0]]), 'p1', 1)).toBe(false)
    expect(pointsOf(inserted(scatter([[0, 0], [2, 0], [2, 2]]), null, 2))).toEqual([[0, 0], [2, 0], [2, 2], [1, 1]])
    expect(canInsert(scatter([[0, 0], [2, 0]], 'path'), null, 1)).toBe(false)
    expect(canInsert(scatter(Array.from({ length: 64 }, (_, i) => [i, 0] as P)), null, 0)).toBe(false)   // the server's most
  })
  it('puts the new point on the curve of a curved path', () => {
    const pts: P[] = [[-4, 0], [0, 4], [4, 0]], mid = pointsOf(inserted(ground(pts, true), 'p1', 0), 'p1')![1]
    expect(mid[1] - mid[0]).toBeGreaterThan(4.2)                                              // outside the straight line between the two (z − x = 4)
  })
  it('draws the line through them: closed round an area, open along a path', () => {
    expect(lineThrough(scatter([[0, 0], [2, 0], [2, 2]]), null, [[0, 0], [2, 0], [2, 2]]).at(-1)).toEqual([0, 0])
    expect(lineThrough(scatter([[0, 0], [2, 0]], 'path'), null, [[0, 0], [2, 0]]).at(-1)).toEqual([2, 0])
  })
})
