// S3c (D318, .docs/proto05/22 §7): a joint's three calm values and the turn they say; the joint follows its curves; old figures as before; the limits.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../../api/client'
import type { StageDoc, StageObject } from '../../api/types'
import { messages, useSession } from '../../store/session'
import { keyframesOf, sampleObject, type ObjectKey } from './anim'
import { applyTemplate } from './blockEdit'
import { templatesChanged, type AnimationTemplate } from './blocks'
import { CALM, calmOf, limitsOf, stopAt, turnOf, usualLimits } from './calm'
import { channelsOf, keyChannel, withChannel } from './figureChannels'
import { SKELETON, type SkeletonJoint } from './jointNames'
import { newBar } from './motionBars'
import { eulerOf, quatOf } from './spline'
import { useStage } from './stageStore'

type Q = [number, number, number, number]
const D = Math.PI / 180, X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1]
const mul = (a: Q, b: Q): Q => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]]
const R = (ax: number[], deg: number): Q => { const s = Math.sin((deg * D) / 2); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos((deg * D) / 2)] }
const apart = (p: Q, q: Q) => { const r = mul([-p[0], -p[1], -p[2], p[3]], q); return (2 * Math.atan2(Math.hypot(r[0], r[1], r[2]), Math.abs(r[3]))) / D }
const turns = (a: number[], b: number[]) => apart(quatOf(a, 'YXZ') as Q, quatOf(b, 'YXZ') as Q)
const range = (from: number, to: number, f: (t: number) => Q) => Array.from({ length: Math.ceil((to - from) * 2) }, (_, i) => f(from + i / 2))
let seed = 7
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }

const fig = (more: Partial<StageObject> = {}) => ({ id: 'fig', kind: 'mannequin', name: 'Ana', preset: 'adult', transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, parent: null, visible: true,
  pose: { preset: 'stand', joints: {}, extra: {}, ground: 0, pins: {}, contacts: {}, gaze: null }, body: null, curves: null, ...more }) as unknown as StageObject
const key = (frame: number, joints: Record<string, number[]>, ease: ObjectKey['ease'] = 'linear'): ObjectKey => ({ frame, ease, transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, pose: { preset: 'stand', joints, extra: {}, ground: 0, pins: {}, contacts: {}, gaze: null } })
const calmFig = fig({ curves: { ...CALM } } as never)
const joint = (o: StageObject, ks: ObjectKey[], f: number, j: SkeletonJoint) => sampleObject(o, ks, f).pose!.joints![j]

