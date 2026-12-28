// K3b (D210/D211, proto03 13): Clay's Draft — the shot version's draft graph read three ways at once (Q6): the stack in the left column (the
// graph as a list, bottom to top: each node's state, its takes, what it costs), the viewer (the picked node's take) and the node editor in
// the bottom area (@xyflow/react, typed sockets). One pick for all three.
// K3c: editing — the node editor draws and removes wires (a wire fits where its type feeds the socket's), drags nodes (their places kept),
// adds a node from the Add menu (a wire dropped on empty space offers the kinds that take it, and wires the new node), chooses several
// (shift-click, a box) to pack into a group, opens a group (double-click, Open the group) and goes back (the path above it, ◂ Up); the
// Inspector draws the picked node's settings from their declarations (K1: label, ? help, range, choices, default — nothing written here),
// names it, lists what feeds it and its takes — a take picked is held (the node gives it, whatever changes above).
import { STRENGTHS, setKeyStrength } from '../../suites/stage/keyStrength'
import { useStory } from '../../suites/story/storyStore'
import { Background, Controls, Handle, Position, ReactFlow, ReactFlowProvider, applyNodeChanges, useReactFlow, type Connection, type Edge, type NodeChange, type NodeProps, type OnConnectEnd } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from '../../api/client'
import type { Graph, GraphNode, GraphPlan, GraphPlanNode, ParamCaps } from '../../api/types'
import { CommandButton } from '../../frame/CommandButton'
import { runCommand } from '../../frame/commands'
import { showMenu } from '../../frame/ContextMenu'
import { Help } from '../../frame/Help'
import { Pane, Properties, type PropTab } from '../../frame/Properties'
import { useSession } from '../../store/session'
import { edgeMenu, nodeMenu, openAddMenu, paneMenu, setToFlow } from './draftMenus'
import { kindLabel, layoutDraft, levelOf, STATE_LABEL, wireOk, type CardT } from './draftLayout'
import { draftWork, nodeAt, shownTake, split, useDraftWindows, useG } from './draftStore'
import { framesOf, keysOf, nodeValueAt } from './nodeKeys'
import { gapsOf, joinGapWords } from './gapWords'
import { modelChoices, presetFor, runsLine, unusedOn, type ClipRuns } from './clipModel'
import { sketchOf, useStage } from '../../suites/stage/stageStore'
import { AboveCrumbs } from '../levels/LevelCrumbs'
import { AddWayButton } from './StarterTiles'
import { ClipReferences } from './ClipReferences'
import './draft.css'
import { owedTitle, useShots } from '../shots/shotsStore'

const minutes = (s: number) => `≈ ${Math.max(1, Math.round(s / 60))} min`
function costOf(n: GraphPlanNode): string | null {
  if (!n.gpu || n.state === 'done') return null
  const s = Number((n.cost as { seconds?: number } | null | undefined)?.seconds ?? NaN)
  return Number.isFinite(s) ? minutes(s) : n.why ?? null
}

/** The stack: the plan's nodes bottom to top (the inputs at the foot, the draft's end on top), a group's nodes under its name. */
export function DraftStack() {
  const { graph, plan, kinds, selected, select, error } = useG()()
  if (error) return <div className="w-empty">The draft could not be read: {error}</div>
  if (!graph || !plan) return <div className="w-empty">Reading the draft…</div>
  if (!plan.nodes.length) return <div className="w-empty" data-testid="draft-empty-graph">No nodes yet <CommandButton id="clay.draft.add" text /></div>
  const rows = [...plan.nodes].reverse()
  const groupOf = (id: string) => (id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : '')
  return (
    <div className="d-stack" data-testid="draft-stack" role="listbox" aria-label="the draft's nodes, bottom to top">
      {plan.problems.length > 0 && <div className="d-problems" data-testid="draft-problems">{plan.problems.map((p) => <div key={p}>{p}</div>)}</div>}
      {rows.map((n, i) => {
        const g = groupOf(n.id)
        const head = g && (i === 0 || groupOf(rows[i - 1].id) !== g) ? (nodeAt(graph, g)?.label ?? g) : null
        const cost = costOf(n)
        const held = nodeAt(graph, n.id)?.picked
        return [
          head && <div key={`g:${g}`} className="d-group" data-group={g}>{head}</div>,
          <button key={n.id} type="button" role="option" aria-selected={selected === n.id} className={`d-item ${n.state}${selected === n.id ? ' picked' : ''}${g ? ' inner' : ''}`}
            data-id={n.id} data-state={n.state} title={n.why ?? undefined} onClick={() => select(n.id)}
            onContextMenu={(e) => { e.preventDefault(); select(n.id); nodeMenu(e, n.id, !!nodeAt(graph, n.id)?.graph) }}>{/* the node's menu here too (D32: the stack is a mouse home) */}
            <span className="d-name">{n.label ?? kindLabel(kinds, n.kind)}{graph.output === n.id && <small className="d-out" title="the graph's output — what another graph reads of it"> · output</small>}</span>
            <span className="d-kind">{n.gpu ? 'GPU' : ''}</span>
            <span className={`badge ${n.state}`}>{STATE_LABEL[n.state] ?? n.state}</span>
            <span className="d-takes" data-takes={n.takes}>{n.takes ? `${n.takes} take${n.takes === 1 ? '' : 's'}${held != null ? ` · take ${held + 1} held` : ''}` : ''}</span>
            {cost && <span className="d-cost">{cost}</span>}
          </button>,
        ]
      })}
    </div>
  )
}

