// K3b (D210, proto03 13): Clay's Draft — the open shot version's draft graph (`ShotVersion.draft_graph_id`, the project's `graphs/<id>.json`),
// its plan (each node's state and what a GPU node not done costs, K2c), the kinds' catalogue (K3a) and the node picked — one pick for the
// stack and the node editor (Q6: both at once). A run is the server's (K2b): this store starts and stops it and follows `graph.updated`.
import { useEffect } from 'react'
import { create } from 'zustand'
import { http, unwrap } from '../../api/client'
import type { Graph, GraphKind, GraphNode, GraphPlan } from '../../api/types'
import { useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'

export interface DraftState {
  gid: string | null
  graph: Graph | null
  plan: GraphPlan | null
  kinds: GraphKind[]
  selected: string | null                       // a flat id (`group/inner` inside a group)
  error: string | null
  load: (gid: string | null) => Promise<void>
  refresh: () => Promise<void>
  select: (id: string | null) => void
  run: () => Promise<void>
  stop: () => Promise<void>
  newDraft: () => Promise<void>
  onGraphUpdated: (d: { id?: string; event?: string }) => void
}

let timer: ReturnType<typeof setTimeout> | null = null

const msg = (e: unknown) => String((e as { detail?: string })?.detail ?? (e as Error)?.message ?? e)

export const useDraft = create<DraftState>()((set, get) => ({
  gid: null, graph: null, plan: null, kinds: [], selected: null, error: null,
  load: async (gid) => {
    if (gid === get().gid && get().graph) return
    set({ gid, graph: null, plan: null, selected: null, error: null })
    if (!get().kinds.length) void unwrap(http.GET('/graphs/kinds')).then((kinds) => set({ kinds })).catch(() => undefined)
    if (gid) await get().refresh()
  },
  refresh: async () => {
    const gid = get().gid
    if (!gid) return
    try {
      const [graph, plan] = await Promise.all([unwrap(http.GET('/graphs/{gid}', { params: { path: { gid } } })), unwrap(http.GET('/graphs/{gid}/plan', { params: { path: { gid } } }))])
      if (get().gid !== gid) return                                            // the shot moved on meanwhile
      set({ graph, plan, error: null })
    } catch (e) { set({ error: msg(e) }) }
  },
  select: (id) => set({ selected: id }),
  run: async () => {
    const gid = get().gid
    if (!gid) return
    try { await unwrap(http.POST('/graphs/{gid}/run', { params: { path: { gid } } })); await get().refresh() } catch (e) { useSession.getState().toast(`Draft: ${msg(e)}`, 'error') }
  },
  stop: async () => {
    const gid = get().gid
    if (gid) { await unwrap(http.POST('/graphs/{gid}/stop', { params: { path: { gid } } })).catch(() => undefined); await get().refresh() }
  },
  newDraft: async () => {
    const st = useStory.getState(), s = st.shot(), v = st.shotVersion()
    if (!s || !v) return
    try {
      const shot = await unwrap(http.POST('/story/shots/{sid}/versions/{vid}/draft', { params: { path: { sid: s.id, vid: v.id } }, body: {} }))
      await st.loadShots()
      const gid = shot.versions.find((x) => x.id === v.id)?.draft_graph_id ?? null
      await get().load(gid)
    } catch (e) { useSession.getState().toast(`New draft: ${msg(e)}`, 'error') }
  },
  onGraphUpdated: (d) => {
    if (!d.id || d.id !== get().gid) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => { timer = null; void get().refresh() }, 120)          // a run's events come in bursts: one fetch for them
  },
}))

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

/** The run's state from the plan: running, and how much there is to make (GPU minutes, CPU nodes). */
export function draftWork(plan: GraphPlan | null): { running: boolean; owed: number; minutes: number } {
  if (!plan) return { running: false, owed: 0, minutes: 0 }
  const owed = plan.nodes.filter((n) => n.state === 'owed' || n.state === 'stale').length
  return { running: plan.running, owed, minutes: Math.max(1, Math.round((plan.seconds ?? 0) / 60)) }
}

/** The open version's draft graph loaded into the store (and again when the version names another). */
export function useDraftOfShot(): string | null {
  const gid = useStory((st) => st.shotVersion()?.draft_graph_id ?? null)
  useEffect(() => { void useDraft.getState().load(gid) }, [gid])
  return gid
}
