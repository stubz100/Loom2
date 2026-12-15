// D235 (.docs/racks 00 §2): the page's bake reads the place's set rack like the server's Fill — what counts as unseen (a face, a facade,
// the ground outside a room), what is too coarse, the texel per kind; absent, the constants.
import { describe, expect, it } from 'vitest'
import { COARSE_TEXELS, coverageShares, FACADE_COS, GROUND_COS, TEXEL_BY_KIND, texelOf, UNSEEN_COS, unseenCos } from './setBake'

describe('D235: the set rack in the page bake', () => {
  it('reads the thresholds and texels from the rack, the constants without it', () => {
    expect([unseenCos('wall_left'), unseenCos('facade_left', 'street'), unseenCos('road', 'street')]).toEqual([UNSEEN_COS, FACADE_COS, GROUND_COS])
    const r = { unseen_cos: 0.5, facade_cos: 0.9, ground_cos: 0.6, texel_street: 0.08, coarse_texels: 1 }
    expect([unseenCos('wall_left', 'room', r), unseenCos('facade_left', 'street', r), unseenCos('road', 'street', r)]).toEqual([0.5, 0.9, 0.6])
    expect([texelOf('street'), texelOf('street', r), texelOf('room', r)]).toEqual([TEXEL_BY_KIND.street, 0.08, TEXEL_BY_KIND.room])
    const px = new Uint8Array([100, 40, 0, 255, 200, 10, 0, 255])               // cos 0.39 at 1.25 texels; cos 0.78 at 0.31
    expect(coverageShares(px)).toEqual({ seen: 1, bad: 0 })
    expect(coverageShares(px, 0.5)).toEqual({ seen: 1, bad: 0.5 })
    expect(coverageShares(px, UNSEEN_COS, 1)).toEqual({ seen: 1, bad: 0.5 })
    expect(COARSE_TEXELS).toBe(2)
  })
})