/** The foot: Render the stale ▶ with what the plan says it costs, Stop while it runs. */
export function DraftFoot() {
  const plan = useG()((x) => x.plan)
  const role = useG()((x) => x.role)
  const w = draftWork(plan)
  return (
    <div className="s-foot d-foot" data-testid="draft-foot">
      {role === 'draft' && !w.running && <AddWayButton />}
      {w.running ? <><span className="hint" data-testid="draft-running">making {plan?.node ?? '…'}</span><CommandButton id="clay.draft.stop" text /></>
        : <CommandButton id="clay.draft.run" text label={w.owed ? `Render the stale ▶ · ${w.owed} node${w.owed === 1 ? '' : 's'}${plan?.seconds ? ` · ${minutes(plan.seconds)} on the GPU` : ''}` : 'Render the stale ▶'} />}
      {role === 'draft' && <OwedLayers />}
    </div>
  )
}

/** CS3 (D136 U19): the final's layers a changed skeleton or model left owed — performed again from here (once Process's foot, D263). */
function OwedLayers() {
  const owed = useShots((x) => x.owed)
  if (!owed) return null
  return (
    <span className="s-owed-work" data-owed={owed.queued} title={owedTitle(owed)}>
      {!!owed.queued && <CommandButton id="shots.performOwed" text label={`Perform the owed layers ▶ · ≈ ${owed.minutes} min on the GPU${owed.extra ? ` with ${owed.extra}` : ''}`} />}
      {owed.items.length > owed.queued && <span className="hint" data-owed-listed={owed.items.length - owed.queued}>{owed.items.length - owed.queued} not queued</span>}
    </span>
  )
}

/** The picked node's take — the one held, else the latest (or the draft's last node that has one). */
function Viewer({ graph, plan, selected }: { graph: Graph; plan: GraphPlan; selected: string | null }) {
  const id = selected ?? [...plan.nodes].reverse().find((n) => n.takes > 0)?.id ?? null
  const node = nodeAt(graph, id)
  const take = shownTake(node)
  const val = take ? Object.values(take.outputs)[0] : undefined
  let body
  if (!node) body = <div className="w-empty">Pick a node</div>
  else if (node.graph) body = <div className="w-empty">A group <CommandButton id="clay.draft.open" text /></div>
  else if (!take || !val) body = <div className="w-empty">Not made yet</div>
  else if (val.asset_id && val.type === 'clip') body = <video key={val.asset_id} src={api.assetUrl(val.asset_id)} controls loop muted data-testid="draft-video" />
  else if (val.asset_id) body = <img src={api.thumbUrl(val.asset_id, 1024)} alt="" draggable={false} data-testid="draft-picture" />
  else body = <div className="w-empty">{val.type}: {val.paths.length} file{val.paths.length === 1 ? '' : 's'}</div>
  const ti = node && take ? node.takes.indexOf(take) : -1
  return (
    <div className="d-viewer" data-testid="draft-viewer" data-node={id ?? ''} data-take={ti}>
      {body}
      {node && take && <div className="d-viewer-cap">{node.label ?? node.kind} · take {ti + 1} of {node.takes.length}{node.picked != null ? ' (held)' : ''}{take.seconds ? ` · ${Math.round(take.seconds)} s` : ''}{take.seed != null ? ` · seed ${take.seed}` : ''}</div>}
    </div>
  )
}

