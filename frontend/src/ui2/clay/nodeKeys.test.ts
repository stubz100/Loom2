// K7d (proto03 17 §2.3): keys on a node's settings — only the ones its kind declares keyable; written, read between keys, taken out.
import { describe, expect, it } from 'vitest'
import type { GraphKind, GraphNode } from '../../api/types'
import { dropKey, framesOf, isKeyable, keysOf, nodeValueAt, putKey, whyNotKeyable } from './nodeKeys'

const kinds = [
  { name: 'mask_from_depth', label: 'Mask from depth', gpu: false, props: [{ key: 'eps', label: 'depth over', keyable: false }, { key: 'grow', label: 'grow', keyable: true }] },
  { name: 'redraw', label: 'Redraw', gpu: true, props: [{ key: 'steps', label: 'steps' }] },
] as unknown as GraphKind[]
const node = (o: Partial<GraphNode> = {}) => ({ id: 'm', kind: 'mask_from_depth', label: null, props: { grow: 1 }, inputs: {}, takes: [], graph: null, picked: null, at: null, keys: {}, ...o }) as GraphNode

describe('keys on a node (K7d)', () => {
  it('keys only what its kind declares, and says why not', () => {
    expect(isKeyable(kinds, 'mask_from_depth', 'grow')).toBe(true)
    expect(isKeyable(kinds, 'mask_from_depth', 'eps')).toBe(false)
    expect(whyNotKeyable(kinds, 'mask_from_depth', 'eps')).toBe('only grow vary over the frames here')
    expect(whyNotKeyable(kinds, 'redraw', 'steps')).toMatch(/one job that takes one value/)
    expect(whyNotKeyable(kinds, 'mask_from_depth', 'grow')).toBeNull()
  })

  it('writes keys, reads between them, takes them out', () => {
    const n = node()
    expect(nodeValueAt(n, 'grow', 10, 1)).toBe(1)                                         // not keyed: the setting
    putKey(n, 'grow', 30, 8)
    putKey(n, 'grow', 0, 2)
    putKey(n, 'grow', 30, 9)                                                              // the same frame: replaced
    expect(keysOf(n).grow.map((k) => [k.frame, k.value, k.ease])).toEqual([[0, 2, 'ease'], [30, 9, 'ease']])
    expect(nodeValueAt(n, 'grow', 15, 1)).toBeCloseTo(5.5)                                // eased, at the half
    dropKey(n, 'grow', 30)
    dropKey(n, 'grow', 0)
    expect(keysOf(n)).toEqual({})                                                         // a lane with no key goes
  })

  it("counts the frames from what it made, else what feeds it", () => {
    const take = (paths: number) => ({ fingerprint: 'f', at: '', outputs: { out: { type: 'frames', paths: Array.from({ length: paths }, (_, i) => `${i}.png`), meta: {} } } })
    const src = node({ id: 'd', kind: 'scene_pass', takes: [take(121)] as unknown as GraphNode['takes'] })
    expect(framesOf(node({ inputs: { depth: { node: 'd', out: 'out' } } }), [src])).toBe(121)
    expect(framesOf(node({ takes: [take(81)] as unknown as GraphNode['takes'] }), [src])).toBe(81)
    expect(framesOf(node(), [])).toBe(49)
  })
})
