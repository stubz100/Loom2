// S4 (D315, .docs/proto05/23 §2, §5): motions over one another — a row above wins on the joints it moves and touches nothing else; strength, on
// top, the ways in and out; the upper of two whole ones; a motion that is not worked out yet holds nobody up.
import { describe, expect, it } from 'vitest'
import type { StageDoc, StageObject } from '../../api/types'
import { angleOf, sampleDoc, sampleFigure, type BlockRun, type ObjectKey } from './anim'
import { blockKey, blockRuns, WHOLE_BODY, type MotionBlock } from './blocks'
import { calmOf } from './calm'
import { jointsOf, SKELETON, type SkeletonJoint } from './jointNames'
import { addedTurn, addition, betweenTurns, movedBy, saidBy, weightAt, type Over } from './motionRows'

const t = (x = 0, y = 0, yaw = 0) => ({ pos: [x, y, 0], rot: [0, yaw, 0], scale: [1, 1, 1] })
const pose = (joints: Record<string, number[]>, more = {}) => ({ preset: 'stand', joints, extra: {}, ground: 0, pins: {}, contacts: {}, gaze: null, ...more })
const fig = { id: 'fig', kind: 'mannequin', name: 'Mara', preset: 'adult', transform: t(), pose: pose({}), curves: { calm: true, stop: true, limits: {} }, visible: true } as unknown as StageObject
const TWELVE = ['root', 'spine', 'neck', 'head', 'r_shoulder', 'r_elbow', 'l_shoulder', 'l_elbow', 'r_hip', 'r_knee', 'l_hip', 'l_knee']
/** A recorded motion of the whole body: every joint swings in its own time. */
const swing = (f: number, by: number) => Object.fromEntries(TWELVE.map((j, i) => [j, [Math.sin(f / 7 + i) * by, Math.cos(f / 9 + i) * by / 3, Math.sin(f / 11) * by / 4]]))
const motion = (from: number, to: number, by: number, x = 1): ObjectKey[] => Array.from({ length: to - from + 1 }, (_, i) => ({ frame: from + i, ease: 'linear' as const, transform: t(x * i / 20, Math.sin(i / 5) * 0.05, 0), pose: pose(swing(i, by), { extra: { r_ankle: [Math.sin(i / 4) * 9, 0, 0], r_ball: [3, 0, 0], l_ankle: [1, 0, 0], l_ball: [0, 0, 0] } }) as never }))
const walk: BlockRun = { id: 'walk', start: 0, end: 60, blendIn: 0, keys: motion(0, 60, 30), floor: 0 }
const over = (more: Partial<Over> = {}): Over => ({ parts: null, lies: 'instead', strength: 1, own: false, ...more })
const wave = (more: Partial<Over> = {}, run: Partial<BlockRun> = {}): BlockRun => ({ id: 'wave', row: 1, start: 20, end: 50, blendIn: 6, blendOut: 6, keys: motion(20, 50, 70, 0), floor: 0, over: over(more), ...run })
const held = (frame: number, joints: Record<string, number[]>): ObjectKey => ({ frame, ease: 'smooth', holds: Object.keys(joints), transform: t(), pose: pose(joints) as never })
const at = (runs: BlockRun[], f: number, layer: ObjectKey[] = []) => sampleFigure(fig, layer, runs, f)
const of = (o: StageObject, j: string) => angleOf(o.pose, j as SkeletonJoint)
const near = (a: number[], b: number[], digits = 4) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], digits))

