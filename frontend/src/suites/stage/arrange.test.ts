// PW1 (D272): aligning and spreading several things picked at once — pure.
import { describe, expect, it } from 'vitest'
import { aligned, distributed, type Placed } from './arrange'

const things: Placed[] = [{ id: 'a', pos: [0, 0, 0] }, { id: 'b', pos: [3, 1, 2] }, { id: 'c', pos: [1, 0.5, -1] }]

describe('PW1: align', () => {
  it('aligns on one axis to the active one, the lowest, the middle or the highest, the other axes kept', () => {
    expect(aligned(things, 'b', 0, 'active')).toEqual({ a: [3, 0, 0], b: [3, 1, 2], c: [3, 0.5, -1] })
    expect(aligned(things, 'b', 2, 'min').c).toEqual([1, 0.5, -1])
    expect(aligned(things, null, 2, 'min').b).toEqual([3, 1, -1])
    expect(aligned(things, null, 1, 'centre').a).toEqual([0, 0.5, 0])
    expect(aligned(things, null, 0, 'max').a).toEqual([3, 0, 0])
    expect(aligned([things[0]], 'a', 0, 'min')).toEqual({})                    // one thing: nothing to align to
  })
})

describe('PW1: distribute', () => {
  it('spreads evenly between the first and the last along the axis, in their order', () => {
    const out = distributed([{ id: 'a', pos: [0, 0, 0] }, { id: 'b', pos: [4, 0, 0] }, { id: 'c', pos: [1, 0, 5] }], 0, null)
    expect(out).toEqual({ a: [0, 0, 0], c: [2, 0, 5], b: [4, 0, 0] })
  })
  it('spreads at a gap from the first; two things need a gap', () => {
    expect(distributed([{ id: 'a', pos: [0, 0, 0] }, { id: 'b', pos: [0, 0, 1] }], 2, 2.5)).toEqual({ a: [0, 0, 0], b: [0, 0, 2.5] })
    expect(distributed([{ id: 'a', pos: [0, 0, 0] }, { id: 'b', pos: [0, 0, 1] }], 2, null)).toEqual({})
  })
})
