// 17 (D85): the Story suite's parts (StorySuite.ts registers them) — SY0: the World tab. Panel: the sections with their counts and the
// adders; Stage: the editor over story/world.json (logline, synopsis, styles, the spine, variables); Inspector: the project format (the
// finalize gate), counts, the selected item's fields (a style's editor: StyleWorld.tsx, D90; a library entry's and a saved panel's:
// LibraryWorld.tsx, D92). SY1: the Cast tab — Panel: the profiles by class; Strip: the
// version selector; Stage: the readiness row (D125), the version page (hero, the character sheet — D93 B4, the coverage grid, the candidates and Add to the reference set);
// Inspector: the profile and the version. Mouse-first (D32): every verb is a button or a menu entry.
import { Pane, Properties, showTab } from '../../frame/Properties'
import { CopyPlus, Film, ImagePlus, Mic, Pencil, Trash2 } from 'lucide-react'
import { Help } from '../../frame/Help'
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { api, http, unwrap } from '../../api/client'
import { CommandButton, MenuButton } from '../../frame/CommandButton'
import { command, markUsed, runCommand, sep, type MenuItem } from '../../frame/commands'
import { openPressMenu, showMenu } from '../../frame/ContextMenu'
import { DEV_HOOKS } from '../../devHooks'
import { useSuiteRail } from '../../frame/router'
import { useSession } from '../../store/session'
import type { Shot, ShotVersion, StoryVariable, WorldStyle } from '../../api/types'
import { ROUTE_LABEL, bareNode, lineVoiceStale } from './board'
import { LipsyncBlock } from './LipsyncBlock'
import { RecipeSteps } from './RecipeSteps'
import { StyleEditor } from './StyleWorld'
import { EntryEditor, PanelEditor } from './LibraryWorld'
import { useLibrary } from './libraryStore'
import { useGenerate } from '../generate/generateStore'
import { versionName } from '../generate/sheet'
import { makeClipItems, makeFrameItems, rowMenu, runOnItem, stageUsers } from './storyCommands'
import { flatGroups, useAlbum } from '../../store/album'
import { findNode } from './styleSamples'
import { enumValues, sy, ttsJobFor, useStory, variableName, voiceLabel, type ProfileClass } from './storyStore'
import { SequenceInspector, SequenceOutput, SequencePanel } from './episode/SequencePanel'
import { SequenceStage } from './episode/SequenceStage'
import { laneChecklist } from './episode/sequenceCommands'
import { useSequence } from './episode/sequenceStore'
import { NODE_LABEL } from './flow/types'
import { optionsAvailable } from './flow/play'
import type { BinNode, FlowNode, FlowOption, StageObject } from '../../api/types'
import { boardPages } from './boardPages'
import { speakersOf, speakerVersion } from './makeFor'
import './story.css'
import { navigate } from '../../frame/router'
import { localTime } from '../../frame/time'

/** Dev hook (`window.__loom2Story`, DEV_HOOKS only): the smoke test and scripts/sy_acceptance.py drive the suite through the store. */
// CS2: the skeleton bench loads with the stage's code (three.js), only when opened

function devHook(): Record<string, unknown> {
  const w = window as unknown as { __loom2Story?: Record<string, unknown> }
  w.__loom2Story ??= { state: () => ({ world: sy().world, selected: sy().selected, section: sy().section, profileId: sy().profileId, versionId: sy().versionId, refPage: sy().refPage, candPage: sy().candPage, shotId: sy().shotId, clipsById: Object.keys(sy().clipsById), cards: Object.keys(sy().cards) }),   // C4: what the storyboard's play reads
    load: () => sy().load(), flush: () => sy().flush(),
    addStyle: (name?: string) => sy().addStyle(name), setStyle: (id: string, patch: Partial<WorldStyle>) => sy().setStyle(id, patch), edit: (patch: Record<string, unknown>) => sy().edit(patch as never),
    // SY1
    loadProfiles: () => sy().loadProfiles(), selectProfile: (id: string | null, v?: string | null) => sy().selectProfile(id, v), loadPages: () => sy().loadPages(),
    createProfile: (name: string, cls: ProfileClass, hero?: string | null, appearance?: string) => sy().createProfile(name, cls, hero, appearance),
    expand: (preset: string, seeds = 1, tier: 'draft' | 'full' = 'draft') => sy().expand(preset, seeds, tier), addRefs: (ids: string[]) => sy().addRefs(ids),
    animTest: (pid: string, vid: string, stage = false) => import('./animTest').then((m) => m.runAnimTest(pid, vid, stage)),   // CA0: scripts/ca0_acceptance.py --parts test
    lock: () => sy().lockVersion(), newVersion: () => sy().newVersion(), setStub: (s: string) => sy().setSheet({ appearance: s }), setSheet: (patch: Record<string, unknown>) => sy().setSheet(patch as never),
    loras: () => sy().loras, loadLoras: () => sy().loadLoras(),                     // RS8 (D157): training and the identity check retired
    useLora: (id: string) => sy().useLora(id), deleteLora: (id: string) => sy().deleteLora(id),
    // SY2
    loadShots: () => sy().loadShots(), selectShot: (id: string | null, v?: string | null) => sy().selectShot(id, v), shots: () => ({ shots: sy().shots, shotId: sy().shotId, shotVersionId: sy().shotVersionId }),
    createShot: (name: string, src?: { stage_id?: string; camera_id?: string; clip_id?: string; frame_asset_id?: string }) => sy().createShot(name, src), useTake: (kind: 'image' | 'clip', id: string) => sy().useTake(kind, id),
    finalizeShot: () => sy().finalizeShot(),
    // SY3
    loadFlow: () => sy().loadFlow(), flow: () => ({ nodes: sy().flowNodes, graph: sy().flowGraph, nodeId: sy().nodeId, problems: sy().problems, play: sy().play }),
    addNode: (t: FlowNode['type'], title?: string, at?: { x: number; y: number }) => sy().addNode(t, title, at), connect: (a: string, port: string, b: string) => sy().connect(a, port, b),
    patchNode: (id: string, patch: Record<string, unknown>) => sy().patchNode(id, patch as never), selectNode: (id: string | null) => sy().selectNode(id), validate: () => sy().validate(),
    playStart: () => sy().playStart(), playNext: (o?: string) => sy().playNext(o), playStop: () => sy().playStop(),
    openShots: (id: string | null) => { navigate({ suite: 'story', tab: 'shots' }); sy().selectShot(id) },
    openTab: (tab: 'world' | 'cast' | 'shots' | 'flow' | 'episode') => navigate({ suite: 'story', tab }) }
  return w.__loom2Story
}
if (DEV_HOOKS) devHook()

const menu = (kind: 'beat' | 'variable', id: string): MenuItem[] => rowMenu(kind, id).map((m) => (m === 'sep' ? sep : m))

// ------------------------------------------------------------------ Panel · World

// ------------------------------------------------------------------ Panel · Cast

