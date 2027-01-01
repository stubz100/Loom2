// PW1 (D272): Repeat's copies — a row, a grid, turned with the thing, jitter seeded, expanded with the scene
import { describe, expect, it } from 'vitest'
import type { StageDoc, StageObject } from '../../api/types'
import { copiesOf, REPEAT_START, repeatTotal, turned } from './repeat'
import { expanded } from './scatter'

const prop = (extra: Partial<StageObject> = {}): StageObject => ({
  id: 'shelf', kind: 'prop', name: 'Shelf', preset: 'box', asset_id: null, transform: { pos: [1, 0, 2], rot: [0, 0, 0], scale: [1, 2, 0.4] },
  visible: true, locked: false, repeat: null, surfaces: {}, paint: null, paint_words: {}, pieces: [], curves: null, pieces_out: false, piece_of: null, ground: null, sky: null, ...extra } as StageObject)

describe('Repeat (PW1)', () => {
  it('makes count − 1 copies along the step, the thing itself the first', () => {
    const c = copiesOf(prop({ repeat: { ...REPEAT_START, count: 4, step: [1.2, 0, 0] } }))
    expect(c.map((o) => o.id)).toEqual(['shelf~r1', 'shelf~r2', 'shelf~r3'])
    expect(c.map((o) => o.transform.pos[0])).toEqual([2.2, 3.4, 4.6])
    expect(c.every((o) => o.locked && o.repeat === null && o.transform.pos[2] === 2)).toBe(true)
  })

  it('lays rows a row step apart (a grid)', () => {
    const r = { ...REPEAT_START, count: 3, rows: 2, step: [1, 0, 0], row_step: [0, 0, -2] }
    const c = copiesOf(prop({ repeat: r }))
    expect(c.length).toBe(repeatTotal(r) - 1)
    expect(c.find((o) => o.id === 'shelf~r4')!.transform.pos).toEqual([2, 0, 0])
  })

  it('steps on the thing’s own axes, turned with it', () => {
    expect(turned([1, 0, 0], 90).map((v) => +v.toFixed(6))).toEqual([0, 0, -1])
    const c = copiesOf(prop({ transform: { pos: [0, 0, 0], rot: [0, 90, 0], scale: [1, 1, 1] }, repeat: { ...REPEAT_START, count: 2, step: [1, 0, 0] } }))
    expect(c[0].transform.pos.map((v) => +v.toFixed(3))).toEqual([0, 0, -1])
  })

  it('turns each copy further, and jitters by the seed (the same seed, the same copies)', () => {
    const r = { ...REPEAT_START, count: 3, turn: 30 }
    expect(copiesOf(prop({ repeat: r })).map((o) => o.transform.rot[1])).toEqual([30, 60])
    const j = { ...REPEAT_START, count: 5, jitter: 0.3, jitter_turn: 10, seed: 7 }
    const a = copiesOf(prop({ repeat: j })), b = copiesOf(prop({ repeat: j }))
    expect(a.map((o) => o.transform.pos)).toEqual(b.map((o) => o.transform.pos))
    expect(a.some((o) => o.transform.pos[2] !== 2)).toBe(true)
    expect(copiesOf(prop({ repeat: { ...j, seed: 8 } })).map((o) => o.transform.pos)).not.toEqual(a.map((o) => o.transform.pos))
  })

  it('does not repeat figures or lights', () => {
    expect(copiesOf(prop({ kind: 'mannequin', repeat: REPEAT_START }))).toEqual([])
    expect(copiesOf(prop({ kind: 'light', repeat: REPEAT_START }))).toEqual([])
  })

  it('is expanded with the scene (memoised), the thing itself kept', () => {
    const doc = { objects: [prop({ repeat: { ...REPEAT_START, count: 3 } })], cameras: [], tracks: {}, range: { start: 0, end: 47 }, size: { fps: 24 } } as unknown as StageDoc
    const out = expanded(doc)
    expect(out.objects.map((o) => o.id)).toEqual(['shelf', 'shelf~r1', 'shelf~r2'])
    expect(expanded(doc)).toBe(out)
  })
})
