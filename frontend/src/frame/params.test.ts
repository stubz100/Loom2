// K1 (D210, proto03 11): a run form's rows from the declarations — the kinds map onto RunForm's, a seed shows as one `seed`, a key the
// recipe does not declare is a fault, the defaults are the declared ones.
import { describe, expect, it } from 'vitest'
import type { ParamCaps } from '../api/types'
import { paramDefaults, paramFields, SEED_MAX } from './params'

const P = [
  { key: 'resolution', label: 'resolution', help: 'how fine', kind: 'choice', default: 1024, options: [{ value: 1024, label: '1024', hint: 'default' }, { value: 1536, label: '1536', hint: null }] },
  { key: 'faces', label: 'faces', help: null, kind: 'number', default: 50000, min: 2000, max: 700000, step: 1000 },
  { key: 'seeds', label: 'seed', kind: 'seed', default: 0 },
  { key: 'prompt_text', label: 'words', kind: 'text', default: '', placeholder: 'the model reads the picture' },
  { key: 'loras', label: 'LoRAs', kind: 'list', default: [] },
] as unknown as ParamCaps[]

describe('K1: paramFields', () => {
  it('draws each kind as RunForm does, in the order asked', () => {
    const f = paramFields(P, ['faces', 'resolution', 'seed', 'prompt_text'])
    expect(f.map((x) => `${x.key}:${x.kind}`)).toEqual(['faces:number', 'resolution:choice', 'seed:number', 'prompt_text:text'])
    expect([f[0].min, f[0].max, f[0].step, f[0].help]).toEqual([2000, 700000, 1000, undefined])
    expect(f[1].options).toEqual([{ value: 1024, label: '1024', hint: 'default' }, { value: 1536, label: '1536', hint: undefined }])
    expect([f[1].help, f[2].label, f[2].max, f[3].placeholder]).toEqual(['how fine', 'seed', SEED_MAX, 'the model reads the picture'])
  })

  it('refuses a key the recipe does not declare, and a kind it cannot draw', () => {
    expect(() => paramFields(P, ['nope'])).toThrow('no declared parameter nope')
    expect(() => paramFields(P, ['loras'])).toThrow('cannot draw the list parameter loras')
  })

  it('draws nothing before the capabilities are loaded', () => {
    expect(paramFields(undefined, ['faces'])).toEqual([])
    expect(paramDefaults(undefined, ['faces'])).toEqual({})
  })

  it('gives the declared defaults, a seed as `seed`', () => {
    expect(paramDefaults(P, ['resolution', 'faces', 'seed'])).toEqual({ resolution: 1024, faces: 50000, seed: 0 })
  })
})
