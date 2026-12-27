// PO0 (D204, proto02 08 §3): Post is a layer of its own — after Clay on the top rail, the final suite's home, its place in the hash; Clay
// keeps Scene · Process and an old link to its Final mode is Post's.
import { describe, expect, it } from 'vitest'
import { layerOf } from '../../frame/router'
import { placeOfHash, SHOT_MODES } from '../clay/clayStore'
import { LAYERS, layerFromHash } from '../layers'
import { shotOfHash } from './postStore'
import { postOf } from '../../suites/stage/finalShot'
import { shotTakes } from '../../suites/animate/animateStore'
import { detailSize, postSize } from '../../suites/animate/compositionStore'
import type { Clip } from '../../api/types'

describe('PO0: the Post layer', () => {
  it('sits after Clay on the top rail, keyed in order', () => {
    expect(LAYERS.map((l) => [l.id, l.key])).toEqual([['world', '1'], ['shots', '2'], ['clay', '3'], ['post', '4'], ['frames', '5'], ['episode', '6'], ['bin', '7'], ['edit', '8']])   // D261, D265   // FB0 (D222): Frames keyed 7, its tab after Post
  })
  it('is the final suite\'s home and its hash names the shot', () => {
    expect(layerOf({ suite: 'final' })).toBe('post')
    expect(layerFromHash('#post/sht_1')).toBe('post')
    expect([shotOfHash('#post/sht_1'), shotOfHash('#post'), shotOfHash('#clay/shot/sht_1')]).toEqual(['sht_1', null, undefined])
  })
  it("leaves Clay two modes; an old link to Clay's Final opens Post", () => {
    expect(SHOT_MODES.map((m) => m.id)).toEqual(['scene', 'draft'])   // D263: Process retired
    expect(placeOfHash('#clay/shot/sht_1/final')).toMatchObject({ rail: 'shot', shot: 'sht_1', mode: 'scene', post: true })
    expect(placeOfHash('#clay/shot/sht_1/process')).toMatchObject({ shot: 'sht_1', mode: 'draft' })   // an old link to Process opens Draft
    expect(placeOfHash('#clay/shot/sht_1/process')?.post).toBeUndefined()
  })
})

describe("PO1c (D205): the shot's Post and its own takes", () => {
  const f = (id: string, created_at: string, shot_id: string | null, shot_version: string | null = null) => ({ id, created_at, shot_id, shot_version })
  it('the Post is the newest final for the version in use with a composition; every other final of the shot is older', () => {
    const finals = [f('a', '1', 's1'), f('b', '2', 's1', 'v1'), f('c', '3', 's1'), f('d', '4', 's1', 'v2'), f('x', '5', 's2')]
    const { post, older } = postOf(finals, { a: {}, b: {} }, 's1', 'v1')
    expect(post?.id).toBe('b')                                                         // c is newer but has no composition; d is v2's
    expect(older.map((x) => x.id)).toEqual(['d', 'c', 'a'])
    expect(postOf(finals, {}, 's1', 'v1').post?.id).toBe('c')                          // none composed: the newest of the version's
    expect(postOf(finals, {}, 's3', 'v1')).toEqual({ post: null, older: [] })
  })
  it("Process › Takes lists the version's clip takes and the clip in use, newest first, trashed ones hidden", () => {
    const clip = (id: string, asset_id: string | null = `ast_${id}`) => ({ id, asset_id }) as unknown as Clip
    const clips = [clip('c1'), clip('c2'), clip('c3'), clip('other'), clip('old')]
    const v = { clip_id: 'old', takes: [{ kind: 'clip', id: 'c1', at: '2026-01-01' }, { kind: 'clip', id: 'c3', at: '2026-01-03' }, { kind: 'image', id: 'c2', at: '2026-01-02' }, { kind: 'clip', id: 'c2', at: '2026-01-02' }] }
    expect(shotTakes(clips, v, null).map((c) => c.id)).toEqual(['c3', 'c2', 'c1', 'old'])
    expect(shotTakes(clips, v, { ast_c1: true, ast_c3: true }).map((c) => c.id)).toEqual(['c3', 'c1', 'old'])   // c2 trashed; the clip in use stays
  })
  it('of two takes of one second, the later in the version\'s list stands first, however the clips are listed (D280)', () => {
    const at = '2026-12-27T16:48:37+00:00', v = { clip_id: 'b', takes: [{ kind: 'clip', id: 'a', at }, { kind: 'clip', id: 'b', at }] }
    const clip = (id: string) => ({ id, asset_id: null }) as unknown as Clip
    expect(shotTakes([clip('a'), clip('b')], v, null).map((c) => c.id)).toEqual(['b', 'a'])
    expect(shotTakes([clip('b'), clip('a')], v, null).map((c) => c.id)).toEqual(['b', 'a'])
  })
})

describe('PO3 (D206): the detail size', () => {
  it("matches the orchestrator's compositions.detail_size (E70's sizes)", () => {
    expect([detailSize(832, 480), detailSize(848, 480), detailSize(1024, 576), detailSize(480, 848), detailSize(1280, 704), detailSize(720, 1280), detailSize(160, 128)])
      .toEqual([[1216, 704], [1216, 704], [1280, 704], [704, 1216], [1280, 704], [768, 1280], [1024, 832]])
    expect(postSize({ size: { w: 832, h: 480 } }, { size: { w: 1216, h: 704 } })).toEqual({ w: 1216, h: 704 })
    expect(postSize({ size: { w: 832, h: 480 } }, null)).toEqual({ w: 832, h: 480 })
  })
})
