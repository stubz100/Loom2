// proto04_UI WF12 / D260: the Draft's starter tiles — what each needs, and the command that gets a missing need.
import { describe, expect, it } from 'vitest'
import { hasVoicedLine, ready, starterTiles } from './starters'

const key = { id: 'key_1', frame: 0 } as never

describe('starter tiles (WF12)', () => {
  it('lists the seven starters, each with a new and an add command', () => {
    const t = starterTiles({ stage_id: 'stg', frame_asset_id: null, keys: [] })
    expect(t.map((x) => x.kind)).toEqual(['one_pass', 'from_still', 'from_sketch', 'from_keys', 'from_keys_depth', 'layered', 'speaking', 'empty'])
    expect(t.every((x) => x.newCmd.startsWith('clay.draft.new') && x.addCmd === `clay.draft.add.${x.kind}`)).toBe(true)
    expect(t.find((x) => x.kind === 'empty')!.gpu).toBe(false)
  })

  it('says what is missing and offers the way to get it', () => {
    const t = starterTiles({ stage_id: null, frame_asset_id: null, keys: [] })
    const by = Object.fromEntries(t.map((x) => [x.kind, x]))
    expect(ready(by.one_pass)).toBe(false)
    expect(by.one_pass.needs[0]).toMatchObject({ label: 'a scene', ok: false, fix: { cmd: 'shots.scene.new' } })
    expect(by.from_still.needs[0]).toMatchObject({ label: 'a still', ok: false, fix: { cmd: 'clay.still.fromBin' } })
    expect(by.from_keys.needs[0]).toMatchObject({ label: 'shot keys', ok: false, fix: { cmd: 'clay.mode.scene' } })
    expect(ready(by.empty)).toBe(true)                                                       // nothing needed
  })

  it('is ready once the shot has what a starter reads', () => {
    const t = starterTiles({ stage_id: 'stg', frame_asset_id: 'ast_1', keys: [key] }, true, { layers: true, plate: true })
    expect(t.every(ready)).toBe(true)
    expect(t.flatMap((x) => x.needs).every((n) => n.ok && !n.fix)).toBe(true)
  })

  it('D278 (KY7): From references is there where the build has its model, and waits for its licence and its files', () => {
    const v = { stage_id: null, frame_asset_id: null, keys: [] }
    const tile = (m: { short: string; confirmed: boolean; missing: string[] } | null) => starterTiles(v, false, undefined, m).find((x) => x.kind === 'from_references')
    expect(tile(null)).toBeUndefined()
    expect(tile({ short: 'H3 references', confirmed: false, missing: [] })!.needs).toEqual([{ label: 'its licence', ok: false, fix: { cmd: 'global.settings', label: 'tick it under Licences' } }])
    expect(tile({ short: 'H3 references', confirmed: true, missing: ['a.safetensors'] })!.needs[1]).toMatchObject({ ok: false, fix: { cmd: 'global.suite.models' } })
    expect(ready(tile({ short: 'H3 references', confirmed: true, missing: [] })!)).toBe(true)                 // no scene, no still
  })

  it('D263: Speaking needs a still and a voiced line', () => {
    const sp = (voiced: boolean) => starterTiles({ stage_id: 'stg', frame_asset_id: 'ast_1', keys: [] }, voiced).find((x) => x.kind === 'speaking')!
    expect(ready(sp(false))).toBe(false)
    expect(sp(false).needs.find((n) => n.label === 'a voiced line')).toMatchObject({ ok: false })
    expect(ready(sp(true))).toBe(true)
    expect(hasVoicedLine([{ text: 'Hi.', audio_asset_id: 'ast_v' }])).toBe(true)
    expect(hasVoicedLine([{ text: 'Hi.', audio_asset_id: null }, { text: ' ', audio_asset_id: 'ast_v' }])).toBe(false)
  })

  it("D267: Layered needs the scene's layers, then the plate — each with the command that makes it", () => {
    const lay = (layers: boolean, plate: boolean) => starterTiles({ stage_id: 'stg', frame_asset_id: null, keys: [] }, false, { layers, plate }).find((x) => x.kind === 'layered')!
    expect(lay(false, false).needs.map((n) => [n.label, n.ok, n.fix?.cmd])).toEqual([['a scene', true, undefined], ["the scene's layers", false, 'clay.layered.layers'], ['the plate', false, undefined]])
    expect(lay(true, false).needs[2]).toMatchObject({ ok: false, fix: { cmd: 'clay.layered.plate' } })              // the plate once the layers exist
    expect(ready(lay(true, true))).toBe(true)
  })
})
