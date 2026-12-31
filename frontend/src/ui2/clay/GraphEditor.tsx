// K3b/K3c (D210): the node editor — the cards of one level of a graph and the wires between them, drawn with @xyflow/react. Draft and Post of
// today's loom2 have it under their viewer (DraftView.tsx); the new version's Shot room shows a shot's steps with it (D304, studio/ShotGraph.tsx).
import { Background, Controls, Handle, Position, ReactFlow, ReactFlowProvider, applyNodeChanges, useReactFlow, type Connection, type Edge, type NodeChange, type NodeProps, type OnConnectEnd } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from '../../api/client'
import type { Graph, GraphPlan } from '../../api/types'
import { CommandButton } from '../../frame/CommandButton'
import { say } from '../../frame/say'
import { edgeMenu, nodeMenu, openAddMenu, paneMenu, setToFlow } from './draftMenus'
import { layoutDraft, levelOf, wireOk, type CardT } from './draftLayout'
import { useG } from './draftStore'
import './graphCommands'
import { HereCtx, socketWord, stepState } from './graphWords'
import './draft.css'

function Card({ data }: NodeProps<CardT>) {
  const rows = Math.max(data.ins.length, data.outs.length, 1)
  const src = data.n.source
  const item = useG()((s) => (src ? s.library.find((x) => x.id === src.library_id) : undefined))
  const newer = !!src && !!item && item.revision > src.revision                                // K8b: the Library item moved on since this copy
  const own = useContext(HereCtx), seen = own?.pictures(data.n) ?? []
  return (
    <div className={`d-node ${data.state}${data.picked ? ' picked' : ''}${data.n.graph ? ' group' : ''}`} data-id={data.n.id} data-state={data.state} style={{ minHeight: 34 + rows * 18 }}
      title={data.n.graph ? 'a group — double-click to open it' : undefined} data-kind={data.n.kind}>
      <div className="d-node-head"><span className="lbl">{own?.name(data.n) ?? data.label}</span>{src && <span className={`d-lib${newer ? ' newer' : ''}`} data-library={src.library_id}
        title={!item ? 'a copy of a Library item that was taken out' : newer ? `a copy of “${item.name}” — the Library's is newer: right-click › Copy again from the Library` : `a copy of “${item.name}” from the Library`}>{newer ? 'lib ●' : 'lib'}</span>}{data.held && <span className="d-held" title="a take is held">held</span>}<span className={`badge ${data.state}`}>{stepState(data.state)}</span></div>
      {data.ins.map((k, i) => <div key={`i${k}`} className="d-sock in" style={{ top: 34 + i * 18 }}>{socketWord(k, data.types[`i:${k}`] ?? 'any', 'in')}
        <Handle type="target" id={k} position={Position.Left} className={`t-${data.types[`i:${k}`] ?? 'any'}`} /></div>)}
      {data.outs.map((k, i) => <div key={`o${k}`} className="d-sock out" style={{ top: 34 + i * 18 }}>{socketWord(k, data.types[`o:${k}`] ?? 'any', 'out')}
        <Handle type="source" id={k} position={Position.Right} className={`t-${data.types[`o:${k}`] ?? 'any'}`} /></div>)}
      {seen.length > 0 && <div className="d-seen" style={{ marginTop: 16 + rows * 18 }}>{seen.map((id, i) => <img key={i} src={api.thumbUrl(id, 256)} alt="" draggable={false} />)}</div>}
    </div>
  )
}
const nodeTypes = { draft: Card }

