// K3b (D210, proto03 13): Draft's pure parts — a node by its flat id, the run's work from the plan, the node editor's layout (columns by depth,
// typed sockets, a group's state the worst of its nodes', one pick for the stack and the editor), and Draft as a shot mode in a link.
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Graph, GraphKind, GraphPlan } from '../../api/types'
import { placeOfHash } from './clayStore'
import { draftWork, hasRuns, nodeAt, readsOf, shownTake, split, starterOf } from './draftStore'
import { freeId, kindsFor, layoutDraft, socketsOf, wireOk } from './draftLayout'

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

describe('K3c: editing the draft', () => {
  it('offers the kinds a dropped wire fits — from an output those that take it, from an input those that give it', () => {
    expect(kindsFor(kinds, { from: 'out', type: 'picture' }).map((k) => `${k.kind.name}.${k.socket}`)).toEqual(['picture_to_clip.start'])
    expect(kindsFor(kinds, { from: 'in', type: 'picture' }).map((k) => `${k.kind.name}.${k.socket}`)).toEqual(['picture_asset.out'])
    expect(kindsFor(kinds, { from: 'out', type: 'clip' })).toEqual([])
    expect(kindsFor(kinds)).toHaveLength(2)
  })
  it('draws a wire where the type feeds the socket — a clip is also frames; a group port takes any', () => {
    expect([wireOk('clip', 'frames'), wireOk('frames', 'clip'), wireOk('picture', 'picture'), wireOk('any', 'mask'), wireOk(undefined, 'picture')]).toEqual([true, false, true, true, false])
  })
  it('names a new node after its kind, free at its level', () => {
    expect(freeId(graph.nodes as never, 'picture_asset')).toBe('picture_asset')
    expect(freeId([{ id: 'redraw' }, { id: 'redraw2' }] as never, 'redraw')).toBe('redraw3')
  })
  it("gives a group its ports, and a group's own input and output a + socket for a new port", () => {
    const grp = { id: 'g', kind: 'group', inputs: {}, props: {}, takes: [], graph: { nodes: [
      { id: 'in', kind: 'group_input', props: { ports: { start: 'picture' } }, inputs: {} }, { id: 'out', kind: 'group_output', props: {}, inputs: { clip: { node: 'x', out: 'out' } } }] } } as never
    expect(socketsOf(grp, kinds)).toEqual({ ins: [['start', 'picture']], outs: [['clip', 'any']] })
    expect(socketsOf((grp as { graph: { nodes: never[] } }).graph.nodes[0], kinds).outs).toEqual([['start', 'picture'], ['+', 'any']])
  })
  it('lays a group out inside, at kept places, with its flat ids', () => {
    const { nodes } = layoutDraft(graph, plan, kinds, 'grp/a', ['grp'])
    expect(nodes.map((n) => [n.id, n.data.flat, n.data.state, n.data.picked])).toEqual([['a', 'grp/a', 'stale', true]])
    const moved = { ...graph, nodes: graph.nodes.map((n) => (n.id === 'clip' ? { ...n, at: [500, 40] } : n)) } as Graph
    expect(layoutDraft(moved, plan, kinds, null).nodes.find((n) => n.id === 'clip')!.position).toEqual({ x: 500, y: 40 })
  })
  it('shows the held take, else the latest; a flat id splits into its level and id', () => {
    const n = { takes: [take('a1'), take('a2')], picked: null } as never as Parameters<typeof shownTake>[0]
    expect(Object.values(shownTake(n)!.outputs)[0].asset_id).toBe('a2')
    expect(Object.values(shownTake({ ...n!, picked: 0 })!.outputs)[0].asset_id).toBe('a1')
    expect(shownTake({ ...n!, picked: 5 })).toBe(n!.takes[1])                    // a take that is not there: the latest
    expect(split('grp/inner/a')).toEqual({ path: ['grp', 'inner'], id: 'a' })
  })
})

describe('K3d: the starters', () => {
  it("names a method's starter and sees whether a version ran something", () => {
    expect([starterOf('one_pass'), starterOf('start_still'), starterOf('layered'), starterOf(null)]).toEqual(['one_pass', 'from_still', null, null])
    expect([hasRuns(undefined), hasRuns({ recipe: null }), hasRuns({ recipe: { steps: [{ runs: [] }] } }), hasRuns({ recipe: { steps: [{ runs: [] }, { runs: [{}] }] } })]).toEqual([false, false, false, true])
  })
})

