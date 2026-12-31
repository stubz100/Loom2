// K3b/K3c (D210, proto03 13): the node editor's view of a draft graph — one level of the record (the top, or a group opened) as cards, at
// their kept places or in columns by depth; each node's sockets and their types (a kind's, a group's ports, a group's own input and output);
// a group's state the worst of its nodes'; which wires may be drawn (a type feeds the types it can: a clip is also frames).
import { MARKS } from '../../frame/marks'
import { say } from '../../frame/say'
import type { Edge, Node } from '@xyflow/react'
import type { Graph, GraphKind, GraphNode, GraphPlan } from '../../api/types'

export const STATE_LABEL: Record<string, string> = Object.fromEntries((['done', 'stale', 'owed', 'running', 'waits'] as const).map((k) => [k, MARKS[k].word]))   // WF18: frame/marks.ts
const RANK: Record<string, number> = { done: 0, stale: 1, owed: 2, waits: 3, running: 4 }
export const GROUP = 'group', GROUP_IN = 'group_input', GROUP_OUT = 'group_output'
const STRUCTURE_LABEL = (kind: string): string | undefined => (kind === GROUP ? 'Group' : kind === GROUP_IN ? say('Group input', 'What comes in') : kind === GROUP_OUT ? say('Group output', 'What goes out') : undefined)

/** What an output of a type can feed (orchestrator/loom2/nodegraph/model.py FEEDS). */
export const FEEDS: Record<string, string[]> = { frames: ['frames'], picture: ['picture'], clip: ['clip', 'frames'], mask: ['mask'] }
export const feeds = (have: string | undefined, want: string | undefined) => !!have && !!want && (FEEDS[have] ?? []).includes(want)
/** A wire may be drawn: the types agree, or one end is a group's port (typed by what it is wired to). */
export const wireOk = (have: string | undefined, want: string | undefined) => have === 'any' || want === 'any' || feeds(have, want)
/** A group input's or output's free socket: a wire drawn from or to it makes a new port. */
export const NEW_PORT = '+'

export const kindLabel = (kinds: GraphKind[], kind: string) => STRUCTURE_LABEL(kind) ?? kinds.find((k) => k.name === kind)?.label ?? kind.replace(/_/g, ' ')

/** The nodes of the level at `path` (group ids from the top) — the record's own list. */
export function levelOf(graph: Graph, path: readonly string[]): GraphNode[] {
  let nodes = graph.nodes as GraphNode[]
  for (const id of path) {
    const g = nodes.find((n) => n.id === id)
    if (!g?.graph) return []
    nodes = g.graph.nodes as GraphNode[]
  }
  return nodes
}

const portsOf = (n: GraphNode | undefined): Record<string, string> => ((n?.props as { ports?: Record<string, string> } | undefined)?.ports ?? {})

/** A node's sockets, in order, with their types: its kind's (and the inputs wired by name), a group's ports, a group input's / output's. */
export function socketsOf(n: GraphNode, kinds: GraphKind[], usedOuts: readonly string[] = []): { ins: [string, string][]; outs: [string, string][] } {
  if (n.kind === GROUP_IN) return { ins: [], outs: [...Object.entries(portsOf(n)), [NEW_PORT, 'any']] }               // + : a wire from it makes a port
  if (n.kind === GROUP_OUT) return { ins: [...Object.keys(n.inputs).map((k): [string, string] => [k, 'any']), [NEW_PORT, 'any']], outs: [] }
  if (n.kind === GROUP) {
    const inner = (n.graph?.nodes ?? []) as GraphNode[]
    const gout = inner.find((x) => x.kind === GROUP_OUT)
    return { ins: Object.entries(portsOf(inner.find((x) => x.kind === GROUP_IN))), outs: Object.keys(gout?.inputs ?? {}).map((k) => [k, 'any']) }
  }
  const k = kinds.find((x) => x.name === n.kind)
  const ins: [string, string][] = Object.entries(k?.inputs ?? {})
  for (const name of Object.keys(n.inputs)) if (!ins.some(([x]) => x === name)) ins.push([name, name.startsWith('key:') ? (k?.keyed ?? 'any') : 'any'])
  const outs: [string, string][] = Object.entries(k?.outputs ?? {})
  for (const name of usedOuts) if (!outs.some(([x]) => x === name)) outs.push([name, 'any'])
  return { ins, outs }
}

export type CardData = { n: GraphNode; flat: string; label: string; state: string; ins: string[]; outs: string[]; types: Record<string, string>; picked: boolean; held: boolean }
export type CardT = Node<CardData, 'draft'>