describe('a motion over another', () => {
  it('wins on the joints of its part, as it is by itself, and leaves every other joint, the spot and the feet exactly', () => {
    const runs = [walk, wave({ parts: ['r_arm'] })], arm = new Set<string>(jointsOf('r_arm'))
    for (let f = 0; f <= 60; f++) {
      const both = at(runs, f), alone = at([walk], f)
      for (const j of SKELETON) if (!arm.has(j)) expect(of(both, j), `${j} at ${f}`).toEqual(of(alone, j))
      expect(both.transform).toEqual(alone.transform)
      expect(both.pose?.ground).toEqual(alone.pose?.ground)
      if (f >= 26 && f <= 44) { const by = at([{ ...wave(), over: undefined, row: 0 }], f); near(of(both, 'r_shoulder'), of(by, 'r_shoulder')); near(of(both, 'r_elbow'), of(by, 'r_elbow')) }
      if (f < 20 || f > 50) expect(both).toEqual(alone)
    }
  })
  it('a fist on a third row goes up with the arm, and the upper row wins where two move the same', () => {
    const fist: BlockRun = { id: 'fist', row: 2, start: 30, end: 60, blendIn: 6, blendOut: 0, keys: [held(30, { r_index1: [80, 0, 0], r_elbow: [-20, 0, 0] })], over: over({ parts: ['r_hand'], own: true }) }
    const o = at([walk, wave({ parts: ['r_arm'] }), fist], 40)
    near(of(o, 'r_index1'), [80, 0, 0])
    expect(of(o, 'r_elbow')).toEqual(of(at([walk, wave({ parts: ['r_arm'] })], 40), 'r_elbow'))         // the bar moves the hand only
    const higher = at([walk, wave({ parts: ['r_arm'] }), { ...fist, over: over({ parts: ['r_arm', 'r_hand'], own: true }) }], 40)
    near(of(higher, 'r_elbow'), [-20, 0, 0])
    const lower = at([walk, wave({ parts: ['r_arm'] }, { row: 3 }), { ...fist, over: over({ parts: ['r_arm', 'r_hand'], own: true }) }], 40)
    near(of(lower, 'r_elbow'), of(o, 'r_elbow'))
    near(of(lower, 'r_index1'), [80, 0, 0])
  })
  it('at half strength half way, with a way in and out that starts and ends at nothing', () => {
    const half = at([walk, wave({ parts: ['r_arm'], strength: 0.5 })], 35), low = at([walk], 35), high = at([walk, wave({ parts: ['r_arm'] })], 35)
    const u = calmOf('r_shoulder', of(low, 'r_shoulder')), v = calmOf('r_shoulder', of(high, 'r_shoulder')), m = calmOf('r_shoulder', of(half, 'r_shoulder'))
    near(m, u.map((x, i) => (x + v[i]) / 2), 2)
    const w = wave()
    expect([19, 20, 23, 26, 44, 47, 50, 51].map((f) => Math.round(weightAt(w, f) * 100) / 100)).toEqual([0, 0, 0.5, 1, 1, 0.5, 0, 0])
    expect(at([walk, wave({ strength: 0 })], 35)).toEqual(low)
  })
  it('on top: how far it has gone from its own first picture is added; on somebody at rest it is that way itself', () => {
    const nod = wave({ parts: ['head'], lies: 'on_top' }, { blendIn: 0, blendOut: 0 })
    near(of(at([walk, nod], 20), 'head'), of(at([walk], 20), 'head'))                                     // its first picture adds nothing
    near(of(at([walk, nod], 40), 'head'), addedTurn(of(at([walk], 40), 'head'), nod.keys[0].pose!.joints.head, nod.keys[20].pose!.joints.head, 1))
    const spot = at([walk, wave({ parts: ['place'], lies: 'on_top' }, { keys: motion(20, 50, 0, 2), blendIn: 0, blendOut: 0 })], 40)
    expect(spot.transform.pos[0]).toBeCloseTo(at([walk], 40).transform.pos[0] + 2, 6)
    expect(spot.transform.pos[1]).toBe(at([walk], 40).transform.pos[1])                                 // how high the hips are goes with the legs
  })
  it('one’s own keys on top are the turn that is added, and an addition is found back', () => {
    const a = [20, -30, 10], b = [-70, 40, 5]
    near(addedTurn(a, null, addition(a, b), 1), b)
    near(addedTurn([0, 0, 0], null, [40, 0, 0], 1.5), [60, 0, 0])
    const more: BlockRun = { id: 'm', row: 1, start: 0, end: 60, blendIn: 0, keys: [held(0, { head: [0, 25, 0] })], over: over({ own: true, lies: 'on_top', parts: ['head'] }) }
    near(of(at([walk, more], 33), 'head'), addedTurn(of(at([walk], 33), 'head'), null, [0, 25, 0], 1))
  })
  it('the legs bring how high the hips are above the floor; a look that was held goes with the head', () => {
    const crouch = wave({ parts: ['r_leg', 'l_leg'] }, { keys: motion(20, 50, 40).map((k) => ({ ...k, transform: t(5, -0.3) })), blendIn: 0, blendOut: 0 })
    const o = at([{ ...walk, floor: 0 }, crouch], 35)
    expect(o.transform.pos[1]).toBeCloseTo(-0.3, 6)
    expect(o.transform.pos[0]).toBe(at([walk], 35).transform.pos[0])
    const looking = { ...fig, pose: pose({}, { gaze: { point: [0, 1, 2] }, ground: 0.2 }) } as unknown as StageObject
    expect(sampleFigure(looking, [], [wave({ parts: ['head'] })], 35).pose?.gaze).toBeNull()
    expect(sampleFigure(looking, [], [wave({ parts: ['r_arm'] })], 35).pose?.gaze).toEqual({ point: [0, 1, 2] })
    expect(sampleFigure(looking, [], [wave({ parts: ['r_leg', 'l_leg'] })], 35).pose?.ground).toBe(0)
  })
  it('a whole motion on an upper row hides what lies under it, comes out of it and goes back into it', () => {
    const jump: BlockRun = { id: 'jump', row: 2, start: 20, end: 40, blendIn: 4, blendOut: 4, keys: motion(20, 40, 10, 0), floor: 0 }
    const o = at([walk, jump, wave({ parts: ['r_arm'] })], 30)
    near(of(o, 'r_shoulder'), jump.keys[10].pose!.joints.r_shoulder)
    expect(at([walk, jump], 20).transform.pos[0]).toBeCloseTo(at([walk], 20).transform.pos[0], 6)
    expect(at([walk, jump], 40).transform.pos[0]).toBeCloseTo(at([walk], 40).transform.pos[0], 6)
    const last = at([{ ...walk, end: 30, keys: walk.keys.slice(0, 31) }, jump], 40)                        // nothing goes on beneath: it stays where it came to
    near(of(last, 'r_shoulder'), jump.keys[20].pose!.joints.r_shoulder)
  })
  it('a recorded motion is turned by the corrections kept in it, each over six pictures', () => {
    const fix = { ...held(35, { r_elbow: [-90, 0, 0] }), correction: true }, run = wave({ parts: ['r_arm'] }, { corrections: [fix] })
    near(of(at([walk, run], 35), 'r_elbow'), [-90, 0, 0])
    near(of(at([walk, run], 41), 'r_elbow'), of(at([walk, wave({ parts: ['r_arm'] })], 41), 'r_elbow'))
  })
})

