// K9a (D210, D217; proto03 19 §2, 03 §8): Properties — the right-hand editor of every workspace: a row of context tabs over the active
// tab's body. A workspace says which tabs it offers (each a part that is today's inspector, moved, not rewritten) and what is picked; D217
// (Q18): a pick shows its tab, a tab picked by hand stays until the next pick. Nothing picked: the first tab.
import { Box, Camera, Clapperboard, Film, FolderCog, FolderTree, Image, Layers, Network, SlidersHorizontal, User, Waypoints, type LucideIcon } from 'lucide-react'
import { createContext, lazy, Suspense, useContext, useEffect, useState, type HTMLAttributes, type ReactNode } from 'react'
import { create } from 'zustand'
import { http, unwrap } from '../api/client'
import { useSession } from '../store/session'
import { SCENE_SECONDS_MAX } from '../suites/stage/sceneLength'
import { InAdjustFoot, useAdjustLast } from './adjustLast'
import { CommandButton } from './CommandButton'
import { Help } from './Help'
import './properties.css'

const BinPanel = lazy(() => import('../ui2/bin/BinPanel').then((m) => ({ default: m.BinPanel })))   // D268

export type TabId = 'object' | 'node' | 'layer' | 'shot' | 'story' | 'render' | 'output' | 'strip' | 'entity' | 'asset' | 'session' | 'project' | 'final' | 'takes' | 'bin'   // D268: the Bin, in place of the Project tab; FB0: the Frames bench's session; D267: the shot's final shot; D263: its takes

const ICON: Record<TabId, LucideIcon> = { object: Box, node: Network, layer: SlidersHorizontal, shot: Clapperboard, story: Waypoints, render: Camera,
  output: Film, strip: Film, entity: User, asset: Image, session: Film, project: FolderCog, final: Layers, takes: Clapperboard, bin: FolderTree }
const LABEL: Record<TabId, string> = { object: 'Object', node: 'Node', layer: 'Layer', shot: 'Shot', story: 'Story', render: 'Render', output: 'Output',
  strip: 'Strip', entity: 'Entity', asset: 'Asset', session: 'Session', project: 'Project', final: 'Final shot', takes: 'Takes', bin: 'Bin' }
const HINT: Record<TabId, string> = {
  object: 'The picked object, camera or line in the scene', node: 'The picked node: its model, every setting, its takes', layer: 'The picked layer of the composition',
  shot: "The shot's settings", story: 'The picked part of the story', render: 'How the shot is rendered', output: 'What the shot or the episode is delivered as',
  strip: 'The picked strip on the episode bench', entity: 'The entity: its pictures, words and model', asset: 'The picked thing in the Bin', session: 'The open Frames session: where it came from, its edits, writing it back',
  project: "The project's settings",
  bin: "Every creation of the project by its home — unfold a home to see its things; right-click one for its verbs, drag it where it is used",
  final: "The shot's final shot (D267): its layers — the plate's method and settings, each figure's performance settings — assembled and composed",
  takes: "The shot's own clips, newest first — the one in use is the shot's clip (what Post is built on and Episode lays); Use makes another it",
}

export interface PropTab { id: TabId; body: ReactNode; label?: string }

/** The tab a hand picked, with the pick it was picked at (a new pick lets the pick's tab show again); `pick: null` — asked for by a command
 *  (`showTab`), held at whatever is picked when it shows. */
const useChosen = create<{ at: Record<string, { tab: TabId; pick: string | null }> }>()(() => ({ at: {} }))

/** K9b: a command's way to a tab (*Make it in Clay ▸* lands on Render's Still) — held until the next pick, as a tab picked by hand. */
export function showTab(place: string, tab: TabId): void {
  useChosen.setState((s) => ({ at: { ...s.at, [place]: { tab, pick: null } } }))
}

/** D217 (Q18): the tab shown — the one picked by hand at this pick, else the pick's, else the first. */
export function activeTab(ids: readonly TabId[], pick: { tab: TabId; key: string } | null, chosen: { tab: TabId; pick: string | null } | undefined): TabId | null {
  if (!ids.length) return null
  if (chosen && (chosen.pick === null || chosen.pick === (pick?.key ?? '')) && ids.includes(chosen.tab)) return chosen.tab
  if (pick && ids.includes(pick.tab)) return pick.tab
  return ids[0]
}

const InProps = createContext(false)

/** An inspector's own frame: the right-hand column on its own, a pane inside Properties (its classes and test id kept either way). */
export function Pane({ className, testId, children, ...rest }: { className?: string; testId?: string; children?: ReactNode } & HTMLAttributes<HTMLElement>) {
  const inside = useContext(InProps)
  return inside
    ? <div className={`props-pane${className ? ` ${className}` : ''}`} data-testid={testId} {...rest}>{children}</div>
    : <aside className={`w-insp${className ? ` ${className}` : ''}`} data-testid={testId} {...rest}>{children}</aside>
}

/** Properties: `place` names the workspace (its hand-picked tab is kept per place); `tabs` in their order; `pick` the picked thing's tab and
 *  identity (none: nothing picked). The Project tab ends every row. */
