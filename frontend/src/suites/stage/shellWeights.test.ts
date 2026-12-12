// D230 (proto01_rig 02, E84): a shell's weights — the segment–surface test, the smoothing, the transfer from a body and the arms held to it.
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { heatWeights, reweigh, sleeveWeights, tidyWeights, smoothOver, surfaceGraph, transferWeights, TriGrid, type Segment, type WeightSource } from './shellWeights'

/** A strip of quads along y (x in [-w, w], z = 0), as a soup: `rows` rows of two triangles. */
function strip(rows: number, w = 0.1, dy = 0.05): THREE.BufferAttribute {
  const p: number[] = []
  for (let r = 0; r < rows; r++) {
    const y0 = r * dy, y1 = y0 + dy
    p.push(-w, y0, 0, w, y0, 0, w, y1, 0, -w, y0, 0, w, y1, 0, -w, y1, 0)
  }
  return new THREE.BufferAttribute(Float32Array.from(p), 3)
}
const seg = (j: string, a: number[], b: number[]): Segment => ({ j, a: new THREE.Vector3(...a), b: new THREE.Vector3(...b) })

describe("a shell's weights (D230)", () => {
  it('tells a segment that crosses the surface from one that does not', () => {
    const g = new TriGrid(strip(4).array as Float32Array)
    expect(g.crosses(new THREE.Vector3(0, 0.1, -0.2), new THREE.Vector3(0, 0.1, 0.2))).toBe(true)
    expect(g.crosses(new THREE.Vector3(0.5, 0.1, -0.2), new THREE.Vector3(0.5, 0.1, 0.2))).toBe(false)
    expect(g.crosses(new THREE.Vector3(0, 0.1, 0), new THREE.Vector3(0, 0.1, 0.2))).toBe(false)   // from the surface itself, away
  })
  it('smooths without moving an even weight', () => {
    const pos = strip(6), gr = surfaceGraph(pos)
    const flat = smoothOver(gr, new Float64Array(gr.m).fill(0.4), 10)
    expect(Math.max(...flat)).toBeCloseTo(0.4, 9); expect(Math.min(...flat)).toBeCloseTo(0.4, 9)
    const step = new Float64Array(gr.m); for (let v = 0; v < gr.m; v++) step[v] = gr.xs[v * 3 + 1] > 0.15 ? 1 : 0
    const soft = smoothOver(gr, step, 10)
    expect(Math.max(...soft)).toBeLessThanOrEqual(1 + 1e-9); expect(soft.some((x) => x > 0.05 && x < 0.95)).toBe(true)
  })
  it('copies the weights of a body it lies close to and faces the same way, the rest inpainted', () => {
    const pos = strip(8)
    const segs = [seg('spine', [0, 0, -0.05], [0, 0.2, -0.05]), seg('r_shoulder', [0, 0.2, -0.05], [0, 0.4, -0.05])]
    // the body: points just under the strip's lower half, all weighted to the spine, facing +z as the strip does
    const pts: number[] = [], nrm: number[] = [], wts: number[] = []
    for (let y = 0; y <= 0.15; y += 0.025) for (const x of [-0.1, 0, 0.1]) { pts.push(x, y, -0.01); nrm.push(0, 0, 1); wts.push(1, 0) }
    const source: WeightSource = { points: Float32Array.from(pts), normals: Float32Array.from(nrm), weights: Float32Array.from(wts), segments: 2 }
    let copied: Uint8Array | null = null
    const skin = transferWeights(pos, segs, source, { maxDist: 0.03, copied: (f) => { copied = f } })
    expect(copied!.some((c) => c)).toBe(true)
    const at = (y: number) => { const i = [...Array(pos.count).keys()].find((k) => Math.abs(pos.getY(k) - y) < 1e-6)!; return { idx: skin.idx[i * 4], w: skin.wts[i * 4] } }
    expect(at(0.05).idx).toBe(0)                                               // copied: the spine
    expect(at(0.05).w).toBeGreaterThan(0.9)
    const turned: WeightSource = { ...source, normals: source.normals.map((x, i) => (i % 3 === 2 ? -x : x)) }
    let none: Uint8Array | null = null
    transferWeights(pos, segs, turned, { maxDist: 0.03, copied: (f) => { none = f } })
    expect(none!.some((c) => c)).toBe(false)                                   // facing the other way: nothing copied
  })
  it('holds an arm to what the transfer gives it; without a source the heat', () => {
    const pos = strip(8)
    const segs = [seg('spine', [0, 0, -0.05], [0, 0.4, -0.05]), seg('r_shoulder', [0.05, 0.1, -0.05], [0.05, 0.4, -0.05])]
    const pts: number[] = [], nrm: number[] = [], wts: number[] = []
    for (let y = 0; y <= 0.4; y += 0.025) for (const x of [-0.1, 0, 0.1]) { pts.push(x, y, -0.01); nrm.push(0, 0, 1); wts.push(1, 0) }   // the body says: all spine
    const source: WeightSource = { points: Float32Array.from(pts), normals: Float32Array.from(nrm), weights: Float32Array.from(wts), segments: 2 }
    const heat = heatWeights(pos, segs), held = sleeveWeights(pos, segs, source, { maxDist: 0.03 })
    const armOf = (s: { idx: Uint16Array; wts: Float32Array }) => { let a = 0; for (let i = 0; i < s.idx.length; i++) if (s.idx[i] === 1) a += s.wts[i]; return a }
    expect(armOf(heat)).toBeGreaterThan(1)                                     // the heat lets the arm pull the strip
    expect(armOf(held)).toBeLessThan(armOf(heat) * 0.2)                        // held to the body's word
  })
})

