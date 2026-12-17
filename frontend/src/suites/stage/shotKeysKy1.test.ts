// D246 (KY1): a shot key's stamp follows the clay at its frame — a move elsewhere leaves it, a move at its frame or of the camera makes it
// out of date; a key outside the shot's range is not used; the open shot is the one whose version looks through this scene's camera.
import { describe, expect, it } from 'vitest'
import type { Shot, ShotKey, StageDoc, StageObject } from '../../api/types'
import type { CameraKey, ObjectKey } from './anim'
import { clayStamp, keyPicture, keyState, shotOfStage, versionOf } from './shotKeys'

const fig = { id: 'fig', kind: 'mannequin', name: 'Ana', preset: 'adult', transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, parent: null, parent_joint: null,
  visible: true, pose: { preset: 'stand', joints: {}, extra: {} } } as unknown as StageObject
const okey = (frame: number, x: number): ObjectKey => ({ frame, ease: 'ease', transform: { pos: [x, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, pose: null })
const ckey = (frame: number, x: number): CameraKey => ({ frame, ease: 'ease', pos: [x, 1.5, 5], target: [0, 1, 0], focal_mm: 35 })
const doc = (objKeys: ObjectKey[], camKeys: CameraKey[] = [ckey(0, 0)]): StageDoc => ({ id: 'stg_1', objects: [fig],
  cameras: [{ id: 'cam_1', name: 'Camera 1', pos: [0, 1.5, 5], target: [0, 1, 0], roll: 0, focal_mm: 35, sensor_mm: 36 }], active_camera: 'cam_1',
  keyframes: { camera: { cam_1: camKeys }, objects: { fig: objKeys } }, tracks: {}, range: { start: 0, end: 40 } }) as unknown as StageDoc
const key = (frame: number, stamp: string): ShotKey => ({ id: 'key_1', frame, camera_id: 'cam_1', size: null, passes: {}, stamp, source: 'clay', sketch_layer: null, taken_at: '', pictures: [], picture: null, strength: null })

describe('shot keys (KY1)', () => {
  it('the stamp follows the clay at its frame only', () => {
    const a = doc([okey(0, 0), okey(40, 2)])
    const s0 = clayStamp(a, 0, 'cam_1')
    expect(clayStamp(doc([okey(0, 0), okey(40, 3)]), 0, 'cam_1')).toBe(s0)               // a key later moved: frame 0 is as it was
    expect(clayStamp(doc([okey(0, 1), okey(40, 2)]), 0, 'cam_1')).not.toBe(s0)           // the thing at frame 0 moved
    expect(clayStamp(doc([okey(0, 0), okey(40, 2)], [ckey(0, 2)]), 0, 'cam_1')).not.toBe(s0)   // the camera moved
    expect(clayStamp(a, 20, 'cam_1')).not.toBe(s0)                                       // another frame, between two keys
  })

  it('a key is clay, out of date or outside the range', () => {
    const a = doc([okey(0, 0), okey(40, 2)])
    const r = { start: 0, end: 30 }
    expect(keyState(a, key(10, clayStamp(a, 10, 'cam_1')), r)).toBe('clay')
    expect(keyState(doc([okey(0, 0), okey(40, 5)]), key(10, clayStamp(a, 10, 'cam_1')), r)).toBe('stale')
    expect(keyState(a, key(35, clayStamp(a, 35, 'cam_1')), r)).toBe('outside')
    expect(keyState(a, key(10, ''), r)).toBe('clay')                                    // no stamp: nothing to compare
  })

  it('the open shot is the one looking through this scene and camera', () => {
    const shot = (id: string, stage: string, cam: string) => ({ id, name: id, current: 'v1', versions: [{ id: 'v1', stage_id: stage, camera_id: cam, keys: [] }] }) as unknown as Shot
    const shots = [shot('a', 'stg_2', 'cam_1'), shot('b', 'stg_1', 'cam_1'), shot('c', 'stg_1', 'cam_1')]
    expect(shotOfStage(shots, 'c', 'stg_1', 'cam_1')?.id).toBe('c')
    expect(shotOfStage(shots, 'a', 'stg_1', 'cam_1')?.id).toBe('b')
    expect(shotOfStage(shots, null, 'stg_1', null)).toBeNull()
    expect(versionOf(shots[1])?.id).toBe('v1')
  })

  it("a key shows its picture in use, else its clay (or its sketch); a picture of the clay before is behind (KY2)", () => {
    const k = { ...key(10, 's2'), passes: { clay: 'ast_clay', sketch: 'ast_sk' } }
    expect(keyPicture(k)).toEqual({ asset: 'ast_clay', kind: 'clay', behind: false })
    expect(keyPicture({ ...k, source: 'sketch' })).toEqual({ asset: 'ast_sk', kind: 'sketch', behind: false })
    const drawn = { ...k, pictures: [{ asset_id: 'ast_d', kind: 'drawn' as const, stamp: 's1', made_at: '' }, { asset_id: 'ast_e', kind: 'edited' as const, stamp: 's2', made_at: '' }] }
    expect(keyPicture({ ...drawn, picture: 'ast_d' })).toEqual({ asset: 'ast_d', kind: 'drawn', behind: true })
    expect(keyPicture({ ...drawn, picture: 'ast_e' })).toEqual({ asset: 'ast_e', kind: 'edited', behind: false })
  })
})
