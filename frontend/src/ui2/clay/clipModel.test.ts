// D278 (KY6): the clip's model list and the settings each model leaves alone, from the capabilities as the server words them.
import { describe, expect, it } from 'vitest'
import type { I2vModelCaps } from '../../api/types'
import { modelChoices, presetFor, runsLine, unusedOn } from './clipModel'

const preset = (over = {}) => ({ label: 'Draft', steps: 8, cfg_high: null, split: null, shift: null, ...over })
const model = (over: Record<string, unknown>) => ({ label: 'X', short: 'X', health: 'verified', order: 0, takes_negative: true, lora_slots: false, presets: { draft: 'Draft' },
  preset_params: { draft: preset() }, recipes: { beats: false, beat_strength: true, camera: false }, geometry: { fps_fixed: false }, ...over }) as unknown as I2vModelCaps
const WAN = model({ short: 'Wan', label: 'Wan 2.2 · the best motion', order: 0, lora_slots: true, presets: { draft: 'Draft', quality: 'Quality' },
  preset_params: { draft: preset({ cfg_high: 1, split: 2, shift: 5 }), quality: preset({ cfg_high: 3.5, split: 10, shift: 8 }) } })
const LTX = model({ short: 'LTX', label: 'LTX-2.3 distilled · fast, beats', order: 1, recipes: { beats: true, beat_strength: true, camera: false } })
const H3 = model({ short: 'H3', label: 'MiniMax H3 · hero, with sound', order: 2, takes_negative: false, hint: 'holds pictures in full', health: 'missing',
  recipes: { beats: true, beat_strength: false, camera: false }, geometry: { fps_fixed: true } })
const ALL = { h3: H3, ltx: LTX, wan: WAN }

describe('modelChoices', () => {
  it("lists the models in the server's order; one that holds no pictures is off only while the clip holds some", () => {
    expect(modelChoices(ALL, false).map((c) => [c.id, c.off])).toEqual([['wan', false], ['ltx', false], ['h3', false]])
    const held = modelChoices(ALL, true)
    expect(held.map((c) => [c.id, c.off])).toEqual([['wan', true], ['ltx', false], ['h3', false]])
    expect(held[0].label).toBe('Wan · the best motion — holds no keys')
    expect(held[2].label).toBe('H3 · hero, with sound — not fetched')
    expect(modelChoices(null, true)).toEqual([])
  })
})

describe('unusedOn', () => {
  it('keeps apart what a model leaves alone', () => {
    expect([...unusedOn(H3)].sort()).toEqual(['camera', 'cfg', 'cfg_low', 'fps', 'key_strength', 'lora_high', 'lora_high_strength', 'lora_low', 'lora_low_strength', 'loras', 'negative', 'shift', 'split', 'start_fit', 'turbo_strength'])
    expect(unusedOn(LTX).has('key_strength')).toBe(false)
    expect(unusedOn(LTX).has('negative')).toBe(false)
    expect([...unusedOn(WAN)].sort()).toEqual(['camera', 'key_strength', 'start_fit', 'turbo_strength'])
    expect(unusedOn(undefined).size).toBe(0)                                     // before the capabilities arrive nothing is put away
  })
})

it("keeps the clip's preset only where the new model has it", () => {
  expect(presetFor(WAN, 'quality')).toBe('quality')
  expect(presetFor(H3, 'quality')).toBeNull()
  expect(presetFor(H3, undefined)).toBeNull()
})

it('says what runs in one line', () => {
  expect(runsLine({ model: 'H3', width: 1024, height: 576, frames: 124, fps: 24, seconds: 5.17, steps: 8 })).toBe('H3: 124 frames at 24 fps (5.2 s) · 1024×576 · 8 steps')
})
