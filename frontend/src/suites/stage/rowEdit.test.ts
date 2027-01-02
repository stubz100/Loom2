// S4 (D315, proto05/23 §3): an edit made while motions lie over somebody shows what was asked for, wherever it is kept.
import { describe, expect, it } from 'vitest'
import type { StageObject } from '../../api/types'
import { angleOf, rowsAt, sampleFigure, type BlockRun, type ObjectKey } from './anim'
import { newBar } from './motionBars'
import { calmOf } from './calm'
import { PLACE, type Held } from './jointKeys'
import { jointsOf, type SkeletonJoint } from './jointNames'
import type { Over } from './motionRows'
import { keyedIn, sharedOut, type State } from './rowEdit'
import { quatOf } from './spline'

const figure = (joints: Record<string, number[]> = {}): StageObject => ({ id: 'ana', name: 'Ana', kind: 'mannequin', visible: true, locked: false, curves: { calm: true, stop: true, limits: {} }, transform: { pos: [1, 0, 2], rot: [0, 30, 0], scale: [1, 1, 1] },
  pose: { preset: 'stand', joints, extra: {}, ground: 0, pins: {}, contacts: {}, gaze: null } } as unknown as StageObject)
const key = (frame: number, joints: Record<string, number[]>, holds: string[] = Object.keys(joints), pos = [0, 0, 0]): ObjectKey => ({ frame, ease: 'linear', holds, transform: { pos, rot: [0, 0, 0], scale: [1, 1, 1] }, pose: Object.keys(joints).length ? { preset: 'stand', joints } : null })
const bar = (id: string, row: number, keys: ObjectKey[], over: Partial<Over> = {}, run: Partial<BlockRun> = {}): BlockRun => ({ id, row, start: 0, end: 40, blendIn: 0, keys, floor: 0, ...run, over: { parts: null, lies: 'instead', strength: 1, own: true, ...over } })
const apart = (a: number[], b: number[]) => { const u = quatOf(a, 'YXZ'), v = quatOf(b, 'YXZ'); return 2 * Math.acos(Math.min(1, Math.abs(u[0] * v[0] + u[1] * v[1] + u[2] * v[2] + u[3] * v[3]))) * 180 / Math.PI }
const asks = (o: StageObject, j: SkeletonJoint, to: number[]): State => ({ transform: o.transform, pose: { ...o.pose!, joints: { ...o.pose!.joints, [j]: to } } })
/** The edit written where it was shared out to, and the figure as it then stands. */
function after(o: StageObject, layer: ObjectKey[], runs: BlockRun[], frame: number, want: State, held: Held[], picked: string | null = null) {
  const s = sharedOut(o, layer, runs, frame, want, held, 'moved', picked)
  const now = runs.map((r): BlockRun => { const mine = s.bars.find((b) => b.id === r.id); if (!mine) return r
    const was = newBar({ id: r.id, source: { kind: r.over?.own ? 'own' : 'library', id: '', clip: '' }, start: 0, length: 41, keys: (r.over?.own ? r.keys : r.corrections ?? []) as never }), b = keyedIn(was, frame, 'linear', mine)
    return r.over?.own ? { ...r, keys: b.keys as unknown as ObjectKey[] } : { ...r, corrections: b.keys as unknown as ObjectKey[] } })
  const kept = s.base.held.length ? [{ frame, ease: 'linear' as const, transform: s.base.state.transform, pose: s.base.state.pose as ObjectKey['pose'] }] : layer
  return { s, at: sampleFigure(o, kept, now, frame), runs: now }
}
const J: SkeletonJoint = 'r_shoulder', WANT = [-70, 25, -12]

