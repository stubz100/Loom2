// C0 (D181, propo02 04 §4.3): Clay's pure parts — the hash's place, the 3D readiness per class, the shots a scene serves.
import { describe, expect, it } from 'vitest'
import type { ProfileVersion } from '../../api/types'
import { clayReadiness } from '../world/readiness'
import { placeOfHash, shotsOnStage } from './clayStore'
import { railLayout, railState } from './railLayout'
import { formsOf, startingForms } from './shotSettings'

const v = (extra: Partial<ProfileVersion> = {}): ProfileVersion => ({ id: 'v1', label: 'v1', state: 'open', group_id: 'grp_r', candidates_group_id: null, hero_asset_id: null,
  appearance: '', outfit: '', colours: [], marks: '', body: null, anim_ref_asset_id: null, anim_ref_back_asset_id: null, anim_ref_side_asset_id: null, body_fit_from: null, model_asset_id: null, height_m: null,
  shell_asset_id: null, place_set: null, view_layer: null, scatter: null, repeat: null, surfaces: {}, paint: null, paint_words: {}, pieces: [], curves: null, pieces_out: false, piece_of: null, ground: null, sky: null, ...extra }) as unknown as ProfileVersion

describe('C0: the Clay readiness', () => {
  it('a figure owes its A-pose (a World picture), body and shell; the back view is optional', () => {
    const r = clayReadiness({ cls: 'character' }, v())
    expect(r.items.map((x) => `${x.id}:${x.state}`)).toEqual(['a_pose:owed', 'body:owed', 'shell:owed', 'back:optional'])
    expect([r.line, r.items[0].detail]).toEqual(['3 to go', '— in Make'])
    const done = clayReadiness({ cls: 'character' }, v({ anim_ref_asset_id: 'a', body_fit_from: 'a', shell_asset_id: 's', body: { figure: 'male', height_m: 1.78, build: 'heavy' } as never }))
    expect([done.line, done.items.find((x) => x.id === 'body')!.detail]).toEqual(['Ready for a scene', '♂ 1.78 m · heavy'])   // D168: what the body is
    expect(clayReadiness({ cls: 'character' }, v({ anim_ref_asset_id: 'a', anim_ref_note: 'several' } as never)).items.find((x) => x.id === 'body')).toMatchObject({ state: 'owed', detail: '— the A-pose shows more than one figure' })   // W11
  })
  it('a prop owes its picture, model and height; a set its picture, build and fills', () => {
    expect(clayReadiness({ cls: 'prop' }, v({ hero_asset_id: 'a', height_m: 0.3 })).line).toBe('1 to go')
    const faces = [{ filled: true, bad: 0.4 }, { filled: false, bad: 0 }, { filled: false, bad: 0.2 }]
    const place = clayReadiness({ cls: 'place' }, v({ place_set: { kind: 'street', faces, sources: [{ asset_id: 'p' }] } as never }))
    expect(place.items.map((x) => `${x.id}:${x.state}${x.detail ? `:${x.detail}` : ''}`)).toEqual(['set_picture:done', 'set:done', 'faces:owed:67 %'])
    expect(clayReadiness({ cls: 'place' }, v()).items[0]).toMatchObject({ state: 'owed', detail: '— in Make' })
  })
})

describe('C0: the Library and the scenes', () => {
  it('reads its place from the hash — the animations, a scene; an old Library link names its entity for World (RS1)', () => {
    expect(placeOfHash('#clay/library')).toMatchObject({ rail: 'library', stage: null, anim: null })
    expect(placeOfHash('#clay')).toMatchObject({ rail: 'library' })
    expect(placeOfHash('#clay/library/animation/anm/anm_1')).toMatchObject({ rail: 'library', anim: { kind: 'template', id: 'anm_1' } })
    expect(placeOfHash('#clay/scene/stg_1')).toMatchObject({ rail: 'shot', stage: 'stg_1' })            // RS4: the scene's shot opens
    expect(placeOfHash('#clay/shot/sht_1')).toMatchObject({ rail: 'shot', shot: 'sht_1', mode: 'scene' })
    expect(placeOfHash('#clay/shot/sht_1/draft')).toMatchObject({ rail: 'shot', shot: 'sht_1', mode: 'draft' })
    expect(placeOfHash('#clay/shot/sht_1/process')).toMatchObject({ rail: 'shot', shot: 'sht_1', mode: 'draft' })   // D263: an old Process link
    expect(placeOfHash('#clay/shot/sht_1/nonsense')).toMatchObject({ mode: 'scene' })
    expect(placeOfHash('#clay/library/set/prf_1/v2')?.entity).toEqual({ profile: 'prf_1', version: 'v2', tab: 'build' })
    expect(placeOfHash('#clay/library/figure/prf_1/v1/bench')?.entity).toEqual({ profile: 'prf_1', version: 'v1', tab: 'bench' })
    expect(placeOfHash('#clay/library/figure/prf_1/v1/skeleton')?.entity).toEqual({ profile: 'prf_1', version: 'v1', tab: 'skeleton' })   // D190's link
    expect(placeOfHash('#clay/library/prop')?.entity).toBeUndefined()
    expect(placeOfHash('#world/character/prf_1')).toBeNull()
  })
  it('names the shots whose current version is a camera on the scene', () => {
    const shots = [{ id: 's1', name: 'Arrival', current: 'v2', versions: [{ id: 'v1', stage_id: 'stg_a' }, { id: 'v2', stage_id: 'stg_b' }] },
      { id: 's2', name: 'The seal', current: 'v1', versions: [{ id: 'v1', stage_id: 'stg_a' }] }]
    expect(shotsOnStage('stg_a', shots).map((s) => s.name)).toEqual(['The seal'])
    expect(shotsOnStage('stg_b', shots).map((s) => s.name)).toEqual(['Arrival'])
  })
})

