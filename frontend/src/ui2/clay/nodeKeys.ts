// K7d (proto03 17 §2.3): keys on a Draft or Post node's properties — only where its kind declares the property `keyable` (the server's
// declaration, `/graphs/kinds`: a compositing node's softness or growth, made per frame on the CPU); an AI node's are not until its model
// takes them per frame (T8: what is shown is what runs). A node's keys are `node.keys[prop]`, frames of the sequence it makes (0 the first),
// read between keys as Clay's are (propKeys.valueAt: linear, ease, hold).
import type { GraphKind, GraphNode } from '../../api/types'
import { valueAt, type PropEase, type PropKey } from '../../suites/stage/propKeys'

export type NodeKeys = Record<string, PropKey[]>
export const keysOf = (n: Pick<GraphNode, 'keys'> | null | undefined): NodeKeys => ((n?.keys ?? {}) as NodeKeys)

/** The node's property is declared keyable by its kind. */
export const isKeyable = (kinds: readonly GraphKind[], kind: string, prop: string): boolean =>
  !!kinds.find((k) => k.name === kind)?.props.some((d) => d.key === prop && d.keyable)

/** Why a property cannot be keyed (the greyed Key it here's reason), or null when it can. */
export function whyNotKeyable(kinds: readonly GraphKind[], kind: string, prop: string): string | null {
  if (isKeyable(kinds, kind, prop)) return null
  const k = kinds.find((x) => x.name === kind)
  const can = k?.props.filter((d) => d.keyable).map((d) => d.label) ?? []
  if (k?.gpu) return `${k.label} makes its frames in one job that takes one value — its settings are keyable once its model takes them per frame`
  return can.length ? `only ${can.join(', ')} vary over the frames here` : `${k?.label ?? kind} takes one value for all its frames`
}

/** The value a property has at a frame: its keys' there, else what is set (or the declared default). */
export function nodeValueAt(n: GraphNode, prop: string, frame: number, fallback: unknown): unknown {
  const ks = keysOf(n)[prop]
  return ks?.length ? valueAt(ks, frame, 'number') : fallback
}

/** A key written into the node in place (an edit's copy): the same frame replaced; a new key eases like its lane's others. */
export function putKey(n: GraphNode, prop: string, frame: number, value: number): void {
  const keys = { ...keysOf(n) }
  const lane = (keys[prop] ?? []).filter((k) => k.frame !== frame)
  const ease: PropEase = keys[prop]?.find((k) => k.frame === frame)?.ease ?? keys[prop]?.[0]?.ease ?? 'ease'
  keys[prop] = [...lane, { frame, value, ease }].sort((a, b) => a.frame - b.frame)
  n.keys = keys as GraphNode['keys']
}

/** The key at a frame taken out in place; a lane left empty goes. */
export function dropKey(n: GraphNode, prop: string, frame: number): void {
  const keys = { ...keysOf(n) }
  const lane = (keys[prop] ?? []).filter((k) => k.frame !== frame)
  if (lane.length) keys[prop] = lane; else delete keys[prop]
  n.keys = keys as GraphNode['keys']
}

/** How many frames the node's keys run over: what it made last, else what feeds it made, else 49 (a Draft clip's two seconds). */
export function framesOf(n: GraphNode, nodes: readonly GraphNode[]): number {
  const count = (x: GraphNode | undefined) => { const v = x?.takes.at(-1)?.outputs; const o = v ? Object.values(v)[0] : undefined; return o ? (o.paths.length || Number((o.meta as { frames?: number })?.frames ?? 0)) : 0 }
  const own = count(n)
  if (own > 1) return own
  for (const r of Object.values(n.inputs)) { const c = count(nodes.find((x) => x.id === r.node)); if (c > 1) return c }
  return 49
}