describe("the Shell bench's brush (D231)", () => {
  it("adds, takes and fills a joint's weight, the others in proportion, four kept, normalised", () => {
    const v = [2, 5, 0, 0, 0.6, 0.4, 0, 0]                                   // segment 2 at 0.6, 5 at 0.4
    const up = reweigh(v, 5, (w) => w + 0.5 * (1 - w), 1)
    expect(up[0]).toBe(5); expect(up[4]).toBeCloseTo(0.7, 4); expect(up[1]).toBe(2); expect(up[5]).toBeCloseTo(0.3, 4)
    const off = reweigh(v, 2, () => 0, 1)
    expect(off.slice(0, 1)).toEqual([5]); expect(off[4]).toBeCloseTo(1, 4)
    const alone = reweigh([3, 0, 0, 0, 1, 0, 0, 0], 3, (w) => w * 0.25, 7)  // taken from the only one: the rest to the fill (the spine)
    expect(alone[0]).toBe(7); expect(alone[4]).toBeCloseTo(0.75, 4); expect(alone[1]).toBe(3); expect(alone[5]).toBeCloseTo(0.25, 4)
    const sum = (r: number[]) => r[4] + r[5] + r[6] + r[7]
    for (const r of [up, off, alone]) expect(sum(r)).toBeCloseTo(1, 3)
  })
})

describe("the Shell bench's tidying (SB4)", () => {
  it('drops the weights under clean and smooths over the surface, normalised', () => {
    const pos = strip(8)
    const n = pos.count, idx = new Uint16Array(n * 4), wts = new Float32Array(n * 4)
    for (let i = 0; i < n; i++) { const top = pos.getY(i) > 0.2; idx[i * 4] = top ? 1 : 0; wts[i * 4] = top ? 0.97 : 1; idx[i * 4 + 1] = 2; wts[i * 4 + 1] = top ? 0.03 : 0 }
    const same = tidyWeights(pos, { idx, wts }, 3, 0, 0)
    expect(same.idx).toBe(idx)                                                 // nothing asked: untouched
    const clean = tidyWeights(pos, { idx, wts }, 3, 0.05, 0)
    for (let i = 0; i < n; i++) { const ws = [0, 1, 2, 3].map((k) => clean.wts[i * 4 + k]); expect(ws.filter((x) => x > 0 && x < 0.05)).toEqual([]); expect(ws.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 4) }
    const soft = tidyWeights(pos, { idx, wts }, 3, 0, 6)
    const mixed = [...Array(n).keys()].filter((i) => [0, 1, 2, 3].filter((k) => soft.wts[i * 4 + k] > 0.05).length >= 2)
    expect(mixed.length).toBeGreaterThan(0)                                    // the hard seam at y 0.2 softened
  })
})