function Card({ data }: NodeProps<CardT>) {
  const rows = Math.max(data.ins.length, data.outs.length, 1)
  const src = data.n.source
  const item = useG()((s) => (src ? s.library.find((x) => x.id === src.library_id) : undefined))
  const newer = !!src && !!item && item.revision > src.revision                                // K8b: the Library item moved on since this copy
  return (
    <div className={`d-node ${data.state}${data.picked ? ' picked' : ''}${data.n.graph ? ' group' : ''}`} data-id={data.n.id} data-state={data.state} style={{ minHeight: 34 + rows * 18 }}
      title={data.n.graph ? 'a group — double-click to open it' : undefined}>
      <div className="d-node-head"><span className="lbl">{data.label}</span>{src && <span className={`d-lib${newer ? ' newer' : ''}`} data-library={src.library_id}
        title={!item ? 'a copy of a Library item that was taken out' : newer ? `a copy of “${item.name}” — the Library's is newer: right-click › Copy again from the Library` : `a copy of “${item.name}” from the Library`}>{newer ? 'lib ●' : 'lib'}</span>}{data.held && <span className="d-held" title="a take is held">held</span>}<span className={`badge ${data.state}`}>{STATE_LABEL[data.state] ?? data.state}</span></div>
      {data.ins.map((k, i) => <div key={`i${k}`} className="d-sock in" style={{ top: 34 + i * 18 }}>{k}
        <Handle type="target" id={k} position={Position.Left} className={`t-${data.types[`i:${k}`] ?? 'any'}`} /></div>)}
      {data.outs.map((k, i) => <div key={`o${k}`} className="d-sock out" style={{ top: 34 + i * 18 }}>{k}
        <Handle type="source" id={k} position={Position.Right} className={`t-${data.types[`o:${k}`] ?? 'any'}`} /></div>)}
    </div>
  )
}
const nodeTypes = { draft: Card }

function Editor({ graph, plan }: { graph: Graph; plan: GraphPlan }) {
  const { kinds, selected, path, chosen, select, connect, openGroup, setChosen, edit } = useG()()
  const rf = useReactFlow()
  useEffect(() => { setToFlow((p) => rf.screenToFlowPosition(p)); return () => setToFlow(null) }, [rf])
  const laid = useMemo(() => layoutDraft(graph, plan, kinds, selected, path), [graph, plan, kinds, selected, path])
  const [nodes, setNodes] = useState<CardT[]>(laid.nodes)
  useEffect(() => {                                                                   // the record moved: its places, the choice kept
    setNodes((prev) => laid.nodes.map((n) => { const p = prev.find((x) => x.id === n.id); return p ? { ...n, selected: p.selected, measured: p.measured } : n }))   // eslint-disable-line react-hooks/set-state-in-effect -- the record is the source; drags are local until dropped. Kept measured: a node not yet measured is hidden (a double-click's second press would miss it)
  }, [laid])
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
    <ReactFlow<CardT, Edge> nodes={nodes} edges={laid.edges} nodeTypes={nodeTypes} fitView minZoom={0.15} maxZoom={1.6} deleteKeyCode={null} multiSelectionKeyCode="Shift" zoomOnDoubleClick={false}
      proOptions={{ hideAttribution: true }} isValidConnection={valid} onConnect={(c) => void connect(c.source, c.sourceHandle ?? 'out', c.target, c.targetHandle ?? '')}
      onConnectEnd={onConnectEnd} onNodesChange={(ch: NodeChange<CardT>[]) => setNodes((ns) => applyNodeChanges(ch, ns))}
      onSelectionChange={({ nodes: sel }) => setChosen(sel.map((n) => n.id).sort())}
      onNodeDragStop={(_e, _n, dragged) => void edit((level) => { for (const x of dragged) { const m = level.find((y) => y.id === x.id); if (m) m.at = [Math.round(x.position.x), Math.round(x.position.y)] } })}
      onNodeClick={(_e, n) => select(n.data.flat)} onNodeDoubleClick={(_e, n) => { if (n.data.n.graph) openGroup(n.id) }}
      onNodeContextMenu={(e, n) => nodeMenu(e, n.data.flat, !!n.data.n.graph)} onEdgeContextMenu={(e, x) => edgeMenu(e, x.target, x.targetHandle ?? '')}
      onPaneContextMenu={(e) => paneMenu(e)} data-chosen={chosen.length}>
      <Background gap={24} />
      <Controls showInteractive={false} />
    </ReactFlow>
  )
}