export function Properties({ place, tabs, pick = null, className }: { place: string; tabs: PropTab[]; pick?: { tab: TabId; key: string } | null; className?: string }) {
  const open = useSession((s) => !!s.project?.open)
  const chosen = useChosen((s) => s.at[place])
  const all: PropTab[] = open ? [...tabs, { id: 'bin', body: <Suspense fallback={null}><BinPanel /></Suspense> }] : tabs   // D268: the Bin (the project's facts are Settings')
  // the author's report (2026-12-18): with nothing of its own (an empty shot's Post, no entity picked) the column showed the project's facts
  // unlabelled, as if they were the shot's — now it says nothing is selected and keeps the Project tab one click away
  const bare = open && tabs.length === 0 && !(chosen?.tab === 'bin')
  const id = bare ? null : activeTab(all.map((t) => t.id), pick, chosen)
  const tab = all.find((t) => t.id === id)
  const choose = (t: TabId) => useChosen.setState((s) => ({ at: { ...s.at, [place]: { tab: t, pick: pick?.key ?? '' } } }))
  const key = pick?.key ?? ''
  useEffect(() => { if (chosen && chosen.pick === null) useChosen.setState((s) => ({ at: { ...s.at, [place]: { tab: chosen.tab, pick: key } } })) }, [chosen, place, key])   // showTab's: held from this pick on
  return (
    <aside className={`w-insp props${className ? ` ${className}` : ''}`} data-testid="properties" data-place={place} data-tab={id ?? undefined}>
      {(all.length > 1 || (open && tabs.length === 0)) && <div className="props-tabs" role="tablist" aria-label="Properties">
        {all.map((t) => { const Icon = ICON[t.id]; return (
          <button key={t.id} type="button" role="tab" aria-selected={t.id === id} data-tab={t.id} className={t.id === id ? 'active' : ''} title={HINT[t.id]} onClick={() => choose(t.id)}>
            <Icon size={13} /><span>{t.label ?? LABEL[t.id]}</span>
          </button>) })}
      </div>}
      <InProps.Provider value={true}>{bare ? <div className="props-pane"><span className="hint" data-testid="props-nothing">Nothing selected.</span></div> : tab?.body}</InProps.Provider>
      {open && <AdjustLastFoot />}
    </aside>
  )
}

/** K9f (proto03 19 §4, 03 §12): adjust last — the last run's form, folded at the foot while it is not on screen; unfolded, the same form
 *  bound to the thing it ran on (its ▶ runs there again, a new take). ✕ forgets it. JF4 (review J23): the fold and ✕ are commands
 *  (`adjust.unfold`, `adjust.forget`), the form's ▶ `adjust.redo`. */
function AdjustLastFoot() {
  const last = useAdjustLast((s) => s.last)
  const shown = useAdjustLast((s) => (s.last ? (s.shown[s.last.key] ?? 0) > 0 : false))
  const unfolded = useAdjustLast((s) => s.open)
  if (!last || shown) return null
  const Form = last.Form
  return (
    <div className="adjust-last" data-testid="adjust-last" data-key={last.key}>
      <div className="adjust-head">
        <CommandButton id="adjust.unfold" className="link" text label={`${unfolded ? '▾' : '▸'} Last: ${last.label} · ${last.thing}`} />
        <CommandButton id="adjust.forget" className="quiet" size={13} />
      </div>
      {unfolded && <InAdjustFoot.Provider value={true}><div className="adjust-body"><Form /></div></InAdjustFoot.Provider>}
    </div>
  )
}

/** K9a: the project's own settings — what it is made for (its format, fixed when it was made), its size cap and the length a new scene starts
 *  with (moved here from Clay's scene facts). The app's settings stay in ☰ › Settings. */
export function ProjectTab() {
  const project = useSession((s) => s.project)
  const [def, setDef] = useState<string | null>(null)
  if (!project?.open) return null
  const f = project.format as { width: number; height: number; fps: number; default_tier?: string } | undefined
  const commitDefault = async () => {
    const v = Math.round(Number(def))
    setDef(null)
    if (!Number.isFinite(v) || v < 1 || v > SCENE_SECONDS_MAX || v === project.scene_seconds) return
    try { useSession.setState({ project: await unwrap(http.PUT('/project/defaults', { body: { scene_seconds: v } })) }) } catch (e) { useSession.getState().toast(`New scenes: ${(e as { detail?: string }).detail ?? e}`, 'error') }
  }
  return (
    <div className="props-pane project-props" data-testid="project-props">
      <h4>{project.name}</h4>
      {f && <div className="kv"><span>format <Help text="What the project finishes to — set when it was made. Drafts are made smaller first (the draft tier, D18) and brought up to it." /></span><span>{f.width}×{f.height} · {f.fps} fps{f.default_tier ? ` · ${f.default_tier} first` : ''}</span></div>}
      <div className="kv"><span>new scenes <Help text="The length a new scene starts with — a shot's worth, 20 s at most. A scene's own length is the shot's setting." /></span>
        <span className="scene-length"><input type="number" min={1} max={SCENE_SECONDS_MAX} step={1} aria-label="new scenes (s)" value={def ?? String(project.scene_seconds ?? 5)}
          onChange={(e) => setDef(e.target.value)} onBlur={() => void commitDefault()} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} /> s</span></div>
      <div className="kv"><span>size cap</span><span>{project.size_cap_gb} GB · {project.free_space_gb} GB free on the disk</span></div>
      <div className="kv"><span>folder</span><span className="mono" title={project.path ?? undefined}>{project.path}</span></div>
    </div>
  )
}
