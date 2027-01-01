// proto05 wave 4b (D304): what is read out of a shot's graph for its clips.
import { describe, expect, it } from 'vitest'
import type { Graph, GraphNode, GraphPlanNode, GraphTake, I2vModelCaps } from '../api/types'
import { clipOf, dropWay, endsOn, followsOf, gapAfter, lasts, madeAs, needsSeed, older, pickedIn, pickFor, pickOf, presetName, seedIs, seedOf, sizesOf, takesOf, takeWith, wayOf, WAYS, waysIn, withModel, wordsIn } from './clips'
import { withStrength, type ShotTime } from './shotTime'

const take = (clip: string | null, at: string, more: Partial<GraphTake> = {}): GraphTake => ({ fingerprint: `f-${clip}`, at, outputs: clip ? { out: { asset_id: `a-${clip}`, clip_id: clip } } : {}, props: null, fed: null, seed: 1, seconds: null, ...more }) as unknown as GraphTake
const node = (id: string, kind: string, more: Partial<GraphNode> = {}): GraphNode => ({ id, kind, label: null, props: {}, inputs: {}, takes: [], picked: null, x: 0, y: 0, ...more }) as unknown as GraphNode
const plan = (more: Partial<GraphPlanNode>): GraphPlanNode => ({ id: 'n', now: null, fed: null, runs: null, held: null, ...more }) as unknown as GraphPlanNode
const keys = node('k', 'keyframes'), way = (id: string, takes: GraphTake[] = [], props: Record<string, unknown> = {}) => node(id, 'picture_to_clip', { inputs: { keys: { node: 'k', output: 'out' } } as never, takes, props })
const graph = (...nodes: GraphNode[]): Graph => ({ id: 'g', nodes, output: null }) as unknown as Graph

