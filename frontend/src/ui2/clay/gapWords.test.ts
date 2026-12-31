// D245 (WG1): the page joins a gap's words exactly as the server does (orchestrator/tests/test_gap_words_d245.py's cases), and reads the gaps.
import { describe, expect, it } from 'vitest'
import type { GraphNode } from '../../api/types'
import { gapsOf, joinGapWords } from './gapWords'

describe('gap words (D245)', () => {
  it("joins as the server's join_gap_words", () => {
    expect(joinGapWords('A woman in a raincoat.', ['she rises slowly', '', 'she points.'])).toBe('A woman in a raincoat. First, she rises slowly. Then, she points.')
    expect(joinGapWords('', ['She waves'])).toBe('She waves.')
    expect(joinGapWords('x', [])).toBe('x')
    expect(joinGapWords('x', ['', '  '])).toBe('x')
    expect(joinGapWords('Calm movement', ['she rises', 'she points'])).toBe('Calm movement. First, she rises. Then, she points.')
    expect(joinGapWords('Rain!', ['she rises'])).toBe('Rain! She rises.')
    expect(joinGapWords('Rain.', ['She Steps forward', 'stops', 'waves her arm'])).toBe('Rain. First, she Steps forward. Then, stops. Finally, waves her arm.')
  })
  it('reads the gaps from the start through each held picture to the last frame', () => {
    const node = { inputs: { start: { node: 'a', out: 'out' }, 'key:56': { node: 'b', out: 'out' }, 'key:200': { node: 'c', out: 'out' } } } as unknown as GraphNode
    expect(gapsOf(node, 113)).toEqual([[0, 56], [56, 112]])
    expect(gapsOf({ inputs: {} } as unknown as GraphNode, 97)).toEqual([[0, 96]])
    expect(gapsOf({ inputs: {} } as unknown as GraphNode, 25, [12, 24])).toEqual([[0, 12], [12, 24]])   // KY6: a picture on the last frame leaves no gap after it
    expect(gapsOf({ inputs: { keys: { node: 'k', out: 'out' } } } as unknown as GraphNode, 113, [30, 30, 90, 0])).toEqual([[0, 30], [30, 90], [90, 112]])   // D250: the plan's held frames
  })
})
