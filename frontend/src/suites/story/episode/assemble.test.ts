// D125 (SP6): the cut from the Flow — a route's walk with the picks, its lane at each shot's best output (K8a, D214: final, else draft,
// else animatic; the strips kept as they are on Assemble again), a newer output marked and Update swapping it.
import { describe, expect, it } from 'vitest'
import type { AssembleReport, CutTracks, FlowGraph, FlowNode, Shot, ShotVersion } from '../../../api/types'
import { assembleLane, assembledText, laneChanges, linesPast, routeLabel, routeOutputs, routeOutputsText, routePicks, updateClip, walkRoute } from './assemble'
import type { ShotOutput } from './outputs'

const node = (id: string, type: FlowNode['type'], extra: Partial<FlowNode> = {}): FlowNode =>
  ({ id, type, title: id, lines: [], options: [], cond: null, set: [], target: null, text: '', shot_id: null, shot_version: null, board_group_id: null, place_id: null, speaker_versions: {}, colour: null, revision: 0, schema_version: 1, created_at: '', updated_at: '', ...extra }) as FlowNode
const ver = (extra: Partial<ShotVersion> = {}): ShotVersion =>
  ({ id: 'v1', state: 'open', stage_id: null, camera_id: null, stage_revision: null, frame_asset_id: null, clip_id: null, takes: [], derived_from: null, created_at: '', finalized_at: null, recipe: null, ...extra }) as ShotVersion
const shot = (id: string, versions: Partial<ShotVersion>[], current = 'v1'): Shot =>
  ({ id, name: id, owner_node: null, current, versions: versions.map((v) => ver(v)), revision: 0, schema_version: 1, created_at: '', updated_at: '' }) as Shot

const nodes = {
  start: node('start', 'start'), arrival: node('arrival', 'shot', { shot_id: 's_arr' }), reunion: node('reunion', 'shot', { shot_id: 's_reu' }),
  choice: node('choice', 'choice', { title: 'Stay or go', options: [{ id: 'stay', label: 'Stay', require: null, set: [] }, { id: 'leave', label: 'Leave', require: null, set: [] }] }),
  talk: node('talk', 'shot', { shot_id: 's_talk' }), door: node('door', 'shot', { shot_id: 's_door' }),
}
const graph = { start: 'start', edges: [{ from: 'start', port: 'out', to: 'arrival' }, { from: 'arrival', port: 'out', to: 'reunion' }, { from: 'reunion', port: 'out', to: 'choice' },
  { from: 'choice', port: 'opt:stay', to: 'talk' }, { from: 'choice', port: 'opt:leave', to: 'door' }, { from: 'talk', port: 'out', to: 'arrival' }] } as unknown as FlowGraph
const clips = new Map([['c_arr', { id: 'c_arr', frames: 48, fps: 24 }], ['c_reu', { id: 'c_reu', frames: 33, fps: 16 }], ['c_reu2', { id: 'c_reu2', frames: 20, fps: 16 }],
  ['c_talk', { id: 'c_talk', frames: 24, fps: 24 }], ['c_door', { id: 'c_door', frames: 24, fps: 24 }]])
const shots = [shot('s_arr', [{ clip_id: 'c_arr' }]), shot('s_reu', [{ clip_id: 'c_reu', state: 'final' }, { id: 'v2', clip_id: 'c_reu2' }], 'v2'), shot('s_talk', [{ clip_id: 'c_talk' }]), shot('s_door', [{}])]
const o = (state: ShotOutput['state'], version: string, clip_id: string): ShotOutput => ({ state, version, clip_id })
const outputs: Record<string, ShotOutput[]> = { s_arr: [o('draft', 'v1', 'c_arr')], s_reu: [o('final', 'v1', 'c_reu'), o('draft', 'v2', 'c_reu2')], s_talk: [o('draft', 'v1', 'c_talk')], s_door: [] }

