// K6a (D211, proto03 16 §2): the Shot level in the node editor — the shot's five parts as nodes on fixed places, wired as the shot is made
// (Scene → Draft → Post → Output, Lines → Post); a part shows its state, a short line and its picture. A double-click opens where the part is
// made (16 §2.2); the bar's breadcrumb goes back to the episode. The Inspector shows the picked part's facts and its verbs.
import { Background, Controls, Handle, Position, ReactFlow, ReactFlowProvider, applyNodeChanges, type Edge, type Node, type NodeChange, type NodeProps } from '@xyflow/react'
import { MARKS } from '../../frame/marks'
import '@xyflow/react/dist/style.css'
import { useEffect, useMemo, useState } from 'react'
import { api } from '../../api/client'
import { CommandButton } from '../../frame/CommandButton'
import { showMenu } from '../../frame/ContextMenu'
import { runCommand } from '../../frame/commands'
import { useSession } from '../../store/session'
import { openPart } from './levelCommands'
import { OPENS, useLevel, type LevelNode, type PartId } from './levelStore'
import './levels.css'

const PLACE: Record<PartId, [number, number]> = { scene: [0, 0], lines: [0, 220], draft: [260, 0], post: [520, 100], output: [780, 100] }
const STATE: Record<string, string> = Object.fromEntries(Object.entries(MARKS).map(([k, v]) => [k, v.word]))   // WF18: frame/marks.ts
const INS: Partial<Record<PartId, string[]>> = { draft: ['scene'], post: ['draft', 'lines'], output: ['post'] }

type PartT = Node<{ n: LevelNode; picked: boolean }, 'part'>

function Part({ data }: NodeProps<PartT>) {
  const { n, picked } = data
  const ins = INS[n.id] ?? []
  return (
    <div className={`lv-node ${n.state}${picked ? ' picked' : ''}`} data-part={n.id} data-state={n.state} title={`${n.label} — double-click: ${OPENS[n.id]}`}>
      <div className="lv-head"><span className="lbl">{n.label}</span><span className={`badge ${n.state}`}>{STATE[n.state] ?? n.state}</span></div>
      <div className="lv-thumb">{n.thumb ? <img src={api.thumbUrl(n.thumb, 256)} alt="" draggable={false} /> : <span>{n.id === 'lines' ? '“ ”' : '—'}</span>}</div>
      <div className="lv-line" data-line>{n.line}</div>
      {ins.map((k, i) => <Handle key={k} type="target" id={k} position={Position.Left} style={{ top: 40 + i * 22 }} />)}
      {n.id !== 'output' && <Handle type="source" id="out" position={Position.Right} />}
    </div>
  )
}
const nodeTypes = { part: Part }

/** The bar every level shares: the breadcrumb (the episode first; each crumb a way back) and the level's commands. */
export function LevelBar({ crumbs, left, children, testid = 'level-bar' }: { crumbs: { label: string; go?: () => void }[]; left?: React.ReactNode; children?: React.ReactNode; testid?: string }) {
  return (
    <div className="lv-bar" data-testid={testid}>
      <nav className="lv-crumbs" aria-label="the levels opened">
        {crumbs.map((c, i) => <span key={i}>{i > 0 && ' ▸ '}<button type="button" className="link" disabled={!c.go} onClick={c.go} data-crumb={i}>{c.label}</button></span>)}
      </nav>
      {left}
      <span className="spacer" />
      {children}
    </div>
  )
}

