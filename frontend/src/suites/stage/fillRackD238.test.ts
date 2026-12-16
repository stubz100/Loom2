// D238 (.docs/racks 00 §5): the projected plate's calculation reads the plate's rack — what is bad (not seen, grazing, magnified), the
// heal's floor and the keyframes per frame; absent, the constants.
import { describe, expect, it } from 'vitest'
import { badMask, GRAZE, healPick, HEAL_LEFT, MAG, SEEN, stackAround, STACK } from './fillPlate'

describe('D238: the plate rack in the projection', () => {
  it('what is bad follows the rack, the constants without it', () => {
    const best = new Uint8Array([10, 60, 200]), self = new Uint8ClampedArray([0, 0, 0, 0, 250, 0, 0, 0, 0, 0, 0, 0])
    expect(Array.from(badMask(best, self).mask)).toEqual([255, 255, 0])          // 10 < 0.05·255; 60 grazing while the frame sees it 4× as head-on
    expect(Array.from(badMask(best, self, { seen_cos: 0.01 }).mask)).toEqual([0, 255, 0])
    expect(Array.from(badMask(best, self, { magnified: 5 }).mask)).toEqual([255, 0, 0])
    expect([SEEN, GRAZE, MAG]).toEqual([0.05, 0.34, 2])
  })
  it("the heal's floor and the stack follow the rack", () => {
    expect(healPick([null, 0.004, 0.01, null], [0, 3])).toBe(2)
    expect(healPick([null, 0.004, 0.01, null], [0, 3], 0.02)).toBeNull()
    expect(HEAL_LEFT).toBe(0.005)
    expect(stackAround([0, 10, 20, 30, 40], 35).length).toBe(STACK)                 // 30, 40, then 20, 10, 0 before
    expect(stackAround([0, 10, 20, 30, 40], 35, 5)).toEqual([30, 40, 20, 10, 0])
  })
})
