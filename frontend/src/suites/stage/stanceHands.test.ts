// D229 (proto01_rig 01 §10): the reference's own hands fitted in its stance — the shape compared and the descent that fits it.
import { describe, expect, it } from 'vitest'
import { descend, handShape, shapeError } from './stanceHands'
import type { XY } from './skeleton'

const hand = (dx: number, dy: number, k: number): (XY | null)[] => Array.from({ length: 21 }, (_, i) => (i === 0 ? [dx, dy] : [dx + k * (i % 5 - 2), dy + k * (1 + Math.floor((i - 1) / 4))] as XY))

describe("the reference's own hands (D229)", () => {
  it("compares hands by their shape: laid on the wrist and scaled by the palm — where and how big they are does not count", () => {
    const a = handShape(hand(0, 0, 1))!, b = handShape(hand(50, -20, 3))!
    expect(shapeError(a, b)).toBeCloseTo(0, 9)
    const c = handShape(hand(0, 0, 1).map((p, i) => (i === 4 && p ? [p[0] + 1, p[1]] as XY : p)))!
    expect(shapeError(a, c)).toBeGreaterThan(0)
  })
  it('leaves out the points not seen, and needs the wrist and the middle knuckle', () => {
    const a = hand(0, 0, 1), b = a.map((p, i) => (i === 7 ? null : p))
    expect(shapeError(handShape(a)!, handShape(b)!)).toBeCloseTo(0, 9)
    expect(handShape(a.map((p, i) => (i === 9 ? null : p)))).toBeNull()
  })
  it('descends to the bottom of a valley within its bounds', () => {
    const r = descend([0, 0], [-10, -10], [10, 2], [4, 4], ([x, y]) => (x - 3) ** 2 + (y - 5) ** 2)
    expect(r.x[0]).toBeCloseTo(3, 1)
    expect(r.x[1]).toBe(2)                                                     // held at its bound
  })
})