function Canvas() {
  const { level, picked, pick } = useLevel()
  const built = useMemo<PartT[]>(() => (level?.nodes ?? []).map((n) => ({ id: n.id, type: 'part' as const, position: { x: PLACE[n.id][0], y: PLACE[n.id][1] }, data: { n, picked: picked === n.id },
    draggable: false, selected: picked === n.id })), [level, picked])
  // the sizes measured so far kept: a node without them is hidden until measured, so a pick made it blink and the second click of a
  // double-click fell through to the pane (as FlowCanvas found, U4)
  const [nodes, setNodes] = useState<PartT[]>(built)
  useEffect(() => { setNodes((prev) => built.map((b) => { const p = prev.find((x) => x.id === b.id); return p?.measured ? { ...b, measured: p.measured } : b })) }, [built])   // eslint-disable-line react-hooks/set-state-in-effect -- the record is the source; sizes are React Flow's
  const edges = useMemo<Edge[]>(() => (level?.edges ?? []).map((e) => ({ id: `${e.from}>${e.to}`, source: e.from, target: e.to, sourceHandle: 'out', targetHandle: e.from === 'lines' ? 'lines' : e.from, deletable: false })), [level])
  return (
    <ReactFlow<PartT, Edge> nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView fitViewOptions={{ padding: 0.25, maxZoom: 1 }} minZoom={0.3} maxZoom={1.6}
      nodesConnectable={false} nodesDraggable={false} deleteKeyCode={null} zoomOnDoubleClick={false} proOptions={{ hideAttribution: true }}
      onNodesChange={(ch: NodeChange<PartT>[]) => setNodes((ns) => applyNodeChanges(ch, ns))}
      onNodeClick={(_e, n) => pick(n.id as PartId)} onNodeDoubleClick={(_e, n) => void openPart(n.id as PartId)}
      onNodeContextMenu={(e, n) => { e.preventDefault(); pick(n.id as PartId); showMenu(e, [{ cmd: 'story.level.open' }, { cmd: 'story.level.render' }, { sep: true }, { cmd: 'story.level.up' }]) }}
      onPaneClick={() => pick(null)} onPaneContextMenu={(e) => { e.preventDefault(); showMenu(e, [{ cmd: 'story.level.up' }]) }}>
      <Background gap={24} />
      <Controls showInteractive={false} />
    </ReactFlow>
  )
}

/** The Shot level: its bar (episode ▸ the shot) and its five parts. */
export function ShotLevelView() {
  const { level, error, shotId, up, reload } = useLevel()
  const project = useSession((s) => s.project)
  useEffect(() => { void reload() }, [reload])
  const episode = (project as { name?: string } | null)?.name ?? 'the episode'
  return (
    <div className="lv-level" data-testid="shot-level" data-shot={shotId ?? ''} tabIndex={0}
      onKeyDown={(e) => { if (e.key === 'Backspace' && e.target === e.currentTarget) { e.preventDefault(); up() } }}>
      <LevelBar crumbs={[{ label: episode, go: up }, { label: level?.name ?? '…' }]}><CommandButton id="story.level.up" text label="◂ Up" /></LevelBar>
      <div className="lv-canvas">{error ? <div className="w-empty">The shot's level could not be read: {error}</div> : !level ? <div className="w-empty">Reading the shot…</div>
        : <ReactFlowProvider key={shotId ?? ''}><Canvas /></ReactFlowProvider>}</div>
    </div>
  )
}

/** The picked part: its picture (the take played when it is a clip), its line, its state, and its verbs. */
export function ShotLevelInspector() {
  const { level, picked } = useLevel()
  const n = level?.nodes.find((x) => x.id === picked)
  if (!level) return <div className="w-empty">Reading the shot…</div>
  if (!n) return <div className="w-panel" data-testid="level-inspector"><div className="w-empty">Pick a part — double-click opens it</div></div>
  return (
    <div className="lv-insp" data-testid="level-inspector" data-part={n.id}>
      <div className="lv-insp-head"><b>{n.label}</b><span className={`badge ${n.state}`}>{STATE[n.state] ?? n.state}</span></div>
      {n.thumb && (n.video ? <video key={n.thumb} src={api.assetUrl(n.thumb)} controls loop muted data-testid="level-video" />
        : <img src={api.thumbUrl(n.thumb, 512)} alt="" draggable={false} data-testid="level-picture" />)}
      <p className="lv-insp-line">{n.line}</p>
      <div className="lv-insp-verbs">
        {n.id !== 'output' && <CommandButton id="story.level.open" text label="Open ▸" />}
        <CommandButton id="story.level.render" text />
      </div>
      <button type="button" className="link" onClick={() => runCommand('story.level.up')}>◂ back to the episode</button>
    </div>
  )
}
