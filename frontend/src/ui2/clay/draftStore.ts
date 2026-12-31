// K3b (D210, proto03 13): Clay's Draft — the open shot version's draft graph (`ShotVersion.draft_graph_id`, the project's `graphs/<id>.json`),
// its plan (each node's state and what a GPU node not done costs, K2c), the kinds' catalogue (K3a) and the node picked — one pick for the
// stack and the node editor (Q6: both at once). A run is the server's (K2b): this store starts and stops it and follows `graph.updated`.
// K3c: the edits — each one made on a copy of the record and sent whole with the revision it was made from (PUT /graphs/{gid}; a 409 says
// someone or a run wrote since, and the draft is read again); packing a selection into a group is the server's (POST /graphs/{gid}/pack).
// The editor shows one level (`path`: the groups opened, from the top); `chosen` is the editor's selection at that level, `target` what a
// right-click or a dropped wire is about.
// K4b (proto03 14): the same store twice — Draft's (`useDraft`) and Post's (`usePost`, the shot's Post graph reading the draft's output);
// the views take theirs from `GraphStoreCtx`, the commands act on the one on screen (`activeGraph`). Post follows the graphs it reads: a
// `graph.updated` of the draft refreshes it (its reader turns stale at once, K4a).
import { createContext, useContext, useEffect } from 'react'
import { create } from 'zustand'
import { ApiError, http, unwrap } from '../../api/client'
import type { Graph, GraphKind, GraphNode, GraphPlan } from '../../api/types'
import { say } from '../../frame/say'
import { askText, useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'
import { freeId, GROUP, GROUP_IN, GROUP_OUT, levelOf, NEW_PORT } from './draftLayout'
import { dropKey, keysOf, putKey } from './nodeKeys'

export type Pos = { x: number; y: number }
/** K3d (proto03 13): a draft's starter — `own` is the version's method's (One pass, From a still), filled from what it ran. */
export type Starter = 'empty' | 'one_pass' | 'from_still' | 'layered' | 'from_sketch' | 'from_keys' | 'from_keys_depth' | 'from_references' | 'speaking' | 'own'   // D263: speaking   // KY3: from the shot's keys   // K3e: layered — the version's final, its figures performed; K5d: from_sketch
/** The starter a version's method has (Layered comes with K3e, Speaking stays experimental). */
export const starterOf = (method: string | null | undefined): 'one_pass' | 'from_still' | null => (method === 'one_pass' ? 'one_pass' : method === 'start_still' ? 'from_still' : null)
/** The version ran something (its recipe has runs): a draft can be made from it without asking. */
export const hasRuns = (v: { recipe?: { steps?: { runs?: unknown[] }[] } | null } | undefined): boolean => !!v?.recipe?.steps?.some((s) => (s.runs?.length ?? 0) > 0)
export interface DraftTarget { node?: string; edge?: { node: string; input: string }; at?: Pos; take?: number }

export interface DraftState {
  role: 'draft' | 'post' | 'shot'                        // K4b: the shot's draft, or its Post
  reads: string[]                               // K4b: the graphs its From another graph nodes read (their updates refresh it)
  gid: string | null
  graph: Graph | null
  plan: GraphPlan | null
  kinds: GraphKind[]
  selected: string | null                       // a flat id (`group/inner` inside a group)
  path: string[]                                // K3c: the editor's level — the groups opened, from the top
  chosen: string[]                              // K3c: the editor's selection at its level (ids at the level)
  target: DraftTarget | null                    // K3c: what a right-click is about
  error: string | null
  noGroup: (ids: string[]) => string | null     // proto05 4f: why these steps of the level cannot be grouped
  locked: string | null                         // proto05 4f: why this graph is not to be changed (a shot finished in today's loom2)
  load: (gid: string | null) => Promise<void>
  refresh: () => Promise<void>
  select: (id: string | null) => void
  run: () => Promise<void>
  stop: () => Promise<void>
  idle: () => Promise<void>                       // proto05 4b: once the edits on their way have been taken
  newDraft: (starter?: Starter, quiet?: boolean, add?: boolean) => Promise<void>   // K3d: from a starter (`own`: the version's method's, filled from what it ran); D260: `add` — beside the draft's nodes
  onGraphUpdated: (d: { id?: string; event?: string }) => void
  // K3c: the edits (true when the server took them)
  edit: (f: (nodes: GraphNode[], g: Graph) => void, path?: string[], on?: string | null) => Promise<boolean>   // at the editor's level, or `path`'s
  addNode: (kind: string, at?: Pos, wire?: { node: string; socket: string; from: 'out' | 'in'; mine: string | null }) => Promise<string | null>
  connect: (source: string, out: string, target: string, input: string) => Promise<boolean>
  unwire: (node: string, input: string) => Promise<boolean>
  // these take flat ids (`group/inner`): a node is edited where it sits, whichever level the editor shows
  remove: (flats: string[]) => Promise<boolean>
  setProp: (flat: string, key: string, value: unknown) => Promise<boolean>
  setProps: (flat: string, patch: Record<string, unknown>) => Promise<boolean>   // KY6: several at once — a model and the preset it has
  setLabel: (flat: string, label: string) => Promise<boolean>
  pickTake: (flat: string, index: number | null) => Promise<boolean>
  move: (flat: string, at: Pos) => Promise<boolean>
  pack: (ids: string[]) => Promise<boolean>
  openGroup: (id: string) => void
  up: (depth?: number) => void
  setChosen: (ids: string[]) => void
  setTarget: (t: DraftTarget | null) => void
  setOutput: (flat: string | null) => Promise<boolean>   // K4b: the graph's result — what another graph reads of it
  // K7d (proto03 17 §2.3): keys on a node's keyable properties, at the Inspector's frame (of the sequence the node makes, 0 the first)
  keyFrame: number
  setKeyFrame: (f: number) => void
  keyTarget: { node: string; prop: string } | null           // the property last pressed — what Key it here / Clear key act on
  setKeyTarget: (t: { node: string; prop: string } | null) => void
  keyProp: (flat: string, prop: string, value: number) => Promise<boolean>
  clearKey: (flat: string, prop: string) => Promise<boolean>
  // K8b (proto03 18 §3, Q4): the project's Library of groups — a group saved there, a copy dropped in (remembering its source), copied again
  library: LibraryItem[]
  loadLibrary: () => Promise<void>
  saveToLibrary: (flat: string) => Promise<boolean>
  addFromLibrary: (lid: string, at?: Pos) => Promise<string | null>
  copyAgain: (flat: string) => Promise<boolean>
}
/** K8b: a Library item as the Add menu lists it. */
export interface LibraryItem { id: string; name: string; revision: number; nodes: number; inputs: Record<string, string>; outputs: string[]; updated_at: string }

const msg = (e: unknown) => String((e as { detail?: string })?.detail ?? (e as Error)?.message ?? e)
const toast = (t: string, kind: 'error' | 'success' = 'error') => useSession.getState().toast(t, kind)
export const flatOf = (path: readonly string[], id: string) => [...path, id].join('/')

/** The graphs a record's From another graph nodes read, inside its groups too. */
export function readsOf(g: Graph | null): string[] {
  const out = new Set<string>()
  const walk = (nodes: GraphNode[]) => { for (const n of nodes) { if (n.kind === 'graph_output' && typeof n.props?.graph_id === 'string') out.add(n.props.graph_id as string); if (n.graph) walk(n.graph.nodes as GraphNode[]) } }
  if (g) walk(g.nodes as GraphNode[])
  return [...out]
}

/** 'shot' (proto05 4b, D304): the graph of a shot made from keyframes, in the new version's Shot room (studio/clipStore.ts). */
export function makeGraphStore(role: 'draft' | 'post' | 'shot', worded: (kinds: GraphKind[]) => GraphKind[] = (k) => k, noGroup: (g: Graph | null, flats: string[]) => string | null = () => null) {   // `worded`: the kinds as that version names and offers them; `noGroup`: why these cannot go into a group
  let timer: ReturnType<typeof setTimeout> | null = null
  let starting = false                                // JF2 (review J3): a second ▶ while the first is being asked for is the same click
  const what = role === 'draft' ? 'Draft' : role === 'post' ? 'Post' : 'The clip'
  // 2026-12-28 (KY6's rig): the edits take their turns — a width and a height typed one after the other were both made from the same revision,
  // and the one refused twice was lost. A run waits for them too: a value typed and ▶ pressed at once ran with the old one.
  let turn: Promise<unknown> = Promise.resolve()
  const inTurn = <T,>(f: () => Promise<T>): Promise<T> => { const mine = turn.then(f); turn = mine.catch(() => undefined); return mine }
  return create<DraftState>()((set, get) => {
  /** The level's node (at the editor's level) in a copy being edited. */
  const at = (nodes: GraphNode[], id: string) => { const n = nodes.find((x) => x.id === id); if (!n) throw new Error(`no node ${id}`); return n }
  return {
    role, noGroup: (ids) => noGroup(get().graph, ids.map((id) => [...get().path, id].join('/'))), reads: [], gid: null, graph: null, plan: null, kinds: [], selected: null, path: [], chosen: [], target: null, error: null, locked: null, keyFrame: 0, keyTarget: null, library: [],
    load: async (gid) => {
      if (gid === get().gid && get().graph) return
      set({ gid, graph: null, plan: null, selected: null, path: [], chosen: [], target: null, error: null })
      if (!get().kinds.length) void unwrap(http.GET('/graphs/kinds')).then((kinds) => set({ kinds: worded(kinds) })).catch(() => undefined)
      void get().loadLibrary()
      if (gid) await get().refresh()
    },
    refresh: async () => {
      const gid = get().gid
      if (!gid) return
      try {
        const [graph, plan] = await Promise.all([unwrap(http.GET('/graphs/{gid}', { params: { path: { gid } } })), unwrap(http.GET('/graphs/{gid}/plan', { params: { path: { gid }, query: role === 'shot' ? { apart: true } : {} } }))])
        if (get().gid !== gid) return                                            // the shot moved on meanwhile
        const now = get().graph
        if (now && now.revision > graph.revision) return                         // an edit was taken while this was read: its own read follows
        const path = keepPath(graph, get().path)
        set({ graph, plan, path, error: null, reads: readsOf(graph) })
      } catch (e) { set({ error: msg(e) }) }
    },
    select: (id) => set({ selected: id, target: null }),
    run: async () => {
      const gid = get().gid
      if (!gid || starting) return
      starting = true
      try {
        await turn                                                                // the edits on their way first
        if (get().gid !== gid) return
        // D250 (KY4c): a scene sequence the blocking moved past is rendered again in Clay first (the page renders it; the run cannot) —
        // the plan read now: a scene edit changes no graph, so the one in hand may be from before it
        if ((get().graph?.nodes ?? []).some((n) => n.kind === 'scene_sequence')) await get().refresh()
        const owed = (get().plan?.nodes ?? []).filter((n) => n.kind === 'scene_sequence' && n.why)
        if (owed.length) {
          const v = useStory.getState().shotVersion()
          if (!v?.stage_id || !(await sceneLoaded(v.stage_id))) { toast("Render the stale: open the shot's scene in Clay first — its sequence is rendered from it"); return }
          for (const n of owed) {
            const kind = String((nodeAt(get().graph, n.id)?.props as Record<string, unknown> | undefined)?.sequence ?? 'depth') as 'depth' | 'pose'
            await renderSequence(kind)
          }
          await get().refresh()
        }
        await unwrap(http.POST('/graphs/{gid}/run', { params: { path: { gid } } })); await get().refresh()
      } catch (e) { toast(`${what}: ${msg(e)}`) } finally { starting = false }
    },
    idle: async () => { await turn },
    stop: async () => {
      const gid = get().gid
      if (gid) { await unwrap(http.POST('/graphs/{gid}/stop', { params: { path: { gid } } })).catch(() => undefined); await get().refresh() }
    },
    newDraft: async (starter = 'empty', quiet = false, add = false) => {
      const st = useStory.getState(), s = st.shot(), v = st.shotVersion()
      if (!s || !v) return
      if (role === 'post') {                                                          // K4b: the Post graph — the draft's output at its bottom
        try {
          const shot = await unwrap(http.POST('/story/shots/{sid}/versions/{vid}/post', { params: { path: { sid: s.id, vid: v.id } }, body: {} }))
          await st.loadShots()
          await get().load(shot.versions.find((x) => x.id === v.id)?.post_graph_id ?? null)
        } catch (e) { if (!quiet) toast(`New Post: ${msg(e)}`) }
        return
      }
      try {
        const kind = starter === 'own' ? starterOf(v.method) : starter
        // nothing ran: the scene's passes and depth sequence first (One pass); K5d: the sketch pass as the scene shows now (From a sketch).
        // JF2 (review J10, rule 10): a render is the author's — the quiet migration on open renders nothing (a One pass that never ran has
        // nothing to keep: New draft ▸ One pass makes it), and a render is of this shot's own scene, never whichever happens to be loaded
        // D263: One pass asked for renders what is missing or stale even when something ran (a still made in Clay first had left its clip
        // without the depth sequence); the quiet migration still builds from what ran
        if ((kind === 'one_pass' && (!hasRuns(v) || !quiet)) || kind === 'from_sketch' || kind === 'from_keys_depth') {   // KY3: the keys with the clay's depth — its sequence first
          if (quiet) return
          if (v.stage_id && !(await sceneLoaded(v.stage_id))) { toast("New draft: open the shot's scene in Clay first — its passes are rendered from it"); return }
          await (kind === 'from_sketch' ? renderStill() : renderScene())
        }
        const shot = await unwrap(http.POST('/story/shots/{sid}/versions/{vid}/draft', { params: { path: { sid: s.id, vid: v.id } }, body: { starter, add } }))
        await st.loadShots()
        const gid = shot.versions.find((x) => x.id === v.id)?.draft_graph_id ?? null
        await get().load(gid)
        if (add) toast("A way added under the draft's nodes — Use as the graph's output on its last node to make it the one Post reads", 'success')
      } catch (e) { if (!quiet) toast(`${add ? 'Add a way' : 'New draft'}: ${msg(e)}`) }   // K3e: the migration on open says nothing when there is nothing to make it from
    },
    onGraphUpdated: (d) => {
      if (d.event === 'library') { void get().loadLibrary(); return }                 // K8b: an item saved or taken out
      if (!d.id || (d.id !== get().gid && !get().reads.includes(d.id))) return   // K4b: a graph it reads moved — its reader may be stale
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => { timer = null; void get().refresh() }, 120)          // a run's events come in bursts: one fetch for them
    },
    edit: (f, where, on) => {
      // the edit belongs to the graph it was made on: another shot may be open by the time an answer is back (the Library's save, a 409's
      // second read), and that shot's graph is neither edited nor replaced by this one
      const its = on ?? get().gid, level = where ?? get().path
      if (!its) return Promise.resolve(false)
      if (get().locked) { toast(get().locked!); return Promise.resolve(false) }
      const here = () => get().gid === its
      return inTurn(async () => {
      // K6a (the K3c flake, three times): a run's save can move the graph between the author's read and the edit's PUT (409) — the edit is
      // made again, once, on the record as it stands now, instead of being lost behind an error
      for (let attempt = 0; ; attempt++) {
        let copy: Graph
        try {
          const graph = here() ? get().graph : await unwrap(http.GET('/graphs/{gid}', { params: { path: { gid: its } } }))
          if (!graph) return false
          copy = structuredClone(graph) as Graph
          f(levelOf(copy, level), copy)
        } catch (e) { toast(`${what}: ${msg(e)}`); return false }
        try {
          const g = await unwrap(http.PUT('/graphs/{gid}', { params: { path: { gid: its } }, body: { graph: copy as never, base: copy.revision } }))
          if (here()) { set({ graph: g }); void get().refresh() }
          return true
        } catch (e) {
          if (attempt === 0 && e instanceof ApiError && e.status === 409) { if (here()) await get().refresh(); continue }
          toast(`${what}: ${msg(e)}`); if (here()) void get().refresh(); return false
        }
      }
      })
    },
    addNode: async (kind, pos, wire) => {
      let id: string | null = null
      const ok = await get().edit((nodes) => {
        id = freeId(nodes, kind)
        const n: GraphNode = { id, kind, label: null, props: {}, inputs: {}, takes: [], graph: null, picked: null, at: pos ? [Math.round(pos.x), Math.round(pos.y)] : null, keys: {}, source: null }
        if (wire?.mine && wire.from === 'out') n.inputs[wire.mine] = { node: wire.node, out: wire.socket }       // a wire dropped from an output: the new node reads it
        nodes.push(n)
        if (wire?.mine && wire.from === 'in') at(nodes, wire.node).inputs[wire.socket] = { node: id, out: wire.mine }   // from an input: the new node feeds it
      })
      if (ok && id) set({ selected: flatOf(get().path, id) })
      return ok ? id : null
    },
    connect: (source, out, target, input) => get().edit((nodes) => {
      const src = at(nodes, source), dst = at(nodes, target)
      let o = out, i = input
      if (src.kind === GROUP_IN && o === NEW_PORT) {                                  // a new port of the group, typed as the input it feeds
        const ports = ((src.props as { ports?: Record<string, string> }).ports ??= {})
        o = uniq(Object.keys(ports), `${target}_${input}`)
        ports[o] = typeOfInput(dst, input, get().kinds)
      }
      if (dst.kind === GROUP_OUT && i === NEW_PORT) i = uniq(Object.keys(dst.inputs), `${source}_${o}`)   // a new output of the group
      dst.inputs[i] = { node: source, out: o }
    }),
    unwire: (node, input) => get().edit((nodes) => { delete at(nodes, node).inputs[input] }),
    remove: (flats) => get().edit((nodes) => {
      const ids = flats.map((f) => split(f).id)
      const gone = new Set(ids.filter((i) => { const k = nodes.find((n) => n.id === i)?.kind; return k !== GROUP_IN && k !== GROUP_OUT }))
      if (!gone.size) throw new Error("a group's own input and output stay")
      for (let i = nodes.length - 1; i >= 0; i--) if (gone.has(nodes[i].id)) nodes.splice(i, 1)
      for (const n of nodes) for (const [k, r] of Object.entries(n.inputs)) if (gone.has(r.node)) delete n.inputs[k]   // their wires go with them
      set({ chosen: [], selected: null })
    }, flats.length ? split(flats[0]).path : undefined),
    setProp: (flat, key, value) => { const { path, id } = split(flat), frame = get().keyFrame; return get().edit((nodes) => {
      const n = at(nodes, id)
      if (keysOf(n)[key]?.length && typeof value === 'number') { putKey(n, key, frame, value); return }   // K7d: a keyed property's keys are what it is
      const p = n.props as Record<string, unknown>
      if (value === null || value === undefined) delete p[key]; else p[key] = value                      // none: the declared default
    }, path) },
    setProps: (flat, patch) => { const { path, id } = split(flat); return get().edit((nodes) => {
      const p = at(nodes, id).props as Record<string, unknown>
      for (const [k, v] of Object.entries(patch)) { if (v === null || v === undefined) delete p[k]; else p[k] = v }
    }, path) },
    setLabel: (flat, label) => { const { path, id } = split(flat); return get().edit((nodes) => { const n = at(nodes, id); n.label = label.trim() || null; if (n.kind === GROUP && n.graph) n.graph.name = label.trim() || n.graph.name }, path) },
    pickTake: (flat, index) => { const { path, id } = split(flat); return get().edit((nodes) => { at(nodes, id).picked = index }, path) },
    move: (flat, pos) => { const { path, id } = split(flat); return get().edit((nodes) => { at(nodes, id).at = [Math.round(pos.x), Math.round(pos.y)] }, path) },
    pack: async (ids) => {
      const { gid, path } = get()
      if (!gid || !get().graph || !ids.length) return false
      const no = get().locked ?? get().noGroup(ids)
      if (no) { toast(no); return false }
      const name = await askText({ title: `Group ${ids.length} ${say('node', 'step')}${ids.length === 1 ? '' : 's'}`, placeholder: 'the group\'s name', initial: 'a group' })
      if (!name?.trim()) return false
      try {
        const g = await inTurn(async () => {
          const base = get().gid === gid ? get().graph?.revision : undefined
          if (base === undefined) throw new Error('another shot was opened meanwhile')
          const packed = await unwrap(http.POST('/graphs/{gid}/pack', { params: { path: { gid } }, body: { base, path, nodes: ids, name: name.trim() } }))
          if (get().gid === gid) set({ graph: packed, chosen: [] })
          return packed
        })
        if (get().gid === g.id) void get().refresh()
        return true
      } catch (e) { toast(`Group: ${msg(e)}`); void get().refresh(); return false }
    },
    openGroup: (id) => { const { graph, path } = get(); const n = graph ? levelOf(graph, path).find((x) => x.id === id) : null; if (n?.graph) set({ path: [...path, id], chosen: [], target: null }) },
    up: (depth) => { const p = get().path; set({ path: p.slice(0, depth ?? Math.max(0, p.length - 1)), chosen: [], target: null }) },
    setChosen: (ids) => { const c = get().chosen; if (ids.length !== c.length || ids.some((x, i) => x !== c[i])) set({ chosen: ids }) },
    setTarget: (t) => set({ target: t }),
    setOutput: (flat) => get().edit((_nodes, g) => { g.output = flat }, []),
    setKeyFrame: (f) => set({ keyFrame: Math.max(0, Math.round(f)) }),
    setKeyTarget: (t) => set({ keyTarget: t }),
    keyProp: (flat, prop, value) => { const { path, id } = split(flat), frame = get().keyFrame; return get().edit((nodes) => putKey(at(nodes, id), prop, frame, value), path) },
    clearKey: (flat, prop) => { const { path, id } = split(flat), frame = get().keyFrame; return get().edit((nodes) => dropKey(at(nodes, id), prop, frame), path) },
    loadLibrary: async () => { try { set({ library: (await unwrap(http.GET('/graphs/library'))) as LibraryItem[] }) } catch { /* no project */ } },
    saveToLibrary: async (flat) => {
      const { gid, graph } = get()
      const n = nodeAt(graph, flat)
      if (!gid || !n || n.kind !== GROUP) return false
      const mine = n.source ? get().library.find((x) => x.id === n.source!.library_id) : undefined   // a copy saves over its own item (the others are offered it)
      const name = await askText({ title: mine ? `Save “${mine.name}” to the Library again` : 'Save to the Library',
        text: mine ? 'The item becomes this group as it is now; every other copy of it shows that the Library has a newer one (Copy again takes it).'
          : say("The group as it is now — its nodes and their settings, none of this shot's takes. Dropped into another graph it is a copy that remembers it.",
            'The group as it is now, with its steps and their settings and nothing of what this shot made with them. In another shot it is a copy that knows where it comes from.'),
        placeholder: "the group's name", initial: mine?.name ?? (n.label || 'a group') })
      if (!name?.trim()) return false
      try {
        const item = await unwrap(http.POST('/graphs/library', { body: { graph_id: gid, node: flat, name: name.trim(), item: mine?.id ?? null } }))
        await get().loadLibrary()
        const { path, id } = split(flat)
        return get().edit((nodes) => { at(nodes, id).source = { library_id: item.id, revision: item.revision } }, path, gid)   // this group is now a copy of it
      } catch (e) { toast(`Save to the Library: ${msg(e)}`); return false }
    },
    addFromLibrary: async (lid, pos) => {
      const { gid, path: into } = get()
      let item
      try { item = await unwrap(http.GET('/graphs/library/{lid}', { params: { path: { lid } } })) } catch (e) { toast(`From the Library: ${msg(e)}`); return null }
      let id: string | null = null
      const ok = await get().edit((nodes) => {
        id = freeId(nodes, GROUP)
        nodes.push({ id, kind: GROUP, label: item.name, props: {}, inputs: {}, takes: [], graph: item.graph, picked: null, at: pos ? [Math.round(pos.x), Math.round(pos.y)] : null, keys: {},
          source: { library_id: item.id, revision: item.revision } })
      }, into, gid)
      if (ok && id && get().gid === gid) set({ selected: flatOf(into, id) })
      return ok ? id : null
    },
    copyAgain: async (flat) => {
      const gid = get().gid
      const n = nodeAt(get().graph, flat)
      const lid = n?.source?.library_id
      if (!n || !lid) return false
      let item
      try { item = await unwrap(http.GET('/graphs/library/{lid}', { params: { path: { lid } } })) } catch (e) { toast(`Copy again: ${msg(e)}`); return false }
      const ports = Object.keys(((item.graph.nodes.find((x) => x.kind === GROUP_IN)?.props as { ports?: Record<string, string> } | undefined)?.ports) ?? {})
      const { path, id } = split(flat)
      return get().edit((nodes) => {
        const x = at(nodes, id)
        x.graph = item.graph                                                           // the item as it is now; this shot's takes inside go with the old copy
        x.inputs = Object.fromEntries(Object.entries(x.inputs).filter(([p]) => ports.includes(p)))   // its wires kept by port name
        x.source = { library_id: item.id, revision: item.revision }
      }, path, gid)
    },
  }
  })
}

