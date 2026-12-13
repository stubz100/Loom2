// D234 (proto01_rig 02 §13): the racks' values reach the calculations, and with nothing set each runs as before — the shell rig's weighting
// values (weighCalc: the heat's core, the transfer's reach, facing, leg distance and smoothing, the hybrid's), the heat's core itself,
// Read the hands closer's crop (closerBox: its margin and smallest side, the points to try).
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { CLOSER, closerBox } from './benchState'
import { weighCalc } from './shellRig'
import { HEAT_CORE, heatWeights, type Segment } from './shellWeights'

const seg = (j: string, a: number[], b: number[]): Segment => ({ j, a: new THREE.Vector3(...a), b: new THREE.Vector3(...b) })
function strip(rows: number, w = 0.1, dy = 0.05): THREE.BufferAttribute {
  const p: number[] = []
  for (let r = 0; r < rows; r++) { const y0 = r * dy, y1 = y0 + dy; p.push(-w, y0, 0, w, y0, 0, w, y1, 0, -w, y0, 0, w, y1, 0, -w, y1, 0) }
  return new THREE.BufferAttribute(Float32Array.from(p), 3)
}

describe('D234: the racks', () => {
  it("the shell rig's weighting values: the defaults are the constants the bind used", () => {
    const c = weighCalc({})
    expect(c.core).toBeCloseTo(HEAT_CORE, 9)
    expect([c.maxIter, c.reach, c.legDist, c.smooth, c.hybridSmooth]).toEqual([600, 0.05, 0.03, 8, 24])
    expect(c.cosMin).toBeCloseTo(Math.cos(THREE.MathUtils.degToRad(35)), 9)
    expect(weighCalc({ heat_core_cm: 4, facing_deg: 60, leg_cm: 5 })).toMatchObject({ core: 0.04, legDist: 0.05 })
  })
  it('a larger heat core spreads a bone further', () => {
    const pos = strip(12), segs = [seg('a', [0, 0, 0.02], [0, 0.15, 0.02]), seg('b', [0, 0.45, 0.02], [0, 0.6, 0.02])]
    const share = (core: number) => { const s = heatWeights(pos, segs, 600, core); let a = 0, n = 0
      for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getY(i) - 0.3) < 0.03) { for (let k = 0; k < 4; k++) if (s.idx[i * 4 + k] === 0) a += s.wts[i * 4 + k]; n++ }
      return a / n }
    expect(Math.abs(share(HEAT_CORE) - share(0.3))).toBeGreaterThan(1e-4)       // the middle's split moves with the core
    expect(heatWeights(pos, segs)).toEqual(heatWeights(pos, segs, 600, HEAT_CORE))
  })
  it("Read the hands closer's crop: the margin, the smallest side and the points to try", () => {
    const hand = Array.from({ length: 21 }, (_, i) => [500 + (i % 5) * 4, 800 + Math.floor(i / 5) * 4, 0.9])
    const a = closerBox(hand, [498, 790, 0.9], 2000)!
    expect(a[2]).toBe(Math.round(0.06 * 2000))                                   // the hand is small: the smallest crop
    const b = closerBox(hand, [498, 790, 0.9], 2000, { ...CLOSER, closer_min: 0.01, closer_margin: 3 })!
    expect(b[2]).toBe(26 * 3)                                                    // its extent with the wrist (x 18, y 26) × the margin
    expect(closerBox(hand.slice(0, 4), undefined, 2000)).toBeNull()              // 4 seen points: fewer than the 5 to try
    expect(closerBox(hand.slice(0, 4), undefined, 2000, { ...CLOSER, closer_points: 3 })).not.toBeNull()
  })
})
