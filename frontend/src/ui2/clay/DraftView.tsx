// K3b (D210/D211, proto03 13): Clay's Draft — the shot version's draft graph read three ways at once (Q6): the stack in the left column (the
// graph as a list, bottom to top: each node's state, its takes, what it costs), the viewer (the picked node's latest take) and the node
// editor in the bottom area (@xyflow/react, typed sockets, columns by depth). One pick for all three. Editing is K3c: here a node is picked,
// the stale ones rendered (Render the stale ▶, the plan's minutes) and a run stopped.
import { Handle, Position, ReactFlow, Background, Controls, type Edge, type NodeProps } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useMemo } from 'react'
import { api } from '../../api/client'
import type { Graph, GraphPlan, GraphPlanNode } from '../../api/types'
import { CommandButton } from '../../frame/CommandButton'
import { kindLabel, layoutDraft, STATE_LABEL, type CardT } from './draftLayout'
import { draftWork, nodeAt, useDraft } from './draftStore'
import './draft.css'

const minutes = (s: number) => `≈ ${Math.max(1, Math.round(s / 60))} min`
function costOf(n: GraphPlanNode): string | null {
  if (!n.gpu || n.state === 'done') return null
  const s = Number((n.cost as { seconds?: number } | null | undefined)?.seconds ?? NaN)
  return Number.isFinite(s) ? minutes(s) : n.why ?? null
}

/** The stack: the plan's nodes bottom to top (the inputs at the foot, the draft's end on top), a group's nodes under its name. */
export function DraftStack() {
  const { graph, plan, kinds, selected, select, error } = useDraft()
  if (error) return <div className="w-empty">The draft could not be read: {error}</div>
  if (!graph || !plan) return <div className="w-empty">Reading the draft…</div>
  if (!plan.nodes.length) return <div className="w-empty" data-testid="draft-empty-graph">No nodes yet</div>
  const rows = [...plan.nodes].reverse()
  const groupOf = (id: string) => (id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : '')
  return (
    <div className="d-stack" data-testid="draft-stack" role="listbox" aria-label="the draft's nodes, bottom to top">
      {plan.problems.length > 0 && <div className="d-problems" data-testid="draft-problems">{plan.problems.map((p) => <div key={p}>{p}</div>)}</div>}
      {rows.map((n, i) => {
        const g = groupOf(n.id)
        const head = g && (i === 0 || groupOf(rows[i - 1].id) !== g) ? (nodeAt(graph, g)?.label ?? g) : null
        const cost = costOf(n)
        return [
          head && <div key={`g:${g}`} className="d-group" data-group={g}>{head}</div>,
          <button key={n.id} type="button" role="option" aria-selected={selected === n.id} className={`d-item ${n.state}${selected === n.id ? ' picked' : ''}${g ? ' inner' : ''}`}
            data-id={n.id} data-state={n.state} title={n.why ?? undefined} onClick={() => select(n.id)}>
            <span className="d-name">{n.label ?? kindLabel(kinds, n.kind)}</span>
            <span className="d-kind">{n.gpu ? 'GPU' : ''}</span>
            <span className={`badge ${n.state}`}>{STATE_LABEL[n.state] ?? n.state}</span>
            <span className="d-takes" data-takes={n.takes}>{n.takes ? `${n.takes} take${n.takes === 1 ? '' : 's'}` : ''}</span>
            {cost && <span className="d-cost">{cost}</span>}
          </button>,
        ]
      })}
    </div>
  )
}

/** The foot: Render the stale ▶ with what the plan says it costs, Stop while it runs. */
export function DraftFoot() {
  const plan = useDraft((x) => x.plan)
  const w = draftWork(plan)
  return (
    <div className="s-foot d-foot" data-testid="draft-foot">
      {w.running ? <><span className="hint" data-testid="draft-running">making {plan?.node ?? '…'}</span><CommandButton id="clay.draft.stop" text /></>
        : <CommandButton id="clay.draft.run" text label={w.owed ? `Render the stale ▶ · ${w.owed} node${w.owed === 1 ? '' : 's'}${plan?.seconds ? ` · ${minutes(plan.seconds)} on the GPU` : ''}` : 'Render the stale ▶'} />}
    </div>
  )
}