export const useDraft = makeGraphStore('draft')
export const usePost = makeGraphStore('post')

// D250 (KY4a): the Draft reads the shot's keys live — a key taken, drawn, edited, moved or removed changes no graph, so its plan is read
// again when the open shot's keys change (the clip then shows stale)
let keysSeen = ''
useStory.subscribe((st) => {
  const v = st.shotVersion()
  const now = v ? JSON.stringify((v.keys ?? []).map((k) => [k.id, k.frame, k.picture, k.passes?.clay, k.strength])) : ''
  if (now === keysSeen) return
  const first = keysSeen === ''
  keysSeen = now
  if (first) return
  for (const g of [useDraft, usePost]) if (g.getState().gid) void g.getState().refresh()
})
export type GraphStore = typeof useDraft
/** K4b: the store a view shows (Draft's unless a Post view provides Post's). */
export const GraphStoreCtx = createContext<GraphStore>(useDraft)
export const useG = (): GraphStore => useContext(GraphStoreCtx)
let active: GraphStore = useDraft
/** K4b: the graph store on screen — what the commands act on (set by the view mounted last). */
export const activeGraph = (): GraphStore => active
export function setActiveGraph(s: GraphStore): void { active = s }

/** K3d: One pass's inputs — the still's passes and the depth sequence through the shot's camera, rendered when missing or stale (the
 *  stage's own renders, as the Still and the stage clip make them). */
