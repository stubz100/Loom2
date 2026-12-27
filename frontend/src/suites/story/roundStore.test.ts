// proto04_world D279: a place all round — the drag's degrees, where the strip stands, which pictures can be one, what is on its way, and why a
// step cannot run yet.
import { describe, expect, it } from 'vitest'
import type { Capabilities } from '../../api/types'
import type { StageObject } from '../../api/types'
import { SKY_HORIZON, withSky } from './skyPiece'
import { allRound, isSkyPicture, panoCaps, roundBusy, stripAt, whyNot, wrap, type PlacePano } from './roundStore'

const pano = (o: object = {}) => ({ photo_asset_id: null, picture_asset_id: null, relief_asset_id: null, relief_from: null, piece_id: null, around: { lens_deg: null }, words: {}, seam: {}, depth: {}, stand: {}, ...o }) as unknown as PlacePano
const caps = { panorama: { models: [{ id: 'm', seconds: 24 }], default_model: { words: 'm' }, defaults: pano(), depth_model: null } } as unknown as Capabilities
const v = (o: object = {}, state = 'open') => ({ id: 'v1', state, pano: pano(o) }) as never

describe('a place all round', () => {
  it('keeps degrees between −180 and 180, and the strip runs on round', () => {
    expect([wrap(0), wrap(190), wrap(-190), wrap(540), wrap(12.34)]).toEqual([0, -170, 170, -180, 12.3])
    expect(Object.is(wrap(-360), 0)).toBe(true)
    expect(stripAt(0, 800, 800)).toBe(0)                                     // its own middle in the middle of the view
    expect(stripAt(90, 800, 800)).toBe(-200)                                 // turned right: the strip goes left
    expect(stripAt(180, 800, 800)).toBe(-400)
  })
  it('takes pictures twice as wide as high', () => {
    expect([allRound({ kind: 'image', w: 2048, h: 1024 }), allRound({ kind: 'image', w: 1920, h: 1080 }), allRound({ kind: 'video', w: 2, h: 1 }), allRound({ kind: 'image' })]).toEqual([true, false, false, false])
  })
  it('knows the steps on their way for this version alone', () => {
    const job = (id: string, surface: string, payload: object, status = 'running', ref = 'p') => [id, { id, status, origin: { surface, ref, payload } }]
    const jobs = Object.fromEntries([job('a', 'panorama', { version: 'v1', step: 'seam' }), job('b', 'panorama_depth', { version: 'v1' }), job('c', 'panorama', { version: 'v2', step: 'words' }),
      job('d', 'panorama_lens', { version: 'v1' }, 'done'), job('e', 'panorama', { version: 'v1', step: 'words' }, 'queued', 'other'), job('f', 'set_fit', { version: 'v1' })]) as never
    expect(roundBusy(jobs, 'p', 'v1').sort()).toEqual(['depth', 'seam'])
  })
  it('puts a picture on as the one sky of the place, keeping its values (D281)', () => {
    const wide = { id: 'w', origin: { payload: { side: 'sky' } } }, dome = { id: 'd', origin: { payload: { step: 'sky' } } }, other = { id: 'o', origin: null }
    expect([wide, dome, other].map(isSkyPicture)).toEqual([true, true, false])
    const wall = { id: 'wall', kind: 'prop', sky: null } as unknown as StageObject
    const a = withSky([wall], wide, 'band')
    expect([a.length, a[0], a[1].kind, a[1].preset, a[1].sky?.kind, a[1].sky?.asset_id, a[1].sky?.horizon]).toEqual([2, wall, 'set', 'sky', 'band', 'w', SKY_HORIZON])
    const set = a.map((o) => (o.sky ? { ...o, sky: { ...o.sky, brightness: 0.4, horizon: 0.6 } } : o))
    const again = withSky(set, wide, 'band')                                 // the same picture again: the horizon set by hand stays
    expect([again[1].id, again[1].sky?.brightness, again[1].sky?.horizon]).toEqual([a[1].id, 0.4, 0.6])
    const b = withSky(set, dome, 'dome')
    expect([b.length, b[1].id, b[1].sky?.kind, b[1].sky?.asset_id, b[1].sky?.brightness]).toEqual([2, a[1].id, 'dome', 'd', 0.4])
    expect(withSky([], other, 'band')[0].sky?.horizon).toBe(0.5)             // a picture of one's own that shows none
    expect([withSky([], other, 'band', 0.86)[0].sky?.horizon, withSky(set, dome, 'band', 0.96)[1].sky?.horizon, withSky(set, wide, 'band', 0.96)[1].sky?.horizon]).toEqual([0.86, 0.96, 0.6])   // read from a new picture
  })
  it('says why a step cannot run', () => {
    expect(whyNot('sky', v({ sky: { prompt_text: ' ' } }), caps, [])).toMatch(/sky/); expect(whyNot('sky', v({ sky: { prompt_text: 'rain' } }), caps, [])).toBeNull()
    expect(panoCaps({} as Capabilities)).toBeNull()
    expect(whyNot('words', v(), caps, [])).toBeNull()
    expect(whyNot('words', v(), {} as Capabilities, [])).toBeNull()          // a kept record still shows what it is
    expect(whyNot('words', undefined, caps, [])).toMatch(/no model/)
    expect(whyNot('words', v(), caps, ['words'])).toMatch(/on its way/)
    expect(whyNot('words', v({}, 'final'), caps, [])).toMatch(/final/)
    expect(whyNot('lens', v(), caps, [])).toMatch(/photograph/)
    expect(whyNot('around', v({ photo_asset_id: 'a' }), caps, [])).toMatch(/lens/)
    expect(whyNot('around', v({ photo_asset_id: 'a', around: { lens_deg: 60 } }), caps, [])).toBeNull()
    for (const s of ['seam', 'depth', 'turn', 'edit'] as const) { expect(whyNot(s, v(), caps, [])).toMatch(/picture/); expect(whyNot(s, v({ picture_asset_id: 'x' }), caps, [])).toBeNull() }
    expect(whyNot('stand', v({ picture_asset_id: 'x' }), caps, [])).toMatch(/depth/)
    expect(whyNot('stand', v({ relief_asset_id: 'r' }), caps, [])).toBeNull()
    expect(whyNot('edit', v({ picture_asset_id: 'x' }, 'final'), caps, [])).toBeNull()
  })
})
