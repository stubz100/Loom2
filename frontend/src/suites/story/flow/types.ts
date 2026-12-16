// 17 §3d (D85): the Flow's node vocabulary, shared by the canvas, the panel and the Inspector (a leaf module: no components).
import type { FlowNode } from '../../../api/types'

export const NODE_LABEL: Record<FlowNode['type'], string> = { start: 'Start', hub: 'Hub', choice: 'Choice', condition: 'Condition', action: 'Action', shot: 'Shot', jump: 'Jump', comment: 'Note' }
/** U2 (D157, G5): one Shot node — a Shot with words to speak is what a Dialogue node was (voicing, lip-sync, its speakers, the board's Lines). */
export const hasLines = (n: Pick<FlowNode, 'type' | 'lines'> | null | undefined): boolean => !!n && n.type === 'shot' && n.lines.some((l) => l.text.trim())
export const NODE_TYPES = Object.keys(NODE_LABEL) as FlowNode['type'][]
/** K116: which nodes the canvas shows selected — its own selection (several: a Ctrl-click, a Shift-drag) while that holds the Story store's
 *  node; else the store's node alone (picked in the outline, by its shot, or none). The store keeps one node, and every rebuild of the
 *  canvas's nodes made it the only one selected. */
export function canvasSelection(own: ReadonlySet<string>, nodeId: string | null): (id: string) => boolean {
  return nodeId && own.has(nodeId) ? (id) => own.has(id) : (id) => id === nodeId
}
/** The Flow's node in step with the open shot: the shot's own node once the Flow holds it; a node of another shot never stays picked
 *  (the canvas would announce it and open that shot again — the e2e race *Shots in the new shell*); a node with no shot (a Choice, a
 *  note) picked by hand stays. `undefined`: leave the store's node as it is. */
export function nodeForShot(cur: string | null, shot: { id: string; owner_node?: string | null } | undefined,
  nodes: Record<string, Pick<FlowNode, 'shot_id'>>): string | null | undefined {
  if (!shot) return undefined
  if (shot.owner_node && nodes[shot.owner_node]) return cur === shot.owner_node ? undefined : shot.owner_node
  const n = cur ? nodes[cur] : undefined
  return n?.shot_id && n.shot_id !== shot.id ? null : undefined
}