async function renderScene(): Promise<void> {
  const { useStage } = await import('../../suites/stage/stageStore')
  const sg = useStage.getState()
  if (!sg.current) return
  if (!sg.passesEntry() || sg.passesStale()) await sg.renderPasses()
  if (useStage.getState().guideKind !== 'depth') useStage.getState().setGuideKind('depth')
  if (useStage.getState().guideStale()) await useStage.getState().renderGuide()
}

/** JF2 (review J10): the scene the stage store has loaded is this one — the renders below read whichever is current. */
export async function sceneLoaded(stageId: string): Promise<boolean> {
  const { useStage } = await import('../../suites/stage/stageStore')
  return useStage.getState().current?.id === stageId
}

/** D250 (KY4c): the scene's depth or pose sequence rendered again for a Scene sequence node (the server saw the blocking change). */
async function renderSequence(kind: 'depth' | 'pose'): Promise<void> {
  const { useStage } = await import('../../suites/stage/stageStore')
  if (!useStage.getState().current) return
  if (useStage.getState().guideKind !== kind) useStage.getState().setGuideKind(kind)
  await useStage.getState().renderGuide()
}

/** K5d: the scene's still passes (the sketch among them) rendered when missing or stale. */
async function renderStill(): Promise<void> {
  const { useStage } = await import('../../suites/stage/stageStore')
  const sg = useStage.getState()
  if (sg.current && (!sg.passesEntry() || sg.passesStale())) await sg.renderPasses()
}