describe('K4b: Post reads its draft', () => {
  it('knows the graphs a record reads, inside its groups too', () => {
    const g = { id: 'grf_p', name: 'p', revision: 1, nodes: [
      { id: 'draft', kind: 'graph_output', props: { graph_id: 'grf_d' }, inputs: {}, takes: [], graph: null },
      { id: 'grp', kind: 'group', props: {}, inputs: {}, takes: [], graph: { nodes: [{ id: 'x', kind: 'graph_output', props: { graph_id: 'grf_e' }, inputs: {}, takes: [], graph: null }] } }] } as never
    expect(readsOf(g).sort()).toEqual(['grf_d', 'grf_e'])
    expect(readsOf(null)).toEqual([])
  })
})

describe('K6a: an edit made again when a run moved the graph', () => {
  const B = { host: '127.0.0.1', port: 8766, token: 't' }
  afterEach(() => vi.unstubAllGlobals())
  it('re-reads the graph after a 409 and puts the same edit on the newer revision, once', async () => {
    const { setBackend } = await import('../../api/client')
    const { useSession } = await import('../../store/session')
    const { useDraft } = await import('./draftStore')
    const g = (revision: number, label: string) => ({ schema_version: 1, id: 'grf_a', name: 'd', revision, output: null, nodes: [{ id: 'a', kind: 'note', label, props: {}, inputs: {}, takes: [], picked: null, at: null, graph: null }] })
    const puts: { base: number; label: string }[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      const method = input instanceof Request ? input.method : init?.method ?? 'GET'
      if (method === 'PUT') {
        const body = input instanceof Request ? await input.json() : JSON.parse(String(init?.body))
        puts.push({ base: body.base, label: body.graph.nodes[0].label })
        return puts.length === 1 ? Response.json({ detail: 'the graph is at revision 5, the edit was made from 4' }, { status: 409 }) : Response.json(g(6, body.graph.nodes[0].label))
      }
      if (url.pathname.endsWith('/plan')) return Response.json({ id: 'grf_a', revision: 5, problems: [], nodes: [], seconds: 0, vram_gb: 0, running: false, node: null })
      return Response.json(g(5, 'saved by a run'))
    }))
    setBackend(B); useSession.setState({ backend: B })                                   // after the stub: the client takes fetch as it is then
    useDraft.setState({ gid: 'grf_a', graph: g(4, 'old') as never, path: [] })
    const ok = await useDraft.getState().edit((level) => { level[0].label = 'named' })
    expect(ok).toBe(true)
    expect(puts).toEqual([{ base: 4, label: 'named' }, { base: 5, label: 'named' }])   // the second from the newer record
  })
  it("Use as the graph's output saves the node it was asked on", async () => {
    const { setBackend } = await import('../../api/client')
    const { useSession } = await import('../../store/session')
    const { useDraft } = await import('./draftStore')
    const g = { schema_version: 1, id: 'grf_a', name: 'd', revision: 4, output: null, nodes: [{ id: 'clip', kind: 'note', label: null, props: {}, inputs: {}, takes: [], picked: null, at: null, keys: {}, source: null, graph: null }] }
    const outputs: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const put = (input instanceof Request ? input.method : init?.method) === 'PUT'
      if (put) { const body = input instanceof Request ? await input.json() : JSON.parse(String(init?.body)); outputs.push(body.graph.output); return Response.json(body.graph) }
      return Response.json(g)
    }))
    setBackend(B); useSession.setState({ backend: B })
    useDraft.setState({ gid: 'grf_a', graph: g as never, path: [] })
    expect(await useDraft.getState().setOutput('clip')).toBe(true)
    expect(outputs).toEqual(['clip'])
  })
})