// ------------------------------------------------------------------ Panel · Shots
/** D90 (01 §11.6): a Flow node as the user knows it — its title, else its first line or its type; never the raw id. */
const nodeName = (nodes: Record<string, FlowNode>, id: string): string => { const n = nodes[id]; return n ? n.title || (n.type === 'shot' ? n.lines[0]?.text?.slice(0, 30) : '') || `${NODE_LABEL[n.type]} node` : 'a Flow node' }
// ------------------------------------------------------------------ Panel · Flow

export function Panel({ tab }: { tab: string }) {
  const project = useSession((s) => s.project)
  useEffect(() => { if (project?.open) { void sy().load(); void sy().loadProfiles(); void sy().loadShots(); void sy().loadFlow(); void sy().loadTemplates(); void useLibrary.getState().load(); void useGenerate.getState().loadPresets() } }, [project?.path]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!project?.open) return <span className="hint">Open or create a project to begin.</span>
  void tab                                                                        // D255: mounted for Episode only (the other layers have their own)
  return <SequencePanel />
}

export function PrimaryAction() {
  const { active: tab } = useSuiteRail()
  const seqLane = useSequence((s) => s.lane)
  const seqCurrent = useSequence((s) => s.current)
  const flowStart = useStory((s) => !!s.flowGraph?.start)
  markUsed('story.episode.exportResolve'); markUsed('story.episode.assemble')
  if (tab === 'episode') {
    const issues = seqLane ? laneChecklist().length : 0                           // W61: a stale or over-long shot too, not only one not final
    const n = seqLane?.clips.length ?? 0
    return (
      <div>
        {seqCurrent ? <button className="primary" disabled={!n} onClick={() => runCommand('story.episode.exportResolve')} title="The FCPXML with markers and the voice lane, the EDL, the SRT and markers.txt in one folder named after the cut; the checklist asks once, only when something is listed">Export for Resolve ▶</button>
          : <button className="primary" disabled={!flowStart} onClick={() => runCommand('story.episode.assemble')} title="A new cut of one route of the Flow, every shot at its approved take">Assemble from the Flow…</button>}
        <div className="estimate">{!seqCurrent ? <span style={{ color: 'var(--fg3)' }}>no cut open</span> : !n ? <span style={{ color: 'var(--fg3)' }}>the lane is empty</span> : issues ? <span style={{ color: 'var(--fg3)' }} title={laneChecklist().map((x) => x.what).join('\n')}>{issues} to check before the export</span> : <><span className="dot ok" />{n} clip{n === 1 ? '' : 's'} · every one a final shot</>}</div>
      </div>
    )
  }
  return null                                                                     // D255: the foot is Episode's only
}

/** D90 (02 §5): "Make frame ▸" and "Make clip ▸" — press menus of the registry's commands (the Strip, the board, the Inspector). */
function MakeMenus() {
  return <span className="make-menus"><MenuButton label="Make frame" icon={ImagePlus} items={makeFrameItems} text size={14} /><MenuButton label="Make clip" icon={Film} items={makeClipItems} text size={14} /></span>
}

// ------------------------------------------------------------------ Stage: the World editor

/** K79, K80: a field typed as raw text and committed on blur or Enter (Esc puts it back) — a variable's name renamed per keystroke lost the
 *  focus at every character, and the enum values re-joined per keystroke ate a typed comma. */
