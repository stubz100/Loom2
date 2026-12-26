// PW2a (D273): a face's surface — which face wins, a box face's size, the tiles' repeat, offset and turn
import { describe, expect, it } from 'vitest'
import { boxFaceSize, pictureSurface, SURFACE_START, surfaceLine, surfaceOf, tiling } from './surface'

describe('surfaces (PW2a)', () => {
  it("takes a face's own surface, else all its faces', else clay", () => {
    const all = { ...SURFACE_START, colour: '#112233' }, top = { ...SURFACE_START, colour: '#445566' }
    expect(surfaceOf({ all, top }, 'top')).toBe(top)
    expect(surfaceOf({ all, top }, 'left')).toBe(all)
    expect(surfaceOf({ top }, 'left')).toBeNull()
    expect(surfaceOf(undefined, 'front')).toBeNull()
  })

  it("measures a block's faces from its size (w × h × d)", () => {
    expect(boxFaceSize('front', [2, 1, 0.5])).toEqual([2, 1])
    expect(boxFaceSize('left', [2, 1, 0.5])).toEqual([0.5, 1])
    expect(boxFaceSize('top', [2, 1, 0.5])).toEqual([2, 0.5])
  })

  it('lays tiles of a size in metres on the face', () => {
    const s = { ...pictureSurface('ast_1'), tile_m: [0.5, 0.25], offset_m: [0.25, 0], rotation_deg: 90 }
    const t = tiling(s, 2, 1)
    expect(t.repeat).toEqual([4, 4])
    expect(t.offset).toEqual([0.5, 0])
    expect(t.rotation).toBeCloseTo(Math.PI / 2)
  })

  it("keeps a picture's settings when another picture replaces it, white as a new picture's tint", () => {
    expect(pictureSurface('ast_1').colour).toBe('#ffffff')
    const prev = { ...pictureSurface('ast_1'), tile_m: [0.3, 0.3], colour: '#ddccbb' }
    expect(pictureSurface('ast_2', prev)).toMatchObject({ asset_id: 'ast_2', tile_m: [0.3, 0.3], colour: '#ddccbb' })
    expect(pictureSurface('ast_2', { ...SURFACE_START, colour: '#000000' }).colour).toBe('#ffffff')   // a colour's own value is no tint
    expect(surfaceLine(null)).toBe('clay')
    expect(surfaceLine(prev)).toBe('picture · tile 0.3×0.3 m')
  })
})