describe('an edit stays on the graph it was made on (found by the browser groups, 2026-12-27)', () => {
  const B = { host: '127.0.0.1', port: 8766, token: 't' }
  afterEach(() => vi.unstubAllGlobals())
  it("another shot opened while the Library answers: the copy's stamp goes to its own graph, the open one is left alone", async () => {
    const { setBackend } = await import('../../api/client')
    const { useSession } = await import('../../store/session')
    const { useDraft } = await import('./draftStore')
    const g = (id: string) => ({ schema_version: 1, id, name: 'd', revision: 4, output: null, nodes: [{ id: 'group', kind: 'group', label: 'x', props: {}, inputs: {}, takes: [], picked: null, at: null, keys: {}, source: null, graph: { nodes: [] } }] })
    const puts: { path: string; id: string; source: unknown }[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      const method = input instanceof Request ? input.method : init?.method ?? 'GET'
      const body = method === 'GET' ? null : input instanceof Request ? await input.json() : JSON.parse(String(init?.body))
      if (method === 'PUT') { puts.push({ path: url.pathname, id: body.graph.id, source: body.graph.nodes[0].source }); return Response.json(body.graph) }
      if (method === 'POST') { useDraft.setState({ gid: 'grf_b', graph: g('grf_b') as never, path: [] }); return Response.json({ id: 'lib_1', revision: 2, name: 'n' }) }   // the author moves on meanwhile
      if (url.pathname.endsWith('/library')) return Response.json([])
      return Response.json(g(url.pathname.split('/').pop()!))
    }))
    setBackend(B); useSession.setState({ backend: B })
    useDraft.setState({ gid: 'grf_a', graph: g('grf_a') as never, path: [], library: [] })
    const saved = useDraft.getState().saveToLibrary('group')
    await vi.waitFor(() => expect(useSession.getState().ask).toBeTruthy())
    useSession.getState().ask!.resolve('n' as never)
    expect(await saved).toBe(true)
    expect(puts).toEqual([{ path: '/graphs/grf_a', id: 'grf_a', source: { library_id: 'lib_1', revision: 2 } }])
    expect(useDraft.getState().graph?.id).toBe('grf_b')
  })
})

describe('JF2 (review J10, rule 10): a new draft renders only when the author asks, and only its own scene', () => {
  const B = { host: '127.0.0.1', port: 8766, token: 't' }
  afterEach(() => vi.unstubAllGlobals())
  async function rig(loaded: string, runs: boolean) {
    const { setBackend } = await import('../../api/client')
    const { useSession } = await import('../../store/session')
    const { useStory } = await import('../../suites/story/storyStore')
    const { useStage } = await import('../../suites/stage/stageStore')
    const { useDraft } = await import('./draftStore')
    const posts: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      const method = input instanceof Request ? input.method : init?.method ?? 'GET'
      if (method === 'POST') { posts.push(url.pathname); return Response.json({ id: 'sht_1', versions: [{ id: 'v1', draft_graph_id: null }] }) }
      return Response.json([])
    }))
    setBackend(B); useSession.setState({ backend: B })
    const v = { id: 'v1', method: 'one_pass', stage_id: 'stg_1', draft_graph_id: null, recipe: { steps: runs ? [{ runs: [{}] }] : [] } }
    useStory.setState({ shot: () => ({ id: 'sht_1' }) as never, shotVersion: () => v as never, loadShots: async () => undefined } as never)
    const renders: string[] = []
    useStage.setState({ current: { id: loaded } as never, passesEntry: () => null, passesStale: () => true, guideStale: () => true, guideKind: 'depth',
      renderPasses: async () => { renders.push(`passes:${useStage.getState().current?.id}`); return true },
      renderGuide: async () => { renders.push(`guide:${useStage.getState().current?.id}`); return true } } as never)
    const toasts: string[] = []
    useSession.setState({ toast: (t: string) => { toasts.push(t) } } as never)
    return { draft: useDraft.getState(), posts, renders, toasts }
  }
  it('the quiet migration of a One pass that never ran renders nothing and makes nothing, whichever scene is loaded', async () => {
    for (const loaded of ['stg_other', 'stg_1']) {
      const r = await rig(loaded, false)
      await r.draft.newDraft('own', true)
      expect([r.renders, r.posts, r.toasts]).toEqual([[], [], []])
    }
  })
  it('the quiet migration of a version that ran still makes its draft, without a render', async () => {
    const r = await rig('stg_other', true)
    await r.draft.newDraft('own', true)
    expect(r.renders).toEqual([])
    expect(r.posts).toEqual(['/story/shots/sht_1/versions/v1/draft'])
  })
  it("the author's One pass renders the shot's own scene; with another scene loaded it says so and renders nothing", async () => {
    const other = await rig('stg_other', false)
    await other.draft.newDraft('one_pass')
    expect([other.renders, other.posts]).toEqual([[], []])
    expect(other.toasts[0]).toMatch(/open the shot's scene in Clay first/)
    const own = await rig('stg_1', false)
    await own.draft.newDraft('one_pass')
    expect(own.renders).toEqual(['passes:stg_1', 'guide:stg_1'])
    expect(own.posts).toEqual(['/story/shots/sht_1/versions/v1/draft'])
  })
  it('(review J3) a double-click on ▶ asks for one run', async () => {
    const r = await rig('stg_1', true)
    const { useDraft } = await import('./draftStore')
    useDraft.setState({ gid: 'grf_a' })
    await Promise.all([useDraft.getState().run(), useDraft.getState().run()])
    expect(r.posts).toEqual(['/graphs/grf_a/run'])
    await useDraft.getState().run()                                                     // a later ▶ is asked for again
    expect(r.posts).toEqual(['/graphs/grf_a/run', '/graphs/grf_a/run'])
  })
})

