// proto05 4f (D304): a shot's graph as the Shot room shows it — what is offered, what feeds a step, what has to be made before it.
import { afterEach, describe, expect, it } from 'vitest'
import type { Graph, GraphKind, GraphNode, GraphPlan, GraphTake } from '../api/types'
import { messages } from '../store/session'
import { socketWord } from '../ui2/clay/graphWords'
import { feedersOf, firstOf, givesClip, hereKinds, NOT_YET, otherClips, seenOn, stepName, unfinished } from './steps'

const from = (r: Record<string, string>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, { node: v.split('.')[0], out: v.split('.')[1] ?? 'out' }]))
const node = (id: string, kind: string, feeds: Record<string, string> = {}, more: Partial<GraphNode> = {}): GraphNode => ({ id, kind, label: null, props: {}, inputs: from(feeds), takes: [], picked: null, ...more }) as unknown as GraphNode
const graph = (...nodes: GraphNode[]): Graph => ({ id: 'g', name: 'Shot 1', nodes, output: null }) as unknown as Graph
const kind = (name: string, more: Partial<GraphKind> = {}): GraphKind => ({ name, label: `today’s ${name}`, inputs: {}, outputs: { out: 'clip' }, optional: [], keyed: null, gpu: true, offered: true, props: [], ...more }) as GraphKind
const plan = (states: Record<string, string>, cpu: string[] = []): GraphPlan => ({ nodes: Object.entries(states).map(([id, state]) => ({ id, state, gpu: !cpu.includes(id) })) }) as unknown as GraphPlan
const made = (asset: string, clip: string | null = null): GraphTake => ({ at: '2026-12-31T15:00', outputs: { out: { asset_id: asset, clip_id: clip } } }) as unknown as GraphTake
// two clips, the second goes on from an image of the first; a group in between
const g = graph(node('k', 'keyframes'), node('a', 'picture_to_clip', { keys: 'k' }), node('f', 'frame', { frames: 'a' }), node('b', 'picture_to_clip', { start: 'f' }), node('x', 'extend', { clip: 'b' }))
const inner = graph(node('gin', 'group_input'), node('im', 'frame', { frames: 'gin.clip' }), node('mk', 'picture_to_clip', { start: 'im' }), node('gout', 'group_output', { it: 'mk' }))
const grouped = graph(node('a', 'picture_to_clip'), node('grp', 'group', { clip: 'a' }, { graph: inner } as never), node('x', 'extend', { clip: 'grp.it' }))

describe('what goes into a step and comes out', () => {
  afterEach(() => { messages.plain = false })
  it('is said in this version, also at the openings of a group, and named as in the record in today’s', () => {
    expect(socketWord('frame_frames', 'frames', 'in')).toBe('frame_frames')
    messages.plain = true
    expect([['start', 'picture'], ['one_2_start', 'picture'], ['frame_frames', 'frames'], ['clip_more_keys', 'keys'], ['a_frames2', 'frames'], ['key:24', 'picture'], ['x_clip', 'clip']].map(([n, t]) => socketWord(n, t, 'in')))
      .toEqual(['begins with', 'begins with', 'images', 'more keyframes', 'images', 'held at 24', 'clip'])
    expect(socketWord('out', 'frames', 'out')).toBe('images')
  })
})

describe('the kinds of step', () => {
  it('are named here, and one of today’s that has no place here is not offered', () => {
    const [clip, matte, bench] = hereKinds([kind('picture_to_clip'), kind('matte'), kind('frames_bench', { offered: false })])
    expect([clip.label, clip.offered]).toEqual(['A clip from a picture', true])
    expect([matte.offered, bench.offered]).toEqual([false, false])
    expect(Object.values(NOT_YET).every((why) => why.length > 10)).toBe(true)
  })
  it('have their settings in this version’s words, by the kind or for all, with the values as they are', () => {
    const d = { key: 'sequence', label: 'sequence', kind: 'select', options: [{ value: 'depth', label: 'depth' }, { value: 'pose', label: 'pose' }] } as never, seed = { key: 'seed', label: 'seed', help: 'a new seed: a new take' } as never
    const [clay, clip] = hereKinds([kind('scene_sequence', { props: [d] }), kind('extend', { props: [seed] })])
    expect([clay.props[0].label, clay.props[0].options]).toEqual(['what of it', [{ value: 'depth', label: 'its depth' }, { value: 'pose', label: 'its poses' }]])
    expect(clip.props[0]).toMatchObject({ label: 'seed', help: 'Another seed makes another one with the same words and settings.' })
  })
  it('a step goes by its own name, else by its kind’s', () => {
    expect(stepName(node('a', 'film', {}, { label: 'The harbour' }), hereKinds([kind('film')]))).toBe('The harbour')
    expect(stepName(node('a', 'film'), hereKinds([kind('film')]))).toBe('A film of one’s own')
    expect([stepName(g.nodes[1], hereKinds([kind('picture_to_clip')]), g), stepName(g.nodes[3], hereKinds([kind('picture_to_clip')]), g)]).toEqual(['From the keyframes', 'A clip from a picture'])      // a way is called what the list at the left calls it
  })
})