/** K3d: versions a draft was made for without asking in this session (the migration happens once). */
const migrated = new Set<string>()

/** A flat id's level and its id there. */
export function split(flat: string): { path: string[]; id: string } {
  const parts = flat.split('/')
  return { path: parts.slice(0, -1), id: parts[parts.length - 1] }
}

/** The opened groups that are still there after the record changed (a group deleted elsewhere closes). */
function keepPath(graph: Graph, path: string[]): string[] {
  const out: string[] = []
  for (const id of path) { if (!levelOf(graph, out).some((n) => n.id === id && n.graph)) break; out.push(id) }
  return out.length === path.length ? path : out
}

function uniq(taken: string[], base: string): string {
  const b = base.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 36) || 'port'
  let name = b, i = 2
  while (taken.includes(name)) name = `${b}${i++}`
  return name
}

function typeOfInput(n: GraphNode, input: string, kinds: GraphKind[]): string {
  if (n.kind === GROUP) {
    const gin = (n.graph?.nodes ?? []).find((x) => x.kind === GROUP_IN)
    return ((gin?.props as { ports?: Record<string, string> } | undefined)?.ports ?? {})[input] ?? 'picture'
  }
  const k = kinds.find((x) => x.name === n.kind)
  return (input.startsWith('key:') ? k?.keyed : k?.inputs[input]) ?? 'picture'
}