describe('what a motion moves', () => {
  it('a whole key speaks of everything but hands it does not name; the back and the collarbones it has folded in rest', () => {
    const all = saidBy(walk.keys)
    expect(all).toContain('place'); expect(all).toContain('waist'); expect(all).toContain('r_ball')
    expect(all).not.toContain('r_wrist'); expect(all).not.toContain('l_index2')
    expect(saidBy([{ ...walk.keys[0], pose: pose({ ...swing(0, 1), r_wrist: [0, 0, 9], r_index1: [4, 0, 0] }) as never }])).toEqual(expect.arrayContaining(['r_wrist', 'r_index1']))
    expect(movedBy(wave({ parts: ['r_hand', 'head'] }))).toEqual(['neck', 'head'])
    const bent = [{ frame: 0, ease: 'smooth' as const, holds: ['waist', 'r_index1'], transform: t(), pose: pose({ waist: [30, 0, 0], r_index1: [70, 0, 0] }) as never }]
    const o = sampleFigure(fig, bent, [wave({ parts: ['body', 'r_arm', 'r_hand'] })], 35)
    expect(of(o, 'waist')).toEqual([0, 0, 0]); expect(of(o, 'r_index1')).toEqual([70, 0, 0])
  })
  it('between two turns it goes about itself the short way round', () => {
    const a = [0, 170, 0], b = [0, -170, 0], m = betweenTurns('head', a, b, 0.5)
    expect(Math.abs(calmOf('head', m)[2])).toBeCloseTo(180, 4)
  })
})

describe('the timeline’s motions', () => {
  const b = { id: 'b', source: { kind: 'library', id: 'mot', clip: 'Walk' }, start: 12, trim_in: 0, trim_out: null, loops: 1, speed: 1, blend_in: 6, blend_out: 0, in_place: false, foot_lock: true, ground: true, follow_ground: false, mirror: false, path: false, length: 40, ...WHOLE_BODY } as MotionBlock
  const own = { ...b, id: 'own', source: { kind: 'own', id: '', clip: '' }, row: 1, parts: ['r_hand'], length: 10, blend_in: 0, keys: [held(0, { r_index1: [0, 0, 0] }), held(8, { r_index1: [80, 0, 0] })] } as unknown as MotionBlock
  const doc = { size: { w: 1, h: 1, fps: 24 }, objects: [fig], cameras: [], keyframes: {}, tracks: { fig: [own] } } as unknown as StageDoc
  it('a bar of one’s own plays from where it begins, and moving it moves it', () => {
    const [r] = blockRuns(doc, 'fig')
    expect([r.start, r.end, r.keys.map((k) => k.frame)]).toEqual([12, 21, [12, 20]])
    near(of(sampleDoc(doc, 20).objects[0], 'r_index1'), [80, 0, 0])
    expect(of(sampleDoc(doc, 30).objects[0], 'r_index1')).toEqual([0, 0, 0])
    expect(blockRuns(doc, 'fig')[0].keys).toBe(r.keys)                                                       // the same keys, not worked out again
    expect(blockRuns({ ...doc, tracks: { fig: [{ ...own, start: 40 }] } }, 'fig')[0].keys.map((k) => k.frame)).toEqual([40, 48])
  })
  it('what it moves and how it lies changes nothing of what has to be worked out', () => {
    const at0 = blockKey(doc, fig, b, fig)
    expect(blockKey(doc, fig, { ...b, parts: ['head'], row: 3, lies: 'on_top', strength: 0.4, blend_out: 9, keys: own.keys }, fig)).toBe(at0)
    expect(blockKey(doc, fig, { ...b, hands: true }, fig)).not.toBe(at0)
  })
})