describe('the cut from the Flow (D125 S13)', () => {
  it('walks one route with the picks — the first option when none is picked; a node met again ends it', () => {
    const first = walkRoute(graph, nodes, [], {})
    expect(first.nodes.map((n) => n.id)).toEqual(['arrival', 'reunion', 'talk'])                       // talk → arrival loops: the route ends
    expect(routeLabel(first.choices)).toBe('Stay'); expect(routePicks(first.choices)).toEqual({ choice: 'stay' })
    expect(walkRoute(graph, nodes, [], { choice: 'leave' }).nodes.map((n) => n.id)).toEqual(['arrival', 'reunion', 'door'])
  })
  it('lays each shot at its best output (final, else draft, else animatic), stamped; a shot with nothing made is named, not laid', () => {
    const { lane, missing } = assembleLane(walkRoute(graph, nodes, [], { choice: 'leave' }).nodes, shots, clips, 24, null, outputs)
    expect(lane.clips.map((c) => [c.source, c.shot?.version, c.shot?.node, c.out, c.fps])).toEqual([['c_arr', 'v1', 'arrival', 48, undefined], ['c_reu', 'v1', 'reunion', 33, 16]])
    expect(missing).toEqual(['s_door'])
  })
  it('Assemble again keeps the trims and the dissolve where the same shots follow each other', () => {
    const route = walkRoute(graph, nodes, [], {}).nodes
    const a = assembleLane(route, shots, clips, 24, null, outputs).lane
    const edited = { ...a, clips: a.clips.map((c, i) => (i === 0 ? { ...c, in: 4, out: 40 } : c)), overlaps: [0, 6, 0] }
    const newer = { ...outputs, s_arr: [o('final', 'v1', 'c_talk')] }                                    // a newer output: kept as it is (Q13)
    const again = assembleLane(route, shots, clips, 24, edited, newer).lane
    expect([again.clips[0].source, again.clips[0].in, again.clips[0].out]).toEqual(['c_arr', 4, 40]); expect(again.overlaps).toEqual([0, 6, 0])
    const swapped = assembleLane([route[1], route[0], route[2]], shots, clips, 24, edited, outputs).lane
    expect(swapped.overlaps).toEqual([0, 0, 0])                                                         // the pairs changed: cuts
  })
  it('a newer output marks the strip (K8a: at least as high as its state); Update swaps it and keeps the trims within the new clip', () => {
    const { lane } = assembleLane(walkRoute(graph, nodes, [], {}).nodes, shots, clips, 24, null, outputs)
    expect(laneChanges(lane, shots, outputs)).toEqual([])
    const later = { ...outputs, s_reu: [o('final', 'v2', 'c_reu2')] }                                   // v2 marked final: the v1 clip is an older take now
    const ch = laneChanges({ ...lane, clips: lane.clips.map((c, i) => (i === 1 ? { ...c, in: 2, out: 30 } : c)) }, shots, later)
    expect(ch).toEqual([{ i: 1, name: 's_reu', version: 'v2', clip: 'c_reu2', state: 'final', from: 'older' }])
    const anim = { ...outputs, s_arr: [o('draft', 'v1', 'c_talk'), o('animatic', 'v1', 'c_arr')] }       // an animatic strip: its draft is offered
    expect(laneChanges(lane, shots, anim)[0]).toMatchObject({ i: 0, clip: 'c_talk', state: 'draft', from: 'animatic' })
    expect(laneChanges(lane, shots, { ...outputs, s_reu: [o('draft', 'v2', 'c_reu2'), o('animatic', 'v2', 'c_reu')] })).toEqual([
      { i: 1, name: 's_reu', version: 'v2', clip: 'c_reu2', state: 'draft', from: 'animatic' }])
    const up = updateClip({ ...lane, clips: lane.clips.map((c, i) => (i === 1 ? { ...c, in: 2, out: 30 } : c)) }, ch[0], clips.get('c_reu2')!)
    expect([up.clips[1].source, up.clips[1].shot?.version, up.clips[1].in, up.clips[1].out]).toEqual(['c_reu2', 'v2', 2, 20])
  })
})

describe("U7b (D157, 05 §1): Episode lays each shot's best output (K8a, D214)", () => {
  it("counts the route's shots and names the ones with nothing made (F33); says what the server did", () => {
    const route = [node('a', 'shot', { shot_id: 's_arr', title: 'Arrival' }), node('b', 'shot', { shot_id: 's_door', title: 'The door' }), node('c', 'shot', { title: 'No shot' })]
    const r = routeOutputs(route, shots, outputs)
    expect(r).toEqual({ shots: 2, without: ['The door'] })
    expect(routeOutputsText(r)).toBe('2 shots on this route · 1 with nothing made yet (left out): The door')
    const rep = { placed: ['Departure'], newer: ['Arrival'], kept: ['Arrival', 'The seal'], removed: [], missing: ['Road'], unfinished: [], held: [], short: [{ name: 'The seal', lines_s: 10.2, final_s: 5.1 }], renamed: 1 } as AssembleReport
    expect(assembledText('Episode 1', rep)).toBe('Episode 1: 1 placed, 2 kept · 1 with a newer output to take (Update ▸): Arrival · 1 with nothing made yet (left out): Road · The seal: the lines run 10.2 s, the final 5.1 s')
  })
  it('finds a shot whose lines run past its end on the cut (F39)', () => {
    const take = (id: number, node: string, start: number, duration: number) => ({ id, item: 1, name: node, kind: 'take', start, duration, node_id: node, shot_id: `s_${node}` })
    const line = (id: number, node: string, start: number, duration: number) => ({ id, item: 2, name: '', kind: 'line', start, duration, node_id: node, line: 0 })
    const t = { fps: 24, video: [{ items: [take(1, 'gate', 0, 48), take(2, 'road', 48, 12), take(3, 'road', 60, 12)] }],
      audio: [{ items: [line(4, 'gate', 0, 40), line(5, 'road', 48, 36)] }] } as unknown as CutTracks
    expect(linesPast(t)).toEqual([{ clip: 2, shot_id: 's_road', name: 'road', lines: 1.5, shot: 1 }])        // the razored road is one run
  })
})
