// PW2b (D273), D283: a block's faces as world frames for the cast — sized and placed by its transform and its parent's, u × v outward; what a
// surface says of its casts, and which model a cast is shown on. (What a cast reaches is drawn: the browser's scenario.)
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import type { StageObject } from '../../api/types'
import { blockFaces, castsOf } from './project'
import { worldMatrix } from './shapeParts'
import { castShown, SURFACE_START, surfaceLine, type Surface } from './surface'

const thing = (id: string, pos: number[], rot: number[], scale: number[], more: Partial<StageObject> = {}) => ({ id, kind: 'prop', transform: { pos, rot, scale }, parent: null, parent_joint: null, ...more }) as StageObject
const at = (pos: number[], rot: number[], scale: number[]) => { const o = thing('b', pos, rot, scale); return worldMatrix([o], o)! }
const centre = (f: ReturnType<typeof blockFaces>[number]) => f.origin.clone().addScaledVector(f.u, f.w / 2).addScaledVector(f.v, f.h / 2).toArray().map((x) => +x.toFixed(4))
const normal = (f: ReturnType<typeof blockFaces>[number]) => new THREE.Vector3().crossVectors(f.u, f.v).toArray().map((x) => Math.round(x) + 0)

describe('a block cast onto (PW2b)', () => {
  it('has six faces at its size, standing on its foot, each normal outward', () => {
    const f = Object.fromEntries(blockFaces(at([1, 0, -2], [0, 0, 0], [2, 1, 0.5])).map((x) => [x.id, x]))
    expect([f.front.w, f.front.h]).toEqual([2, 1])
    expect([f.left.w, f.left.h]).toEqual([0.5, 1])
    expect([f.top.w, f.top.h]).toEqual([2, 0.5])
    expect(centre(f.front)).toEqual([1, 0.5, -1.75])
    expect(centre(f.top)).toEqual([1, 1, -2])
    expect(normal(f.front)).toEqual([0, 0, 1])
    expect(normal(f.right)).toEqual([1, 0, 0])
    expect(normal(f.top)).toEqual([0, 1, 0])
    expect(normal(f.bottom)).toEqual([0, -1, 0])
  })

  it('turns its faces with it', () => {
    const f = Object.fromEntries(blockFaces(at([0, 0, 0], [0, 90, 0], [1, 1, 1])).map((x) => [x.id, x]))
    expect(normal(f.front)).toEqual([1, 0, 0])                                   // its front turned a quarter to +x
  })

  it('stands where its parent puts it; held in a hand it stands nowhere of its own', () => {
    const cart = thing('cart', [5, 0, 0], [0, 90, 0], [1, 1, 1]), box = thing('box', [0, 1, 1], [0, 0, 0], [1, 1, 1], { parent: 'cart' })
    const f = Object.fromEntries(blockFaces(worldMatrix([cart, box], box)!).map((x) => [x.id, x]))
    expect(centre(f.bottom)).toEqual([6, 1, 0])
    expect(normal(f.front)).toEqual([1, 0, 0])
    expect(worldMatrix([box], thing('cup', [0, 0, 0], [0, 0, 0], [1, 1, 1], { parent: 'box', parent_joint: 'r_hand' }))).toBeNull()
  })
})

describe('what a cast surface holds (D283)', () => {
  const camera = { pos: [0, 1, 3], target: [0, 0, 0], roll: 0, focal_mm: 35, sensor_mm: 36 }
  const s: Surface = { ...SURFACE_START, kind: 'projected', asset_id: 'bake', source_asset_id: 'pic', camera, texel_m: 0.012 }
  it('names its casts — one from before them reaches all its frame covers', () => {
    expect(castsOf(s)).toEqual([{ source_asset_id: 'pic', camera, reach: 'all', angle_deg: 90, behind: [], in_place: false }])
    expect(castsOf({ ...s, casts: [{ source_asset_id: 'a', camera, reach: 'seen', angle_deg: 80, behind: ['x'], in_place: false }] })[0].source_asset_id).toBe('a')
    expect(surfaceLine({ ...s, casts: [...castsOf(s), ...castsOf(s)] })).toBe('cast from a camera · 2 casts · 1.2 cm a texel')
  })
  it('is shown on the model it was baked for, no other', () => {
    const o = { kind: 'mesh' as const, asset_id: 'chair', surfaces: { all: { ...s, model_asset_id: 'chair' } } }
    expect(castShown(o)?.asset_id).toBe('bake')
    expect(castShown({ ...o, asset_id: 'chair2' })).toBeNull()
  })
})
