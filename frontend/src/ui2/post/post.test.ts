// PO0 (D204, proto02 08 §3): Post is a layer of its own — after Clay on the top rail, the final suite's home, its place in the hash; Clay
// keeps Scene · Process and an old link to its Final mode is Post's.
import { describe, expect, it } from 'vitest'
import { layerOf } from '../../frame/router'
import { placeOfHash, SHOT_MODES } from '../clay/clayStore'
import { LAYERS, layerFromHash } from '../layers'
import { shotOfHash } from './postStore'

describe('PO0: the Post layer', () => {
  it('sits after Clay on the top rail, keyed in order', () => {
    expect(LAYERS.map((l) => [l.id, l.key])).toEqual([['world', '1'], ['clay', '2'], ['post', '3'], ['shots', '4'], ['episode', '5'], ['bin', '6']])
  })
  it('is the final suite\'s home and its hash names the shot', () => {
    expect(layerOf({ suite: 'final' })).toBe('post')
    expect(layerFromHash('#post/sht_1')).toBe('post')
    expect([shotOfHash('#post/sht_1'), shotOfHash('#post'), shotOfHash('#clay/shot/sht_1')]).toEqual(['sht_1', null, undefined])
  })
  it("leaves Clay two modes; an old link to Clay's Final opens Post", () => {
    expect(SHOT_MODES.map((m) => m.id)).toEqual(['scene', 'process'])
    expect(placeOfHash('#clay/shot/sht_1/final')).toMatchObject({ rail: 'shot', shot: 'sht_1', mode: 'scene', post: true })
    expect(placeOfHash('#clay/shot/sht_1/process')).toMatchObject({ shot: 'sht_1', mode: 'process' })
    expect(placeOfHash('#clay/shot/sht_1/process')?.post).toBeUndefined()
  })
})