function Editor({ graph, plan, apart, open }: { graph: Graph; plan: GraphPlan; apart?: [number, number]; open?: (flat: string) => void }) {
  const { kinds, selected, path, chosen, select, connect, openGroup, setChosen, setTarget, target, edit } = useG()()
  const rf = useReactFlow(), own = !!useContext(HereCtx)
  useEffect(() => { setToFlow((p) => rf.screenToFlowPosition(p)); return () => setToFlow(null) }, [rf])
  const laid = useMemo(() => layoutDraft(graph, plan, kinds, selected, path, apart), [graph, plan, kinds, selected, path, apart])
  const [nodes, setNodes] = useState<CardT[]>(laid.nodes)
  useEffect(() => {                                                                   // the record moved: its places, the choice kept
    setNodes((prev) => laid.nodes.map((n) => { const p = prev.find((x) => x.id === n.id); return p ? { ...n, selected: p.selected, measured: p.measured } : n }))   // eslint-disable-line react-hooks/set-state-in-effect -- the record is the source; drags are local until dropped. Kept measured: a node not yet measured is hidden (a double-click's second press would miss it)
  }, [laid])
  // the new version has one picked step: whatever was picked elsewhere (the list at the left, a step just added) is what is marked here, unless it is one of several
  useEffect(() => { if (own && selected) setNodes((ns) => (ns.some((n) => n.data.flat === selected && !n.selected) ? ns.map((n) => ({ ...n, selected: n.data.flat === selected })) : ns)) }, [own, selected])   // eslint-disable-line react-hooks/set-state-in-effect -- React Flow keeps its own marks
  const line = target?.edge, edges = useMemo(() => laid.edges.map((e) => (line && e.target === line.node && e.targetHandle === line.input ? { ...e, selected: true } : e)), [laid, line])   // the line that was clicked
  const ids = laid.nodes.map((n) => n.id).join(' ')
  useEffect(() => { const t = setTimeout(() => void rf.fitView({ padding: 0.2 }), 80); return () => clearTimeout(t) }, [ids, rf])   // a node added or removed: all of them in view, once measured
  const typeOf = (id: string | null, handle: string | null | undefined, side: 'i' | 'o') => nodes.find((n) => n.id === id)?.data.types[`${side}:${handle}`]
  const valid = (c: Connection | Edge) => c.source !== c.target && wireOk(typeOf(c.source, c.sourceHandle, 'o'), typeOf(c.target, c.targetHandle, 'i'))
  const onConnectEnd: OnConnectEnd = (event, state) => {
    if (state.isValid || state.toNode || !state.fromHandle?.id) return                // a wire dropped on empty space: the kinds it fits
    const from = state.fromHandle, side = from.type === 'source' ? 'o' : 'i'
    const type = typeOf(from.nodeId, from.id, side)
    if (!type || type === 'any') return
    const pt = 'changedTouches' in event ? event.changedTouches[0] : event
    openAddMenu({ clientX: pt.clientX, clientY: pt.clientY }, { node: from.nodeId, socket: from.id!, from: side === 'o' ? 'out' : 'in', type })
  }
  return (
    <ReactFlow<CardT, Edge> nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView minZoom={0.15} maxZoom={1.6} deleteKeyCode={null} multiSelectionKeyCode="Shift" zoomOnDoubleClick={false}
      proOptions={{ hideAttribution: true }} isValidConnection={valid} onConnect={(c) => void connect(c.source, c.sourceHandle ?? 'out', c.target, c.targetHandle ?? '')}
      onConnectEnd={onConnectEnd} onNodesChange={(ch: NodeChange<CardT>[]) => setNodes((ns) => applyNodeChanges(ch, ns))}
      onSelectionChange={({ nodes: sel }) => setChosen(sel.map((n) => n.id).sort())}
      onNodeDragStop={(_e, _n, dragged) => void edit((level) => { for (const x of dragged) { const m = level.find((y) => y.id === x.id); if (m) m.at = [Math.round(x.position.x), Math.round(x.position.y)] } })}
      onNodeClick={(e, n) => { if (!own || !e.shiftKey) select(n.data.flat) }} onNodeDoubleClick={(_e, n) => { if (n.data.n.graph) openGroup(n.id); else open?.(n.data.flat) }}
      onNodeContextMenu={(e, n) => nodeMenu(e, n.data.flat, !!n.data.n.graph)} onEdgeContextMenu={(e, x) => edgeMenu(e, x.target, x.targetHandle ?? '')}
      onEdgeClick={(_e, x) => setTarget({ edge: { node: x.target, input: x.targetHandle ?? '' } })} onPaneClick={() => setTarget(null)}
      onPaneContextMenu={(e) => paneMenu(e)} data-chosen={chosen.length}>
      <Background gap={24} />
      <Controls showInteractive={false} aria-label={say('Control Panel', 'larger, smaller, all of it')} />
    </ReactFlow>
  )
}

/** The node editor: the path of groups opened (each a way back), the level's commands, the level's nodes. `above`: what this graph stands in;
 *  `apart`: how far from one another cards without a place of their own are put; `open`: what a double click on a step does. */
export function DraftEditor({ above, apart, open }: { above?: ReactNode; apart?: [number, number]; open?: (flat: string) => void }) {
  const { graph, plan, path, up, role } = useG()()
  if (!graph || !plan) return null
  const names = path.map((_, i) => levelOf(graph, path.slice(0, i)).find((n) => n.id === path[i])?.label ?? path[i])
  return (
    <div className="d-editor" data-testid="draft-editor" data-path={path.join('/')}>
      <div className="d-editor-bar">
        <nav className="d-crumbs" aria-label="the groups opened">
          {above}{/* K6b: the episode and the shot first */}
          <button type="button" className="link" data-crumb="graph" title={graph.name} disabled={!path.length} onClick={() => up(0)}>{role === 'post' ? 'Post' : role === 'shot' ? 'The shot' : 'Draft'}</button>
          {names.map((n, i) => <span key={path[i]}> ▸ <button type="button" className="link" data-crumb={path[i]} disabled={i === path.length - 1} onClick={() => up(i + 1)}>{n}</button></span>)}
        </nav>
        <CommandButton id="clay.draft.add" text label={say('Add ▾', 'Add a step ▾')} /><CommandButton id="clay.draft.group" text /><CommandButton id="clay.draft.up" text />
      </div>
      <div className="d-flow"><ReactFlowProvider key={path.join('/')}><Editor graph={graph} plan={plan} apart={apart} open={open} /></ReactFlowProvider></div>
    </div>
  )
}
