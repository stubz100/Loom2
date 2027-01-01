// CV1 (D242) and CV2 (D243) in the store: a key's way in set and kept, Key between, a trail key re-posed, the end a picked joint stands for.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../../api/client'
import type { StageDoc, StageObject } from '../../api/types'
import { keyframesOf, type CameraKey, type ObjectKey } from './anim'
import { endOfJoint, NEW_KEY_WAY, useStage } from './stageStore'

const fig = { id: 'fig', kind: 'mannequin', name: 'Ana', preset: 'adult', asset_id: null, transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, parent: null, parent_joint: null,
  locked: false, visible: true, colour_id: 1, pose: { preset: 'stand', joints: {}, extra: {}, ground: 0, pins: {} }, billboard: false, profile_id: null, version: null, body: null, detail: null,
  path: null, shadow_proxy: null, light: null, lens_deg: null, plate_asset_id: null, floor_y: null, plate_camera_id: null, level: null, things: [], things_document_id: null, height_m: null,
  place_set: null, view_layer: null, scatter: null, repeat: null, surfaces: {}, paint: null, paint_words: {}, pieces: [], curves: null, pieces_out: false, piece_of: null, ground: null, sky: null } as unknown as StageObject
const okey = (frame: number, x: number): ObjectKey => ({ frame, ease: 'ease', transform: { pos: [x, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, pose: { preset: 'stand', joints: { r_elbow: [x * 10, 0, 0] }, extra: {} } })
const ckey = (frame: number, x: number): CameraKey => ({ frame, ease: 'ease', pos: [x, 1.5, 5], target: [0, 1, 0], focal_mm: 35 })
const DOC = (): StageDoc => ({ schema_version: 3, id: 'stg_1', name: 'Keys', purpose: 'stage', bound: null, size: { w: 1920, h: 1080, fps: 24 }, objects: [fig],
  cameras: [{ id: 'cam_1', name: 'Camera 1', pos: [0, 1.5, 5], target: [0, 1, 0], roll: 0, focal_mm: 35, sensor_mm: 36 }], active_camera: 'cam_1',
  keyframes: { camera: { cam_1: [ckey(0, 0), ckey(20, 4)] }, objects: { fig: [okey(0, 0), okey(20, 2)] } },
  range: { start: 0, end: 40 }, passes: [], group_id: null, revision: 1, created_at: '', updated_at: '' }) as unknown as StageDoc
const keys = () => keyframesOf(useStage.getState().current!)

describe('keys in the store (CV1, CV2)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })))
    setBackend({ host: '127.0.0.1', port: 8766, token: 't' })
    const d = DOC()
    useStage.setState({ current: d, stages: [d], frame: 0, selected: 'fig', undo: [], redo: [] })
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); useStage.setState({ current: null, selected: null, stages: [], undo: [], redo: [], frame: 0 }) })

  it('sets how a key is reached, one undo step, and keeps it when the frame is keyed again', () => {
    useStage.getState().setKeyEase('obj:fig', 20, 'smooth')
    expect(keys().objects.fig.map((k) => k.ease)).toEqual(['ease', 'smooth'])
    expect(useStage.getState().undo.length).toBe(1)
    useStage.setState({ frame: 20 }); useStage.getState().keyObject('fig')
    expect(keys().objects.fig.find((k) => k.frame === 20)?.ease).toBe('smooth')
    useStage.getState().setKeyEase('cam:cam_1', 20, 'hold')
    expect(keys().camera.cam_1.map((k) => k.ease)).toEqual(['ease', 'hold'])
  })
  it('D254: a new key passes through smoothly; a frame keyed again keeps its own way', () => {
    useStage.setState({ frame: 10 }); useStage.getState().keyObject('fig')
    expect(keys().objects.fig.find((k) => k.frame === 10)?.ease).toBe(NEW_KEY_WAY)
    expect(NEW_KEY_WAY).toBe('smooth')
    useStage.getState().keyCamera()
    expect(keys().camera.cam_1.find((k) => k.frame === 10)?.ease).toBe('smooth')
    useStage.setState({ frame: 20 }); useStage.getState().keyObject('fig')
    expect(keys().objects.fig.find((k) => k.frame === 20)?.ease).toBe('ease')                 // an existing key keeps its way
  })
  it("Key between places a key at the playhead at the share of its neighbours, reached as the gap's end is", () => {
    useStage.getState().setKeyEase('obj:fig', 20, 'smooth')
    useStage.setState({ frame: 5 }); useStage.getState().keyBetween('obj:fig', 0.25)
    const k = keys().objects.fig.find((x) => x.frame === 5)!
    expect(k.transform.pos[0]).toBeCloseTo(0.5)
    expect(k.pose?.joints?.r_elbow?.[0]).toBeCloseTo(5)
    expect(k.ease).toBe('smooth')
    useStage.setState({ frame: 10 }); useStage.getState().keyBetween('cam:cam_1', 0.5)
    expect(keys().camera.cam_1.find((x) => x.frame === 10)?.pos[0]).toBeCloseTo(2)
  })
  it('a trail key dragged re-poses that key only (its limb, or its place)', () => {
    useStage.getState().reachAtKey('obj:fig', 20, { joints: { r_shoulder: [10, 20, 30], r_elbow: [40, 0, 0] } })
    const k = keys().objects.fig.find((x) => x.frame === 20)!
    expect(k.pose?.joints).toEqual({ r_elbow: [40, 0, 0], r_shoulder: [10, 20, 30] })
    expect(keys().objects.fig.find((x) => x.frame === 0)?.pose?.joints).toEqual({ r_elbow: [0, 0, 0] })
    useStage.getState().reachAtKey('obj:fig', 20, { pos: [1.23456, 0, 0.5] })
    expect(keys().objects.fig.find((x) => x.frame === 20)?.transform.pos).toEqual([1.235, 0, 0.5])
    useStage.getState().reachAtKey('cam:cam_1', 0, { pos: [1, 2, 3] })
    expect(keys().camera.cam_1[0].pos).toEqual([1, 2, 3])
  })
  it('the end a picked joint stands for', () => {
    expect(endOfJoint('r_elbow')).toBe('r_hand'); expect(endOfJoint('l_shoulder')).toBe('l_hand')
    expect(endOfJoint('l_knee')).toBe('l_foot'); expect(endOfJoint('neck')).toBe('head')
    expect(endOfJoint('spine')).toBe('hips'); expect(endOfJoint(null)).toBe('hips')
  })
})