/** The node editor: the path of groups opened (each a way back), the level's commands, the level's nodes. */
export function DraftEditor() {
  const { graph, plan, path, up, role } = useG()()
  if (!graph || !plan) return null
  const names = path.map((_, i) => levelOf(graph, path.slice(0, i)).find((n) => n.id === path[i])?.label ?? path[i])
  return (
    <div className="d-editor" data-testid="draft-editor" data-path={path.join('/')}>
      <div className="d-editor-bar">
        <nav className="d-crumbs" aria-label="the groups opened">
          <AboveCrumbs />{/* K6b: the episode and the shot first */}
          <button type="button" className="link" data-crumb="graph" title={graph.name} disabled={!path.length} onClick={() => up(0)}>{role === 'post' ? 'Post' : 'Draft'}</button>
          {names.map((n, i) => <span key={path[i]}> ▸ <button type="button" className="link" data-crumb={path[i]} disabled={i === path.length - 1} onClick={() => up(i + 1)}>{n}</button></span>)}
        </nav>
        <CommandButton id="clay.draft.add" text label="Add ▾" /><CommandButton id="clay.draft.group" text /><CommandButton id="clay.draft.up" text />
      </div>
      <div className="d-flow"><ReactFlowProvider key={path.join('/')}><Editor graph={graph} plan={plan} /></ReactFlowProvider></div>
    </div>
  )
}

/** The centre: the viewer above, the node editor in the bottom area. */
// D267 (proto04_UI 06, F4): the Windows view (D165) in place of the viewer (useDraftWindows, draftStore)
const WindowsView = lazy(() => import('../../suites/animate/WindowsView').then((m) => ({ default: m.WindowsView })))

export function DraftCentre() {
  const { graph, plan, selected } = useG()()
  const windows = useDraftWindows((s) => s.on)
  if (!graph || !plan) return <div className="w-empty">Reading the draft…</div>
  return (
    <div className="d-centre" data-testid="clay-draft">
      {windows ? <div className="d-windows" data-testid="draft-windows"><Suspense fallback={<div className="w-empty">Loading the windows…</div>}><WindowsView /></Suspense></div>
        : <Viewer graph={graph} plan={plan} selected={selected} />}
      <DraftEditor />
    </div>
  )
}

// ---- K3c: the Inspector ----------------------------------------------------------------------------------------------------------------

type V = unknown
const isText = (d: ParamCaps) => d.kind === 'text' || d.kind === 'model'

/** One setting, drawn from its declaration; `onSet(null)` returns it to its default. Text commits when left, a number when left or Enter.
 *  K7d: `extra` follows a number (its key button); `onMenu` is its label's right-click (Key it here, Clear key). */
