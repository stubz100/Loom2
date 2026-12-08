// FB0 (D222): the Frames bench's pure helpers — the range a drag picks, the loop while playing, the onion skin's frames, the frame the
// sound's clock shows; and the place itself — its tab sits after Post with its own key, its suite maps to its layer.
import { describe, expect, it } from 'vitest'
import { layerOf } from '../../frame/router'
import { LAYERS } from '../layers'
import { frameAt, nextFrame, onionFrames, rangeOf } from './framesStore'

describe('FB0: the Frames bench', () => {
  it('picks a range either way, inside the sequence', () => {
    expect(rangeOf(5, 2, 10)).toEqual([2, 5])
    expect(rangeOf(2, 5, 10)).toEqual([2, 5])
    expect(rangeOf(-3, 40, 10)).toEqual([0, 9])
  })
  it('loops the range while playing, else the sequence', () => {
    expect(nextFrame(3, 10, [2, 5])).toBe(4)
    expect(nextFrame(5, 10, [2, 5])).toBe(2)                                 // the range's end: back to its start
    expect(nextFrame(8, 10, [2, 5])).toBe(2)                                 // outside the range: to its start
    expect(nextFrame(9, 10, null)).toBe(0)
  })
  it('lays the onion skin round the frame, nearest first, inside the sequence', () => {
    expect(onionFrames(5, 10, 2)).toEqual({ before: [4, 3], after: [6, 7] })
    expect(onionFrames(0, 10, 2)).toEqual({ before: [], after: [1, 2] })
    expect(onionFrames(5, 10, 0)).toEqual({ before: [], after: [] })
  })
  it('shows the frame the sound has reached', () => {
    expect(frameAt(0, 16, 10)).toBe(0)
    expect(frameAt(0.0625, 16, 10)).toBe(1)
    expect(frameAt(5, 16, 10)).toBe(9)
  })
  it('is its own place: the frames suite on the Frames layer, keyed Ctrl+7', () => {
    expect(layerOf({ suite: 'frames' })).toBe('frames')
    expect(LAYERS.find((l) => l.id === 'frames')).toMatchObject({ label: 'Frames', key: '7' })
  })
})