/** The picked node's latest take (or the draft's last node that has one). */
function Viewer({ graph, plan, selected }: { graph: Graph; plan: GraphPlan; selected: string | null }) {
  const id = selected ?? [...plan.nodes].reverse().find((n) => n.takes > 0)?.id ?? null
  const node = nodeAt(graph, id)
  const take = node?.takes.at(-1)
  const val = take ? Object.values(take.outputs)[0] : undefined
  let body
  if (!node) body = <div className="w-empty">Pick a node</div>
  else if (node.graph) body = <div className="w-empty">A group — its nodes are listed under its name</div>
  else if (!take || !val) body = <div className="w-empty">Not made yet</div>
  else if (val.asset_id && val.type === 'clip') body = <video key={val.asset_id} src={api.assetUrl(val.asset_id)} controls loop muted data-testid="draft-video" />
  else if (val.asset_id) body = <img src={api.thumbUrl(val.asset_id, 1024)} alt="" draggable={false} data-testid="draft-picture" />
  else body = <div className="w-empty">{val.type}: {val.paths.length} file{val.paths.length === 1 ? '' : 's'}</div>
  return (
    <div className="d-viewer" data-testid="draft-viewer" data-node={id ?? ''}>
      {body}
      {node && take && <div className="d-viewer-cap">{node.label ?? node.kind} · {node.takes.length} take{node.takes.length === 1 ? '' : 's'}{take.seconds ? ` · ${Math.round(take.seconds)} s` : ''}{take.seed != null ? ` · seed ${take.seed}` : ''}</div>}
    </div>
  )
}

function Card({ data }: NodeProps<CardT>) {
  const rows = Math.max(data.ins.length, data.outs.length, 1)
  return (
    <div className={`d-node ${data.state}${data.picked ? ' picked' : ''}${data.n.graph ? ' group' : ''}`} data-id={data.n.id} data-state={data.state} style={{ minHeight: 34 + rows * 18 }}>
      <div className="d-node-head"><span className="lbl">{data.label}</span><span className={`badge ${data.state}`}>{STATE_LABEL[data.state] ?? data.state}</span></div>
      {data.ins.map((k, i) => <div key={`i${k}`} className="d-sock in" style={{ top: 34 + i * 18 }}>{k}
        <Handle type="target" id={k} position={Position.Left} isConnectable={false} className={`t-${data.types[`i:${k}`] ?? 'any'}`} /></div>)}
      {data.outs.map((k, i) => <div key={`o${k}`} className="d-sock out" style={{ top: 34 + i * 18 }}>{k}
        <Handle type="source" id={k} position={Position.Right} isConnectable={false} className={`t-${data.types[`o:${k}`] ?? 'any'}`} /></div>)}
    </div>
  )
}
const nodeTypes = { draft: Card }

/** The node editor (reading): the draft's top level; a click picks the node (a group: its first node in the stack). */
export function DraftEditor() {
  const { graph, plan, kinds, selected, select } = useDraft()
  const { nodes, edges } = useMemo(() => graph && plan ? layoutDraft(graph, plan, kinds, selected) : { nodes: [], edges: [] }, [graph, plan, kinds, selected])
  if (!graph || !plan) return null
  return (
    <div className="d-editor" data-testid="draft-editor">
      <ReactFlow<CardT, Edge> nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView minZoom={0.15} maxZoom={1.6} nodesDraggable={false} nodesConnectable={false}
        deleteKeyCode={null} proOptions={{ hideAttribution: true }} onNodeClick={(_e, x) => select(x.data.n.graph ? (plan.nodes.find((p) => p.id.startsWith(`${x.id}/`))?.id ?? x.id) : x.id)}>
        <Background gap={24} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  )
}

/** The centre: the viewer above, the node editor in the bottom area. */
export function DraftCentre() {
  const { graph, plan, selected } = useDraft()
  if (!graph || !plan) return <div className="w-empty">Reading the draft…</div>
  return (
    <div className="d-centre" data-testid="clay-draft">
      <Viewer graph={graph} plan={plan} selected={selected} />
      <DraftEditor />
    </div>
  )
}