/** One level of the record as cards — at their kept places, else in columns by depth — and its wires; `picked` is a flat id. */
export function layoutDraft(graph: Graph, plan: GraphPlan, kinds: GraphKind[], picked: string | null, path: readonly string[] = [], apart: readonly [number, number] = [240, 130]): { nodes: CardT[]; edges: Edge[] } {
  const top = levelOf(graph, path)
  const prefix = path.length ? `${path.join('/')}/` : ''
  const byId = new Map(top.map((n) => [n.id, n]))
  const depth = new Map<string, number>()
  const dep = (n: GraphNode, seen: Set<string> = new Set()): number => {
    const known = depth.get(n.id)
    if (known !== undefined) return known
    if (seen.has(n.id)) return 0
    seen.add(n.id)
    const d = Math.max(-1, ...Object.values(n.inputs).map((r) => { const m = byId.get(r.node); return m ? dep(m, seen) : -1 })) + 1
    depth.set(n.id, d)
    return d
  }
  const outsUsed = new Map<string, Set<string>>()
  for (const n of top) for (const r of Object.values(n.inputs)) { if (!outsUsed.has(r.node)) outsUsed.set(r.node, new Set()); outsUsed.get(r.node)!.add(r.out) }
  const stateOf = (id: string) => {
    const own = plan.nodes.find((p) => p.id === prefix + id)
    if (own) return own.state
    const inner = plan.nodes.filter((p) => p.id.startsWith(`${prefix}${id}/`))
    if (!inner.length) return byId.get(id)?.kind === GROUP_IN || byId.get(id)?.kind === GROUP_OUT ? 'done' : 'owed'
    return inner.reduce((s, p) => (RANK[p.state] ?? 0) > (RANK[s] ?? 0) ? p.state : s, 'done')
  }
  const col = new Map<number, number>()
  const nodes = top.map((n): CardT => {
    const s = socketsOf(n, kinds, [...(outsUsed.get(n.id) ?? [])])
    const types: Record<string, string> = {}
    for (const [k, t] of s.ins) types[`i:${k}`] = t
    for (const [k, t] of s.outs) types[`o:${k}`] = t
    const d = dep(n), row = col.get(d) ?? 0
    col.set(d, row + 1)
    const flat = prefix + n.id
    const at = n.at && n.at.length === 2 ? { x: n.at[0], y: n.at[1] } : { x: d * apart[0], y: row * apart[1] }
    return { id: n.id, type: 'draft', position: at,
      data: { n, flat, label: n.label ?? kindLabel(kinds, n.kind), state: stateOf(n.id), ins: s.ins.map(([k]) => k), outs: s.outs.map(([k]) => k), types,
        picked: picked === flat || !!picked?.startsWith(`${flat}/`), held: n.picked != null && n.picked < n.takes.length } }
  })
  const edges: Edge[] = top.flatMap((n) => Object.entries(n.inputs).filter(([, r]) => byId.has(r.node)).map(([inp, r]) => ({
    id: `${r.node}.${r.out}>${n.id}.${inp}`, source: r.node, sourceHandle: r.out, target: n.id, targetHandle: inp, type: 'smoothstep',
    data: { input: inp }, animated: stateOf(n.id) === 'running' })))
  return { nodes, edges }
}

/** The kinds a new node may be when a wire of `type` is dropped on the pane: from an output (`from: 'out'`) the kinds with an input it
 *  feeds, from an input the kinds with an output that feeds it; with no wire, every kind. */
export function kindsFor(kinds: GraphKind[], wire?: { from: 'out' | 'in'; type: string }): { kind: GraphKind; socket: string | null }[] {
  if (!wire) return kinds.map((kind) => ({ kind, socket: null }))
  return kinds.flatMap((kind) => {
    const socket = wire.from === 'out'
      ? Object.entries(kind.inputs).find(([, t]) => feeds(wire.type, t))?.[0]
      : Object.entries(kind.outputs).find(([, t]) => feeds(t, wire.type))?.[0]
    return socket ? [{ kind, socket }] : []
  })
}

/** A free id for a new node at a level, from its kind (`picture_to_clip`, `picture_to_clip2` …). */
export function freeId(nodes: readonly GraphNode[], kind: string): string {
  const base = kind.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 36) || 'n'
  const taken = new Set(nodes.map((n) => n.id))
  let id = base, i = 2
  while (taken.has(id)) id = `${base}${i++}`
  return id
}