function Prop({ d, value, onSet, extra, onMenu }: { d: ParamCaps; value: V; onSet: (v: V) => void; extra?: ReactNode; onMenu?: (e: React.MouseEvent) => void }) {
  const models = useSession((s) => s.models)
  const cur = value ?? d.default ?? null
  const [draft, setDraft] = useState<string | null>(null)
  const label = <label onContextMenu={onMenu} data-prop-label={d.key}>{d.label}{d.help ? <> <Help text={d.help} /></> : null}</label>
  const key = `${d.key}`
  if (d.kind === 'toggle') {
    return <>{<label />}<label className="chk" data-prop={key}><input type="checkbox" checked={!!cur} aria-label={d.label} onChange={(e) => onSet(e.target.checked === !!d.default ? null : e.target.checked)} /> {d.label}{d.help ? <> <Help text={d.help} /></> : null}</label></>
  }
  if (d.kind === 'choice') {
    const opts = (d.options ?? []) as { value: string | number; label: string; hint?: string | null }[]
    return <>{label}<select data-prop={key} aria-label={d.label} value={cur == null ? '' : String(cur)} onChange={(e) => { const o = opts.find((x) => String(x.value) === e.target.value); onSet(o == null || o.value === d.default ? null : o.value) }}>
      {d.default == null && <option value="">the model's</option>}
      {opts.map((o) => <option key={String(o.value)} value={String(o.value)} title={o.hint ?? undefined}>{o.label}</option>)}</select></>
  }
  if (d.kind === 'number' || d.kind === 'seed') {
    const scale = d.scale ?? 1
    const shown = draft ?? (cur == null ? '' : String(+(Number(Array.isArray(cur) ? cur[0] : cur) * scale).toFixed(6)))
    const commit = () => {
      if (draft === null) return
      setDraft(null)
      if (draft.trim() === '') { onSet(null); return }
      let v = Number(draft) / scale
      if (!Number.isFinite(v)) return
      if (d.min != null) v = Math.max(d.min, v)
      if (d.max != null) v = Math.min(d.max, v)
      onSet(d.kind === 'seed' && d.key === 'seeds' ? [Math.round(v)] : v === d.default ? null : v)
    }
    return <>{label}<span className="d-num"><input type="number" data-prop={key} aria-label={d.label} value={shown} placeholder={d.default == null ? "the model's" : undefined}
      min={d.min != null ? d.min * scale : undefined} max={d.max != null ? d.max * scale : undefined} step={d.step ?? (d.kind === 'seed' ? 1 : 'any')}
      onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />{d.unit ? <small> {d.unit}</small> : null}{extra}</span></>
  }
  if (isText(d)) {
    const shown = draft ?? (cur == null ? '' : String(cur))
    const commit = () => { if (draft === null) return; setDraft(null); onSet(draft.trim() === '' ? null : draft) }
    const long = d.key.includes('prompt') || d.key === 'negative'
    const list = d.kind === 'model' ? `models-${key}` : undefined
    return <>{label}{long
      ? <textarea data-prop={key} aria-label={d.label} rows={3} value={shown} placeholder={d.placeholder ?? undefined} onChange={(e) => setDraft(e.target.value)} onBlur={commit} />
      : <input data-prop={key} aria-label={d.label} value={shown} list={list} placeholder={d.placeholder ?? (d.default == null ? "the model's" : undefined)} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />}
      {list && <datalist id={list}>{models.filter((m) => m.folder === 'diffusion_models' || m.folder === 'checkpoints').map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</datalist>}</>
  }
  // a list or an object (the references, the camera, LoRA slots): as JSON, kept when it reads
  const shown = draft ?? (cur == null ? '' : JSON.stringify(cur))
  const bad = draft !== null && draft.trim() !== '' && (() => { try { JSON.parse(draft); return false } catch { return true } })()
  return <>{label}<textarea data-prop={key} aria-label={d.label} rows={2} className={bad ? 'bad' : ''} value={shown} onChange={(e) => setDraft(e.target.value)}
    onBlur={() => { if (draft === null || bad) return; setDraft(null); onSet(draft.trim() === '' ? null : JSON.parse(draft)) }} /></>
}

function TakeThumb({ n, i, flat }: { n: GraphNode; i: number; flat: string }) {
  const t = n.takes[i], v = Object.values(t.outputs)[0]
  const held = n.picked === i
  const S = useG()
  const act = () => { S.getState().setTarget({ node: flat, take: i }); runCommand('clay.draft.pick') }
  return (
    <button type="button" className={`d-take${held ? ' held' : ''}${shownTake(n) === t ? ' shown' : ''}`} data-take={i} aria-pressed={held}
      title={`take ${i + 1}${t.seed != null ? ` · seed ${t.seed}` : ''}${held ? ' — held' : ' — click: hold this take'}`} onClick={act}>
      {v?.asset_id ? <img src={api.thumbUrl(v.asset_id, 256)} alt="" draggable={false} /> : <span>{v?.type ?? '—'}</span>}<small>{i + 1}</small>
    </button>
  )
}

/** K7d: a keyable property's key button at the Inspector's frame — ◆ a key there (a click clears it), ◇ keyed elsewhere or not at all (a
 *  click keys the value shown); its right-click is the label's. */
function NodeKey({ flat, node, d }: { flat: string; node: GraphNode; d: ParamCaps }) {
  const S = useG()
  const frame = S((s) => s.keyFrame)
  const keys = keysOf(node)[d.key]
  const here = !!keys?.some((k) => k.frame === frame)
  const state = here ? 'here' : keys?.length ? 'keyed' : 'none'
  const aim = () => S.getState().setKeyTarget({ node: flat, prop: d.key })
  return <button type="button" className={`key-prop ${state}`} data-key-prop={d.key} data-state={state}
    aria-label={here ? `Clear the key of ${d.label} at frame ${frame}` : `Key ${d.label} at frame ${frame}`}
    title={here ? `${d.label}: a key at frame ${frame} — click: clear it` : keys?.length ? `${d.label} is keyed (${keys.length}) — click: key it at frame ${frame} too` : `Key ${d.label} at frame ${frame}: it then varies over the frames`}
    onPointerDown={aim} onClick={() => { aim(); runCommand(here ? 'clay.draft.prop.clear' : 'clay.draft.prop.key') }}
    onContextMenu={(e) => { e.preventDefault(); aim(); showMenu(e, keyMenuItems) }}>{here ? '◆' : '◇'}</button>
}
const keyMenuItems = [{ cmd: 'clay.draft.prop.key' }, { cmd: 'clay.draft.prop.clear' }]

/** K7d: the frame the node's keys are set at (of the sequence it makes), its keys marked. */
function KeyFrameRow({ node, frames }: { node: GraphNode; frames: number }) {
  const S = useG()
  const frame = S((s) => s.keyFrame)
  const marks = [...new Set(Object.values(keysOf(node)).flat().map((k) => k.frame))]
  return <><label>frame <Help text="The keyable settings (◇) take a value per frame: key one at a frame, another at a later frame, and the frames between ease from one to the next. Frame 0 is the first the node makes." /></label>
    <span className="d-keyframe"><span className="d-keytrack"><input type="range" data-testid="draft-key-frame" aria-label="the frame keys are set at" min={0} max={Math.max(1, frames - 1)} value={Math.min(frame, frames - 1)}
      onChange={(e) => S.getState().setKeyFrame(Number(e.target.value))} />
      {marks.map((f) => <i key={f} className="d-keymark" data-keymark={f} style={{ left: `${(f / Math.max(1, frames - 1)) * 100}%` }} title={`a key at frame ${f} — click: go there`} onClick={() => S.getState().setKeyFrame(f)} />)}</span><small>{frame}</small></span></>
}

/** The picked node: its name, its settings (declared), what feeds it, its takes (one held, or the latest), Remove. */
/** D245 (WG1): a line of words for each gap between the clip's pictures, labelled by its frames; the words the model reads behind the ?. */
function GapWords({ d, node, frames0, runs, held, onSet }: { d: ParamCaps; node: GraphNode; frames0: number; runs?: number | null; held?: number[] | null; onSet: (v: V) => void }) {
  const props = node.props as Record<string, unknown>
  const frames = runs || Number(props.frames ?? 0) || frames0                  // KY6: the clip as it runs (H3 makes 39 of 25 asked), the length asked before the plan says
  const gaps = gapsOf(node, frames, held)
  const saved = (Array.isArray(props.gap_words) ? props.gap_words : []) as string[]
  const [draft, setDraft] = useState<Record<number, string>>({})
  const lineOf = (i: number) => draft[i] ?? saved[i] ?? ''
  // KY3 (the WG1 flake, twice in full runs): a line typed stays until the node holds it — a second line written before the first one's
  // save came back was sent with the first one as the node still had it (empty), and wrote it away
  useEffect(() => {
    const held = Object.entries(draft).filter(([i, w]) => (saved[Number(i)] ?? '') === w.trim())
    if (held.length) setDraft((x) => { const y = { ...x }; for (const [i] of held) delete y[Number(i)]; return y })
  }, [saved.join('\u0000')])   // eslint-disable-line react-hooks/exhaustive-deps
  const commit = (i: number) => {
    if (!(i in draft)) return
    const next = gaps.map((_, j) => lineOf(j).trim())                     // every line as typed, not only this one
    while (next.length && !next[next.length - 1]) next.pop()
    if (JSON.stringify(next) === JSON.stringify(saved.map((w) => w.trim()))) { setDraft((x) => { const y = { ...x }; delete y[i]; return y }); return }
    onSet(next.length ? next : null)
  }
  const reads = joinGapWords(String(props.prompt_text ?? ''), gaps.map((_, i) => lineOf(i)))
  return <>
    <label data-prop-label={d.key}>{d.label} <Help text={`${d.help ?? ''}\n\nThe model reads: ${reads || '(no words yet)'}`} /></label>
    <span className="d-gaps" data-prop={d.key} data-testid="gap-words">
      {gaps.map(([a, b], i) => <span key={`${a}-${b}`} className="d-gap"><small>{a} → {b}</small>
        <input aria-label={`what happens from frame ${a} to frame ${b}`} data-gap={i} value={lineOf(i)} placeholder="what happens here"
          onChange={(e) => setDraft((x) => ({ ...x, [i]: e.target.value }))} onBlur={() => commit(i)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} /></span>)}
    </span>
  </>
}

/** D278 (KY6): the clip's model, picked from what this build offers — one that holds no pictures is off while the clip holds some; its preset
 *  goes back to the default where the model picked has not got it. */
function ClipModel({ d, node, holds, onPick }: { d: ParamCaps; node: GraphNode; holds: boolean; onPick: (patch: Record<string, V>) => void }) {
  const caps = useSession((s) => s.capabilities?.i2v?.models)
  const props = node.props as Record<string, V>
  const cur = String(props[d.key] ?? d.default ?? '')
  const choices = modelChoices(caps, holds)
  const hint = choices.find((c) => c.id === cur)?.hint
  return <><label data-prop-label={d.key}>{d.label} <Help text={[d.help, hint].filter(Boolean).join('\n\n')} /></label>
    <select data-prop={d.key} aria-label={d.label} value={cur} onChange={(e) => onPick({ [d.key]: e.target.value === d.default ? null : e.target.value, preset: presetFor(caps?.[e.target.value], props.preset) })}>
      {!choices.some((c) => c.id === cur) && <option value={cur}>{cur} — not offered here</option>}
      {choices.map((c) => <option key={c.id} value={c.id} disabled={c.off} title={c.hint ?? undefined}>{c.label}</option>)}</select></>
}

/** D250 (KY4b): a Sketch keys node's layer — picked from the open scene's sketch layers; what it still needs said under it. */
function SketchLayerPick({ node, onSet, why }: { node: GraphNode; onSet: (v: V) => void; why: string | null }) {
  const current = useStage((s) => s.current)
  const layers = current ? sketchOf(current) : []
  const layer = String((node.props as Record<string, unknown>).layer ?? '')
  return <div className="d-insp-sec" data-testid="sketch-layer-pick"><div className="d-insp-h">Sketch layer</div>
    <select aria-label="the sketch layer it reads" value={layer} onChange={(e) => onSet(e.target.value)}>
      <option value="">— pick one —</option>
      {layers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
      {layer && !layers.some((l) => l.id === layer) && <option value={layer}>{layer} (not in the open scene)</option>}
    </select>
    {why && <div className="hint">{why}</div>}</div>
}

export function DraftInspector() {
  const { graph, kinds, selected, setProp, setProps, setLabel, setTarget, keyFrame, setKeyTarget, plan } = useG()()
  const node = nodeAt(graph, selected)
  const planned = plan?.nodes.find((x) => x.id === selected)                    // D250 (KY4a): what the node reads of the keys, what the clip holds
  const shownProps = (kinds.find((x) => x.name === node?.kind)?.props ?? []).filter((d) => !(node?.kind === 'sketch_keys' && d.key === 'layer'))   // KY4b: its own picker
  const [name, setName] = useState<string | null>(null)
  const video = useSession((s) => s.capabilities?.i2v?.models)
  if (!graph || !selected || !node) return <Pane className="d-insp" testId="draft-inspector"><div className="w-empty">Pick a node</div></Pane>
  const k = kinds.find((x) => x.name === node.kind)
  const props = node.props as Record<string, V>
  const target = () => setTarget({ node: selected })
  // D278 (KY6): Picture to clip's settings its model does not use go in a fold of their own, its presets are the model's
  const toClip = node.kind === 'picture_to_clip'
  const clipModel = toClip ? video?.[String(props.model_id ?? k?.props.find((d) => d.key === 'model_id')?.default ?? '')] : undefined
  const unused = unusedOn(clipModel)
  const saysRuns = toClip || node.kind === 'clip_from_references'               // KY7: what runs is said for a clip from pictures too, with the words as the model reads them
  const holds = toClip && ((planned?.held?.length ?? 0) > 0 || Object.keys(node.inputs).some((i) => i.startsWith('key:')))
  const row = (d: ParamCaps) => {
    if (d.key === 'gap_words') return <GapWords key={`${selected}:${d.key}`} d={d} node={node} held={planned?.held ?? null} runs={Number(planned?.runs?.frames ?? 0)} frames0={Number(k?.props.find((x) => x.key === 'frames')?.default ?? 0)} onSet={(v) => void setProp(selected, d.key, v)} />
    if (node.kind === 'clip_from_references' && d.key === 'pictures') return <ClipReferences key={`${selected}:${d.key}`} d={d} node={node} flat={selected} />   // KY7
    if (toClip && d.key === 'model_id') return <ClipModel key={`${selected}:${d.key}`} d={d} node={node} holds={holds} onPick={(patch) => void setProps(selected, patch)} />
    const own = d.key === 'preset' && clipModel ? { ...d, options: (d.options ?? []).filter((o) => String(o.value) in clipModel.presets) } : d
    return <Prop key={`${selected}:${d.key}`} d={own} value={nodeValueAt(node, d.key, keyFrame, props[d.key])} onSet={(v) => void setProp(selected, d.key, v)}
      extra={d.keyable ? <NodeKey flat={selected} node={node} d={d} /> : undefined}
      onMenu={(e) => { e.preventDefault(); setKeyTarget({ node: selected, prop: d.key }); showMenu(e, keyMenuItems) }} />
  }
  return (
    <Pane className="d-insp" testId="draft-inspector" data-node={selected} onPointerDownCapture={target}>
      <div className="d-insp-head">
        <input className="d-insp-name" aria-label="the node's name" value={name ?? node.label ?? ''} placeholder={kindLabel(kinds, node.kind)}
          onChange={(e) => setName(e.target.value)} onBlur={() => { if (name !== null) { void setLabel(selected, name); setName(null) } }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
        <small>{kindLabel(kinds, node.kind)}{k?.gpu ? ' · GPU' : ''}</small>
      </div>
      {node.graph && <div className="d-insp-sec"><span className="hint">{node.graph.nodes.length - 2} node{node.graph.nodes.length === 3 ? '' : 's'} inside</span> <CommandButton id="clay.draft.open" text />
        <CommandButton id="clay.draft.toLibrary" text />{node.source && <CommandButton id="clay.draft.copyAgain" text />}</div>}
      {k && shownProps.length > 0 && <div className="d-insp-sec d-props" data-testid="draft-props">
        {k.props.some((d) => d.keyable) && <KeyFrameRow node={node} frames={framesOf(node, levelOf(graph, split(selected).path))} />}
        {shownProps.filter((d) => !unused.has(d.key)).map(row)}
        {shownProps.some((d) => unused.has(d.key)) && <details className="d-unused" data-testid="draft-unused">
          <summary>not used by {clipModel?.short} · {shownProps.filter((d) => unused.has(d.key)).length} <Help text={`Settings of other video models. ${clipModel?.short} leaves them alone; what is set here is kept for when the model changes.`} /></summary>
          <div className="d-props">{shownProps.filter((d) => unused.has(d.key)).map(row)}</div></details>}</div>}
      {saysRuns && (planned?.runs || planned?.why) && <div className="d-insp-sec" data-testid="draft-runs"><div className="d-insp-h">What runs</div>
        {planned.runs ? <div className="d-runs">{runsLine(planned.runs as unknown as ClipRuns)}</div> : <div className="hint warn">{planned.why}</div>}
        {typeof planned.runs?.words === 'string' && planned.runs.words && <div className="d-words" data-testid="draft-words" title="the words as the model reads them">“{planned.runs.words}”</div>}
        {(planned.notes ?? []).map((n, j) => <div key={j} className="hint">{n}</div>)}</div>}
      {!saysRuns && (planned?.keys?.length || planned?.notes?.length) ? <div className="d-insp-sec" data-testid="draft-keys"><div className="d-insp-h">{planned?.keys ? 'The keys it reads' : 'Its keys'}</div>
        {(planned?.keys ?? []).map((x) => <div key={String(x.key_id ?? x.frame)} className="d-key-row" data-frame={String(x.scene_frame ?? x.frame)}>
          frame {String(x.scene_frame ?? x.frame)} <small>{String(x.picture ?? '')}{x.frame ? ` · held at ${String(x.frame)}` : ' · the start (held at 1)'}</small>
          {x.frame && x.key_id && x.source === 'shot' ? <KeyStrengthPick keyId={String(x.key_id)} value={x.strength == null ? null : Number(x.strength)} /> : null}</div>)}
        {(planned?.notes ?? []).map((n, i) => <div key={i} className="hint">{n}</div>)}</div> : null}
      {node.kind === 'sketch_keys' && <SketchLayerPick node={node} onSet={(v) => void setProp(selected, 'layer', v)} why={planned?.why ?? null} />}
      {Object.keys(node.inputs).length > 0 && <div className="d-insp-sec"><div className="d-insp-h">Inputs</div>
        {Object.entries(node.inputs).map(([i, r]) => <div key={i} className="d-wire" data-input={i}><span>{i}</span> ← {r.node}{r.out !== 'out' ? `.${r.out}` : ''}</div>)}</div>}
      {node.takes.length > 0 && <div className="d-insp-sec"><div className="d-insp-h">Takes</div>
        <div className="d-takes-strip" data-testid="draft-takes">{node.takes.map((_, i) => <TakeThumb key={i} n={node} i={i} flat={selected} />)}</div>
        {node.picked != null && <CommandButton id="clay.draft.follow" text />}</div>}
      <div className="d-insp-sec"><CommandButton id="clay.draft.remove" text /></div>
    </Pane>
  )
}

/** K9a (proto03 19 §2): Draft's and Post's Properties — the picked node's tab first (D217: a pick shows it), then the workspace's others. */
export function DraftProperties({ place, tabs = [] }: { place: string; tabs?: PropTab[] }) {
  const selected = useG()((s) => s.selected)
  return <Properties place={place} pick={selected ? { tab: 'node', key: selected } : null} tabs={[{ id: 'node', body: <DraftInspector /> }, ...tabs]} />
}

/** D252: a shot key's own strength from the Shot keys node's inspector (default: the clip node's key strength). */
function KeyStrengthPick({ keyId, value }: { keyId: string; value: number | null }) {
  return <select className="d-key-strength" aria-label="how strongly the clip holds this key" title="How strongly the clip holds this key (D252); default: the clip node's key strength"
    value={value == null ? '' : String(value)} onChange={(e) => {
      const st = useStory.getState(), shot = st.shot(), v = st.shotVersion()
      if (shot && v) void setKeyStrength(shot.id, v.id, keyId, e.target.value ? Number(e.target.value) : null)   // the plans refresh on the keys' change (KY4a)
    }}>
    <option value="">default</option>{STRENGTHS.map((n) => <option key={n} value={String(n)}>{n}</option>)}</select>
}
