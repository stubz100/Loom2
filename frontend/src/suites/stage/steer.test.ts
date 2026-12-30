// D300: the camera moved with the mouse while one looks through it.
import { describe, expect, it } from 'vitest'
import type { StageCamera } from '../../api/types'
import { steered } from './steer'

const cam = (p: Partial<StageCamera> = {}) => ({ id: 'c', name: 'Camera 1', pos: [0, 1.5, 4], target: [0, 1, 0], focal_mm: 35, sensor_mm: 36, roll: 0, ...p }) as StageCamera
const far = (a: number[], b: number[]) => Math.hypot(...a.map((x, i) => x - b[i]))

describe('steered', () => {
  it('goes around what it looks at and keeps its distance', () => {
    const c = cam(), n = steered(c, 'around', 200, 40, 500, 16 / 9)
    expect(n.target).toEqual(c.target)
    expect(far(n.pos, n.target)).toBeCloseTo(far(c.pos, c.target), 2)
    expect(n.pos[0]).toBeLessThan(-1)                                             // dragged to the right: the camera goes to the left, as in the free view
    expect(n.pos[1]).toBeGreaterThan(c.pos[1])                                    // dragged down: it rises
  })
  it('never turns over the top', () => {
    const n = steered(cam(), 'around', 0, 5000, 500, 16 / 9)
    expect(n.pos[1]).toBeGreaterThan(4.9)
    expect(Math.abs(n.pos[2])).toBeGreaterThan(0.01)
  })
  it('slides with the pointer: a point it looks at stays under it', () => {
    const c = cam({ pos: [0, 1, 4] }), n = steered(c, 'slide', 100, 0, 500, 16 / 9), high = (2 * 4 * (36 / 35 / 2)) / (16 / 9)      // metres the picture is high there
    expect(n.pos[0]).toBeCloseTo((-100 * high) / 500, 2)
    expect(n.pos.map((x, i) => x - n.target[i])).toEqual([0, 0, 4].map((x) => expect.closeTo(x, 3)))
    expect(steered(c, 'slide', 0, 100, 500, 16 / 9).pos[1]).toBeGreaterThan(1)                                                   // dragged down: it goes up
  })
  it('turns where it stands', () => {
    const c = cam(), n = steered(c, 'look', 50, 0, 500, 16 / 9)
    expect(n.pos).toEqual(c.pos)
    expect(far(n.pos, n.target)).toBeCloseTo(far(c.pos, c.target), 2)
    expect(n.target[0]).toBeLessThan(0)                                           // what is seen follows the pointer to the right
  })
  it('goes closer and farther by a tenth a step, and not through what it looks at', () => {
    const c = cam({ pos: [0, 1, 4] })
    expect(far(steered(c, 'near', 0, 1, 500, 1.78).pos, c.target)).toBeCloseTo(4.4, 3)
    expect(far(steered(c, 'near', 0, -200, 500, 1.78).pos, c.target)).toBeCloseTo(0.1, 3)
  })
})
