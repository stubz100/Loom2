// D300 (3e): the pure parts of a picture cast on a place — its camera in the place's own frame, what is left out, which surfaces are in sight,
// and the record: the casts of a surface, what lies under them, and the list of what was cast.
import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import type { StageObject } from '../../api/types'
import { cameraThrough } from '../stage/cameraThrough'
import { matrixOf } from '../stage/held'
import { sourceCamera } from '../stage/setOverlay'
import { SURFACE_START, underOf, type Surface } from '../stage/surface'
vi.mock('../stage/headless', () => ({ withHidden: vi.fn() }))
vi.mock('../stage/clayPicture', () => ({ cameraIn: vi.fn(), cameraOf: vi.fn(), memberAlone: vi.fn() }))
import { castsOn, chainOf, grow, inSight, ofPlace, othersIn } from './placeCast'

const cam = { pos: [4, 1.6, 6], target: [1, 1.2, -2], roll: 12, focal_mm: 35, sensor_mm: 36 }
const at = (pos: number[], rot: number[], scale: number[]) => ({ pos, rot, scale }) as StageObject['transform']
const onPicture = (c: typeof cam, p: THREE.Vector3) => p.clone().project(sourceCamera(c, 16 / 9)).toArray().slice(0, 2).map((x) => +x.toFixed(4))

describe('a camera in the frame of a place', () => {
  it('sees each of its points where the arrangement’s camera sees it', () => {
    const m = matrixOf(at([3, 0, -2], [0, 70, 0], [1.5, 1.5, 1.5])), mine = cameraThrough(cam, m.clone().invert())!
    for (const p of [[0, 0, 0], [1, 2, -1], [-2, 0.5, 1]]) { const own = new THREE.Vector3(...p as [number, number, number]); expect(onPicture(mine, own)).toEqual(onPicture(cam, own.clone().applyMatrix4(m))) }
    const back = cameraThrough(mine, m)!
    expect(back.pos.map((x) => +x.toFixed(3))).toEqual(cam.pos); expect(back.roll).toBeCloseTo(12, 2)
  })
  it('keeps its roll in a place that leans', () => {
    const m = matrixOf(at([1, 0, 0], [15, 40, 5], [1, 1, 1])), mine = cameraThrough(cam, m.clone().invert())!, own = new THREE.Vector3(0.5, 1, -1)
    expect(onPicture(mine, own)).toEqual(onPicture(cam, own.clone().applyMatrix4(m)))
  })
  it('is none in a place stretched or mirrored', () => {
    expect(cameraThrough(cam, matrixOf(at([0, 0, 0], [0, 0, 0], [1, 2, 1])))).toBeNull()
    expect(cameraThrough(cam, matrixOf(at([0, 0, 0], [0, 0, 0], [-1, 1, 1])))).toBeNull()
  })
})

describe('what is left out', () => {
  const rows = (m: Uint8Array, w: number) => Array.from({ length: m.length / w }, (_, y) => [...m.slice(y * w, y * w + w)].join(''))
  it('reaches as far past its outline as asked, and not past the edges', () => {
    const m = new Uint8Array(35); m[2 * 7 + 3] = 1; m[0] = 1
    expect(rows(grow(m, 7, 5, 1), 7)).toEqual(['1100000', '1111100', '0011100', '0011100', '0000000'])
    expect(grow(m, 7, 5, 0)).toBe(m)
  })
  it('is everything in the clay but the place, its pieces and their copies', () => {
    const px = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 0, 0, 0, 255, 128, 0, 0, 255])
    expect([...othersIn(px, { '#ff0000': 'place', '#00ff00': 'place~pshelf~2', '#0000ff': 'fig_1' }, 'place')]).toEqual([0, 0, 1, 0, 0])      // black is nothing; the blend at an edge is nobody
    expect([ofPlace('place', 'place'), ofPlace('place~p1', 'place'), ofPlace('place2', 'place')]).toEqual([true, true, false])
  })
})

describe('the surfaces in sight', () => {
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), eye = sourceCamera({ pos: [0, 1.6, 3], target: [0, 1.6, 0], roll: 0, focal_mm: 35, sensor_mm: 36 }, 16 / 9)
  const back = { id: 'wall_back', origin: V(-2, 0, -3), u: V(1, 0, 0), v: V(0, 1, 0), w: 4, h: 2.5 }
  it('are those the camera’s picture holds a part of, turned towards it', () => {
    expect(inSight(back, eye, true)).toBe(true)
    expect(inSight({ ...back, origin: V(2, 0, -3), u: V(-1, 0, 0) }, eye, true)).toBe(false)                                          // its other side
    expect(inSight({ ...back, origin: V(2, 0, -3), u: V(-1, 0, 0) }, eye, false)).toBe(true)
    expect(inSight({ ...back, origin: V(-2, 0, 8) }, eye, false)).toBe(false)                                                          // behind it
    expect(inSight({ ...back, origin: V(40, 0, -3) }, eye, true)).toBe(false)
  })
})

describe('the record', () => {
  const c = (id: string, x = 0, in_place = true) => ({ source_asset_id: id, camera: { ...cam, pos: [x, 1, 2] }, reach: 'seen' as const, angle_deg: 85, behind: [], in_place })
  const cast = (casts: ReturnType<typeof c>[], more: Partial<Surface> = {}): Surface => ({ ...SURFACE_START, kind: 'projected', asset_id: 'bake', source_asset_id: 'x', camera: cam, casts, ...more })
  const brick: Surface = { ...SURFACE_START, kind: 'picture', asset_id: 'brick', colour: '#ffffff' }
  it('knows what lies under a cast', () => {
    expect(underOf(brick)).toEqual(brick); expect(underOf(cast([c('a')], { under: brick }))).toEqual(brick); expect(underOf(null)).toBeNull()
    expect(underOf({ ...SURFACE_START, kind: 'painted', paint_job_id: 'job' })).toBeNull()                                              // nothing there yet
  })
  it('takes a cast from before the thing was a piece as what lies under', () => {
    const old = cast([c('a', 0, false)], { under: brick, texel_m: 0.02 }), x = chainOf(old)
    expect(x.casts).toEqual([]); expect(x.under).toMatchObject({ kind: 'painted', asset_id: 'bake', texel_m: 0.02, casts: [], under: null })
    expect(chainOf(cast([c('a'), c('b')], { under: brick }))).toEqual({ casts: [c('a'), c('b')], under: brick })
  })
  it('lists each picture once with everything it lies on, the newest first', () => {
    const v = { place_set: { surfaces: { wall_back: cast([c('a'), c('b')]), floor: cast([c('a')]), wall_left: brick } }, pieces: [{ id: 'p1', surfaces: { front: cast([c('b')]) } }, { id: 'p2', surfaces: { all: cast([c('z', 0, false)]) } }] }
    const all = castsOn(v as never)
    expect(all.map((x) => [x.picture, x.on.map((s) => `${s.piece ?? ''}/${s.face}`)])).toEqual([['b', ['/wall_back', 'p1/front']], ['a', ['/wall_back', '/floor']]])
    expect(castsOn({ ...v, place_set: { surfaces: { floor: cast([c('a'), c('a', 5)]) } }, pieces: [] } as never)).toHaveLength(2)                 // the same picture from another camera
  })
})