function CommitText({ value, label, placeholder, onCommit }: { value: string; label: string; placeholder?: string; onCommit: (text: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => { if (draft !== null && draft !== value) onCommit(draft); setDraft(null) }
  return <input type="text" value={draft ?? value} aria-label={label} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
    onKeyDown={(e) => { if (e.key === 'Enter') commit(); else if (e.key === 'Escape') setDraft(null) }} />
}

function VarRow({ v, active }: { v: StoryVariable; active: boolean }) {
  const rename = (text: string) => {                                                  // K79: a name another variable has is refused, said
    const r = variableName(text, (sy().world?.variables ?? []).filter((x) => x.name !== v.name).map((x) => x.name))
    if ('why' in r) { useSession.getState().toast(r.why, 'error'); return }
    if (r.name !== v.name) sy().setVariable(v.name, { name: r.name })
  }
  return (
    <div className={`row-item var-row${active ? ' active' : ''}`} data-id={v.name} onClick={() => sy().select({ kind: 'variable', id: v.name })} onContextMenu={(e) => showMenu(e, menu('variable', v.name))}>
      <CommitText value={v.name} label="variable name" placeholder="name" onCommit={rename} />
      <select value={v.type} aria-label="variable type" onChange={(e) => sy().setVariable(v.name, { type: e.target.value as StoryVariable['type'] })}><option value="bool">bool</option><option value="enum">enum</option></select>
      {v.type === 'enum'
        ? <CommitText value={v.values.join(', ')} label="enum values" placeholder="values, comma-separated" onCommit={(text) => { const values = enumValues(text); if (values.length) sy().setVariable(v.name, { values }) }} />
        : <span className="k">true / false</span>}
      {v.type === 'enum'
        ? <select value={String(v.default)} aria-label="default value" onChange={(e) => sy().setVariable(v.name, { default: e.target.value })}>{v.values.map((x) => <option key={x} value={x}>{x}</option>)}</select>
        : <select value={v.default ? 'true' : 'false'} aria-label="default value" onChange={(e) => sy().setVariable(v.name, { default: e.target.value === 'true' })}><option value="false">false</option><option value="true">true</option></select>}
      <span className="tools"><button className="quiet" title="Remove this variable" aria-label={`remove variable ${v.name}`} onClick={(e) => { e.stopPropagation(); sy().removeVariable(v.name) }}>✕</button></span>
    </div>
  )
}

/** W23 (D157, proto01_UI2 04 §7): the project's variables, a section of the Flow's left column — the Choices, Conditions and Actions read and
 *  set them (they were World's, and the new shell had no place for them). */
export function FlowVariables() {
  const world = useStory((s) => s.world)
  const selected = useStory((s) => s.selected)
  useEffect(() => { if (!useStory.getState().world) void sy().load() }, [])
  if (!world) return null
  return (
    <>
      <section className="flow-vars" data-testid="flow-variables">
        <h4>Variables <Help text={"Bool or enum flags: the Flow's Conditions read them, its Actions set them, Play shows their values."} /></h4>
        <div className="rows">
          {world.variables.map((v, i) => <VarRow key={i} v={v} active={selected?.kind === 'variable' && selected.id === v.name} />)}{/* K79: keyed by place, not by the name being typed */}
          {!world.variables.length && <span className="hint">none yet</span>}
        </div>
        <div className="adder"><CommandButton id="story.world.addVariable" text /></div>
      </section>
      <FlowTemplates />
    </>
  )
}

/** K81 (rule 3): the Shot templates' home in the shell — the Flow's left column, under the variables (World › Presets, where they were
 *  listed, is the old shell's). A click picks one; its row's buttons and its right-click use, rename or delete it. They load with the Flow. */
function FlowTemplates() {
  const ts = useStory((s) => s.shotTemplates)
  const selected = useStory((s) => s.selected)
  const menu = (): MenuItem[] => [{ cmd: 'story.template.use' }, sep, { cmd: 'story.template.rename' }, { cmd: 'story.template.delete' }]
  return (
    <section className="flow-vars flow-templates" data-testid="flow-templates">
      <h4>Shot templates <Help text={"Shots kept to start others from: a node's kind, its lines, its route and its camera. Save as a template… on a Shot's right-click keeps one; New Shot from it places one beside the node picked in the Flow (its scene, a camera on its stage)."} /></h4>
      <div className="rows">
        {ts.map((t) => {
          const pick = () => sy().select({ kind: 'template', id: t.id })
          const verb = (id: string) => (e: ReactMouseEvent) => { e.stopPropagation(); pick(); runCommand(id) }
          return (
            <div key={t.id} className={`template-row${selected?.kind === 'template' && selected.id === t.id ? ' active' : ''}`} data-template={t.id} onClick={pick}
              onContextMenu={(e) => { pick(); showMenu(e, menu()) }}>
              <span className="name" title={`${NODE_LABEL[t.node_type]}${t.lines.length ? ` · ${t.lines.length} line${t.lines.length === 1 ? '' : 's'}` : ''}${t.route ? ` · ${ROUTE_LABEL[t.route] ?? t.route}` : ''}${t.camera ? ` · ${Math.round(t.camera.focal_mm)} mm` : ''}`}>{t.name}</span>
              <span className="tools">
                <button type="button" className="quiet" title={command('story.template.use')?.label} aria-label={`New Shot from ${t.name}`} onClick={verb('story.template.use')}><CopyPlus size={14} /></button>
                <button type="button" className="quiet" title={command('story.template.rename')?.label} aria-label={`Rename ${t.name}`} onClick={verb('story.template.rename')}><Pencil size={14} /></button>
                <button type="button" className="quiet" title={command('story.template.delete')?.label} aria-label={`Delete ${t.name}`} onClick={verb('story.template.delete')}><Trash2 size={14} /></button>
              </span>
            </div>
          )
        })}
        {!ts.length && <span className="hint">none yet</span>}
      </div>
    </section>
  )
}

/** RC2e: the picked Shot template in the World Inspector — what it keeps, and its verbs. */
function TemplateEditor({ id }: { id: string }) {
  const t = useStory((s) => s.shotTemplates.find((x) => x.id === id))
  if (!t) return null
  return (
    <>
      <h4>Shot template · {t.name}</h4>
      <div className="kv">
        <span>kind</span><span>{NODE_LABEL[t.node_type]}</span>
        <span>route</span><span>{t.route ? ROUTE_LABEL[t.route] ?? t.route : '—'}</span>
        <span>lines</span><span>{t.lines.length ? t.lines.map((l) => l.text).join(' / ') : '—'}</span>
        <span>camera</span><span>{t.camera ? `${t.camera.name} · ${Math.round(t.camera.focal_mm)} mm${t.camera.keys.length ? ` · ${t.camera.keys.length} keys` : ''}` : 'none (it was not on a stage)'}</span>
      </div>
      <div className="verbs"><CommandButton id="story.template.use" text /><CommandButton id="story.template.rename" text /><CommandButton id="story.template.delete" text /></div>
    </>
  )
}

// ------------------------------------------------------------------ Stage: the Cast version page

// ------------------------------------------------------------------ Stage: the shot board

// ------------------------------------------------------------------ Stage: play mode (no model is ever invoked — loom R143)
export function PlayView() {
  markUsed('story.flow.next'); markUsed('story.flow.restart'); markUsed('story.flow.stop')
  const play = useStory((s) => s.play)
  const flowNodes = useStory((s) => s.flowNodes)
  const shots = useStory((s) => s.shots)
  const clipsById = useStory((s) => s.clipsById)
  const profiles = useStory((s) => s.profiles)
  if (!play) return null
  const n = play.node ? flowNodes[play.node] : undefined
  const sh = n?.shot_id ? shots.find((s) => s.id === n.shot_id) : undefined
  const v = sh?.versions.find((x) => x.id === (n?.shot_version ?? sh.current))
  const clip = v?.clip_id ? clipsById[v.clip_id] : undefined
  const speaker = (id: string | null | undefined) => (id ? profiles.find((p) => p.id === id)?.name ?? id : null)
  return (
    <div className="play-view" data-testid="play-view">
      <div className="play-stage">
        {n && clip ? <video key={clip.id} autoPlay controls src={api.fileUrl(`/clips/${clip.id}/proxy.mp4`)} aria-label="the node's clip" />
          : n && v?.frame_asset_id ? <img src={api.thumbUrl(v.frame_asset_id, 1024)} alt="" aria-label="the node's frame" />
          : <div className="play-card">{play.ended ? 'The end.' : n ? `${NODE_LABEL[n.type]} · ${n.title || ''}${n.shot_id ? '' : ' (no shot bound)'}` : ''}</div>}
      </div>
      {n?.type === 'shot' && n.lines.length > 0 && <div className="play-lines">{n.lines.map((l, i) => <p key={i}>{speaker(l.speaker) && <b>{speaker(l.speaker)}: </b>}{l.text}</p>)}</div>}
      <div className="play-controls">
        {play.ended ? <button className="primary restart" onClick={() => runCommand('story.flow.restart')}>Restart</button>
          : n?.type === 'choice' ? optionsAvailable(n, play.vars).map((o: FlowOption) => <button key={o.id} className="option primary" onClick={() => sy().playNext(o.id)}>{o.label || '…'}</button>)
          : <button className="primary next" onClick={() => runCommand('story.flow.next')}>Next ▸</button>}
        {!play.ended && <CommandButton id="story.flow.restart" />}<button onClick={() => runCommand('story.flow.stop')}>Stop</button>
        <span className="hint">{play.trail.length} step{play.trail.length === 1 ? '' : 's'} · {Object.entries(play.vars).map(([k, val]) => `${k} = ${String(val)}`).join(' · ') || 'no variables'}</span>
      </div>
    </div>
  )
}

export function Stage() {
  const project = useSession((s) => s.project)
  const { active: tab } = useSuiteRail()
  const play = useStory((s) => s.play)
  markUsed('story.world.addVariable'); markUsed('story.world.remove')
  if (!project?.open) return <div className="story-empty"><div>Open or create a project to begin.</div></div>
   // D125 (SP3): the board, the selected shot's page under it
  void tab; void play                                                             // D255: mounted for Episode only
  return <SequenceStage />
}

// ------------------------------------------------------------------ Inspector

/** D125 (#4, S10): Shots' Inspector — the shot's node first (when a Flow node owns it), then the shot: the same panel as the Flow's. */
function ShotInspector() {
  const shots = useStory((s) => s.shots)
  const shotId = useStory((s) => s.shotId)
  const flowNodes = useStory((s) => s.flowNodes)
  const s = shots.find((x) => x.id === shotId)
  if (!s) return <span className="hint">Nothing selected.</span>
  return <NodeShotPanel n={s.owner_node ? flowNodes[s.owner_node] : undefined} s={s} />
}

/** D125 (#4, S10): a node and its shot as one panel — the node's own fields, then its shot's (the selected shot: selecting a node selects
 *  its shot, and a shot its node, so the shot verbs and the node verbs both act on what is shown). */
function NodeShotPanel({ n, s }: { n?: FlowNode; s?: Shot }) {
  const visual = n?.type === 'shot'
  const shotId = useStory((st) => st.shotId)
  useEffect(() => { if (s && shotId !== s.id) sy().selectShot(s.id, n?.shot_version) }, [s, shotId, n?.shot_version])   // the shot verbs act on the shot shown (a node picked before the shots loaded)
  return (
    <div className="story-insp node-insp" data-testid="node-shot-panel">
      {n && <NodeFields n={n} />}
      {visual && !s && <UnboundShot n={n!} />}
      {s && <ShotFields s={s} n={visual ? n : undefined} />}
      {n && <div className="verbs"><CommandButton id="story.flow.duplicate" text /><CommandButton id="story.flow.delete" text /></div>}
    </div>
  )
}

/** The shot's half of the panel: its name and versions, the shown version's fields and verbs, its recipe (RC0) and lip-sync. */
function ShotFields({ s, n }: { s: Shot; n?: FlowNode }) {
  const shotVersionId = useStory((st) => st.shotVersionId)
  const clipsById = useStory((st) => st.clipsById)
  const stagesLite = useStory((st) => st.stagesLite)
  const flowNodes = useStory((st) => st.flowNodes)
  const v = s.versions.find((x) => x.id === (shotVersionId ?? s.current))
  const clip = v?.clip_id ? clipsById[v.clip_id] : undefined
  const stage = v?.stage_id ? stagesLite.find((x) => x.id === v.stage_id) : undefined
  return (
    <>
      <h4 className="shot-head">Shot · {s.name}</h4>
      <div className="kv">
        {!n && <><span>name</span><input type="text" value={s.name} aria-label="shot name" onChange={(e) => sy().renameShot(e.target.value)} /></>}{/* RC2a: with its node, the node's title is the name */}
        {!n && <><span>node</span><span>{s.owner_node ? nodeName(flowNodes, s.owner_node) : '—'}</span></>}
        {n && <MadeElsewhere n={n} />}
      </div>
      {v && <ShotVersionFields v={v} clip={clip} stage={stage} />}
      {v && <RecipeSteps shotId={s.id} version={v.id} editable={v.state === 'open'} run="story.shot.runStale" />}{/* RC0 (D96) */}
      {v && v.state === 'open' && <LipsyncBlock v={v} ownerNode={s.owner_node ?? null} />}
      <div className="verbs">{n ? <CommandButton id="story.flow.openShot" text /> : null}<CommandButton id="story.level.openShot" text /><CommandButton id="story.shot.release" text /><CommandButton id="story.shot.delete" text /></div>
    </>
  )
}

/** RC2a: the shots made elsewhere (each a Shot node outside the routes) a node can take as its own — the node's shot, if it has work in
 *  it, moves out to a node of its own (nothing is lost). */
function useMadeElsewhere(n: FlowNode): Shot[] {
  const shots = useStory((s) => s.shots)
  const flowNodes = useStory((s) => s.flowNodes)
  const graph = useStory((s) => s.flowGraph)
  return shots.filter((s) => { const o = s.owner_node ? flowNodes[s.owner_node] : undefined; return s.owner_node !== n.id && (!o || bareNode(o, graph)) })
}
function MadeElsewhere({ n }: { n: FlowNode }) {
  const made = useMadeElsewhere(n)
  if (!made.length) return null
  return <><span>take</span><select value="" aria-label="bind shot" title="A shot made elsewhere (a Shot node outside the routes) becomes this node's shot; its own, if it has work in it, moves to a node of its own"
    onChange={(e) => { if (e.target.value) void sy().bindShot(n.id, e.target.value) }}><option value="">a shot made elsewhere…</option>{made.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></>
}

/** A visual node without a shot (made with `shot: false` through the API): its own, or a shot made elsewhere. */
function UnboundShot({ n }: { n: FlowNode }) {
  return (
    <>
      <h4>Shot</h4>
      <div className="kv"><MadeElsewhere n={n} /></div>
      <div className="verbs"><CommandButton id="story.flow.newShot" text /></div>
    </>
  )
}

/** RC2f: a stage shared with other Shots is linked — who shares it, and *Make its stage independent*. */
function StageShared({ v }: { v: ShotVersion }) {
  const shotId = useStory((s) => s.shotId)
  useStory((s) => s.shots)
  const users = shotId && v.stage_id ? stageUsers(shotId, v.stage_id) : []
  if (!users.length) return null
  return <><span>stage</span><span className="linked" title={`the same set, props, lights and figures as ${users.map((u) => u.name).join(', ')} — an edit there shows here`} data-linked="stage">
    linked · {users.length + 1} Shots <CommandButton id="story.shot.ownStage" text /></span></>
}

function ShotVersionFields({ v, clip, stage }: { v: ShotVersion; clip?: { frames: number; fps: number; w: number; h: number }; stage?: { name: string; revision: number } }) {
  return (
    <>
      <h4>The shot · {v.state === 'final' ? 'marked final' : 'open'}{sy().shotStale(v) ? ' · stale' : ''}</h4>{/* PO1c (D205): no versions — the one in use is the shot */}
      <div className="kv">
        <span>source</span><span>{v.stage_id ? `${stage?.name ?? v.stage_id} · camera ${v.camera_id}${v.stage_revision !== null && v.stage_revision !== undefined ? ` · rev ${v.stage_revision}` : ''}` : 'none (a clip or takes)'}</span>
        {v.stage_id && <StageShared v={v} />}
        <span>frame</span><span>{v.frame_asset_id ? <img className="insp-thumb small" src={api.thumbUrl(v.frame_asset_id, 256)} alt="" /> : '—'}</span>
        <span>clip</span><span>{clip ? `${clip.frames} f @ ${clip.fps} · ${clip.w}×${clip.h}` : v.clip_id ?? '—'}</span>
        <span>takes</span><span>{v.takes.length}</span>
        <span>created</span><span>{localTime(v.created_at)}</span>
        {v.finalized_at && <><span>marked final</span><span>{localTime(v.finalized_at)}</span></>}
      </div>
      <div className="verbs"><CommandButton id="story.shot.finalize" text /></div>
      <div className="verbs"><MakeMenus /></div>
      <div className="verbs"><CommandButton id="story.shot.openStage" text /><CommandButton id="story.shot.openAnimate" text /></div>
    </>
  )
}

export function LinesEditor({ n }: { n: FlowNode }) {
  const profiles = useStory((s) => s.profiles)
  const voices = useStory((s) => s.voices)
  const voiceId = useStory((s) => s.voiceId)
  const caps = useSession((s) => s.capabilities?.voice)
  const setLines = (lines: FlowNode['lines']) => void sy().patchNode(n.id, { lines })
  return (
    <div className="lines-editor">
      {n.lines.map((l, i) => (
        <div key={i} className="line-row">
          <select value={l.speaker ?? ''} aria-label={`speaker ${i + 1}`} onChange={(e) => setLines(n.lines.map((x, k) => (k === i ? { ...x, speaker: e.target.value || null } : x)))}>
            <option value="">(no speaker)</option>{profiles.filter((p) => p.cls === 'character').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <input type="text" value={l.text} aria-label={`line ${i + 1}`} placeholder="the line" onChange={(e) => setLines(n.lines.map((x, k) => (k === i ? { ...x, text: e.target.value } : x)))} />
          <LineVoice n={n} i={i} l={l} available={!!caps?.available} />
          <button className="quiet" title="Remove the line" aria-label={`remove line ${i + 1}`} onClick={() => setLines(n.lines.filter((_, k) => k !== i))}>✕</button>
        </div>
      ))}
      <button className="quiet" onClick={() => setLines([...n.lines, { speaker: null, text: '', audio_asset_id: null, audio_text: null, speed: null, audio_speed: null }])} title="Add a line">+ line</button>
      {caps?.available && n.lines.length > 0 && (
        <div className="voice-row">
          <select aria-label="fallback voice" value={voiceId ?? ''} title="The voice for lines whose speaker has none (a character's own voice is set in World)" onChange={(e) => sy().setVoiceId(e.target.value || null)}>
            <option value="">voice for lines without a speaker's own…</option>{voices.map((v) => <option key={v.id} value={v.id}>{voiceLabel(v)}</option>)}
          </select>
          <CommandButton id="story.flow.voiceAll" text />
        </div>
      )}
    </div>
  )
}

/** RS4b (D197 Q19, A41): one line's editor — Clay's Inspector, the line picked on the Lines track: who says it, the words, its pace (the draft
 *  tier's, 0.5–2; the cloning tier speaks at its own), its voice (▶, Voice again) and Remove. The whole list stays in Shots' header until RS5. */
export function LineEditor({ n, i, onRemoved }: { n: FlowNode; i: number; onRemoved?: () => void }) {
  const profiles = useStory((s) => s.profiles)
  const voices = useStory((s) => s.voices)
  const voiceId = useStory((s) => s.voiceId)
  const caps = useSession((s) => s.capabilities?.voice) as ({ available?: boolean; speed?: { min: number; max: number; default: number } } | undefined)
  const [pace, setPace] = useState<string | null>(null)
  const l = n.lines[i]
  if (!l) return <span className="hint">That line is gone.</span>
  const setLines = (lines: FlowNode['lines']) => void sy().patchNode(n.id, { lines })
  const patch = (x: Partial<FlowNode['lines'][number]>) => setLines(n.lines.map((y, k) => (k === i ? { ...y, ...x } : y)))
  const who = l.speaker ? profiles.find((p) => p.id === l.speaker) : undefined
  const voice = voices.find((v) => v.id === (who?.voice_id ?? voiceId))
  const sp = caps?.speed ?? { min: 0.5, max: 2, default: 1 }
  const cloning = voice?.tier === 'cloning'
  const commitPace = () => {
    const x = Number(pace)
    setPace(null)
    if (!Number.isFinite(x)) return
    const v = Math.round(Math.min(sp.max, Math.max(sp.min, x)) * 100) / 100
    if (v !== (l.speed ?? sp.default)) patch({ speed: v === sp.default ? null : v })
  }
  const state = !l.audio_asset_id ? 'not voiced yet' : lineVoiceStale(l) ? 'changed since it was voiced' : 'voiced'
  return (
    <div className="line-editor" data-testid="line-editor" data-line={i}>
      <h4>Line {i + 1}</h4>
      <div className="kv"><span>who</span>
        <select value={l.speaker ?? ''} aria-label="the line's speaker" onChange={(e) => patch({ speaker: e.target.value || null })}>
          <option value="">(no speaker)</option>{profiles.filter((p) => p.cls === 'character').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></div>
      <div className="kv stack"><span>words</span>
        <textarea rows={3} value={l.text} aria-label="the line's words" placeholder="the line" onChange={(e) => patch({ text: e.target.value })} /></div>
      <div className="kv"><span>pace <Help text={`How fast the line is spoken, ${sp.min}–${sp.max} (1 is the voice's own). The draft tier (Kokoro) reads it; a cloned voice speaks at its own pace. Changed after the line was voiced, the line is voiced again with the others.`} /></span>
        <span className="line-pace"><input type="number" min={sp.min} max={sp.max} step={0.05} aria-label="the line's pace" disabled={cloning}
          title={cloning ? 'a cloned voice speaks at its own pace' : undefined} value={pace ?? String(l.speed ?? sp.default)}
          onChange={(e) => setPace(e.target.value)} onBlur={commitPace} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />×</span></div>
      <div className="kv"><span>voice</span>
        <span className="line-voice-row"><span className="w-val">{voice ? voiceLabel(voice) : 'none yet'} · {state}</span>
          <LineVoice n={n} i={i} l={l} available={!!caps?.available} /></span></div>
      <button className="quiet danger" onClick={() => { setLines(n.lines.filter((_, k) => k !== i)); onRemoved?.() }}>Remove the line</button>
    </div>
  )
}

/** CN2: a line's voice — ▶ plays the spoken line (marked when the words changed since), 🎙 speaks it (its speaker's voice, else the fallback). */
function LineVoice({ n, i, l, available }: { n: FlowNode; i: number; l: FlowNode['lines'][number]; available: boolean }) {
  markUsed('story.flow.voiceLine')
  const jobs = useSession((s) => s.jobs)
  const job = ttsJobFor(jobs, n.id, i)
  const busy = !!job && ['staged', 'queued', 'running'].includes(job.status)
  const stale = lineVoiceStale(l)                                                    // K96: trimmed, as the server compares
  const audio = l.audio_asset_id
  return (
    <span className="line-voice">
      {audio && <button className={`quiet play${stale ? ' stale' : ''}`} title={stale ? 'Play the spoken line — the words changed since; voice it again' : 'Play the spoken line'} aria-label={`play line ${i + 1}`} onClick={() => sy().playLine(audio)}>▶</button>}
      <button className="quiet" disabled={busy || !available || !l.text.trim()} aria-label={`voice line ${i + 1}`}
        title={busy ? `speaking… (${job?.status}${job?.progress_text ? ` · ${job.progress_text}` : ''})` : job?.status === 'failed' ? `the last voice job failed: ${job.error ?? ''} — try again` : audio ? 'Voice this line again' : "Voice this line (its speaker's voice, else the voice picked below)"}
        onClick={() => runOnItem({ line: { node: n.id, index: i } }, 'story.flow.voiceLine')}>{busy ? '…' : <Mic size={13} aria-hidden />}</button>
    </span>
  )
}

function OptionsEditor({ n }: { n: FlowNode }) {
  const world = useStory((s) => s.world)
  const vars = world?.variables ?? []                                                           // derived in render: a selector must not return a fresh array
  const setOptions = (options: FlowNode['options']) => void sy().patchNode(n.id, { options })
  return (
    <div className="lines-editor">
      {n.options.map((o, i) => (
        <div key={o.id} className="line-row option-row">
          <input type="text" value={o.label} aria-label={`option ${i + 1}`} placeholder="the option's label" onChange={(e) => setOptions(n.options.map((x) => (x.id === o.id ? { ...x, label: e.target.value } : x)))} />
          <select value={o.require?.var ? `${String(o.require.var)}=${String(o.require.value)}` : ''} aria-label={`option ${i + 1} requires`} title="Offered only when this holds" onChange={(e) => { const [vv, val] = e.target.value.split('='); setOptions(n.options.map((x) => (x.id === o.id ? { ...x, require: vv ? { var: vv, value: val === 'true' ? true : val === 'false' ? false : val } : null } : x))) }}>
            <option value="">always</option>{vars.flatMap((v) => (v.type === 'bool' ? ['true', 'false'] : v.values).map((val) => <option key={`${v.name}=${val}`} value={`${v.name}=${val}`}>{v.name} = {val}</option>))}
          </select>
          <button className="quiet" title="Remove the option" aria-label={`remove option ${i + 1}`} onClick={() => setOptions(n.options.filter((x) => x.id !== o.id))}>✕</button>
        </div>
      ))}
      <button className="quiet" onClick={() => setOptions([...n.options, { id: `opt_${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`, label: '', require: null, set: [] }])} title="Add an option">+ option</button>
    </div>
  )
}

function SetsEditor({ n, sets, onChange }: { n: FlowNode; sets: Record<string, unknown>[]; onChange: (s: Record<string, unknown>[]) => void }) {
  const world = useStory((s) => s.world)
  const vars = world?.variables ?? []                                                           // derived in render: a selector must not return a fresh array
  void n
  return (
    <div className="lines-editor">
      {sets.map((s, i) => (
        <div key={i} className="line-row set-row">
          <select value={String(s.var ?? '')} aria-label={`set ${i + 1} variable`} onChange={(e) => onChange(sets.map((x, k) => (k === i ? { ...x, var: e.target.value } : x)))}><option value="">variable</option>{vars.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}</select>
          {(() => { const v = vars.find((x) => x.name === s.var); const vals = v ? (v.type === 'bool' ? ['true', 'false'] : v.values) : []
            return <select value={String(s.value ?? '')} aria-label={`set ${i + 1} value`} onChange={(e) => onChange(sets.map((x, k) => (k === i ? { ...x, value: e.target.value === 'true' ? true : e.target.value === 'false' ? false : e.target.value } : x)))}>{vals.map((val) => <option key={val} value={val}>{val}</option>)}</select> })()}
          <button className="quiet" aria-label={`remove set ${i + 1}`} onClick={() => onChange(sets.filter((_, k) => k !== i))}>✕</button>
        </div>
      ))}
      <button className="quiet" onClick={() => onChange([...sets, { var: vars[0]?.name ?? '', value: vars[0] ? (vars[0].type === 'bool' ? true : vars[0].values[0]) : '' }])} title="Set a variable">+ set</button>
    </div>
  )
}

/** D90 (02 §4.2): the node's board — an album group (picked here, or a group card dropped on the node), its cover and count; a Dialogue or
 *  Shot node's board gives Make frame its references. */
function BoardField({ n }: { n: FlowNode }) {
  const tree = useAlbum((a) => a.tree)
  const [homes, setHomes] = useState<BinNode[] | null>(null)
  useEffect(() => { if (!useAlbum.getState().tree) void useAlbum.getState().load() }, [])
  useEffect(() => { let live = true; void unwrap(http.GET('/bin/tree')).then((t) => { if (live) setHomes(t.homes) }).catch(() => undefined); return () => { live = false } }, [])
  const pages = boardPages(homes, n.shot_id)                                       // W27: World's pages and this shot's, not every page
  const g = findNode(tree, n.board_group_id)
  return (
    <>
      <h4>Board <Help text={"References, mood, places — a group of the album."} /></h4>
      <div className="kv board-field">
        <span>group</span>
        <select value={n.board_group_id ?? ''} aria-label="board" onChange={(e) => void sy().patchNode(n.id, { board_group_id: e.target.value || null })}>
          <option value="">(no board)</option>
          {n.board_group_id && !g && <option value={n.board_group_id}>(a deleted group)</option>}
          {flatGroups(tree).filter(({ node }) => !pages || pages.has(node.id) || node.id === n.board_group_id).map(({ node, depth }) => <option key={node.id} value={node.id}>{`${'\u00a0\u00a0'.repeat(depth)}${node.name} · ${node.total}`}</option>)}
        </select>
        {g && <><span>cover</span><span>{g.cover_ids[0] ? <img className="insp-thumb small" src={api.thumbUrl(g.cover_ids[0], 256)} alt="" /> : <span className="hint">an empty group</span>}</span></>}
      </div>
      <div className="verbs"><CommandButton id="story.flow.openBoard" text /><CommandButton id="story.flow.clearBoard" text /></div>
    </>
  )
}

/** D93 (C7): where a Dialogue or Shot node happens — a Cast place (its hero beside the select); Make frame ▸ links Generate's scene to it. */
function PlaceField({ n }: { n: FlowNode }) {
  const profiles = useStory((s) => s.profiles)
  const places = profiles.filter((p) => p.cls === 'place')
  const cur = n.place_id ? profiles.find((p) => p.id === n.place_id) : undefined
  const hero = cur?.versions.find((v) => v.id === cur.current)?.hero_asset_id
  return (
    <div className="kv place-field">
      <span>where</span>
      <select value={n.place_id ?? ''} aria-label="where (a World place)" title="A World place: Make frame ▸ links Generate's scene to it (its sheet and references)" onChange={(e) => void sy().patchNode(n.id, { place_id: e.target.value || null })}>
        <option value="">(no place)</option>
        {n.place_id && !cur && <option value={n.place_id}>(a deleted place)</option>}
        {places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      {cur && <><span /><span className="place-hero">{hero ? <img className="place-thumb" src={api.thumbUrl(hero, 256)} alt="" /> : null}<span className="hint">{cur.name} · {cur.current}</span></span></>}
      {!places.length && <><span /><span className="hint">no places yet <Help text={"Make one in World: its places."} /></span></>}
      {n.place_id && <><span /><span><CommandButton id="story.flow.placeForward" text size={14} /></span></>}{/* D125 (S7) */}
    </div>
  )
}

/** D93 follow-up: which version of each speaking character the node uses — a chip per speaker ("current ▾", or "v2 · rain gear ▾" when
 *  pinned); Make frame ▸ uses it, unless the bound shot's stage binds the character to another version (the Stage binding wins — said here). */
function SpeakerVersions({ n }: { n: FlowNode }) {
  const profiles = useStory((s) => s.profiles)
  const shots = useStory((s) => s.shots)
  const sh = n.shot_id ? shots.find((s) => s.id === n.shot_id) : undefined
  const stageId = sh?.versions.find((v) => v.id === (n.shot_version ?? sh.current))?.stage_id ?? null
  const [loaded, setLoaded] = useState<{ stage: string; figs: StageObject[] } | null>(null)        // the bound shot's stage figures (Stage wins)
  const figs = loaded && loaded.stage === stageId ? loaded.figs : []
  useEffect(() => {
    let off = false
    if (stageId) void unwrap(http.GET('/stages/{st_id}', { params: { path: { st_id: stageId } } }))
      .then((s) => { if (!off) setLoaded({ stage: stageId, figs: s.objects.filter((o) => o.kind === 'mannequin') }) }).catch(() => { if (!off) setLoaded({ stage: stageId, figs: [] }) })
    return () => { off = true }
  }, [stageId])
  const speakers = speakersOf(n, profiles)
  if (!speakers.length) return null
  const pin = (pid: string, vid: string | null) => {
    const next = { ...(n.speaker_versions ?? {}) }
    if (vid) next[pid] = vid; else delete next[pid]
    void sy().patchNode(n.id, { speaker_versions: next })
  }
  return (
    <>
      <h4>Speakers <Help text={"The version each one wears here. In a scene its Shots share them (linked): a change here is the scene's, unless this Shot keeps its own."} /></h4>
      {n.scene_id && <div className="linked-row" data-linked="cast">{n.own.includes('cast') ? 'its own' : 'linked · the scene\'s'} <CommandButton id="story.flow.ownCast" text /><CommandButton id="story.flow.linkCast" text /></div>}
      <div className="speaker-versions" data-testid="speaker-versions">
        {speakers.map((p) => {
          const pinned = n.speaker_versions?.[p.id] ?? null
          const pv = pinned ? p.versions.find((v) => v.id === pinned) : undefined
          const cur = p.versions.find((v) => v.id === p.current)
          const sv = speakerVersion(p, n, figs)
          const hero = (pv ?? cur)?.hero_asset_id
          const items = (): MenuItem[] => [
            { label: `current (${cur ? versionName(cur) : p.current})`, checked: !pinned, run: () => pin(p.id, null) }, sep,
            ...p.versions.map((v) => ({ label: `${versionName(v)}${v.state === 'final' ? ' · final' : ''}`, checked: pinned === v.id, run: () => pin(p.id, v.id) })),
          ]
          const stageWins = sv.from === 'stage' && sv.version !== (pv ? pv.id : p.current)
          return (
            <div key={p.id} className="speaker-row" data-profile={p.id}>
              {hero ? <img className="speaker-thumb" src={api.thumbUrl(hero, 256)} alt="" /> : <span className="speaker-thumb" />}
              <span className="who">{p.name}</span>
              <button type="button" className={`version-chip${pv ? ' pinned' : ''}`} aria-haspopup="menu" aria-label={`${p.name}'s version`}
                title={`The version of ${p.name} this node uses — Make frame ▸ links the subject at it (press and drag to one, or click)`}
                onPointerDown={(e) => openPressMenu(e, items)} onContextMenu={(e) => e.preventDefault()}>
                {pv ? versionName(pv) : 'current'} <span className="caret">▾</span>
              </button>
              {pinned && !pv && <span className="hint">{pinned} was deleted — the current one is used</span>}
              {stageWins && <span className="hint stage-wins">the shot's stage binds {sv.version} — the Stage binding wins</span>}
            </div>
          )
        })}
      </div>
    </>
  )
}

function NodeInspector() {
  const nodeId = useStory((s) => s.nodeId)
  const flowNodes = useStory((s) => s.flowNodes)
  const shots = useStory((s) => s.shots)
  const problems = useStory((s) => s.problems)
  markUsed('story.flow.openBoard'); markUsed('story.flow.clearBoard')
  markUsed('story.flow.delete'); markUsed('story.flow.duplicate'); markUsed('story.flow.newShot'); markUsed('story.flow.openShot'); markUsed('story.flow.voiceAll')
  markUsed('story.flow.placeForward')
  for (const t of ['start', 'hub', 'choice', 'condition', 'action', 'shot', 'jump', 'comment']) markUsed(`story.flow.add.${t}`)
  const n = nodeId ? flowNodes[nodeId] : undefined
  if (!n) return (
    <div className="story-insp">
      {problems && <><h4>Validation</h4><ul className="flow-problems">{problems.map((p, i) => <li key={i} className={p.code}><button className="link" onClick={() => sy().selectNode(p.node_id)}>{p.message}</button></li>)}{!problems.length && <li className="ok">No problems.</li>}</ul></>}
      <span className="hint">Nothing selected. <Help text={"Select a node on the canvas or in the outline."} /></span>
    </div>
  )
  const sh = n.shot_id ? shots.find((s) => s.id === n.shot_id) : undefined
  return <NodeShotPanel n={n} s={sh} />                                              // D125 (S10): the same panel as Shots'
}

/** The node's half of the panel: its type and title, its own fields by type, where, its speakers' versions, its board, its problems. */
/** RC2c: the node's scene group — pick one to join it, (none) to leave; *Make a scene of it…* and *New Shot from this Shot* beside. */
function SceneField({ n }: { n: FlowNode }) {
  const scenes = useStory((s) => s.scenes)
  return (
    <>
      <div className="kv">
        <span>sequence <Help text="A sequence frames Shots in one place and time — a dialogue in shot / reverse-shot is several Shots, one sequence (RS3, D197 Q10: each Shot is its own scene; the sequence groups them, its words go into their pictures). Episode grades a sequence as one." /></span>
        <select value={n.scene_id ?? ''} aria-label="node scene" onChange={(e) => { const sid = e.target.value; if (sid) void sy().sceneMembers(sid, [n.id], []); else if (n.scene_id) void sy().sceneMembers(n.scene_id, [], [n.id]) }}>
          <option value="">(none)</option>{scenes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
      </div>
      <div className="verbs"><CommandButton id="story.scene.make" text /><CommandButton id="story.flow.sibling" text /></div>
    </>
  )
}

function NodeFields({ n }: { n: FlowNode }) {
  const flowNodes = useStory((s) => s.flowNodes)
  const problems = useStory((s) => s.problems)
  const world = useStory((s) => s.world)
  const vars = world?.variables ?? []                                                           // derived in render: a selector must not return a fresh array
  const mine = problems?.filter((p) => p.node_id === n.id) ?? []
  const visual = n.type === 'shot'
  return (
    <>
      <h4>{n.title ? `${NODE_LABEL[n.type]} · ${n.title}` : `${NODE_LABEL[n.type]} (untitled)`}</h4>{/* W28: not its raw id */}
      <div className="kv">
        <span>type</span>
        <select value={n.type} aria-label="node type" onChange={(e) => void sy().patchNode(n.id, { type: e.target.value as FlowNode['type'] })}>{(Object.keys(NODE_LABEL) as FlowNode['type'][]).map((t) => <option key={t} value={t}>{NODE_LABEL[t]}</option>)}</select>
        <span>title</span><input type="text" value={n.title} aria-label="node title" onChange={(e) => void sy().patchNode(n.id, { title: e.target.value })} />
        {n.type === 'comment' && <><span>text</span><textarea rows={3} value={n.text} aria-label="note text" onChange={(e) => void sy().patchNode(n.id, { text: e.target.value })} /></>}
        {n.type === 'shot' && <><span>description</span><textarea rows={2} value={n.text} aria-label="shot line" placeholder="what happens (a beat's line lands here)" onChange={(e) => void sy().patchNode(n.id, { text: e.target.value })} /></>}
        {n.type === 'jump' && <><span>target</span><select value={n.target ?? ''} aria-label="jump target" onChange={(e) => void sy().patchNode(n.id, { target: e.target.value || null })}><option value="">(none)</option>{Object.values(flowNodes).filter((x) => x.id !== n.id && x.type !== 'comment').map((x) => <option key={x.id} value={x.id}>{x.title || NODE_LABEL[x.type]}</option>)}</select></>}
        {n.type === 'condition' && <><span>condition</span><div className="cond-row">
          <select value={n.cond?.var ?? ''} aria-label="condition variable" onChange={(e) => void sy().patchNode(n.id, { cond: { var: e.target.value, op: n.cond?.op ?? 'eq', value: n.cond?.value ?? true } })}><option value="">variable</option>{vars.map((v) => <option key={v.name} value={v.name}>{v.name}</option>)}</select>
          <select value={n.cond?.op ?? 'eq'} aria-label="condition operator" onChange={(e) => void sy().patchNode(n.id, { cond: { var: n.cond?.var ?? '', op: e.target.value as 'eq' | 'ne', value: n.cond?.value ?? true } })}><option value="eq">=</option><option value="ne">≠</option></select>
          {(() => { const v = vars.find((x) => x.name === n.cond?.var); const vals = v ? (v.type === 'bool' ? ['true', 'false'] : v.values) : ['true', 'false']
            return <select value={String(n.cond?.value ?? 'true')} aria-label="condition value" onChange={(e) => void sy().patchNode(n.id, { cond: { var: n.cond?.var ?? '', op: n.cond?.op ?? 'eq', value: e.target.value === 'true' ? true : e.target.value === 'false' ? false : e.target.value } })}>{vals.map((val) => <option key={val} value={val}>{val}</option>)}</select> })()}
        </div></>}
      </div>
      {n.type === 'shot' && <><h4>Lines</h4><LinesEditor n={n} /></>}{/* U2 (G5): a Shot speaks — a Dialogue was a Shot with lines */}
      {n.type === 'choice' && <><h4>Options <Help text={"Each is an out-port."} /></h4><OptionsEditor n={n} /></>}
      {n.type === 'action' && <><h4>Sets</h4><SetsEditor n={n} sets={n.set} onChange={(set) => void sy().patchNode(n.id, { set })} /></>}
      {visual && <PlaceField n={n} />}
      <SceneField n={n} />
      {visual && <SpeakerVersions n={n} />}
      <BoardField n={n} />
      {mine.length > 0 && <><h4>Problems</h4><ul className="flow-problems">{mine.map((p, i) => <li key={i} className={p.code}>{p.message}</li>)}</ul></>}
    </>
  )
}

/** K9a–K9d (proto03 19 §2): Episode's Properties — the picked strip (D217: a pick shows the tab) and the cut's Output (its export and
 *  delivery), shown when an export lands so its *last:* line is in view. */
export function EpisodeProperties() {
  const sel = useSequence((s) => s.selected)
  const lastExport = useSequence((s) => s.lastExport)
  const seen = useRef(lastExport)                                               // JF4 (review J16): the export present at mount is not news —
  useEffect(() => {                                                            // only one landing while Episode is open shows Output
    if (lastExport && lastExport !== seen.current) showTab('episode', 'output')
    seen.current = lastExport
  }, [lastExport])
  return <Properties place="episode" pick={sel != null ? { tab: 'strip', key: String(sel) } : null}
    tabs={[{ id: 'strip', body: <Pane><Inspector /></Pane> }, { id: 'output', body: <Pane><SequenceOutput /></Pane> }]} />
}

export function Inspector() {
  const world = useStory((s) => s.world)
  const lib = useLibrary((l) => l.library)                                // D92 (a stable selection: the record, not a fresh list)
  const libEntries = lib?.entries ?? []
  const selected = useStory((s) => s.selected)
  const project = useSession((s) => s.project)
  const { active: tab } = useSuiteRail()
  if (!project?.open) return <span className="hint">Nothing selected.</span>
  if (tab === 'shots') return <ShotInspector />
  if (tab === 'flow') return <NodeInspector />
  if (tab === 'episode') return <SequenceInspector />
  if (!world) return <span className="hint">Nothing selected.</span>
  const fmt = project.format
  const style = selected?.kind === 'style' ? world.styles.find((s) => s.id === selected.id) : undefined
  const beat = selected?.kind === 'beat' ? world.spine.find((b) => b.id === selected.id) : undefined
  const variable = selected?.kind === 'variable' ? world.variables.find((v) => v.name === selected.id) : undefined
  const entry = selected?.kind === 'entry' ? libEntries.find((e) => e.id === selected.id) : undefined
  return (
    <div className="story-insp">
      <h4>World</h4>
      <div className="kv">
        <span>format</span><span title="Fixed at the project's creation; a shot's clip must be at this size to be marked final">{fmt ? `${fmt.aspect[0]}:${fmt.aspect[1]} · ${fmt.width}×${fmt.height} · ${fmt.fps} fps` : '—'}</span>
        <span>styles</span><span>{world.styles.length}</span>
        <span>library</span><span>{libEntries.length}</span>
        <span>beats</span><span>{world.spine.length}</span>
        <span>variables</span><span>{world.variables.length}</span>
        <span>revision</span><span>{world.revision}</span>
      </div>
      {style && <StyleEditor key={style.id} s={style} isDefault={world.default_style === style.id} />}
      {entry && <EntryEditor key={entry.id} e={entry} />}
      {selected?.kind === 'panel' && <PanelEditor name={selected.id} />}
      {selected?.kind === 'template' && <TemplateEditor id={selected.id} />}
      {beat && <>
        <h4>Beat {world.spine.indexOf(beat) + 1}</h4>
        <div className="kv">
          <span>title</span><input type="text" value={beat.title} aria-label="selected beat title" onChange={(e) => sy().setBeat(beat.id, { title: e.target.value })} />
          <span>line</span><textarea rows={3} value={beat.line} aria-label="selected beat line" onChange={(e) => sy().setBeat(beat.id, { line: e.target.value })} />
        </div>
        <div className="verbs"><CommandButton id="story.world.beatUp" text /><CommandButton id="story.world.beatDown" text /><CommandButton id="story.world.beatToNode" text /><CommandButton id="story.world.remove" text /></div>
      </>}
      {variable && <>
        <h4>Variable · {variable.name}</h4>
        <div className="kv">
          <span>type</span><span>{variable.type}</span>
          <span>values</span><span>{variable.type === 'enum' ? variable.values.join(', ') : 'true / false'}</span>
          <span>default</span><span>{String(variable.default)}</span>
        </div>
        <div className="verbs"><CommandButton id="story.world.remove" text /></div>
      </>}
    </div>
  )
}
