// KY5 (D251): the Finals' ticks — kept in the route's order, a range from a shot up to one pass's shots, cleared.
import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULTS, useMultishot } from './multishot'

const ORDER = ['a', 'b', 'c', 'd', 'e', 'f']

describe('multishot ticks', () => {
  beforeEach(() => useMultishot.setState({ ticked: [], settings: DEFAULTS, open: false }))
  it('keeps the ticks in the route order', () => {
    const s = useMultishot.getState()
    s.tick('c', ORDER); s.tick('a', ORDER); s.tick('e', ORDER)
    expect(useMultishot.getState().ticked).toEqual(['a', 'c', 'e'])
    useMultishot.getState().tick('c', ORDER)
    expect(useMultishot.getState().ticked).toEqual(['a', 'e'])
  })
  it('ticks from a shot up to one pass of shots', () => {
    useMultishot.getState().tickRange('b', ORDER)
    expect(useMultishot.getState().ticked).toEqual(['b', 'c', 'd', 'e'])                    // max_shots 4
    useMultishot.getState().clear()
    expect(useMultishot.getState().ticked).toEqual([])
  })
  it('opens only with two shots or more, and its default holds the inner keys at 0.6 (KQ14)', async () => {
    useMultishot.getState().tick('a', ORDER)
    await useMultishot.getState().show()
    expect(useMultishot.getState().open).toBe(false)
    expect(DEFAULTS.inner_strength).toBe(0.6)
  })
})
