// K5b (proto03 15): the sketch's pure parts — the mouse's points thinned, the plane they land on, the key that holds, the edits.
import { describe, expect, it } from 'vitest'
import { distToLine, drawingAt, keyAt, layerPatched, newLayerId, onPlane, simplify, withLayer, withoutLayer, withoutStrokes, withStroke, type SketchLayer, type SketchStroke } from './sketch'

const s = (x: number): SketchStroke => ({ points: [[x, 0, 0], [x + 1, 0, 0]], width: 3, colour: '#111111' })

describe('the sketch', () => {
  it('thins a mouse line to its shape', () => {
    const wobbly: [number, number][] = Array.from({ length: 50 }, (_, i) => [i * 2, (i % 2) * 0.6])
    const out = simplify(wobbly, 1.5)
    expect(out.length).toBe(2)                                            // a straight line with sub-pixel jitter
    const corner: [number, number][] = [[0, 0], [10, 0], [20, 0], [20, 10], [20, 20]]
    expect(simplify(corner, 1)).toEqual([[0, 0], [20, 0], [20, 20]])     // the corner kept
  })

  it('holds a key until the next, nothing before the first', () => {
    const l: SketchLayer = { id: 'sk1', name: 'Sketch', colour: '#111111', shown: true, keys: [{ frame: 10, strokes: [s(0)] }, { frame: 30, strokes: [s(1), s(2)] }] }
    expect(keyAt(l, 5)).toBeNull()
    expect(keyAt(l, 10)?.frame).toBe(10)
    expect(keyAt(l, 29)?.frame).toBe(10)
    expect(keyAt(l, 31)?.strokes.length).toBe(2)
    expect(drawingAt([l, { ...l, id: 'sk2', shown: false }], 12).map((x) => x.layer.id)).toEqual(['sk1'])   // a hidden layer shows nothing
  })

  it('draws into the key that holds, or makes one', () => {
    let layers = withLayer([])
    expect(layers[0]).toMatchObject({ id: 'sk1', name: 'Sketch', keys: [] })
    layers = withStroke(layers, 'sk1', 12, s(0))                          // no key yet: one at the playhead
    expect(layers[0].keys.map((k) => k.frame)).toEqual([12])
    layers = withStroke(layers, 'sk1', 40, s(1))                          // the key at 12 holds at 40
    expect(layers[0].keys[0].strokes.length).toBe(2)
    layers = withStroke(layers, 'sk1', 3, s(2))                           // before the first key: a key of its own
    expect(layers[0].keys.map((k) => k.frame)).toEqual([3, 12])
    layers = withoutStrokes(layers, 'sk1', 12, [0])
    expect(layers[0].keys[1].strokes).toEqual([s(1)])
    expect(newLayerId(withLayer(layers))).toBe('sk3')
    expect(layerPatched(layers, 'sk1', { shown: false })[0].shown).toBe(false)
    expect(withoutLayer(layers, 'sk1')).toEqual([])
  })

  it('lays the pointer on the drawing plane and measures the eraser', () => {
    expect(onPlane([0, 0, 10], [0, 0, -1], [0, 0, 0], [0, 0, 1])).toEqual([0, 0, 0])
    expect(onPlane([0, 0, 10], [1, 0, 0], [0, 0, 0], [0, 0, 1])).toBeNull()   // parallel
    expect(onPlane([0, 0, 10], [0, 0, 1], [0, 0, 0], [0, 0, 1])).toBeNull()   // behind
    expect(distToLine([5, 3], [[0, 0], [10, 0]])).toBeCloseTo(3)
    expect(distToLine([15, 0], [[0, 0], [10, 0]])).toBeCloseTo(5)
  })
})
