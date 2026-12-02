// K7b (proto03 17 §2.2): a Scatter expands into ordinary figures — pure and seeded, inside its area or along its path, facing as told, one
// looping clip each, the same instances at every frame; on a view layer its figures are that layer's (the final's plan).
import { describe, expect, it } from 'vitest'
import type { StageDoc } from '../../api/types'
import { sampleDoc } from './anim'
import { planFinal } from './finalShot'
import { expanded, inPolygon, instancesOf, isInstance, scatterOfId } from './scatter'

const AREA = [[-2, -1], [2, -1], [2, -4], [-2, -4]]
const spec = (extra: Record<string, unknown> = {}) => ({ entities: [{ profile_id: 'prf_a', version: null, body: null, shell: 'ast_shell', detail: 'female' }, { profile_id: 'prf_b', version: null, body: null, shell: null, detail: null }],
  where: 'area', points: AREA, count: 8, seed: 3, actions: [{ kind: 'library', id: 'lib1', clip: 'Walk_RM' }], heading: 'towards', spread: 0, offset: 24, speed: [0.8, 1.2], foot_lock: true, ...extra })
const scatter = (extra: Record<string, unknown> = {}, more: Record<string, unknown> = {}) => ({ id: 'sc1', kind: 'scatter', name: 'Passers', visible: true, colour_id: 3, transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, view_layer: null, scatter: spec(extra), ...more })
const doc = (objects: unknown[], view_layers: unknown[] = []) => ({ id: 'stg_1', objects, view_layers, tracks: {}, keyframes: { camera: {}, objects: {} }, size: { w: 1920, h: 1080, fps: 24 }, length: 120,
  cameras: [{ id: 'cam', name: 'Camera', pos: [0, 1.6, 6], target: [0, 1.2, 0], focal_mm: 35, sensor_mm: 36, roll: 0 }], active_camera: 'cam', range: { start: 0, end: 119 } }) as unknown as StageDoc

describe('a Scatter (K7b)', () => {
  it('is the same figures for the same seed, inside its area, facing the camera, each with one looping walk', () => {
    const d = doc([scatter()])
    const a = instancesOf(d.objects[0], d), b = instancesOf(d.objects[0], doc([scatter()]))
    expect(a).toEqual(b)                                                                   // pure and seeded
    expect(a.objects.map((o) => o.id)).toEqual(Array.from({ length: 8 }, (_, i) => `sc1~${i}`))
    for (const o of a.objects) {
      expect(o.kind).toBe('mannequin')
      expect(inPolygon([o.transform.pos[0], o.transform.pos[2]], AREA)).toBe(true)
      const yaw = o.transform.rot[1], to = (Math.atan2(0 - o.transform.pos[0], 6 - o.transform.pos[2]) * 180) / Math.PI
      expect(Math.abs(yaw - to)).toBeLessThan(1)                                          // towards the camera (spread 0)
      expect(['prf_a', 'prf_b']).toContain(o.profile_id)
      expect(o.locked && o.exact === false).toBe(true)                                     // locked; an extra on Main's plate
      expect(o.path).toHaveLength(2)
      const [blk] = a.tracks[o.id]
      expect(blk).toMatchObject({ source: { clip: 'Walk_RM' }, loops: 0, path: true })
      expect(blk.start).toBeLessThanOrEqual(24)
      expect(blk.speed).toBeGreaterThanOrEqual(0.8); expect(blk.speed).toBeLessThanOrEqual(1.2)
    }
    expect(new Set(a.objects.map((o) => o.profile_id)).size).toBe(2)                     // both characters drawn
    const other = instancesOf(scatter({ seed: 4 }) as never, d)
    expect(other.objects[0].transform.pos).not.toEqual(a.objects[0].transform.pos)       // another seed, another arrangement
    expect(a.objects.find((o) => o.profile_id === 'prf_a')!.shadow_proxy).toBe('ast_shell')
  })

  it('places along a path, heads along it, and makes nothing while its place is being drawn', () => {
    const path = scatter({ where: 'path', points: [[-3, -2], [3, -2]], heading: 'path', count: 4 })
    const a = instancesOf(path as never, doc([path]))
    for (const o of a.objects) {
      expect(Math.abs(o.transform.pos[2] + 2)).toBeLessThanOrEqual(0.31)                   // on the path, a little either side
      expect(o.transform.rot[1]).toBe(90)                                                  // heading along it (+x)
    }
    expect(instancesOf(scatter({ points: [[0, 0], [1, 0]] }) as never, doc([])).objects).toEqual([])   // an area of two points: none yet
    expect(instancesOf(scatter({ actions: [] }) as never, doc([])).tracks['sc1~0']).toEqual([])          // no clips: they stand
  })

  it('is read as figures wherever the scene is read, the same at every frame, and on a view layer is that layer', () => {
    const d = doc([{ id: 'room', kind: 'set', name: 'room', visible: true, view_layer: null }, scatter({ actions: [] }, { view_layer: 'vl1' })], [{ id: 'vl1', name: 'Crowd', shown: true }])
    expect(expanded(d)).toBe(expanded(d))                                                  // memoised
    const at0 = sampleDoc(d, 0).objects.filter((o) => isInstance(o.id)).map((o) => o.id)
    expect(at0).toHaveLength(8)
    expect(sampleDoc(d, 60).objects.filter((o) => isInstance(o.id)).map((o) => o.id)).toEqual(at0)
    expect(scatterOfId('sc1~5')).toBe('sc1')
    const plan = planFinal(d, 16)
    expect(plan.layers.map((l) => l.kind)).toEqual(['plate', 'view', 'shadows'])
    expect(plan.layers[1].objects!.filter(isInstance)).toHaveLength(8)                     // the crowd is the view layer's figures
    expect(plan.extras).toEqual([])                                                        // none of them on Main's plate
  })
})
