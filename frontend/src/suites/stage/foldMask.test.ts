// FD3 (D228): the tint over the picture's hands — the region bindProxy cuts the shell's hands off by, past the cut across the forearm.
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { foldCells } from './foldMask'

// a picture 1 mm a pixel, its y down; the figure's frame y up
const frame = { k: 0.001, toFigure: (px: number, py: number) => new THREE.Vector3(px * 0.001, -py * 0.001, 0) }
// a hand hanging down: the wrist at (100, 100), the fingers to y 180
const hand = [[100, 100, 0.9], ...Array.from({ length: 20 }, (_, i) => [80 + (i % 5) * 10, 120 + Math.floor(i / 5) * 20, 0.9])]
const at = (f: NonNullable<ReturnType<typeof foldCells>>, x: number, y: number) => {   // outside the mask's box: not folded
  const i = Math.floor((x - f.x) / f.step), j = Math.floor((y - f.y) / f.step)
  return i < 0 || j < 0 || i >= f.w || j >= f.h ? 0 : f.cells[j * f.w + i]
}

describe('the tint over a hand', () => {
  it('covers the hand past the cut and 7 cm around it; the sleeve before the cut is kept', () => {
    const f = foldCells(frame, hand, 1, 0.07, [[100, -150, 0.9], [100, 100, 0.9]])!
    expect(at(f, 100, 150)).toBe(1)                                         // the palm
    expect(at(f, 100, 180 + 60)).toBe(1)                                    // 6 cm past the fingertips: toward the fingers
    expect(at(f, 100, 100 + 15)).toBe(1)                                    // 1.5 cm past the wrist: past the cut
    expect(at(f, 100, 100 + 5)).toBe(0)                                     // half a centimetre: the cut is at one
    expect(at(foldCells({ ...frame, cut: -0.02 }, hand, 1, 0.07, [[100, -150, 0.9], [100, 100, 0.9]])!, 100, 100 - 15)).toBe(1)   // the rig's own cut
    expect(at(foldCells(frame, hand)!, 100, 100 - 20)).toBe(1)              // no arm seen: the outline as it is
    expect(at(f, 120 + 60, 140)).toBe(1)                                    // 6 cm beside it, on the fingers' side of the wrist: folded (the 7 cm reach)
    expect(at(f, 120 + 80, 140)).toBe(0)                                    // 8 cm beside it: kept
  })
  it('follows the points: a fingertip moved further folds further', () => {
    const longer = hand.map((q, k) => (k === 20 ? [q[0], 260, 0.9] : q))
    const f0 = foldCells(frame, hand)!, f1 = foldCells(frame, longer)!
    expect(f1.y + f1.h * f1.step).toBeGreaterThan(f0.y + f0.h * f0.step)
  })
  it('draws nothing without a frame or the hand\'s points', () => {
    expect(foldCells(null, hand)).toBeNull()
    expect(foldCells(frame, null)).toBeNull()
    expect(foldCells(frame, hand.slice(0, 3))).toBeNull()                  // handRegion wants five seen
  })
})