describe('what feeds a step', () => {
  it('is found through the border of a group, both ways', () => {
    expect(feedersOf(g, 'b')).toEqual(['f'])
    expect(feedersOf(grouped, 'x')).toEqual(['grp/mk'])
    expect(feedersOf(grouped, 'grp/mk')).toEqual(['grp/im'])
    expect(feedersOf(grouped, 'grp/im')).toEqual(['a'])
    expect(feedersOf(grouped, 'a')).toEqual([])
  })
  it('has to be made first, the farthest one of it; what no model makes is made along', () => {
    const cpu = ['k', 'f']
    expect(firstOf(g, plan({ k: 'done', a: 'owed', f: 'owed', b: 'owed', x: 'owed' }, cpu), 'x')?.id).toBe('a')
    expect(firstOf(g, plan({ k: 'done', a: 'done', f: 'owed', b: 'stale', x: 'owed' }, cpu), 'x')).toMatchObject({ id: 'b', state: 'stale' })
    expect(firstOf(g, plan({ k: 'done', a: 'done', f: 'owed', b: 'owed', x: 'owed' }, cpu), 'b')).toBeNull()
    expect(firstOf(grouped, plan({ a: 'done', 'grp/im': 'done', 'grp/mk': 'owed', x: 'owed' }, ['grp/im']), 'x')?.id).toBe('grp/mk')
    expect(firstOf(null, null, 'x')).toBeNull()
  })
  it('a line that is missing is named, its own or one of a step before it, through a group too', () => {
    const kinds = hereKinds([kind('picture_to_clip', { inputs: { start: 'picture', end: 'picture', keys: 'keys', more_keys: 'keys' }, optional: ['start', 'end', 'keys', 'more_keys'] }), kind('frame', { inputs: { frames: 'frames' } }), kind('extend', { inputs: { clip: 'clip' } }), kind('keyframes')])
    expect(unfinished(g, 'x', kinds)).toBeNull()
    const loose = graph(node('im', 'frame'), node('b', 'picture_to_clip', { start: 'im' }), node('c', 'picture_to_clip', { end: 'im' }), node('d', 'picture_to_clip', { 'key:48': 'im' }))
    expect(unfinished(loose, 'im', kinds)).toBe('Nothing leads to “frames” yet: pull a line there from a step that gives images or a clip.')
    expect(unfinished(loose, 'b', kinds)).toContain('Before it, nothing leads to “frames” of One image of a clip yet')
    expect(unfinished(loose, 'c', kinds)).toContain('Nothing leads to “start” yet')                                    // what it ends on is not enough
    expect(unfinished(loose, 'd', kinds)).toContain('of One image of a clip')                                          // a picture held on the way is: only the image waits
    expect(unfinished(graph(node('grp', 'group', {}, { graph: inner } as never)), 'grp/mk', kinds)).toContain('of One image of a clip')      // nothing comes into the group
    expect(unfinished(null, 'b', kinds)).toBeNull()
  })
  it('steps that run in a ring do not hang it', () => { const ring = graph(node('a', 'extend', { clip: 'b' }), node('b', 'extend', { clip: 'a' })); expect(firstOf(ring, plan({ a: 'owed', b: 'owed' }), 'a')?.id).toBe('a') })
})

describe('what of the graph shows elsewhere', () => {
  const kinds = [kind('picture_to_clip'), kind('extend'), kind('frame', { outputs: { out: 'picture' }, gpu: false }), kind('keyframes', { outputs: { out: 'keys' }, gpu: false })]
  it('a clip that is none of the ways is listed as one of the graph’s', () => {
    expect(otherClips(g, kinds).map((n) => n.id)).toEqual(['b', 'x'])                                   // `a` takes the keyframes: a way
    expect(givesClip(g.nodes[2], kinds)).toBe(false)
  })
  it('a card shows what the step made last, else what is chosen in it', () => {
    const of = (k: string) => ({ k1: 'p1', k2: 'p2' })[k] ?? null
    expect(seenOn(node('k', 'keyframes'), ['p1', 'p2', 'p3', 'p4', 'p5'], of)).toEqual(['p1', 'p2', 'p3', 'p4'])
    expect(seenOn(node('k', 'keyframe', {}, { props: { keyframe: 'k2' } } as never), ['p1'], of)).toEqual(['p2'])
    expect(seenOn(node('k', 'keyframe'), ['p1'], of)).toEqual(['p1'])
    expect(seenOn(node('p', 'picture_asset', {}, { props: { asset_id: 'ast_1' } } as never), [], of)).toEqual(['ast_1'])
    expect(seenOn(node('c', 'extend', {}, { takes: [made('ast_1'), made('ast_2')] }), [], of)).toEqual(['ast_2'])
    expect(seenOn(node('c', 'extend', {}, { takes: [made('ast_1'), made('ast_2')], picked: 0 }), [], of)).toEqual(['ast_1'])
    expect(seenOn(node('c', 'extend'), [], of)).toEqual([])
  })
})
