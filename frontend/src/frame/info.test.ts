// D303: how a picture was made, read from its record — what ran and not what was left open, nothing that is empty, and plain words for the rest.
import { beforeEach, describe, expect, it } from 'vitest'
import type { Asset, Capabilities } from '../api/types'
import { messages } from '../store/session'
import { asText, fieldWords, infoOf, took } from './info'

const d = (key: string, label: string, kind = 'number', more: object = {}) => ({ key, label, kind, role: 'setting', ...more })
const caps = {
  models: { dev: { label: 'FLUX.2 dev · JSON', te_options: [{ id: 'mis', label: 'Mistral' }] } },
  i2v: { models: { 'h3-x': { short: 'H3', label: 'H3 · clips' } } },
  mesh: { model_id: 'pix', models: [{ id: 'pix', label: 'Pixal3D · image → mesh', short: 'Pixal3D' }] },
  params: {
    t2i: [d('model_id', 'model', 'model'), d('prompt_text', 'words', 'text'), d('negative', 'negative', 'text'), d('width', 'width'), d('steps', 'steps', 'number', { help: 'how many' }), d('guidance', 'guidance'), d('sampler', 'sampler', 'choice', { options: [{ value: 'euler', label: 'Euler' }] }),
      d('turbo', '8-step Turbo LoRA', 'toggle'), d('turbo_strength', 'Turbo strength'), d('te_id', 'encoder', 'text'), d('tiled_vae', 'tiled VAE', 'toggle'), d('tile_size', 'tile', 'number', { unit: 'px' }), d('ref_max_px', 'reference size', 'number', { unit: 'px' }), d('size_policy', 'size policy', 'choice', { role: 'allowed' })],
    image_to_mesh: [d('faces', 'faces'), d('structure_steps', 'structure steps'), d('shape_steps', 'shape steps'), d('texture_steps', 'texture steps'), d('texture_cfg', 'texture guidance')],
    inpaint: [d('max_pixels', 'engine size', 'number', { unit: 'MP', scale: 1 / 1048576 }), d('strength', 'strength', 'number', { none_as: 0 })],
  },
} as unknown as Capabilities
const asset = (more: object) => ({ id: 'a', kind: 'image', suite: 'generate', params: {}, parents: [], tags: [], timings: {}, created_at: '2026-12-31T09:00:00+00:00', w: 1280, h: 720, ...more }) as unknown as Asset
const recipe = { kind: 't2i', model_id: 'dev', prompt_mode: 'text', prompt_text: '@Walter at the counter of @Shop', steps: null, guidance: null, negative: 'people', turbo_strength: 1, tile_size: 512, ref_max_px: 768, size_policy: 'snap', refs: [{ asset_id: 'r1', mention: 'g1' }, { asset_id: 'r2', mention: 'g2' }, { asset_id: 'r3' }],
  mentions: [{ group_id: 'g1', name: 'Walter', called: null, without: ['x', 'y'] }, { group_id: 'g2', name: 'Shop', called: 'the place in {pictures}', without: [] }], clay: { asset_id: 'c1', way: 'guide', who: [{ name: 'Walter', turned: 'behind' }, { name: 'a chair', turned: null }] }, style_without: ['pictures'] }
const made = asset({ model_id: 'dev', seed: 77, prompt_text: 'Image 1 is clay. Walter at the counter of the place in image 3', timings: { wall_s: 199.8 }, parents: ['c1', 'r1', 'r2', 'r3', 'p9'], tags: ['night'],
  params: { steps: 8, guidance: 4, sampler: 'euler', te_id: 'mis', turbo: false, tiled_vae: false, negative_used: false, refs: 2, loras: [{ model_id: 'l1', strength: 0.8, lora_name: 'flux/rain.safetensors' }], look: { name: 'Rain', pictures: ['k1'] }, style_text: 'cold light', recipe } })
const row = (rows: { key: string; value: string }[], key: string) => rows.find((r) => r.key === key)?.value