describe('RS4: the shot rail (Q4)', () => {
  const node = (id: string, type: string, extra: Record<string, unknown> = {}) => ({ id, type, title: id, options: [], shot_id: null, target: null, ...extra })
  const shot = (id: string, owner: string, v: Record<string, unknown> = {}) => ({ id, name: id, owner_node: owner, current: 'v1', versions: [{ id: 'v1', state: 'open', stage_id: 'stg', clip_id: null, ...v }] })
  it('lays the route out in order, a choice as a diamond and each way after the first on a lane of its own; a merge links back', () => {
    const nodes = { st: node('st', 'start'), a: node('a', 'shot', { shot_id: 'A' }), ch: node('ch', 'choice', { options: [{ id: 'o1' }, { id: 'o2' }] }),
      b: node('b', 'shot', { shot_id: 'B' }), c: node('c', 'shot', { shot_id: 'C' }), hub: node('hub', 'hub'), d: node('d', 'shot', { shot_id: 'D' }), e: node('e', 'shot', { shot_id: 'E' }) }
    const edges = [{ from: 'st', to: 'a', port: 'out' }, { from: 'a', to: 'ch', port: 'out' }, { from: 'ch', to: 'c', port: 'opt:o2' }, { from: 'ch', to: 'b', port: 'opt:o1' },
      { from: 'b', to: 'hub', port: 'out' }, { from: 'c', to: 'hub', port: 'out' }, { from: 'hub', to: 'd', port: 'out' }]
    const shots = ['A', 'B', 'C', 'D'].map((x) => shot(x, x.toLowerCase())).concat([shot('E', 'e')])
    const lay = railLayout({ start: 'st', edges } as never, nodes as never, shots as never)
    const at = (id: string) => { const x = lay.items.find((i) => i.id === id)!; return `${x.kind}@${x.col},${x.row}${x.loose ? ' loose' : ''}` }
    expect(['a', 'ch', 'b', 'd', 'c', 'e'].map(at)).toEqual(['shot@0,0', 'logic@1,0', 'shot@2,0', 'shot@3,0', 'shot@2,1', 'shot@4,0 loose'])   // the first option first; E not on a route
    expect(lay.links).toEqual([{ from: 'a', to: 'ch' }, { from: 'ch', to: 'b' }, { from: 'b', to: 'd' }, { from: 'ch', to: 'c' }, { from: 'c', to: 'd' }])   // the hub passed through; C joins D
    expect([lay.cols, lay.rows]).toEqual([5, 2])
  })
  it("a jump follows its target, a loop is linked once and a shot's state is the furthest its current version came", () => {
    const nodes = { st: node('st', 'start'), a: node('a', 'shot', { shot_id: 'A' }), j: node('j', 'jump', { target: 'a' }) }
    const lay = railLayout({ start: 'st', edges: [{ from: 'st', to: 'a', port: 'out' }, { from: 'a', to: 'j', port: 'out' }] } as never, nodes as never, [shot('A', 'a')] as never)
    expect(lay.items.map((x) => x.id)).toEqual(['a'])
    expect(lay.links).toEqual([])                                                    // a jump back to itself draws nothing
    expect([railState(undefined), railState({ state: 'open', stage_id: null, clip_id: null }), railState({ state: 'open', stage_id: 's', clip_id: null }),
      railState({ state: 'open', stage_id: 's', clip_id: null, animatic: { asset_id: 'x' } }), railState({ state: 'open', stage_id: 's', clip_id: 'c' }), railState({ state: 'final', stage_id: 's', clip_id: 'c' })])
      .toEqual(['none', 'none', 'scene', 'animatic', 'processed', 'final'])
  })
})