describe("KY6's rig: edits made one right after the other", () => {
  const B = { host: '127.0.0.1', port: 8766, token: 't' }
  afterEach(() => vi.unstubAllGlobals())
  /** A server that keeps revisions as the real one does: an edit from an older one is refused; each answer takes a moment. */
  const serve = async () => {
    const { setBackend } = await import('../../api/client')
    const { useSession } = await import('../../store/session')
    const { useDraft } = await import('./draftStore')
    let rec = { schema_version: 1, id: 'grf_q', name: 'd', revision: 4, output: null, nodes: [{ id: 'a', kind: 'picture_to_clip', label: null, props: {}, inputs: {}, takes: [], picked: null, at: null, graph: null, keys: {} }] }
    const said: string[] = [], ran: unknown[] = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input)), method = input instanceof Request ? input.method : init?.method ?? 'GET'
      const body = method === 'PUT' ? (input instanceof Request ? await input.json() : JSON.parse(String(init?.body))) : null
      await new Promise((r) => setTimeout(r, 5))
      if (body) {
        if (body.base !== rec.revision) { said.push('refused'); return Response.json({ detail: `the graph is at revision ${rec.revision}, the edit was made from ${body.base}` }, { status: 409 }) }
        rec = { ...body.graph, revision: rec.revision + 1 }; said.push(`took ${rec.revision}`)
        return Response.json(rec)
      }
      if (url.pathname.endsWith('/run')) { ran.push(rec.nodes[0].props); return Response.json({}) }
      if (url.pathname.endsWith('/plan')) return Response.json({ id: 'grf_q', revision: rec.revision, problems: [], nodes: [], seconds: 0, vram_gb: 0, running: false, node: null })
      return Response.json(rec)
    }))
    setBackend(B); useSession.setState({ backend: B })
    useDraft.setState({ gid: 'grf_q', graph: structuredClone(rec) as never, path: [] })
    return { S: useDraft, said, ran, rec: () => rec }
  }
  it('keeps every one of them, none refused, and a run pressed at once has them all', async () => {
    const { S, said, ran, rec } = await serve()
    const s = S.getState()
    const all = [s.setProp('a', 'prompt_text', 'she rises'), s.setProp('a', 'width', 1024), s.setProp('a', 'height', 576), s.setProp('a', 'seeds', 7)]
    await s.run()
    expect(await Promise.all(all)).toEqual([true, true, true, true])
    expect(said).toEqual(['took 5', 'took 6', 'took 7', 'took 8'])
    const want = { prompt_text: 'she rises', width: 1024, height: 576, seeds: 7 }
    expect(rec().nodes[0].props).toEqual(want)
    expect(ran).toEqual([want])
  })
  it('is not undone on screen by a read that began before it, and one that fails does not hold up the next', async () => {
    const { S } = await serve()
    const old = structuredClone(S.getState().graph)
    const before = S.getState().refresh()                                                // reads revision 4
    S.setState({ graph: { ...old!, revision: 9 } as never })
    await before
    expect(S.getState().graph?.revision).toBe(9)
    S.setState({ graph: old })
    const bad = S.getState().edit(() => { throw new Error('no such thing') }), good = S.getState().setProp('a', 'width', 640)
    expect([await bad, await good]).toEqual([false, true])
  })
})