beforeEach(() => { messages.plain = true })
describe('how a picture was made', () => {
  const i = infoOf(made, caps)
  it('has the words as they were typed, and as the model got them', () => {
    expect(i.way).toBe('made from words')
    expect(i.words).toEqual([{ label: null, text: recipe.prompt_text }])
    expect(i.sent).toBe('Image 1 is clay. Walter at the counter of the place in image 3')
    expect(infoOf(asset({ prompt_text: 'a  quay', params: { recipe: { kind: 't2i', prompt_text: 'a quay' } } }), caps).sent).toBeNull()
  })
  it('has the model by its name, the seed to copy, the size and the time it took', () => {
    expect([row(i.rows, 'model'), row(i.rows, 'seed'), row(i.rows, 'size'), row(i.rows, 'took'), row(i.rows, 'tags')]).toEqual(['FLUX.2 dev', '77', '1280 × 720', '3 min 20 s', 'night'])
    expect(row(infoOf(asset({ kind: 'clip', model_id: 'h3-x' }), caps).rows, 'model')).toBe('H3')                              // a clip's model stands in another list
    expect(i.rows.find((r) => r.key === 'seed')?.copy).toBe('77')
    expect([took(4.24), took(42), took(60), took(125)]).toEqual(['4.2 s', '42 s', '1 min', '2 min 5 s'])
  })
  it('lists every other setting with the value that ran, and none that is empty or did nothing', () => {
    expect(i.rest.map((r) => [r.key, r.value])).toEqual([['steps', '8'], ['guidance', '4'], ['sampler', 'Euler'], ['turbo', 'no'], ['te_id', 'Mistral'], ['tiled_vae', 'no'], ['ref_max_px', '768 px']])
    expect(i.rest[0].help).toBe('how many')
    const on = infoOf(asset({ params: { turbo: true, turbo_strength: 0.6, recipe: { kind: 't2i' } } }), caps)
    expect(on.rest.map((r) => r.key)).toEqual(['turbo', 'turbo_strength'])
  })
  it('says whose picture each one is, and which there was no room for', () => {
    expect(i.from.map((f) => [f.id, f.who, !!f.left])).toEqual([['c1', 'the clay', false], ['r1', 'Walter', false], ['r2', 'Shop', false], ['r3', '', true], ['k1', 'the look', false], ['p9', '', false]])
    expect(i.names.map((n) => [n.label, n.value])).toEqual([['Walter', 'told by name, 2 of the basis pictures left out'], ['Shop', 'told as “the place in its picture”']])
  })
  it('has the look, the clay, the files, and says when what should not be in it was not used', () => {
    expect(i.look).toEqual({ name: 'Rain', words: 'cold light', left: ['its pictures'] })
    expect(i.clay).toEqual({ way: 'as a guide', who: 'Walter from behind, a chair' })
    const way = (c: object) => infoOf(asset({ params: { recipe: { kind: 't2i', clay: { asset_id: 'c1', ...c } } } }), caps).clay!.way
    expect([way({ way: 'over', strength: 0.7 }), way({ way: 'held', shows: 'depth', hold: 0.8, hold_until: 1 }), way({ way: 'held', shows: 'pose', hold: 0.45, hold_until: 0.6 }), way({ way: 'held', shows: 'lines' }), way({ way: 'guide', shows: 'lines' })])
      .toEqual(['painted over at 0.7', 'held to its depth at 0.8', 'held to its poses at 0.45, for 60 % of the steps', 'held to its lines', 'only what was drawn over it by hand, as a guide'])
    expect(i.files).toEqual([{ key: 'l1', label: 'rain', value: '0.8' }])
    expect(i.not).toEqual({ text: 'people', used: false })
  })
  it('is one text for the clipboard', () => {
    const t = asText(i)
    for (const s of ['made from words', recipe.prompt_text, 'not: people', 'seed: 77', 'look: Rain — cold light', 'steps: 8']) expect(t).toContain(s)
  })
})
describe('words written field by field', () => {
  it('stand under the names the fields have, and what is empty is left out', () => {
    expect(fieldWords({ scene: '', subjects: [{ description: 'an old man', pose: 'standing', color_match: 'exact' }], style: 'photo', color_palette: ['#aabbcc'], camera: { lens: '35 mm', angle: '' }, extra_one: 'x' }))
      .toEqual([{ label: 'in it', text: 'an old man\npose: standing' }, { label: 'art style', text: 'photo' }, { label: 'colours', text: '#aabbcc' }, { label: 'camera', text: 'lens: 35 mm' }, { label: 'extra one', text: 'x' }])
    expect(fieldWords({ subjects: [{ description: 'a' }, { description: 'b' }] }).map((w) => w.label)).toEqual(['in it, 1', 'in it, 2'])
  })
  it('are taken from the fields, and the model’s text is kept beside them', () => {
    const i = infoOf(asset({ prompt_text: '{"style":"photo"}', params: { recipe: { kind: 't2i', prompt_mode: 'tree', prompt_text: '', prompt_json: { style: 'photo' } } } }), caps)
    expect(i.words).toEqual([{ label: 'art style', text: 'photo' }]); expect(i.sent).toBe('{"style":"photo"}')
  })
})
describe('what is not a picture from words', () => {
  it('a 3D model has the values of its four steps', () => {
    const i = infoOf(asset({ kind: 'mesh', w: null, h: null, model_id: 'pix', params: { faces: 50000, steps: [12, 20, 12, 14], cfg: [7.5, 7.5, 7.5, 1], recipe: { kind: 'image_to_mesh', texture: true } } }), caps)
    expect(i.way).toBe('3D model made from a picture'); expect(row(i.rows, 'model')).toBe('Pixal3D'); expect(row(i.rows, 'size')).toBeUndefined()
    expect(i.rest.map((r) => [r.key, r.value])).toEqual([['faces', '50000'], ['structure_steps', '12'], ['shape_steps', '20'], ['texture_steps', '14'], ['texture_cfg', '1']])
  })
  it('a change says which, and its numbers in the form’s own units', () => {
    const i = infoOf(asset({ params: { recipe: { kind: 'inpaint', max_pixels: 1048576, strength: 0 } } }), caps)
    expect(i.way).toBe('painted anew in one part'); expect(i.rest.map((r) => r.value)).toEqual(['1 MP'])
    expect(infoOf(asset({ params: { recipe: { kind: 'inpaint', outpaint: { left: 64 } } } }), caps).way).toBe('made wider')
  })
  it('says where one came from that loom2 did not make', () => {
    const file = infoOf(asset({ suite: 'import', params: { imported_from: 'C:\\pictures\\boat.png' } }), caps)
    expect([file.way, row(file.rows, 'file'), file.rows.find((r) => r.key === 'file')?.help]).toEqual(['brought in from a file', 'boat.png', 'C:\\pictures\\boat.png'])
    expect(infoOf(asset({ suite: 'stage', lineage_kind: 'clay-view' }), caps).way).toBe('the clay as a camera sees it')
    expect(infoOf(asset({ suite: 'edit', params: { document_id: 'd', layers: 3 } }), caps).way).toBe('saved in the picture editor, 3 layers')
    expect(infoOf(asset({}), null).rest).toEqual([])
  })
})