describe('a joint counted from the middle of what it reaches (calm.ts)', () => {
  it('says every turn of every joint, and back', () => {
    let worst = 0
    for (const j of SKELETON) for (let i = 0; i < 300; i++) { const e = [rnd() * 360 - 180, rnd() * 360 - 180, rnd() * 360 - 180]; worst = Math.max(worst, turns(e, turnOf(j, calmOf(j, e)))) }
    expect(worst).toBeLessThan(1e-6)
  })
  it('is nothing at rest, and the same words mean the same on both sides', () => {
    for (const j of SKELETON) calmOf(j, [0, 0, 0]).forEach((v) => expect(v).toBeCloseTo(0, 9))
    for (const e of [[-90, 0, 0], [-40, 25, -60], [50, -10, -5]]) for (const n of ['shoulder', 'hip', 'elbow', 'wrist', 'index2', 'ankle', 'collar'])
      calmOf(`r_${n}` as SkeletonJoint, e).forEach((v, i) => expect(calmOf(`l_${n}` as SkeletonJoint, [e[0], -e[1], -e[2]])[i]).toBeCloseTo(v, 6))
  })
  it('does what the words say', () => {
    const near = (j: SkeletonJoint, e: number[], want: number[]) => calmOf(j, e).forEach((v, i) => expect(v).toBeCloseTo(want[i], 0))
    near('r_shoulder', [0, 0, -90], [90, -35, 35])                                            // out to the side: up 90, and back from the middle
    near('r_shoulder', [-90, 0, 0], [90, 55, -55])                            // forwards
    expect(calmOf('r_shoulder', [50, 0, 0])[1]).toBeLessThan(-70)                               // back
    near('r_hip', [-90, 0, 0], [89, 13, -7]); near('r_elbow', [-110, 0, 0], [110, 0, 0]); near('l_knee', [130, 0, 0], [130, 0, 0]); near('l_index1', [95, 0, 0], [95, 0, 0])
    near('r_ankle', [-20, 0, 0], [20, 0, 0]); near('head', [0, 45, 0], [0, 0, 45]); near('l_collar', [0, 0, 20], [20, 0, 0])
  })
  const ways: [string, SkeletonJoint, Q[]][] = [                                                 // 19 §8: the five movements of an arm, and three more joints (the right arm goes out to −z)
    ['raised forwards, over the head', 'r_shoulder', range(0, 171, (t) => mul(R(X, -t), R(Z, -12)))], ['raised sideways, over the head', 'r_shoulder', range(0, 171, (t) => mul(R(Y, 15), R(Z, -t)))],
    ['reaching forwards, side to side', 'r_shoulder', range(-35, 61, (t) => mul(R(Y, t), R(X, -85)))], ['waving over the shoulder', 'r_shoulder', range(0, 100, (t) => mul(R(Z, -(150 + 18 * Math.sin(t / 8))), R(X, -25)))],
    ['swinging while walking', 'r_shoulder', range(0, 100, (t) => mul(R(X, 28 * Math.sin(t / 16)), R(Z, -8)))], ['an elbow closing', 'l_elbow', range(0, 145, (t) => mul(R(X, -t), R(Y, 10)))],
    ['a leg kicked up', 'r_hip', range(-20, 121, (t) => mul(R(X, -t), R(Z, -6)))], ['sitting up from lying', 'root', range(0, 95, (t) => mul(R(X, -t), R(Y, 5)))]]
  it.each(ways)('%s: no curve runs more than twice as fast as the joint', (_name, j, ms) => {
    let fastest = 0
    for (let i = 1; i < ms.length; i++) {
      const a = calmOf(j, eulerOf(ms[i - 1], 'YXZ')), b = calmOf(j, eulerOf(ms[i], 'YXZ')), real = Math.max(apart(ms[i - 1], ms[i]), 0.02)
      fastest = Math.max(fastest, ...a.map((v, k) => Math.abs(b[k] - v) / real))
    }
    expect(fastest).toBeLessThan(2)
  })
  it('never leads an arm or a leg through the body between two turns within its limits', () => {
    for (const [j, back] of [['r_shoulder', [1, 0, -0.3]], ['l_shoulder', [-1, 0, -0.3]], ['r_hip', [0.15, 0.7, -0.7]], ['l_hip', [-0.15, 0.7, -0.7]]] as const) {
      const r = usualLimits(j), any = () => r.map(([lo, hi]) => lo + rnd() * (hi - lo)), n = Math.hypot(...back)
      let least = 180
      for (let i = 0; i < 10_000; i++) {
        const a = any(), b = any(), t = rnd(), q = quatOf(turnOf(j, a.map((x, k) => x + (b[k] - x) * t)), 'YXZ') as Q, d = mul(mul(q, [0, -1, 0, 0]), [-q[0], -q[1], -q[2], q[3]])
        least = Math.min(least, Math.acos(Math.max(-1, Math.min(1, (d[0] * back[0] + d[1] * back[1] + d[2] * back[2]) / n))) / D)
      }
      expect(least).toBeGreaterThan(20)
    }
  })
})