describe("RS4c: the shot's forms (PG9)", () => {
  const shot = { method: 'clay', model_id: 'klein_9b', prompt_text: 'a lantern', refs: [{ asset_id: 'ast_a' }], count: 2, tier: 'draft', use_as_is: true, extra: 1 }
  const panel = { ...{ start: 'ast_s', end: null, prompt: 'she turns', negative: '', use_negative: false, model_id: 'wan', preset: 'draft', steps: null, cfg: null, shift: null, tier: 'draft',
    orientation: 'landscape', width: 832, height: 480, frames: 81, fps: 16, seed_mode: 'random', seed: 1, count: 1, beats: [{ frame: 3, asset_id: 'ast_b', strength: 0.5 }], camera: null }, panelOnly: true }
  it("reads the stores in the record's shape (only the record's fields; a reference's note always there)", () => {
    const f = formsOf(shot, { clipMethod: 'animate', guideKind: 'pose', shotStart: 'ast_c' }, panel)
    expect(f.still).toEqual({ method: 'clay', model_id: 'klein_9b', prompt_text: 'a lantern', refs: [{ asset_id: 'ast_a', note: null }], count: 2, tier: 'draft', use_as_is: true })
    expect(f.clip).toEqual({ method: 'animate', guide: 'pose', start: 'ast_c', preset: 'draft', strength: 1, seed: 0 })   // RS6g: the clip's run, defaults when the store has none
    expect(formsOf(shot, { clipMethod: 'guided', guideKind: 'depth', shotStart: null, clipPreset: 'motion', clipStrength: 0.7, clipSeed: 4 }, panel).clip)
      .toMatchObject({ preset: 'motion', strength: 0.7, seed: 4 })
    expect(Object.keys(f.i2v)).not.toContain('panelOnly')
  })
  it("a version with nothing kept clears the shot's own content and keeps the tools; a kept part is taken whole", () => {
    const now = formsOf(shot, { clipMethod: 'animate', guideKind: 'pose', shotStart: 'ast_c' }, panel)
    const fresh = startingForms(null, now)
    expect([fresh.still.prompt_text, fresh.still.refs, fresh.still.use_as_is, fresh.still.model_id, fresh.still.count]).toEqual(['', [], false, 'klein_9b', 2])
    expect([fresh.clip.method, fresh.clip.start]).toEqual(['animate', null])
    expect([fresh.i2v.start, fresh.i2v.prompt, fresh.i2v.beats, fresh.i2v.model_id, fresh.i2v.frames]).toEqual([null, '', [], 'wan', 81])
    expect(startingForms(null, now, 'ast_still').i2v.start).toBe('ast_still')                // RS6c: From the still starts from the shot's still
    const kept = startingForms({ still: { ...now.still, prompt_text: 'kept' }, clip: null, i2v: null }, now)
    expect([kept.still.prompt_text, kept.clip.start]).toEqual(['kept', null])
  })
})

describe('JF6 (review J37, RQ1): the rail lays loose shots in the order they were made, as the storyboard numbers them', () => {
  it('quay, horn, looks back — whatever order the server lists them in', () => {
    const node = (id: string, shot: string | null = null) => ({ id, type: shot ? 'shot' : 'start', title: id, options: [], shot_id: shot, target: null })
    const shot = (id: string, at: string) => ({ id, name: id, owner_node: id.toLowerCase(), current: 'v1', created_at: at, versions: [{ id: 'v1', state: 'open', stage_id: 'stg', clip_id: null }] })
    const nodes = { st: node('st'), quay: node('quay', 'QUAY'), horn: node('horn', 'HORN'), back: node('back', 'BACK') }
    const byChange = [shot('BACK', '2026-12-04T10:00:03Z'), shot('HORN', '2026-12-04T10:00:02Z'), shot('QUAY', '2026-12-04T10:00:01Z')]
    const lay = railLayout({ start: 'st', edges: [{ from: 'st', to: 'quay', port: 'out' }] } as never, nodes as never, byChange as never)
    expect(lay.items.sort((a, b) => a.col - b.col).map((x) => x.id)).toEqual(['quay', 'horn', 'back'])
  })
})