/** A node of the record by its flat id (`group/inner` walks into the groups). */
export function nodeAt(graph: Graph | null, flat: string | null): GraphNode | null {
  if (!graph || !flat) return null
  let nodes = graph.nodes as GraphNode[]
  let found: GraphNode | null = null
  for (const part of flat.split('/')) {
    found = nodes.find((n) => n.id === part) ?? null
    if (!found) return null
    nodes = (found.graph?.nodes ?? []) as GraphNode[]
  }
  return found
}

/** The take a node shows and gives: the one picked while it is there (K3c: it holds), else the latest. */
export function shownTake(n: GraphNode | null) {
  if (!n?.takes.length) return undefined
  return n.picked != null && n.picked < n.takes.length ? n.takes[n.picked] : n.takes.at(-1)
}

/** The run's state from the plan: running, and how much there is to make (GPU minutes, CPU nodes). */
export function draftWork(plan: GraphPlan | null): { running: boolean; owed: number; minutes: number } {
  if (!plan) return { running: false, owed: 0, minutes: 0 }
  const owed = plan.nodes.filter((n) => n.state === 'owed' || n.state === 'stale').length
  return { running: plan.running, owed, minutes: Math.max(1, Math.round((plan.seconds ?? 0) / 60)) }
}

/** The open version's draft graph loaded into the store (and again when the version names another). */
export function useDraftOfShot(): string | null {
  const gid = useStory((st) => st.shotVersion()?.draft_graph_id ?? null)
  const key = useStory((st) => { const s = st.shot(), v = st.shotVersion(); return s && v ? `${s.id}/${v.id}` : null })
  useEffect(() => {
    void useDraft.getState().load(gid)
    const v = useStory.getState().shotVersion()
    // K3d/K3e: a shot made before Draft — its draft from what it made (the server picks the starter). D263: only a shot with a clip — a
    // still made in Clay is no draft yet (its own draft would hold the still and no guide); the starter tiles show
    if (!gid && key && v && v.clip_id && v.method !== 'speaking' && !migrated.has(key)) {
      migrated.add(key)
      void useDraft.getState().newDraft('own', true)
    }
  }, [gid, key])
  return gid
}

/** K4b: the open version's Post graph loaded into Post's store. */
export function usePostOfShot(): string | null {
  const gid = useStory((st) => st.shotVersion()?.post_graph_id ?? null)
  useEffect(() => { void usePost.getState().load(gid) }, [gid])
  return gid
}

/** D267 (proto04_UI 06, F4): Draft's centre shows the Windows view (D165) in place of the viewer — each character's window and head box,
 *  keyed by hand before its Animate figure node performs it; `clay.draft.windows` turns it on and off. */
export const useDraftWindows = create<{ on: boolean; set: (on: boolean) => void }>()((set) => ({ on: false, set: (on) => set({ on }) }))