describe('the way from key to key (anim.ts)', () => {
  const up = [key(0, { r_shoulder: [0, 0, -12] }), key(20, { r_shoulder: [-175, 10, -10] })]
  it('goes along the curves: half way between two straight keys each value is the middle of the two', () => {
    const a = calmOf('r_shoulder', [0, 0, -12]), b = calmOf('r_shoulder', [-175, 10, -10]), m = calmOf('r_shoulder', joint(calmFig, up, 10, 'r_shoulder'))
    m.forEach((v, i) => expect(v).toBeCloseTo((a[i] + b[i]) / 2, 2))
  })
  it('at a key the joint stands as the key has it, to the last digit', () => {
    expect(joint(calmFig, up, 0, 'r_shoulder')).toEqual([0, 0, -12]); expect(joint(calmFig, up, 20, 'r_shoulder')).toEqual([-175, 10, -10])
    const three = [key(0, { l_elbow: [-140, 0, 0] }, 'smooth'), key(9, { l_elbow: [-20, 5, 0] }, 'smooth'), key(21, { l_elbow: [-95, 0, 3] }, 'smooth')]
    for (const k of three) expect(joint(calmFig, three, k.frame, 'l_elbow')).toEqual(k.pose!.joints!.l_elbow)
  })
  it('a smooth key is gone through without a jump, a held one holds, a key for one joint holds that joint', () => {
    const wave = [key(0, { r_shoulder: [0, 0, -12] }, 'smooth'), key(12, { r_shoulder: [-100, 0, -12] }, 'smooth'), key(24, { r_shoulder: [0, 0, -165] }, 'smooth'), key(36, { r_shoulder: [0, 0, -12] }, 'hold')]
    for (let f = 0.25; f <= 35.75; f += 0.25) expect(turns(joint(calmFig, wave, f, 'r_shoulder'), joint(calmFig, wave, f - 0.25, 'r_shoulder'))).toBeLessThan(6)
    expect(joint(calmFig, wave, 30, 'r_shoulder')).toEqual([0, 0, -165])
    const held: ObjectKey[] = [key(0, { r_shoulder: [0, 0, -12], head: [0, 0, 0] }), { ...key(10, { head: [0, 60, 0] }), holds: ['head'] }]
    expect(calmOf('head', joint(calmFig, held, 5, 'head'))[2]).toBeCloseTo(30, 4)
  })
  it('a figure nobody switched goes as it did', () => {
    for (const ease of ['linear', 'ease', 'smooth'] as const) {
      const ks = [key(0, { r_shoulder: [0, 0, -12] }), key(20, { r_shoulder: [-100, 30, -10] }, ease), key(30, { r_shoulder: [20, 0, 0] }, ease)]
      for (const f of [3, 10, 17, 25]) expect(sampleObject(fig(), ks, f).pose).toEqual(sampleObject({ ...fig(), curves: { ...CALM, calm: false } } as StageObject, ks, f).pose)
    }
    expect(joint(fig(), up, 10, 'r_shoulder')).toEqual([-87.5, 5, -11])
  })
})

describe('the curves of a figure (figureChannels.ts) and how far they go', () => {
  it('are called what they do; one of them pulled leaves the other two', () => {
    expect(channelsOf('r_shoulder', true, true).slice(0, 3).map((c) => c.label)).toEqual(['right shoulder · up and down', 'right shoulder · forward and back', 'right shoulder · twist'])
    const k = key(0, { r_shoulder: [-60, 20, -30] }), was = [0, 1, 2].map((i) => keyChannel(k, `calm.r_shoulder.${i}`)), now = withChannel(k, 'calm.r_shoulder.0', 120)
    expect(keyChannel(now, 'calm.r_shoulder.0')).toBeCloseTo(120, 3)
    for (const i of [1, 2]) expect(keyChannel(now, `calm.r_shoulder.${i}`)).toBeCloseTo(was[i], 3)
  })
  it('a handle stops at the limit; one beyond it stays where it is and goes no further', () => {
    expect([stopAt([0, 150], 40, 190), stopAt([0, 150], 40, -30), stopAt([0, 150], 40, 90)]).toEqual([150, 0, 90])
    expect([stopAt([0, 150], 170, 190), stopAt([0, 150], 170, 160), stopAt([0, 150], 170, 20)]).toEqual([170, 160, 20])
    expect(limitsOf(fig({ curves: { ...CALM, limits: { r_elbow: [[0, 90], [-5, 5], [-20, 20]] } } } as never), 'r_elbow')![0]).toEqual([0, 90])
    expect(limitsOf(calmFig, 'r_elbow')![0]).toEqual([0, 150])
  })
})

const DOC = (o: StageObject): StageDoc => ({ schema_version: 3, id: 'stg_1', name: 'Calm', purpose: 'stage', bound: null, size: { w: 1920, h: 1080, fps: 24 }, objects: [o],
  cameras: [{ id: 'cam_1', name: 'Camera 1', pos: [0, 1.5, 5], target: [0, 1, 0], roll: 0, focal_mm: 35, sensor_mm: 36 }], active_camera: 'cam_1',
  keyframes: { camera: {}, objects: {} }, tracks: {}, range: { start: 0, end: 40 }, passes: [], group_id: null, revision: 1, created_at: '', updated_at: '' }) as unknown as StageDoc

