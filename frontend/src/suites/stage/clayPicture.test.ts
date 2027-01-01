// 3f (D300): how much of a clay picture is plain grey, which a model can paint just as it is.
import { describe, expect, it } from 'vitest'
import type { StageDoc, StageObject } from '../../api/types'
import { greyMask, plainGrey } from '../edit/plainGrey'
import { pictured, stood } from './clayPicture'

const W = 40, H = 20
/** A picture of `W` by `H`, its colour asked for each pixel. */
const picture = (at: (x: number, y: number) => number[]) => Uint8ClampedArray.from(Array.from({ length: W * H }, (_, i) => [...at(i % W, Math.floor(i / W)), 255]).flat())
const wood = (x: number, y: number) => [90 + ((x * 7 + y * 13) % 40), 60 + ((x * 5 + y * 3) % 30), 40 + ((x + y * 11) % 20)]

describe('plain grey in a clay picture', () => {
  it('counts the clay no picture lies on', () => {
    expect(plainGrey(picture(() => [154, 154, 154]), W, H)).toBe(1)
    expect(plainGrey(picture(wood), W, H)).toBe(0)
    expect(plainGrey(picture((x, y) => (x < 10 ? [154, 154, 154] : wood(x, y))), W, H)).toBeCloseTo(0.25, 1)
  })
  it('counts the ground behind it too, whatever grey it has', () => expect(plainGrey(picture(() => [184, 184, 184]), W, H)).toBe(1))
  it('is picked whole, to its last row and column, and nothing of the photograph beside it (D311)', () => {
    const m = greyMask(picture((x, y) => (x < 10 ? [154, 154, 154] : wood(x, y))), W, H)!
    for (let i = 0; i < W * H; i++) expect(m[i], `${i % W}, ${Math.floor(i / W)}`).toBe(i % W < 10 ? 255 : 0)
    expect(greyMask(picture(wood), W, H)).toBeNull()
  })
  it('is not picked where two colours only meet: a line of grey a few pixels wide is no clay', () => {
    expect(greyMask(picture((x, y) => (x > 20 && x < 25 ? [154, 154, 154] : wood(x, y))), W, H)).toBeNull()
    expect(greyMask(picture((x, y) => (x > 20 && x < 27 ? [154, 154, 154] : wood(x, y))), W, H)![23]).toBe(255)
    expect(greyMask(picture((x) => [134 + x, 154, 174 - x]), W, H)).toBeNull()                                             // from teal to pink, slowly
  })
  it('leaves a black coat, white paper, a coloured wall and a grey that has a texture alone', () => {
    for (const c of [[4, 4, 4], [250, 250, 250], [150, 158, 146]]) expect(plainGrey(picture(() => c), W, H)).toBe(0)
    expect(plainGrey(picture((x, y) => { const g = 130 + ((x * 7 + y * 13) % 40); return [g, g, g] }), W, H)).toBe(0)
  })
})

describe('a clay whose poses hold a picture (D307)', () => {
  const doc = { objects: [{ id: 'a', kind: 'mannequin' }, { id: 'b', kind: 'mesh' }] } as unknown as StageDoc, sees = (...ids: string[]) => ids.map((id) => ({ id, turned: null }))
  it('needs somebody the camera sees, and only for the poses', () => {
    expect(() => stood({ shows: 'pose' }, doc, sees('b'))).toThrow('sees nobody')
    expect(() => { stood({ shows: 'pose' }, doc, sees('b', 'a')); stood({ shows: 'depth' }, doc, sees('b')); stood({}, doc, []) }).not.toThrow()
  })
})

describe('whether a picture lies on something of an arrangement', () => {
  const on = { wall_back: { kind: 'projected' } }, is = (o: object) => pictured(o as StageObject)
  it('is so for a face of the place’s own set, for a piece of it, for a block, and for a set built from a picture', () => {
    expect(is({ place_set: { surfaces: on } })).toBe(true)
    expect(is({ place_set: { surfaces: {} }, pieces: [{ surfaces: { top: { kind: 'projected' } } }] })).toBe(true)
    expect(is({ surfaces: { all: { kind: 'projected' } } })).toBe(true)
    expect(is({ place_set: { surfaces: {}, sources: [{ asset_id: 'ast_1' }] } })).toBe(true)
  })
  it('is not for bare clay or a face that has a colour', () => {
    expect(is({})).toBe(false)
    expect(is({ place_set: { surfaces: { floor: { kind: 'colour' } }, sources: [] }, pieces: [{ surfaces: {} }] })).toBe(false)
  })
})
