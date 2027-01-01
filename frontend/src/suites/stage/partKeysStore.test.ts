// S2c (D315, .docs/proto05/19 §3) in the store: what turning a joint, moving somebody, a preset pose and *Key* write, by what a key holds; a key moved,
// reached otherwise and taken away by its part's row; and today's version, whose keys hold everything as they did.
import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../../api/client'
import type { StageDoc, StageObject } from '../../api/types'
import { messages } from '../../store/session'
import { keyframesOf, type ObjectKey } from './anim'
import { jointsOf } from './jointNames'
import { useStage } from './stageStore'

const fig = { id: 'fig', kind: 'mannequin', name: 'Ana', preset: 'adult', transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, parent: null, locked: false, visible: true, colour_id: 1,
  pose: { preset: 'stand', joints: {}, extra: {}, ground: 0, pins: {} }, detail: 'female', profile_id: null, version: null, body: null, path: null, repeat: null, surfaces: {} } as unknown as StageObject
const okey = (frame: number, x: number): ObjectKey => ({ frame, ease: 'linear', transform: { pos: [x, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, pose: { preset: 'stand', joints: { r_hip: [x * 10, 0, 0] }, extra: {} } })
const DOC = (): StageDoc => ({ schema_version: 5, id: 'stg_1', name: 'Parts', purpose: 'stage', bound: null, size: { w: 1920, h: 1080, fps: 24 }, objects: [fig], cameras: [], active_camera: null,
  keyframes: { camera: {}, objects: { fig: [okey(0, 0), okey(20, 2)] } }, range: { start: 0, end: 40 }, passes: [], group_id: null, revision: 1, created_at: '', updated_at: '' }) as unknown as StageDoc
const S = () => useStage.getState(), keys = () => keyframesOf(S().current!).objects.fig ?? [], holds = () => keys().map((k) => [k.frame, k.holds ?? null])
const bend = (j: string, x: number) => S().setJoints('fig', { ...S().sampledDoc()!.objects[0].pose!.joints, [j]: [x, 0, 0] }), shown = (f: number) => { useStage.setState({ frame: f }); return S().sampledDoc()!.objects[0] }

describe('keys for a part, in the store', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })))
    setBackend({ host: '127.0.0.1', port: 8766, token: 't' })
    messages.plain = true
    const d = DOC()
    useStage.setState({ current: d, stages: [d], frame: 10, selected: 'fig', selectedJoint: null, selectedFinger: null, undo: [], redo: [], keyHolds: 'moved' })
  })
  afterEach(() => { messages.plain = false; localStorage.clear(); vi.unstubAllGlobals(); vi.useRealTimers(); useStage.setState({ current: null, selected: null, stages: [], undo: [], redo: [], frame: 0, keyHolds: 'moved' }) })

  it('an arm turned between two keys holds the arm; the walk goes on under it, and a turn that turns nothing writes no key', () => {
    const was = shown(10)
    bend('r_elbow', -70)
    expect(holds()).toEqual([[0, null], [10, ['r_elbow']], [20, null]]); expect(S().undo.length).toBe(1)
    expect(shown(10).transform).toEqual(was.transform); expect(shown(10).pose!.joints!.r_hip).toEqual(was.pose!.joints!.r_hip)
    expect(shown(10).pose!.joints!.r_elbow[0]).toBeCloseTo(-70)
    useStage.setState({ frame: 5 }); bend('r_elbow', shown(5).pose!.joints!.r_elbow[0])
    expect(holds()).toHaveLength(3); expect(S().undo.length).toBe(1)
  })
  it('an arm raised over the head goes up and comes down again between the keys, and nothing else of the body does', () => {
    const was = [3, 5, 8, 13].map((f) => shown(f).pose!.joints!.r_hip)
    useStage.setState({ frame: 10 }); bend('r_shoulder', -160)
    const up = (f: number) => { const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...(shown(f).pose!.joints!.r_shoulder ?? [0, 0, 0]).map(THREE.MathUtils.degToRad) as [number, number, number], 'YXZ')); return new THREE.Vector3(0, -1, 0).applyQuaternion(q).y }   // where the upper arm points: -1 down, 1 up
    expect(up(0)).toBeLessThan(-0.9); expect(up(5)).toBeGreaterThan(-0.3); expect(up(5)).toBeLessThan(0.4); expect(up(10)).toBeGreaterThan(0.9); expect(up(20)).toBeLessThan(-0.9)
    const way = Array.from({ length: 21 }, (_, f) => up(f))
    way.slice(1).forEach((y, i) => expect(i < 10 ? y - way[i] : way[i] - y).toBeGreaterThan(-0.02))          // up all the way, then down all the way
    expect([3, 5, 8, 13].map((f) => shown(f).pose!.joints!.r_hip)).toEqual(was)
  })
  it('its part, or everything; and the choice is kept for the next time', () => {
    S().setKeyHolds('part'); expect(localStorage.getItem('loom2.keyHolds')).toBe('part')
    bend('r_elbow', -70); expect(holds()[1]).toEqual([10, jointsOf('r_arm')])
    S().setKeyHolds('all'); useStage.setState({ frame: 15 }); bend('head', 20); expect(holds()[2]).toEqual([15, null])
  })
  it('somebody moved: their spot alone; a preset pose: the body without its hands; the picked joint keyed: that one', () => {
    S().setTransform('fig', { pos: [5, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }); expect(holds()[1]).toEqual([10, ['place']])
    expect(shown(10).pose!.joints!.r_hip[0]).toBeCloseTo(10)                                       // the legs still go from key to key
    useStage.setState({ frame: 14 }); S().applyPose('fig', 'sit')
    const held = keys().find((k) => k.frame === 14)!.holds!
    expect(held).toContain('r_knee'); expect(held).not.toContain('place'); expect(held.some((h) => /wrist|index|thumb/.test(h))).toBe(false)
    useStage.setState({ frame: 17, selectedJoint: 'head' as never }); S().keyObject('fig'); expect(holds().find(([f]) => f === 17)).toEqual([17, ['head']])
    useStage.setState({ frame: 18, selectedJoint: null }); S().keyObject('fig'); expect(holds().find(([f]) => f === 18)).toEqual([18, null])   // nothing picked: all of it, as before
  })
  it('a part’s row moves, eases and removes what it shows; the other parts stay where they are', () => {
    bend('r_elbow', -70); bend('head', 25)
    expect(holds()[1]).toEqual([10, ['head', 'r_elbow']])
    S().moveKey('prt:fig|head', 10, 13); expect(holds()).toEqual([[0, null], [10, ['r_elbow']], [13, ['head']], [20, null]])
    expect(shown(13).pose!.joints!.head[0]).toBeCloseTo(25)
    S().setKeyEase('prt:fig|head', 13, 'hold'); expect(keys().map((k) => k.ease)).toEqual(['linear', 'smooth', 'hold', 'linear'])
    S().removeRowKey('prt:fig|head', 13); expect(holds()).toEqual([[0, null], [10, ['r_elbow']], [20, null]])
    S().undoEdit(); expect(holds()).toHaveLength(4)
  })
  it('the same key once more at another moment: one part of it, or all; what stands there already stays beside it', () => {
    bend('r_elbow', -70); bend('head', 25)
    S().copyKey('prt:fig|head', 10, 15); expect(holds()).toEqual([[0, null], [10, ['head', 'r_elbow']], [15, ['head']], [20, null]])
    S().copyKey('prt:fig|r_arm', 10, 15); expect(holds()[2]).toEqual([15, ['head', 'r_elbow']]); expect(shown(15).pose!.joints!.r_elbow[0]).toBeCloseTo(-70)
    S().copyKey('obj:fig', 0, 30); expect(holds()[4]).toEqual([30, null]); expect(shown(30).transform.pos[0]).toBeCloseTo(0)
    keys()[4].pose!.joints!.r_hip[0] = 99; expect(keys()[0].pose!.joints!.r_hip[0]).toBe(0)                     // a key of its own
  })
  it('a joint taken out of its key; the last one takes the key along; out of a key for everything only that one goes', () => {
    bend('r_elbow', -70); bend('r_shoulder', -40)
    S().removeHeld('fig', 10, 'r_elbow'); expect(holds()[1]).toEqual([10, ['r_shoulder']])
    S().removeHeld('fig', 10, 'r_shoulder'); expect(holds()).toEqual([[0, null], [20, null]])
    S().removeHeld('fig', 20, 'r_hip'); const k = keys()[1]; expect(k.holds).toBeTruthy(); expect(k.holds).not.toContain('r_hip'); expect(k.holds).toContain('place')
    expect(shown(20).pose!.joints!.r_hip?.[0] ?? 0).toBeCloseTo(0); expect(shown(20).transform.pos[0]).toBeCloseTo(2)
  })
  it('today’s version: every key holds everything, whatever the new one chose', () => {
    messages.plain = false
    bend('r_elbow', -70); expect(holds()).toEqual([[0, null], [10, null], [20, null]])
    useStage.setState({ frame: 15, selectedJoint: 'head' as never }); S().keyObject('fig'); expect(holds()[2]).toEqual([15, null])
    useStage.setState({ frame: 17 }); S().setTransform('fig', { pos: [5, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }); expect(holds()[3]).toEqual([17, null])
  })
})
