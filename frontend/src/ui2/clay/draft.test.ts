// K3b (D210, proto03 13): Draft's pure parts — a node by its flat id, the run's work from the plan, the node editor's layout (columns by depth,
// typed sockets, a group's state the worst of its nodes', one pick for the stack and the editor), and Draft as a shot mode in a link.
import { describe, expect, it } from 'vitest'
import type { Graph, GraphKind, GraphPlan } from '../../api/types'
import { placeOfHash } from './clayStore'
import { draftWork, nodeAt } from './draftStore'
import { layoutDraft } from './draftLayout'

const take = (aid: string) => ({ fingerprint: 'f', at: '2026-11-30T15:00:00Z', outputs: { out: { type: 'picture', asset_id: aid, paths: [], clip_id: null, meta: {} } }, seconds: 40, job_ids: [], seed: 7, vram_peak_gb: null })
const graph = {
  schema_version: 1, id: 'grf_t', name: 'Ferry · draft', revision: 3,
  nodes: [
    { id: 'still', kind: 'picture_asset', label: null, props: { asset_id: 'ast_a' }, inputs: {}, takes: [take('ast_a')], graph: null },
    { id: 'clip', kind: 'picture_to_clip', label: 'The move', props: {}, inputs: { start: { node: 'still', out: 'out' } }, takes: [], graph: null },
    { id: 'grp', kind: 'group', label: 'Figures', props: {}, inputs: { start: { node: 'still', out: 'out' } }, takes: [],
      graph: { schema_version: 1, id: 'grf_inner', name: 'inner', revision: 0, nodes: [{ id: 'a', kind: 'redraw', label: null, props: {}, inputs: {}, takes: [], graph: null }] } },
  ],
} as unknown as Graph
const plan = {
  id: 'grf_t', revision: 3, problems: [], seconds: 300, vram_gb: 14, running: false, node: null,
  nodes: [
    { id: 'still', kind: 'picture_asset', state: 'done', gpu: false, fingerprint: 'a', takes: 1 },
    { id: 'clip', kind: 'picture_to_clip', state: 'owed', gpu: true, fingerprint: 'b', takes: 0, cost: { seconds: 240 } },
    { id: 'grp/a', kind: 'redraw', state: 'stale', gpu: true, fingerprint: 'c', takes: 2, cost: { seconds: 60 } },
  ],
} as unknown as GraphPlan
const kinds = [
  { name: 'picture_asset', label: 'Picture', inputs: {}, outputs: { out: 'picture' }, optional: [], gpu: false, props: [] },
  { name: 'picture_to_clip', label: 'Picture to clip', inputs: { start: 'picture', end: 'picture' }, outputs: { out: 'clip' }, optional: ['end'], keyed: 'picture', gpu: true, props: [] },
] as unknown as GraphKind[]

describe('K3b: Draft', () => {
  it('finds a node by its flat id, into the groups', () => {
    expect(nodeAt(graph, 'clip')?.label).toBe('The move')
    expect(nodeAt(graph, 'grp/a')?.kind).toBe('redraw')
    expect(nodeAt(graph, 'grp/x')).toBeNull()
    expect(nodeAt(graph, null)).toBeNull()
  })
  it('says what a run owes from the plan', () => {
    expect(draftWork(plan)).toEqual({ running: false, owed: 2, minutes: 5 })
    expect(draftWork(null)).toEqual({ running: false, owed: 0, minutes: 0 })
  })
  it('lays the top level out in columns by depth with typed sockets; a group shows its worst state and is picked through its node', () => {
    const { nodes, edges } = layoutDraft(graph, plan, kinds, 'grp/a')
    const at = Object.fromEntries(nodes.map((n) => [n.id, n]))
    expect([at.still.position.x, at.clip.position.x, at.grp.position.x]).toEqual([0, 240, 240])
    expect([at.clip.position.y, at.grp.position.y]).toEqual([0, 130])
    expect(at.clip.data.ins).toEqual(['start', 'end'])                          // the kind's sockets, an unwired optional one too
    expect(at.clip.data.types).toMatchObject({ 'i:start': 'picture', 'o:out': 'clip' })
    expect(at.still.data.label).toBe('Picture')                                  // no label: the kind's
    expect([at.still.data.state, at.clip.data.state, at.grp.data.state]).toEqual(['done', 'owed', 'stale'])
    expect([at.grp.data.picked, at.clip.data.picked]).toEqual([true, false])
    expect(edges.map((e) => `${e.source}.${e.sourceHandle}>${e.target}.${e.targetHandle}`).sort()).toEqual(['still.out>clip.start', 'still.out>grp.start'])
  })
  it('opens a link to the shot in Draft', () => {
    expect(placeOfHash('#clay/shot/sht_1/draft')).toMatchObject({ rail: 'shot', shot: 'sht_1', mode: 'draft' })
  })
})
