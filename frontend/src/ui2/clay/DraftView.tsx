// K3b (D210/D211, proto03 13): Clay's Draft — the shot version's draft graph read three ways at once (Q6): the stack in the left column (the
// graph as a list, bottom to top: each node's state, its takes, what it costs), the viewer (the picked node's take) and the node editor in
// the bottom area (@xyflow/react, typed sockets). One pick for all three.
// K3c: editing — the node editor draws and removes wires (a wire fits where its type feeds the socket's), drags nodes (their places kept),
// adds a node from the Add menu (a wire dropped on empty space offers the kinds that take it, and wires the new node), chooses several
// (shift-click, a box) to pack into a group, opens a group (double-click, Open the group) and goes back (the path above it, ◂ Up); the
// Inspector draws the picked node's settings from their declarations (K1: label, ? help, range, choices, default — nothing written here),
// names it, lists what feeds it and its takes — a take picked is held (the node gives it, whatever changes above).
// proto05 4f: the node editor is GraphEditor.tsx and the Inspector GraphInspector.tsx, which the new version's Shot room shows too.
import { lazy, Suspense } from 'react'
import { api } from '../../api/client'
import type { Graph, GraphPlan, GraphPlanNode } from '../../api/types'
import { CommandButton } from '../../frame/CommandButton'
import { Properties, type PropTab } from '../../frame/Properties'
import { nodeMenu } from './draftMenus'
import { kindLabel, STATE_LABEL } from './draftLayout'
import { draftWork, nodeAt, shownTake, useDraftWindows, useG } from './draftStore'
import { DraftEditor } from './GraphEditor'
import { DraftInspector } from './GraphInspector'
import { AboveCrumbs } from '../levels/LevelCrumbs'
import { AddWayButton } from './StarterTiles'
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
      <DraftEditor above={<AboveCrumbs />} />
    </div>
  )
}

/** K9a (proto03 19 §2): Draft's and Post's Properties — the picked node's tab first (D217: a pick shows it), then the workspace's others. */
export function DraftProperties({ place, tabs = [] }: { place: string; tabs?: PropTab[] }) {
  const selected = useG()((s) => s.selected)
  return <Properties place={place} pick={selected ? { tab: 'node', key: selected } : null} tabs={[{ id: 'node', body: <DraftInspector /> }, ...tabs]} />
}
