// RS4 (D197 Q4, proto02 01 §5.1): the shot rail — the Flow's shots as a thin graph across the top of Clay. The route's shots in its order,
// a branch drawn as a fork: a choice or a condition is a small unlabelled diamond, each of its ways after the first on a lane of its own; the
// other nodes (the start, hubs, actions, jumps, comments) are passed through. A shot reached twice is placed once and linked again. Shots not
// on a route follow on the first lane, unlinked. Pure: clay.test.ts.
import type { FlowGraph, FlowNode, Shot, ShotVersion } from '../../api/types'
import { madeOrder } from '../../suites/story/board'

export type RailState = 'none' | 'scene' | 'animatic' | 'processed' | 'final'
export interface RailItem { id: string; kind: 'shot' | 'logic'; col: number; row: number; shot?: Shot; loose?: boolean }
export interface RailLink { from: string; to: string }
export interface RailLayout { items: RailItem[]; links: RailLink[]; cols: number; rows: number }

/** A shot's one state dot (01 §5.1): scene · animatic · processed · final — the furthest its current version has come. */
export function railState(v: Pick<ShotVersion, 'state' | 'clip_id' | 'stage_id'> & { animatic?: { asset_id?: string | null } | null } | undefined): RailState {
  if (!v) return 'none'
  if (v.state === 'final') return 'final'
  if (v.clip_id) return 'processed'
  if (v.animatic?.asset_id) return 'animatic'
  return v.stage_id ? 'scene' : 'none'
}

const LOGIC = new Set(['choice', 'condition'])

export function railLayout(graph: Pick<FlowGraph, 'start' | 'edges'> | null, nodes: Record<string, FlowNode>, shots: Shot[]): RailLayout {
  const byShot = new Map(shots.map((s) => [s.id, s]))
  const pos = new Map<string, RailItem>(), passed = new Set<string>(), placedShots = new Set<string>()
  const links: RailLink[] = []
  let rows = 1
  const rank = (n: FlowNode, port: string): number => {
    if (port === 'out' || port === 'then') return 0
    if (port === 'else') return 1
    const i = n.options.findIndex((o) => `opt:${o.id}` === port)
    return i < 0 ? 99 : i
  }
  const nexts = (n: FlowNode): string[] => {
    const outs = (graph?.edges ?? []).filter((e) => e.from === n.id).sort((a, b) => rank(n, a.port) - rank(n, b.port)).map((e) => e.to)
    if (n.type === 'jump' && n.target) outs.push(n.target)
    return outs
  }
  /** The drawn nodes first reached from a passed-through one (placed already: the walk that passed it placed them). */
  const firstDrawn = (id: string, seen: Set<string>): string[] => {
    if (seen.has(id)) return []
    seen.add(id)
    if (pos.has(id)) return [id]
    const n = nodes[id]
    return n ? nexts(n).flatMap((to) => firstDrawn(to, seen)) : []
  }
  const link = (from: string | null, to: string) => { if (from && from !== to && !links.some((l) => l.from === from && l.to === to)) links.push({ from, to }) }
  const visit = (id: string, col: number, row: number, prev: string | null): void => {
    if (pos.has(id)) { link(prev, id); return }                                   // a merge, or a loop back
    const n = nodes[id]
    if (!n) return
    const s = n.type === 'shot' && n.shot_id ? byShot.get(n.shot_id) : undefined
    const drawn = (s && !placedShots.has(s.id)) || LOGIC.has(n.type)
    if (drawn) {
      pos.set(id, { id, kind: s ? 'shot' : 'logic', col, row, ...(s ? { shot: s } : {}) })
      if (s) placedShots.add(s.id)
      link(prev, id)
      prev = id; col += 1
    } else {
      if (passed.has(id)) { for (const to of firstDrawn(id, new Set())) link(prev, to); return }   // a merge through a hub: linked on to what follows it
      passed.add(id)
    }
    const outs = nexts(n)
    outs.forEach((to, i) => {
      if (i === 0) { visit(to, col, row, prev); return }
      if (pos.has(to)) { link(prev, to); return }                                 // a way that joins a shot already placed draws no lane
      visit(to, col, rows++, prev)
    })
  }
  if (graph?.start) visit(graph.start, 0, 0, null)
  let cols = Math.max(0, ...[...pos.values()].map((x) => x.col + 1))
  for (const s of madeOrder(shots)) {                                             // not on a route: after the route on the first lane, in the order made (JF6, J37)
    if (placedShots.has(s.id) || !s.owner_node || !nodes[s.owner_node]) continue
    pos.set(s.owner_node, { id: s.owner_node, kind: 'shot', col: cols++, row: 0, shot: s, loose: true })
  }
  return { items: [...pos.values()], links, cols, rows }
}