describe('an edit while motions lie over somebody', () => {
  const o = figure({ r_shoulder: [5, 0, -8] }), walk = bar('walk', 0, [key(0, { r_shoulder: [-20, 0, 0], r_elbow: [-15, 0, 0], head: [0, 10, 0] }), key(40, { r_shoulder: [30, 0, 0], r_elbow: [-30, 0, 0], head: [0, -10, 0] })], { own: false })
  const cases: [string, BlockRun[], string | null, string][] = [
    ['into the uppermost one that moves it, as a key', [walk, bar('arm', 1, [key(0, { r_shoulder: [-90, 0, 0] })])], 'arm', 'key'],
    ['into a recorded one, as a correction', [walk], 'walk', 'correction'],
    ['at 70 % of its strength: so much further', [walk, bar('arm', 1, [key(0, { r_shoulder: [-90, 0, 0] })], { strength: 0.7 })], 'arm', 'key'],
    ['into one that lies on top: what has to be added', [walk, bar('sway', 1, [key(0, { r_shoulder: [0, 0, 5] }), key(40, { r_shoulder: [0, 0, -5] })], { lies: 'on_top' })], 'sway', 'key'],
    ['through one that counts for little there', [walk, bar('arm', 1, [key(0, { r_shoulder: [-90, 0, 0] })], { strength: 0.3 })], 'walk', 'correction'],
    ['through a recorded one on top, which takes none', [walk, bar('breath', 1, [key(0, { r_shoulder: [0, 0, 0] }), key(40, { r_shoulder: [12, 0, 3] })], { own: false, lies: 'on_top' })], 'walk', 'correction'],
    ['to the figure where no motion moves it', [bar('arm', 1, [key(0, { r_elbow: [-90, 0, 0] })], { parts: ['l_arm'] })], null, 'figure'],
  ]
  for (const [name, runs, into, as] of cases) it(name, () => {
    const was = sampleFigure(o, [], runs, 25), { s, at } = after(o, [], runs, 25, asks(was, J, WANT), [J])
    expect(s.bars.map((b) => b.id)).toEqual(into ? [into] : []); expect(s.base.held).toEqual(into ? [] : [J]); expect(as === 'correction').toBe(!!s.bars[0]?.correction)
    expect(apart(angleOf(at.pose, J), WANT)).toBeLessThan(0.02)
    for (const j of ['r_elbow', 'head', 'l_shoulder'] as SkeletonJoint[]) expect(apart(angleOf(at.pose, j), angleOf(was.pose, j))).toBeLessThan(0.02)   // and nothing else moved
  })
  it('the picked one takes it, and shows it through what lies above', () => {
    const low = bar('low', 1, [key(0, { r_shoulder: [-40, 0, 0] })]), high = bar('high', 2, [key(0, { r_shoulder: [0, 0, 20] })], { lies: 'on_top' }), runs = [walk, low, high], was = sampleFigure(o, [], runs, 10)
    expect(after(o, [], runs, 10, asks(was, J, WANT), [J]).s.bars[0].id).toBe('high')
    const { s, at } = after(o, [], runs, 10, asks(was, J, WANT), [J], 'low')
    expect(s.bars[0].id).toBe('low'); expect(apart(angleOf(at.pose, J), WANT)).toBeLessThan(0.02)
  })
  it('two joints may go to two places; a key that is there keeps what it held', () => {
    const arm = bar('arm', 1, [key(0, { r_shoulder: [-90, 0, 0], r_elbow: [-20, 0, 0] })], { parts: ['r_arm'] }), was = sampleFigure(o, [], [walk, arm], 0)
    const want: State = { transform: was.transform, pose: { ...was.pose!, joints: { ...was.pose!.joints, r_shoulder: WANT, head: [0, 40, 0] } } }, { s, at, runs } = after(o, [], [walk, arm], 0, want, ['r_shoulder', 'head'])
    expect(s.bars.map((b) => [b.id, b.held])).toEqual([['walk', ['head']], ['arm', ['r_shoulder']]].reverse().sort() as never)
    expect(runs[1].keys[0].holds).toEqual(['r_shoulder', 'r_elbow']); expect(angleOf(at.pose, 'r_elbow')[0]).toBeCloseTo(-20, 3); expect(apart(angleOf(at.pose, 'head'), [0, 40, 0])).toBeLessThan(0.02)
  })
  it('the whole part is keyed when a key holds its part', () => {
    const arm = bar('arm', 1, [key(0, { r_shoulder: [-90, 0, 0] })], { parts: ['r_arm'] }), was = sampleFigure(o, [], [walk, arm], 20), s = sharedOut(o, [], [walk, arm], 20, asks(was, J, WANT), [J], 'part', null)
    expect(s.bars[0].held).toEqual(jointsOf('r_arm')); expect(s.bars[0].state.pose!.joints!.r_elbow[0]).toBeCloseTo(-22.5, 1)          // as the walk has it there
  })
  it('the spot: a key in one of one’s own, and not in a recorded one that walks', () => {
    const own = bar('go', 1, [key(0, {}, [PLACE], [4, 0, 4])], { parts: [PLACE] }), want: State = { transform: { pos: [7, 0, 1], rot: [0, 80, 0], scale: [1, 1, 1] }, pose: o.pose }
    expect(after(o, [], [own], 10, want, [PLACE]).at.transform.pos).toEqual([7, 0, 1])
    const s = sharedOut(o, [], [bar('run', 1, [key(0, {}, [PLACE]), key(40, {}, [PLACE], [0, 0, 3])], { own: false })], 10, want, [PLACE], 'moved', null)
    expect(s.stuck.map((r) => r.id)).toEqual(['run']); expect(s.base.held).toEqual([])
    const half = after(o, [], [bar('go', 1, [key(0, {}, [PLACE], [4, 0, 4])], { parts: [PLACE], strength: 0.5 })], 10, want, [PLACE])
    half.at.transform.pos.forEach((v, i) => expect(v).toBeCloseTo([7, 0, 1][i], 6)); expect(half.at.transform.rot[1]).toBeCloseTo(80, 6)
  })
  it('over a hundred chances: as it was asked for, or as near as a motion at part of its strength can bring it', () => {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, turn = () => [rnd() * 120 - 60, rnd() * 60 - 30, rnd() * 60 - 30]
    let exact = 0
    for (let n = 0; n < 150; n++) {
      const runs = [walk, ...[1, 2, 3].filter(() => rnd() > 0.3).map((row) => { const own = rnd() > 0.4; return bar(`b${row}`, row, [key(0, { r_shoulder: turn() }), key(40, { r_shoulder: turn() })], { own, lies: rnd() > 0.5 ? 'on_top' : 'instead', strength: 0.1 + rnd() * 0.9 }, { blendIn: rnd() > 0.5 ? 12 : 0 }) })]
      const frame = Math.round(rnd() * 40), was = sampleFigure(o, [], runs, frame), want = turn(), { at } = after(o, [], runs, frame, asks(was, J, want), [J])
      const miss = apart(angleOf(at.pose, J), want)
      if (miss < 0.1) exact++
      else expect(miss).toBeLessThan(apart(angleOf(was.pose, J), want) * 0.7)
    }
    expect(exact).toBeGreaterThanOrEqual(143)
  })
  it('says which rows lie over somebody', () => { expect(rowsAt(o, [], [walk, bar('arm', 1, [key(0, { r_shoulder: [0, 0, 0] })], {}, { start: 20 })], 10).map((r) => r.run.id)).toEqual(['walk']); expect(calmOf(J, [0, 0, 0])).toHaveLength(3) })
})