describe('the ways to a clip in a shot’s graph', () => {
  it('is a clip’s node that takes the shot’s keyframes; anything else in the graph is none', () => {
    const g = graph(keys, way('a'), node('b', 'picture_to_clip'), node('c', 'text'))
    expect(waysIn(g).map((n) => n.id)).toEqual(['a'])
    expect(wayOf(g.nodes[1], g)).toBe('keyframes')
    expect(wayOf(g.nodes[1], null)).toBeNull()
    expect(waysIn(null)).toEqual([])
  })
  it('knows the way that follows the clay, what it follows and what its words are called', () => {
    const node = (id: string, kind: string, inputs: Record<string, string> = {}, props = {}) => ({ id, kind, props, takes: [], inputs: Object.fromEntries(Object.entries(inputs).map(([k, n]) => [k, { node: n, out: 'out' }])) }) as unknown as GraphNode
    const clay = node('c', 'clip_from_depth', { keys: 'k', guide: 's' }), graph = { nodes: [node('k', 'keyframes'), node('s', 'scene_sequence', {}, { sequence: 'pose' }), clay] } as unknown as Graph
    expect([wayOf(clay, graph), followsOf(clay, graph), wordsIn(clay), seedIs(clay, 4)]).toEqual(['clay', 'pose', 'prompt', { seed: 4 }])
    expect(wayOf(node('d', 'clip_from_depth', { keys: 'k', guide: 'x' }), graph)).toBeNull()                          // of today's: no way of a shot
    expect(dropWay(graph.nodes, 'c').map((n) => n.id)).toEqual(['s', 'c'])                                             // what of the clay it follows is its own, the keyframes are not
  })
  it('tells the ways apart by what feeds them', () => {
    const fed = (input: string, id: string) => ({ inputs: { [input]: { node: id, out: 'out' } } as never })
    const g = graph(keys, way('a'), node('kf', 'keyframe'), node('b', 'picture_to_clip', fed('start', 'kf')), node('t', 'shot_time'), node('c', 'clip_from_references', fed('shot', 't')), node('d', 'film', fed('shot', 't')),
      node('still', 'picture_asset'), node('e', 'picture_to_clip', fed('start', 'still')), node('f', 'clip_from_references'))
    expect(waysIn(g).map((n) => [n.id, wayOf(n, g)])).toEqual([['a', 'keyframes'], ['b', 'one'], ['c', 'cast'], ['d', 'film']])
    expect(WAYS.map((w) => w.way)).toEqual(['keyframes', 'clay', 'one', 'cast', 'film'])
  })
  it('lists the clips of every way, the newest first, and leaves out what made none', () => {
    const g = graph(keys, way('a', [take('one', '2026-12-31T10:00'), take(null, '2026-12-31T10:05')]), way('b', [take('two', '2026-12-31T10:03')]))
    expect(takesOf(g).map((t) => [t.node.id, t.i, clipOf(t.take)])).toEqual([['b', 0, 'two'], ['a', 0, 'one']])
    expect(takeWith(g, 'one')?.node.id).toBe('a')
    expect(takeWith(g, 'three')).toBeNull()
    expect(takeWith(g, null)).toBeNull()
  })
})
describe('a clip and what it was made from', () => {
  it('is an older one when what it read has changed, and not for other settings', () => {
    expect(older(take('one', '', { fed: 'x' }), plan({ fed: 'y', now: 'n' }))).toBe(true)
    expect(older(take('one', '', { fed: 'x' }), plan({ fed: 'x', now: 'other words' }))).toBe(false)
  })
  it('is not called older when it is not known', () => {
    expect(older(take('one', ''), plan({ fed: 'y' }))).toBe(false)
    expect(older(take('one', '', { fed: 'x' }), null)).toBe(false)
  })
  it('needs another seed when the same was made or asked for', () => {
    const n = way('a', [take('one', '', { fingerprint: 'same' })], { seeds: [7] })
    expect(needsSeed(n, plan({ now: 'same' }), [])).toBe(true)
    expect(needsSeed(n, plan({ now: 'changed' }), [])).toBe(false)
    expect(needsSeed(n, plan({ now: 'changed' }), ['changed'])).toBe(true)
    expect(needsSeed(n, null, [])).toBe(false)
    expect(seedOf(n)).toBe(7)
    expect(seedOf(way('b'))).toBe(0)
  })
})
describe('what one begins with and ends on', () => {
  const g = () => graph(node('kf', 'keyframe', { props: { keyframe: 'k1' } }), node('a', 'picture_to_clip', { inputs: { start: { node: 'kf', out: 'out' } } as never }))
  it('is a node of its own, changed for another one', () => {
    const x = g()
    expect(pickedIn(x.nodes[1], x, 'start')).toEqual({ keyframe: 'k1' })
    expect(pickedIn(x.nodes[1], x, 'end')).toBeNull()
    pickFor(x.nodes, 'a', 'start', { keyframe: 'k2' }); pickFor(x.nodes, 'a', 'end', { picture: 'ast_1' })
    const a = x.nodes.find((n) => n.id === 'a')!
    expect([pickedIn(a, x, 'start'), pickedIn(a, x, 'end')]).toEqual([{ keyframe: 'k2' }, { picture: 'ast_1' }])
    expect(x.nodes.map((n) => n.kind).sort()).toEqual(['keyframe', 'picture_asset', 'picture_to_clip'])
    pickFor(x.nodes, 'a', 'end', null)
    expect(x.nodes.map((n) => n.kind).sort()).toEqual(['keyframe', 'picture_to_clip'])
    expect(a.inputs.end).toBeUndefined()
  })
  it('leaves another way that begins with the same node alone', () => {
    const x = g()
    x.nodes.push(node('b', 'picture_to_clip', { inputs: { start: { node: 'kf', out: 'out' } } as never }))
    pickFor(x.nodes, 'a', 'start', { keyframe: 'k2' })
    expect(x.nodes.filter((n) => n.kind === 'picture_to_clip').map((n) => pickedIn(n, x, 'start'))).toEqual([{ keyframe: 'k1' }, { keyframe: 'k2' }].reverse())
  })
  it('goes with the way that is taken out, and what others read stays', () => {
    const x = g()
    x.nodes.push(node('t', 'shot_time'), node('c', 'clip_from_references', { inputs: { shot: { node: 't', out: 'out' } } as never }))
    expect(dropWay(x.nodes, 'a').map((n) => n.id)).toEqual(['kf', 'a'])
    expect(dropWay(x.nodes, 'c').map((n) => n.id)).toEqual(['c'])
    expect(x.nodes.map((n) => n.id)).toEqual(['t'])
    expect(dropWay(x.nodes, 'none')).toEqual([])
  })
  it('is read out of what a clip remembers', () => {
    expect(pickOf({ kind: 'keyframe', props: { keyframe: 'k1' } })).toEqual({ keyframe: 'k1' })
    expect(pickOf({ kind: 'picture_asset', props: { asset_id: 'ast_1' } })).toEqual({ picture: 'ast_1' })
    expect(pickOf(undefined)).toBeNull()
  })
})
describe('the form', () => {
  const model = (draft: number[] | null, hd: number[] | null = null, presets = {}): I2vModelCaps => ({ recipes: {}, geometry: { tiers: { ...(draft ? { draft } : {}), ...(hd ? { hd } : {}) } }, presets }) as unknown as I2vModelCaps
  it('keeps the size of the same name with another model, and a size of one’s own as it is', () => {
    const a = model([1024, 576], [1280, 704]), b = model([832, 480], [1024, 576])
    expect(withModel(a, b, 1024, 576)).toMatchObject({ width: 832, height: 480 })
    expect(withModel(a, b, 1280, 704)).toMatchObject({ width: 1024, height: 576 })
    expect(withModel(a, b, 900, 500)).not.toHaveProperty('width')
    expect(withModel(a, model(null), 1024, 576)).not.toHaveProperty('width')
    expect(sizesOf(model([832, 480]))).toEqual({ small: [832, 480], large: [832, 480] })
    expect(sizesOf(null)).toBeNull()
  })
  it('goes to the rate of the other model, moves the camera only where it can, and leaves out files it cannot load', () => {
    const plain = model([1, 1]), camera = { ...model([1, 1]), recipes: { camera: true } } as unknown as I2vModelCaps, slots = { ...plain, lora_slots: true } as I2vModelCaps
    expect(withModel(plain, camera, 9, 9)).toEqual({ fps: null, camera: { move: 'static', speed: 1 }, loras: null })
    expect(withModel(camera, slots, 9, 9)).toEqual({ fps: null, camera: null })
    expect([{ flf: true }, { beats: true }, { camera: true }].map((recipes) => endsOn({ recipes } as unknown as I2vModelCaps))).toEqual([true, true, false])
  })
  it('knows a seed by the name each kind has for it, and that a film has none', () => {
    const c = node('c', 'clip_from_references', { props: { seed: 5 } }), f = node('f', 'film')
    expect([seedOf(c), seedOf(f), seedIs(c, 3), seedIs(way('a'), 3)]).toEqual([5, null, { seed: 3 }, { seeds: [3] }])
    const made = take('one', '', { fingerprint: 'same' })
    expect(madeAs(node('f', 'film', { takes: [made] }), plan({ now: 'same' }))).toBe(made)
    expect(madeAs(node('f', 'film', { takes: [made] }), plan({ now: 'other' }))).toBeNull()
  })
  it('names a preset without the word this version has given up', () => {
    const m = model([1, 1], null, { draft: 'Draft · 8 steps', alone: 'Draft', fine: 'Fine' })
    expect(presetName(m, 'draft')).toBe('8 steps')
    expect(presetName(m, 'alone')).toBe('alone')
    expect(presetName(m, 'fine')).toBe('Fine')
    expect(presetName(m, 'none')).toBe('none')
  })
  it('says how long a clip takes, roughly', () => {
    expect(lasts(null)).toBe('')
    expect(lasts(62)).toBe('≈ 60 s')
    expect(lasts(131)).toBe('≈ 2 min')
    expect(lasts(330)).toBe('≈ 5.5 min')
  })
  it('has a line of words for every keyframe until the length is known', () => {
    expect(gapAfter(way('a'), null, 3)).toEqual([true, true, true])
    expect(gapAfter(way('a'), plan({ runs: { frames: 97 } as never, held: [0, 48, 96] as never }), 3)).toEqual([true, true, false])
  })
  it('sets how strongly one keyframe is held, and lets it go again', () => {
    const t: ShotTime = { fps: 24, frames: 48, moments: [{ keyframe: 'a', frame: 0, strength: null }, { keyframe: 'b', frame: 24, strength: null }] }
    const s = withStrength(t, 'b', 0.6)
    expect(s.moments.map((m) => m.strength)).toEqual([null, 0.6])
    expect(withStrength(s, 'b', null)).toEqual(t)
  })
})

describe('S3b: what of the clay a model follows', () => {
  const model = (follows: Record<string, number>, more = {}) => ({ short: 'x', recipes: { follows, ...more } }) as unknown as I2vModelCaps
  it('offers only those that follow it, each at its place', async () => {
    const { following } = await import('./clips')
    const along = { ltx: model({ depth: 0, pose: 2 }), animate: model({ pose: 1 }), fun: model({ pose: 0, depth: 1 }), none: model({}) }
    expect(following(along, 'pose').map(([id]) => id)).toEqual(['fun', 'animate', 'ltx'])
    expect(following(along, 'depth').map(([id]) => id)).toEqual(['ltx', 'fun'])
    expect(following(null, 'pose')).toEqual([])
  })
  it('knows what a clip followed', async () => {
    const { followedBy } = await import('./clips')
    const clip = (recipe: unknown) => ({ params: { recipe } }) as unknown as Parameters<typeof followedBy>[0]
    expect(followedBy(clip({ guide: { asset_id: 'a', kind: 'pose', strength: 1 } }))).toEqual({ asset: 'a', kind: 'pose' })
    expect(followedBy(clip({ guide: null }))).toBeNull()
    expect(followedBy(null)).toBeNull()
  })
})
