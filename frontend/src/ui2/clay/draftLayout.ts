// K3b (D210, proto03 13): the node editor's layout of a draft graph — the record's top level as cards in columns by depth, typed sockets
// (the kind's and the wired ones), a group's state the worst of its nodes', the pick shared with the stack.
import type { Edge, Node } from '@xyflow/react'
import type { Graph, GraphKind, GraphNode, GraphPlan } from '../../api/types'

export const STATE_LABEL: Record<string, string> = { done: 'made', stale: 'stale', owed: 'not made', running: 'making' }
const RANK: Record<string, number> = { done: 0, stale: 1, owed: 2, running: 3 }

export const kindLabel = (kinds: GraphKind[], kind: string) => kinds.find((k) => k.name === kind)?.label ?? kind.replace(/_/g, ' ')

export type CardData = { n: GraphNode; label: string; state: string; ins: string[]; outs: string[]; types: Record<string, string>; picked: boolean }
export type CardT = Node<CardData, 'draft'>

/** The record's top level as cards in columns by depth; a group's state is the worst of its nodes'. */
export function layoutDraft(graph: Graph, plan: GraphPlan, kinds: GraphKind[], picked: string | null): { nodes: CardT[]; edges: Edge[] } {
  const top = graph.nodes as GraphNode[]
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
    const own = plan.nodes.find((p) => p.id === id)
    if (own) return own.state
    const inner = plan.nodes.filter((p) => p.id.startsWith(`${id}/`))
    return inner.reduce((s, p) => (RANK[p.state] ?? 0) > (RANK[s] ?? 0) ? p.state : s, 'done')
  }
  const col = new Map<number, number>()
  const nodes = top.map((n): CardT => {
    const k = kinds.find((x) => x.name === n.kind)
    const ins = [...new Set([...Object.keys(k?.inputs ?? {}), ...Object.keys(n.inputs)])]
    const outs = [...new Set([...Object.keys(k?.outputs ?? {}), ...(outsUsed.get(n.id) ?? [])])]
    const types: Record<string, string> = {}
    for (const [s, t] of Object.entries(k?.inputs ?? {})) types[`i:${s}`] = t
    for (const [s, t] of Object.entries(k?.outputs ?? {})) types[`o:${s}`] = t
    const d = dep(n), row = col.get(d) ?? 0
    col.set(d, row + 1)
    return { id: n.id, type: 'draft', position: { x: d * 240, y: row * 130 }, draggable: false, connectable: false,
      data: { n, label: n.label ?? kindLabel(kinds, n.kind), state: stateOf(n.id), ins, outs, types, picked: picked === n.id || !!picked?.startsWith(`${n.id}/`) } }
  })
  const edges: Edge[] = top.flatMap((n) => Object.entries(n.inputs).filter(([, r]) => byId.has(r.node)).map(([inp, r]) => ({
    id: `${r.node}.${r.out}>${n.id}.${inp}`, source: r.node, sourceHandle: r.out, target: n.id, targetHandle: inp, type: 'smoothstep', animated: stateOf(n.id) === 'running' })))
  return { nodes, edges }
}

