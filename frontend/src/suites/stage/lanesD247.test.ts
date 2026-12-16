// D247: Clay's timeline in lanes — the rows a layout gives, a folded group's summary, a lane deleted with its own keys only.
import { describe, expect, it } from 'vitest'
import type { StageDoc } from '../../api/types'
import { groupIds, laneRows, lanesOf, withAdded, withCollapsed, withHidden, withoutLane, type Lane, type LaneGroup } from './lanes'

const lane = (id: string, label: string, frames: number[], extra: Partial<Lane> = {}): Lane =>
  ({ id, label, lane: id.split(':')[0], empty: !frames.length, keys: frames.map((frame) => ({ frame })), ...extra })
const fold = (g: LaneGroup, folded: boolean) => `${folded ? '▸' : '▾'} ${g.label}`
const L = { hidden: [], collapsed: [], added: [] }

const groups = (): LaneGroup[] => [
  { id: 'g:cam', label: 'camera · Cam', lanes: [lane('cam:c1', 'camera · Cam', [0, 24], { main: true })] },
  { id: 'g:f1', label: 'Mara', lanes: [lane('obj:f1', 'pose & place', [0, 12], { main: true }), lane('skl:f1', 'skeleton', [12]), lane('clp:f1', 'clips', [], { bars: [{ id: 'blk:b1', from: 4, to: 30 }] })] },
  { id: 'g:f2', label: 'Ines', lanes: [lane('obj:f2', 'pose & place', [6], { main: true })] },
]

describe('D247 lanes', () => {
  it('a group of one lane is one row named by its group; a group of several a header then its lanes', () => {
    const rows = laneRows(groups(), L, fold)
    expect(rows.map((r) => r.id)).toEqual(['cam:c1', 'grp:g:f1', 'obj:f1', 'skl:f1', 'clp:f1', 'obj:f2'])
    expect(rows.find((r) => r.id === 'obj:f2')!.label).toBe('Ines')                       // the main lane alone: the thing's name, as before
    expect(rows.find((r) => r.id === 'grp:g:f1')!.label).toBe('▾ Mara')
    expect(rows.filter((r) => r.className?.includes('tl-sub')).map((r) => r.id)).toEqual(['obj:f1', 'skl:f1', 'clp:f1'])
  })

  it('a folded group is one summary row: every key of its lanes once, fixed; its bars faint', () => {
    const rows = laneRows(groups(), { ...L, collapsed: ['g:f1'] }, fold)
    expect(rows.map((r) => r.id)).toEqual(['cam:c1', 'grp:g:f1', 'obj:f2'])
    const head = rows[1]
    expect(head.label).toBe('▸ Mara')
    expect(head.keys!.map((k) => [k.frame, k.fixed])).toEqual([[0, true], [12, true]])     // 12 is keyed on two lanes: one tick
    expect(head.keys![1].title).toContain('pose & place, skeleton')
    expect(head.bars!.map((b) => [b.from, b.to, b.className])).toEqual([[4, 30, 'summary']])
  })

  it('hidden lanes and groups are left out; a group left with one of several lanes keeps its header', () => {
    const rows = laneRows(groups(), { ...L, hidden: ['g:cam', 'skl:f1', 'clp:f1'] }, fold)
    expect(rows.map((r) => r.id)).toEqual(['grp:g:f1', 'obj:f1', 'obj:f2'])
  })

  it('the layout is kept on the scene: hide, fold and add toggle once; an added lane is shown again', () => {
    let d = { objects: [{ id: 'f1' }], keyframes: { camera: {}, objects: {} } } as unknown as StageDoc
    expect(lanesOf(d)).toEqual(L)
    d = withHidden(withHidden(d, 'skl:f1', true), 'skl:f1', true)
    d = withCollapsed(d, 'g:f1', true)
    expect(lanesOf(d)).toEqual({ hidden: ['skl:f1'], collapsed: ['g:f1'], added: [] })
    d = withAdded(d, 'skl:f1', true)
    expect(lanesOf(d)).toEqual({ hidden: [], collapsed: ['g:f1'], added: ['skl:f1'] })
    expect(groupIds(d)).toEqual(['g:cam', 'g:skt', 'g:lines', 'g:f1'])
  })

  it('a lane deleted takes its own keys only: a figure\'s corrections are not its pose keys', () => {
    const d = {
      objects: [{ id: 'f1' }],
      keyframes: { camera: { c1: [{ frame: 0 }] }, objects: { f1: [{ frame: 0 }, { frame: 8, correction: true }, { frame: 12 }] }, skeleton: { f1: [{ frame: 3 }] },
        props: { f1: { visible: [{ frame: 2 }], 'light.intensity': [{ frame: 4 }] } } },
      tracks: { f1: [{ id: 'b1' }] }, sketch: [{ id: 'sk1', keys: [] }, { id: 'sk2', keys: [] }],
      lanes: { hidden: ['skl:f1'], collapsed: [], added: ['skl:f1'] },
    } as unknown as StageDoc
    const k = (x: StageDoc) => x.keyframes as unknown as { camera: Record<string, unknown>; objects: Record<string, { frame: number }[]>; skeleton: Record<string, unknown>; props: Record<string, Record<string, unknown>> }
    expect(k(withoutLane(d, 'obj:f1')).objects.f1.map((x) => x.frame)).toEqual([8])
    expect(k(withoutLane(d, 'cor:f1')).objects.f1.map((x) => x.frame)).toEqual([0, 12])
    expect(k(withoutLane(d, 'cam:c1')).camera).toEqual({})
    const s = withoutLane(d, 'skl:f1')
    expect(k(s).skeleton).toEqual({})
    expect(lanesOf(s)).toEqual({ hidden: [], collapsed: [], added: [] })                   // the lane's own layout goes with it
    expect(Object.keys(k(withoutLane(d, 'prp:f1|visible')).props.f1)).toEqual(['light.intensity'])
    expect(withoutLane(d, 'clp:f1').tracks).toEqual({})
    expect((withoutLane(d, 'skt:sk1') as unknown as { sketch: { id: string }[] }).sketch.map((l) => l.id)).toEqual(['sk2'])
    expect(withoutLane(d, 'lines')).toBe(d)                                                // read here, never deleted here
  })
})
