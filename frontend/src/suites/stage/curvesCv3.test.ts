// CV3 (D244): a figure's channels read and written, a smooth key's tangent weights shaping the motion, the store's channel and tangent edits.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../../api/client'
import type { StageDoc, StageObject } from '../../api/types'
import { keyframesOf, sampleObject, type ObjectKey } from './anim'
import { POSES } from './builders'
import { channelsOf, keyChannel, readChannel, withChannel } from './figureChannels'
import { useStage } from './stageStore'

const fig = { id: 'fig', kind: 'mannequin', name: 'Ana', preset: 'adult', asset_id: null, transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, parent: null, parent_joint: null,
  locked: false, visible: true, colour_id: 1, pose: { preset: 'stand', joints: {}, extra: {}, ground: 0, pins: {} }, billboard: false, profile_id: null, version: null, body: null, detail: null,
  path: null, shadow_proxy: null, light: null, lens_deg: null, plate_asset_id: null, floor_y: null, plate_camera_id: null, level: null, things: [], things_document_id: null, height_m: null,
  place_set: null, view_layer: null, scatter: null, repeat: null, surfaces: {}, paint: null, paint_words: {}, pieces: [], curves: null, pieces_out: false, piece_of: null, ground: null, sky: null } as unknown as StageObject
const key = (frame: number, x: number, ease: ObjectKey['ease'] = 'smooth'): ObjectKey => ({ frame, ease, transform: { pos: [x, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, pose: { preset: 'stand', joints: {}, extra: {} } })
const x = (ks: ObjectKey[], f: number) => sampleObject(fig, ks, f).transform.pos[0]

describe("a figure's channels (figureChannels.ts)", () => {
  it('lists the place, the turn and the picked joint', () => {
    expect(channelsOf(null).map((c) => c.ch)).toEqual(['pos.0', 'pos.1', 'pos.2', 'rot.1'])
    expect(channelsOf('r_elbow').slice(4).map((c) => c.label)).toEqual(['r_elbow · x', 'r_elbow · y', 'r_elbow · z'])
  })
  it("reads a joint a key does not carry as its preset's, and writes it whole", () => {
    const k = key(0, 0)
    const preset = (POSES.stand.j as Record<string, number[]>).r_elbow ?? [0, 0, 0]
    expect(keyChannel(k, 'joint.r_elbow.0')).toBe(preset[0])
    const k2 = withChannel(k, 'joint.r_elbow.1', 33)
    expect(k2.pose?.joints?.r_elbow).toEqual([preset[0], 33, preset[2]])
    expect(keyChannel(withChannel(k, 'pos.2', 1.5), 'pos.2')).toBe(1.5)
    expect(readChannel({ ...fig, transform: { ...fig.transform, rot: [0, 45, 0] } }, 'rot.1')).toBe(45)
  })
})

describe('tangent weights (anim.ts)', () => {
  const ks = (w?: { in: number; out: number }) => [key(0, 0, 'ease'), { ...key(10, 5), ...(w ? { tangents: w } : {}) }, key(20, 10)]
  const speedAt10 = (k: ObjectKey[]) => (x(k, 10.25) - x(k, 9.75)) * 2
  it('scale how fast the motion passes the key; 0 makes it stop there', () => {
    const base = speedAt10(ks())
    expect(base).toBeGreaterThan(0.4)
    expect(speedAt10(ks({ in: 0, out: 0 }))).toBeLessThan(0.05)
    expect(speedAt10(ks({ in: 2, out: 2 }))).toBeGreaterThan(base * 1.6)
    expect(x(ks({ in: 2, out: 2 }), 10)).toBeCloseTo(5)                     // the key is still met
  })
})

const DOC = (): StageDoc => ({ schema_version: 3, id: 'stg_1', name: 'Curves', purpose: 'stage', bound: null, size: { w: 1920, h: 1080, fps: 24 }, objects: [fig],
  cameras: [{ id: 'cam_1', name: 'Camera 1', pos: [0, 1.5, 5], target: [0, 1, 0], roll: 0, focal_mm: 35, sensor_mm: 36 }], active_camera: 'cam_1',
  keyframes: { camera: {}, objects: { fig: [key(0, 0, 'ease'), key(20, 2)] } }, range: { start: 0, end: 40 }, passes: [], group_id: null, revision: 1, created_at: '', updated_at: '' }) as unknown as StageDoc

describe('channel and tangent edits (the store)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })))
    setBackend({ host: '127.0.0.1', port: 8766, token: 't' })
    const d = DOC(); useStage.setState({ current: d, stages: [d], frame: 0, undo: [], redo: [] })
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); useStage.setState({ current: null, stages: [], undo: [], redo: [], frame: 0 }) })
  const ks = () => keyframesOf(useStage.getState().current!).objects.fig
  it('moves a key and sets one channel in one undo step', () => {
    useStage.getState().editKeyChannel('fig', 20, 25, 'pos.0', 3.14159)
    expect(ks().map((k) => k.frame)).toEqual([0, 25])
    expect(ks()[1].transform.pos[0]).toBe(3.142)
    expect(ks()[1].ease).toBe('smooth')
    expect(useStage.getState().undo.length).toBe(1)
  })
  it("sets a side's weight within 0–3, both, and resets them", () => {
    useStage.getState().setKeyTangent('fig', 20, 'in', 5)
    expect(ks()[1].tangents).toEqual({ in: 3, out: 1 })
    useStage.getState().setKeyTangent('fig', 20, 'both', 0)
    expect(ks()[1].tangents).toEqual({ in: 0, out: 0 })
    useStage.getState().setKeyTangent('fig', 20, 'both', null)
    expect(ks()[1].tangents).toBeUndefined()
  })
})
