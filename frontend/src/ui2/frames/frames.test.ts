// FB0 (D222): the Frames bench's pure helpers — the range a drag picks, the loop while playing, the onion skin's frames, the frame the
// sound's clock shows; and the place itself — its tab sits after Post with its own key, its suite maps to its layer.
import { describe, expect, it } from 'vitest'
import { layerOf } from '../../frame/router'
import { LAYERS } from '../layers'
import { boxFrom, dragWord, editedFrames, peaksPerFrame, wordAt, frameAt, nextFrame, onionFrames, rangeOf, regionAt, remaking, rgb01, slipFrom, strokeFrames, thin, toFramePx, withKey, type FrameSession, type RegionKey } from './framesStore'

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
  it('is its own place: the frames suite on the Frames layer, keyed Ctrl+5', () => {
    expect(layerOf({ suite: 'frames' })).toBe('frames')
    expect(LAYERS.find((l) => l.id === 'frames')).toMatchObject({ label: 'Frames', key: '5' })   // D261: the tabs' order
  })
  it('FB1: a stroke lasts the range when the frame shown is inside it, else the frame', () => {
    expect(strokeFrames(4, [2, 6])).toEqual([2, 6])
    expect(strokeFrames(8, [2, 6])).toEqual([8, 8])
    expect(strokeFrames(3, null)).toEqual([3, 3])
  })
  it('FB1: a point on the screen in the frame’s own pixels, through the letterbox', () => {
    const box = { left: 100, top: 50, width: 400, height: 300 }                // a 320×180 frame in a 400×300 box: k 1.25, 37.5 px bars top and bottom
    expect(toFramePx(300, 200, box, [320, 180])).toEqual([160, 90])          // the centre
    expect(toFramePx(100, 87.5, box, [320, 180])).toEqual([0, 0])            // the picture's corner
    expect(toFramePx(300, 60, box, [320, 180])).toBeNull()                   // on the bar above
  })
  it('FB1: a drawn path thinned, its last point kept; a colour in 0–1', () => {
    expect(thin([[0, 0], [0.5, 0], [3, 0], [3.5, 0]], 2)).toEqual([[0, 0], [3, 0], [3.5, 0]])
    expect(rgb01('#ff8000')).toEqual([1, 128 / 255, 0])
  })
  it('FB2: a slip is a replace from the range moved; the edited frames are the frames an edit that is on acts on', () => {
    expect(slipFrom([6, 7], 2, 10)).toBe(4)                                  // two frames later: the range reads 4–5
    expect(slipFrom([6, 7], -2, 10)).toBe(8)                                 // two frames earlier: 8–9
    expect(slipFrom([6, 7], -3, 10)).toBeNull()                              // reads past the end
    expect(slipFrom([6, 7], 0, 10)).toBeNull()
    const s = { edits: [{ id: 'a', kind: 'hold', on: true, frames: [3, 5], data: {} }, { id: 'b', kind: 'brush', on: false, frames: [8, 8], data: {} }] } as unknown as FrameSession
    expect([...editedFrames(s)].sort()).toEqual([3, 4, 5])
  })
  it('FB4: the region moves evenly between its keys, held before the first and after the last (as the orchestrator eases it)', () => {
    const keys: RegionKey[] = [{ frame: 6, box: [50, 30, 40, 60] }, { frame: 2, box: [10, 10, 40, 40] }]
    expect(regionAt(keys, 0)).toEqual([10, 10, 40, 40])
    expect(regionAt(keys, 4)).toEqual([30, 20, 40, 50])
    expect(regionAt(keys, 9)).toEqual([50, 30, 40, 60])
    expect(regionAt([], 3)).toBeNull()
    expect(withKey(keys, 2, [0, 0, 20, 20]).map((k) => [k.frame, k.box[2]])).toEqual([[2, 20], [6, 40]])   // a key at a frame replaced, in order
  })
  it('FB5: the word on a frame, its start dragged or the whole word moved, inside the frames', () => {
    const s = { lip: { lines: [{ layer: 3, asset_id: 'a', speaker: null, text: 'Wait I', words: [{ w: 'Wait', f0: 4, f1: 8, by: 'model' }, { w: 'I', f0: 9, f1: 10, by: 'hand' }] }] } } as unknown as FrameSession
    expect(wordAt(s, 4)).toMatchObject({ layer: 3, index: 0, start: true })
    expect(wordAt(s, 6)).toMatchObject({ index: 0, start: false })
    expect(wordAt(s, 8)).toBeNull()
    expect(wordAt(s, 9)).toMatchObject({ index: 1, start: true })
    expect(dragWord({ f0: 4, f1: 8 }, 'start', -2, 20)).toEqual([2, 8])
    expect(dragWord({ f0: 4, f1: 8 }, 'start', 9, 20)).toEqual([7, 8])        // the start stops a frame before the end
    expect(dragWord({ f0: 4, f1: 8 }, 'move', 3, 20)).toEqual([7, 11])
    expect(dragWord({ f0: 4, f1: 8 }, 'move', 30, 20)).toEqual([16, 20])      // inside the frames
  })
  it('FB5: the waveform, the loudest sample per frame scaled to the loudest frame', () => {
    const a = new Float32Array(8).map((_, i) => (i < 4 ? 0.1 : -0.4))
    const p = peaksPerFrame(a, 8, 2, 2)
    expect(p[0]).toBeCloseTo(0.25, 5)
    expect(p[1]).toBe(1)
  })
  it('FB4: a box dragged either way, kept inside the frame; a remake with the model', () => {
    expect(boxFrom([60, 50], [20, 10], [160, 128])).toEqual([20, 10, 40, 40])
    expect(boxFrom([150, 120], [200, 200], [160, 128])).toEqual([150, 120, 10, 8])
    const s = (status: string) => ({ edits: [{ id: 'a', kind: 'remake', on: true, frames: [1, 4], data: { status } }] }) as unknown as FrameSession
    expect(remaking(s('running'))).toBe(true)
    expect(remaking(s('queued'))).toBe(true)
    expect(remaking(s('done'))).toBe(false)
  })
})