describe('who has them (the store)', () => {
  const open = (o: StageObject, ks?: ObjectKey[]) => { const d = DOC(o); if (ks) (d.keyframes as never as { objects: object }).objects = { fig: ks }; useStage.setState({ current: d, stages: [d], frame: 0, undo: [], redo: [], selected: 'fig' }) }
  const plain = (on: boolean) => useSession.setState((s) => ({ ui: { ...s.ui, newVersion: on } } as never))
  beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }))); setBackend({ host: '127.0.0.1', port: 8766, token: 't' }) })
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); plain(false); useStage.setState({ current: null, stages: [], undo: [], redo: [], frame: 0, selected: null }) })
  const now = () => useStage.getState().current!.objects[0]
  it('a switch of the figure, both ways, with one undo step each; its keys stay as they are', () => {
    const ks = [key(0, { r_shoulder: [0, 0, -12] }), key(20, { r_shoulder: [-170, 0, 0] })]
    open(fig(), ks)
    useStage.getState().setCurves('fig', { calm: true })
    expect(now().curves).toEqual(CALM); expect(useStage.getState().undo.length).toBe(1)
    expect(keyframesOf(useStage.getState().current!).objects.fig.map((k) => k.pose!.joints)).toEqual(ks.map((k) => k.pose!.joints))
    useStage.getState().setCurves('fig', { calm: false }); expect(now().curves?.calm).toBe(false)
  })
  it('a first motion with keys of its own starts them, over a recorded one too, but not where recorded ones go over into one another or keys are there (S4)', () => {
    const walk = (id: string, start: number, blend_in: number) => newBar({ id, source: { kind: 'library', id: 'f', clip: 'Walk' }, start, length: 10, blend_in }), own = () => newBar({ id: 'own', source: { kind: 'own', id: '', clip: '' }, start: 2, length: 20, parts: ['r_arm'] })
    const begun = (bars: ReturnType<typeof newBar>[], ks?: ObjectKey[], on = true) => { open(fig(), ks); useStage.setState((s) => ({ current: { ...s.current!, tracks: { fig: bars } } })); messages.plain = on; try { useStage.getState().addBlock('fig', own()) } finally { messages.plain = false } return !!now().curves?.calm }
    expect(begun([])).toBe(true); expect(begun([walk('a', 0, 0), walk('b', 10, 0)])).toBe(true)
    expect(begun([walk('a', 0, 0), walk('b', 10, 6)])).toBe(false); expect(begun([walk('a', 0, 0)], [key(0, {})])).toBe(false); expect(begun([], undefined, false)).toBe(false)
  })
  it('a saved motion put on somebody is a whole bar: every setting of it is there for the timeline (S4)', async () => {
    vi.useRealTimers()
    const t = { id: 'anm_1', name: 'Nod', frames: 11, keys: [key(0, { head: [0, 0, 0] }), key(10, { head: [30, 0, 0] })] } as unknown as AnimationTemplate
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ revision: 1, items: [t], library: [] }), { status: 200, headers: { 'content-type': 'application/json' } })))
    for (const on of [false, true]) {
      open(fig()); templatesChanged(); messages.plain = on
      try { await applyTemplate(t, 'fig', 3) } finally { messages.plain = false }
      expect(useStage.getState().current!.tracks!.fig.map((b) => ({ ...b, id: '' }))).toEqual([{ ...newBar({ id: '', source: { kind: 'template', id: 'anm_1', clip: 'Nod' }, start: 3, length: 11, follow_ground: true }) }])
    }
  })
  it('a limit is set for one joint and taken back; no key is touched by it', () => {
    const ks = [key(0, { r_elbow: [-140, 0, 0] })]
    open(calmFig, ks)
    useStage.getState().setLimits('fig', 'r_elbow', [[0, 90], [5, -5], [-20, 20]])
    expect(now().curves!.limits).toEqual({ r_elbow: [[0, 90], [-5, 5], [-20, 20]] })
    useStage.getState().setLimits('fig', 'r_elbow', null); expect(now().curves!.limits).toEqual({})
    expect(keyframesOf(useStage.getState().current!).objects.fig).toEqual(ks)
  })
})
