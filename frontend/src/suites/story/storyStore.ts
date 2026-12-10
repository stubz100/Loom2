// 17 (D85): the Story suite's store — SY0: the world (L1 — logline, synopsis, styles, the spine's beats, the Flow's variables) with
// debounced saves that carry its revision (409 → reload, the last change lost and said so), the section the editor shows and the item
// the Inspector edits. SY1: the profiles (L2 — a character, place or prop with versions; a version's reference set is an album group,
// its candidates another), the selected version's pages, curation and Expand. Shots (SY2) and the flow (SY3) join here. Generate reads
// the styles for its picker (09 §3a) and the profiles for its @ picker (D73 / D85).
import { create } from 'zustand'
import { type ApiError, api, http, unwrap } from '../../api/client'
import type { CastReadiness, Clip, Final, FlowGraph, FlowNode, FlowProblem, GroupPage, Job, LoraRecord, Profile, ProfileAdded, ProfileVersion, SceneOut, Shot, ShotCard, ShotTemplate, ShotVersion, StoryBeat, StoryVariable, VoiceRecord, World, WorldStyle } from '../../api/types'
import { askConfirm, useSession } from '../../store/session'
import { adjustKey, ranOn } from '../../frame/adjustLast'
import { useLibrary } from './libraryStore'
import { startPlay, stepPlay, type PlayState } from './flow/play'
import { spineEdges, spineRow, spineTodo } from './episodeVerbs'
import type { BoardSort } from './board'
import { currentPlace, layerOf, navigate, setRailTab } from '../../frame/router'

export type Section = 'logline' | 'synopsis' | 'styles' | 'library' | 'panels' | 'templates' | 'spine' | 'variables'
/** A variable's id is its name; D92: a library entry's id is its `lib_` id, a saved panel's its name. */
export type Selection = { kind: 'style' | 'beat' | 'variable' | 'entry' | 'panel' | 'template'; id: string } | null
export type ProfileClass = Profile['cls']
/** D125 (SP3): the board's filter — every shot, the ones owing a step, the stale ones, the ones not approved. */
export type BoardFilter = 'all' | 'owes' | 'stale' | 'open'
/** D125 (#3): the bible first — Logline · Synopsis · Spine · Styles · Variables — then Image's presets (D92's Library and saved panels) under
 *  one heading at the end. */
export const SECTIONS: { id: Section; label: string; presets?: true }[] = [
  { id: 'logline', label: 'Logline' }, { id: 'synopsis', label: 'Synopsis' }, { id: 'spine', label: 'Spine' }, { id: 'styles', label: 'Styles' }, { id: 'variables', label: 'Variables' },
  { id: 'library', label: 'Library', presets: true }, { id: 'panels', label: 'Saved panels', presets: true }, { id: 'templates', label: 'Shot templates', presets: true },
]
export const CLASS_LABEL: Record<ProfileClass, string> = { character: 'character', place: 'place', prop: 'prop' }
/** D110 (PS1) → D125 (#2): props are the third class of Cast (Characters · Places · Props) — every profile lives on Cast, and the class
 *  switch shows them. When a profile of a class the switch hides is opened (a new prop, "Open in Story · Cast"), the switch moves to it. */
type Edge = { from: string; to: string }
const VISUAL = (n: FlowNode | undefined): boolean => n?.type === 'shot'
/** D125 (S7): the visual nodes after `id` (along the edges) that have no place, up to the next node that has one of its own. */
export function nodesAfterWithoutPlace(id: string, edges: Edge[], nodes: Record<string, FlowNode>): string[] {
  const out: string[] = [], seen = new Set([id]), queue = edges.filter((e) => e.from === id).map((e) => e.to)
  while (queue.length) {
    const nid = queue.shift()!
    if (seen.has(nid)) continue
    seen.add(nid)
    const n = nodes[nid]
    if (!n || n.place_id) continue                                                  // a place of its own starts another scene
    if (VISUAL(n)) out.push(nid)
    queue.push(...edges.filter((e) => e.from === nid).map((e) => e.to))
  }
  return out
}
/** D125 (S7): the place of the nearest visual node before `id` that has one (along the edges, backwards), or null. */
export function placeBefore(id: string, edges: Edge[], nodes: Record<string, FlowNode>): string | null {
  const seen = new Set<string>(), queue = [id]
  while (queue.length) {
    const nid = queue.shift()!
    if (seen.has(nid)) continue
    seen.add(nid)
    const n = nodes[nid]
    if (n?.place_id && VISUAL(n)) return n.place_id
    queue.push(...edges.filter((e) => e.to === nid).map((e) => e.from))
  }
  return null
}

export function revealClass(cls: ProfileClass): void {
  const f = useStory.getState().castFilter
  if (f !== 'all' && f !== cls) useStory.getState().setCastFilter(cls)
}

/** RS2 (D197 G2): an image → 3D job's settings (the server's `MeshSettings`); K1b: their defaults are the declarations' (`meshDefaults`). */
export type MeshSettings = { model_id: string | null; resolution: 1024 | 1536; faces: number; seed: number }
export const meshKey = (pid: string, vid: string): string => `${pid}/${vid}`
/** RS2b (D197 G2): a place's set jobs' settings (the server's `SetRun`) and their measured defaults. */
export type SetRun = { lens_deg: number | null; relief: 'cut' | 'sheet'; decimation: number; fill_expand: number; fill_feather: number; clean_feather: number; texel_m: number | null; words: Record<string, string> }
// K1c: SET_RUN_DEFAULTS went — the declared defaults are the settings record's (`declaredDefaults(capabilities.params.set_run)`)
/** RS2c (D197 G2): a turn test's settings (the server's `AnimTestSettings`) and CA0's defaults. */
export type AnimTestSettings = { preset: string; seed: number; prompt_text: string }
// K1c: ANIM_TEST_DEFAULTS went — the declared defaults are the settings record's (`declaredDefaults(capabilities.params.anim_test)`)

export interface TrainOpts { model_id: string | null; steps: number; rank: number; resolution: number; name: string; setting: string; stage: boolean }
const DEFAULT_TRAIN: TrainOpts = { model_id: null, steps: 1000, rank: 16, resolution: 512, name: '', setting: '', stage: true }
/** CN2 (19 §3b): a new voice — the draft tier's fixed Kokoro voice, or the cloning tier's reference clip with its transcript and the consent note. */
export type VoiceBody = { name: string; tier: 'draft' | 'cloning'; voice: string | null; language: string; reference_asset_id: string | null; reference_text: string; speaker: string; consent: string }
/** A voice's label in the pickers: its name, tier and (when not English) language. */
export function voiceLabel(v: { name: string; tier: string; language: string }): string {
  return `${v.name} · ${v.tier}${v.language !== 'English' ? ` · ${v.language}` : ''}`
}
/** D88 XL: the voiced Flow lines a lip-sync can follow — the owner node's own (W33; every node's for a shot outside the Flow). D90 (B6): a line whose spoken audio (its asset's
 *  `duration_s`, `secs` by asset id) runs past the lip-sync window (`/capabilities.experimental.lipsync.seconds_max`) is `too_long`;
 *  a duration not known yet is offered (the server caps the frames). */
export function voicedLines(nodes: Record<string, FlowNode>, ownerNode: string | null, secs: Record<string, number | null | undefined> = {}, max: number | null | undefined = null): { node_id: string; index: number; label: string; too_long: boolean; seconds: number | null }[] {
  const out: { node_id: string; index: number; label: string; too_long: boolean; seconds: number | null }[] = []
  const order = ownerNode && nodes[ownerNode] ? [nodes[ownerNode]] : Object.values(nodes)   // W33: a shot of the Flow lip-syncs its own lines, not another shot's
  for (const n of order) n.lines.forEach((l, i) => {
    if (!l.audio_asset_id || !l.text.trim()) return
    const d = secs[l.audio_asset_id] ?? null
    out.push({ node_id: n.id, index: i, label: `${n.title || n.type} · ${l.text.slice(0, 40)}`, too_long: d !== null && max !== null && max !== undefined && d > max, seconds: d })
  })
  return out
}
/** The newest `tts` job that speaks a Flow line (the line's state in the Inspector). */
export function ttsJobFor(jobs: Record<string, Job>, nodeId: string, index: number): Job | undefined {
  type Items = { items?: { node_id?: string | null; index?: number | null }[] }
  return Object.values(jobs).filter((j) => j.kind === 'tts' && ((j.recipe as Items).items ?? []).some((it) => it.node_id === nodeId && it.index === index))
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0]
}
/** The newest training job of a profile version (the Inspector's state line; the verbs' `when`). */
export function latestTrainJob(jobs: Record<string, Job>, profileId: string, versionId: string): Job | undefined {
  return Object.values(jobs).filter((j) => j.kind === 'train_lora' && (j.recipe as { profile_id?: string }).profile_id === profileId && (j.recipe as { version?: string }).version === versionId)
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0]
}

/** D110 (PS2): the latest image → mesh job made for a prop version (its origin names the profile and the version). */
export function latestModelJob(jobs: Record<string, Job>, profileId: string, versionId: string): Job | undefined {
  return Object.values(jobs).filter((j) => j.kind === 'image_to_mesh' && j.origin?.surface === 'prop_model' && j.origin?.ref === profileId && (j.origin?.payload as { version?: string } | null)?.version === versionId)
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0]
}
/** D110: the image a prop's model is made from (its animation reference, else its hero); the model is stale when made from another. */
export const modelSource = (v: Pick<ProfileVersion, 'anim_ref_asset_id' | 'hero_asset_id'>): string | null => v.anim_ref_asset_id || v.hero_asset_id || null
export const modelStale = (v: Pick<ProfileVersion, 'anim_ref_asset_id' | 'hero_asset_id' | 'model_asset_id' | 'model_from'>): boolean =>
  !!v.model_asset_id && !!v.model_from && v.model_from !== modelSource(v)

export interface StoryState {
  world: World | null; loading: boolean; saving: boolean
  section: Section; selected: Selection
  // SY1 · Cast
  profiles: Profile[]; profilesLoaded: boolean
  profileId: string | null; versionId: string | null
  refPage: GroupPage | null; candPage: GroupPage | null; pagesFor: string | null
  /** CS2 (proto01_UIcast 03 §3.2): the character's skeleton bench in place of its page (the Inspector shows its parts). */
  skeleton: boolean
  setSkeleton: (on: boolean) => void
  /** CS2: *Fit again* — the body fitted at once to the bench's points (SDPose's, some dragged); the locked factors stay. */
  refitBody: (points: Record<string, unknown>) => Promise<boolean>
  /** CS2: the character's shell — made from its animation reference (a background job), or picked / cleared. */
  makeShell: (target?: { pid: string; vid: string }) => Promise<void>   // K9f: `target` — another version than the open one (adjust last)
  /** RS2 (G2, Q16): the image → 3D run form's settings not run yet, per version (`meshKey`) — the next make sends them and the version keeps them. */
  meshDraft: Record<string, MeshSettings>
  setMeshDraft: (pid: string, vid: string, m: MeshSettings) => void
  /** RS2b (Q16): a place version's set-run settings, and its image → 3D settings (its moving things' models), kept at once. */
  /** RS2c: the turn test's form not run yet, per version (`meshKey`) — the next test sends it and the version keeps it. */
  testDraft: Record<string, AnimTestSettings>
  setTestDraft: (pid: string, vid: string, t: AnimTestSettings | null) => void
  putSetRun: (pid: string, vid: string, run: SetRun) => Promise<void>
  putMesh: (pid: string, vid: string, m: MeshSettings) => Promise<void>
  setShell: (assetId: string | null) => Promise<void>
  /** AP1b (D141): a character version's own pose saved (Animate's *Save for ‹character›*) or deleted; true when it landed. */
  saveCharacterPose: (pid: string, vid: string, name: string, pose: NonNullable<ProfileVersion['poses']>[string]) => Promise<boolean>
  deleteCharacterPose: (pid: string, vid: string, name: string) => Promise<boolean>
  /** LT2 (18 §3a / §3c): the project's trained LoRAs and the options the next training job runs with. */
  loras: LoraRecord[]
  trainOpts: TrainOpts
  loadLoras: () => Promise<void>
  setTrainOpts: (patch: Partial<TrainOpts>) => void
  train: () => Promise<{ job_id: string; trigger: string; model_id: string; staged: boolean } | null>
  /** D122: a LoRA trained on an album page (a Cast version's reference album trains for that version). */
  trainAlbum: (gid: string, name: string) => Promise<{ job_id: string; trigger: string; model_id: string; staged: boolean } | null>
  deleteLora: (id: string) => Promise<void>
  useLora: (id: string) => Promise<void>
  requeueTrain: (jobId: string) => Promise<void>
  /** 18 §3h: the identity check — eight images with / without the LoRA, FaceSim against the hero (advisory). */
  checkLora: (id: string) => Promise<{ job_ids: string[] } | null>
  onLoraChanged: (data: { id?: string; profile_id?: string | null; deleted?: boolean } | null) => void
  /** CN2 (19 §3b): the project's voices, the Flow Inspector's fallback voice (lines whose speaker has none), the Cast Inspector's new-voice form. */
  voices: VoiceRecord[]
  voiceId: string | null
  voiceForm: boolean
  loadVoices: () => Promise<void>
  setVoiceId: (id: string | null) => void
  setVoiceForm: (open: boolean) => void
  createVoice: (body: VoiceBody) => Promise<VoiceRecord | null>
  deleteVoice: (id: string) => Promise<void>
  voiceLine: (nodeId: string, index: number) => Promise<void>
  voiceNode: (nodeId: string) => Promise<void>
  /** D125 (S8): every Dialogue line of the episode not voiced yet or changed since — one request (POST /story/flow/voice). */
  voiceEpisode: () => Promise<void>
  playLine: (assetId: string) => void
  /** D88 XL (experimental): the shot version's lip-sync options and the verb. */
  lipsyncOpts: { node_id: string | null; index: number | null; preset: 'draft' | 'fast' }
  /** D90 (B6): the spoken lines' durations by audio asset id (null: unknown), fetched once per asset for the lip-sync window check. */
  audioSecs: Record<string, number | null>
  loadAudioSecs: (assetIds: string[]) => Promise<void>
  /** The selected shot's voiced lines with the window check applied (the Inspector's picker, the verb's `when`). */
  lipsyncLines: () => ReturnType<typeof voicedLines>
  setLipsyncOpts: (patch: Partial<{ node_id: string | null; index: number | null; preset: 'draft' | 'fast' }>) => void
  lipsync: () => Promise<void>
  castFilter: ProfileClass | 'all'; castSearch: string
  // D125 (SP3): the Shots board — the finals and the cuts its cells read, its filter; the shot a stage camera is being linked for
  boardFinals: Final[]; boardCuts: { clips: { shot_id: string | null; shot_version: string | null; clip_id: string }[] }[]; boardFilter: BoardFilter
  /** RC2b: each shot's card facts (take, length, stale and owed counts) and the length guide (D96: about 30 s) — read with the board. */
  cards: Record<string, ShotCard>; cardGuide: number
  /** RC2c: the scene groups (with their nodes), the frame picked on the canvas, the canvas's multi-selection (Ctrl-click, Shift-drag). */
  scenes: SceneOut[]; sceneId: string | null; flowSel: string[]
  /** RC2d: the Shots list's search and order. */
  boardSearch: string; boardSort: BoardSort; setBoardSearch: (q: string) => void; setBoardSort: (s: BoardSort) => void
  /** RC2e (06 O2): the World's Shot templates — saved from a Shot, renamed, deleted, used (beside a node: its scene, a camera on its stage). */
  shotTemplates: ShotTemplate[]; loadTemplates: () => Promise<void>; saveTemplate: (nodeId: string, name: string) => Promise<void>
  renameTemplate: (id: string, name: string) => Promise<void>; deleteTemplate: (id: string) => Promise<void>
  useTemplate: (id: string, near: string | null, at?: { x: number; y: number } | null) => Promise<void>
  linkFor: { shotId: string; version: string } | null
  picked: string[]; expanding: boolean; busy: boolean
  // SY2 · Shots
  shots: Shot[]; shotsLoaded: boolean; shotId: string | null; shotVersionId: string | null
  clipsById: Record<string, Clip>; stagesLite: { id: string; name: string; revision: number }[]
  // SY3 · Flow
  flowNodes: Record<string, FlowNode>; flowGraph: FlowGraph | null; flowLoaded: boolean
  nodeId: string | null; problems: FlowProblem[] | null; play: PlayState | null; addAt: { x: number; y: number } | null
  /** D90 (B3): the selected edge (an out-port has one edge), deleted by "Delete the connection". */
  edge: { from: string; port: string } | null
  load: () => Promise<void>
  flush: () => Promise<void>
  settleProfiles: () => Promise<void>                       // M3: a sheet edit still waiting out its debounce is saved first — the server reads the sheet at a make
  /** K73: the Flow's node edits still waiting out their pause are sent, and every node save is waited for — before a route that reads the nodes. */
  settleFlow: () => Promise<void>
  setSection: (s: Section) => void
  select: (s: Selection) => void
  /** A change to the world: applied at once, saved after 300 ms with the document's revision. */
  edit: (patch: Partial<Pick<World, 'logline' | 'synopsis' | 'styles' | 'default_style' | 'spine' | 'variables' | 'sample_scene'>>) => void
  addStyle: (name?: string) => string
  setStyle: (id: string, patch: Partial<WorldStyle>) => void
  removeStyle: (id: string) => void
  setDefaultStyle: (id: string | null) => void
  addBeat: (title?: string) => string
  setBeat: (id: string, patch: Partial<StoryBeat>) => void
  removeBeat: (id: string) => void
  moveBeat: (id: string, delta: -1 | 1) => void
  addVariable: (name?: string) => string
  setVariable: (name: string, patch: Partial<StoryVariable>) => void
  removeVariable: (name: string) => void
  /** The selected item goes (a style, a beat or a variable; D92: a library entry — Undo in the toast — or a saved panel, confirmed). */
  removeSelected: () => void
  /** `story.changed` on the socket: another writer moved a record — reload when nothing of ours is pending. */
  onChanged: (data: { kind?: string; id?: string; revision?: number; deleted?: boolean } | null) => void
  /** `group.changed`: the selected version's pages follow. */
  onGroupChanged: (ids: string[]) => void
  // SY1 · Cast
  loadProfiles: () => Promise<void>
  selectProfile: (id: string | null, version?: string | null) => void
  loadPages: () => Promise<void>
  profile: () => Profile | undefined
  version: () => ProfileVersion | undefined
  createProfile: (name: string, cls: ProfileClass, hero?: string | null, appearance?: string) => Promise<Profile | null>
  patchProfile: (patch: { name?: string; cls?: ProfileClass; current?: string; voice_id?: string | null }) => Promise<void>
  /** D93 (B4): the shown version's sheet (appearance, outfit, colours, marks) and (B5) its label — shown at once, saved after a pause with
   *  the name in one body, one save at a time (B14); a final version takes only its label. */
  setSheet: (patch: Partial<Pick<ProfileVersion, 'appearance' | 'outfit' | 'colours' | 'marks' | 'label' | 'body' | 'height_m' | 'hand_words' | 'feet_words'>>) => void
  /** D90 (B14): the name as typed — shown at once, saved after a pause (as the stub). */
  renameProfile: (name: string) => void
  setHero: (assetId: string | null) => Promise<void>
  /** CA0 (01 step 2): make the version's animation reference (or its back view) — two candidates, the first used while none is set. */
  makeAnimRef: (side: 'front' | 'back' | 'side' | 'hand' | 'feet', opts?: { model_id?: string | null; count?: number }) => Promise<void>   // D190: the skeleton panel's card and count
  /** RG1 (D187, D188): read the version's hand from its hand picture (the feet from the feet picture, else the A-pose side view) — a short
   *  keypoints job; the shape lands on the body. */
  readPart: (part: 'hand' | 'feet') => Promise<void>
  /** RG3 (R4, F4): *Fit again* — the hand or the foot fitted on the CPU to the points dragged on its picture (the count, claws, widths, stiff
   *  sole and a placement by hand stay). */
  refitPart: (part: 'hand' | 'feet', points: Record<string, unknown>) => Promise<boolean>
  /** CA1b (D104): fit the version's body to its animation reference (a short keypoints job; the profile updates when it lands). */
  fitBody: () => Promise<void>
  /** D110 (PS2): make the prop version's 3D model from its animation reference (else its hero) — image → mesh, stood upright, minutes. */
  makeModel: () => Promise<void>
  /** D110: a mesh already in the Catalogue as the version's model, or null to clear it. */
  setModel: (assetId: string | null) => Promise<void>
  setPropModel: (pid: string, vid: string, assetId: string) => Promise<Profile | null>   // proto01_UIcast CF8: any prop's version, from anywhere
  /** D128: a prop version's 3D model imported from a GLB file on this machine. */
  importModel: (path: string) => Promise<void>
  /** CA0: the author's pick (an image in the Catalogue) or null to clear it; a final version takes it too. */
  setAnimRef: (side: 'front' | 'back' | 'side' | 'hand' | 'feet', assetId: string | null) => Promise<void>
    /** FB5 (D222 FQ5): a slot of the character version's mouth chart — its close-up or a shape's picture; null clears it. */
    setMouth: (key: 'closeup' | 'rest' | 'MBP' | 'AI' | 'E' | 'O' | 'UW' | 'FV' | 'LTh' | 'CDG', assetId: string | null) => Promise<void>
  newVersion: () => Promise<void>
  lockVersion: () => Promise<void>
  deleteProfile: () => Promise<void>
  /** D122: Cast's Add to the reference set — the candidates move onto the version's album page (nothing is stamped). */
  addRefs: (ids: string[]) => Promise<void>
  /** D93 (A1): the version's candidates page (made when it has none) — a casting run from Generate lands there. Its id, or null (said). */
  ensureCandidates: (pid: string, vid: string) => Promise<string | null>
  /** D93 (A2) "Add to character ▸": images into a profile's current version as the hero, into the reference set or as candidates — moved
   *  from Unprocessed or its candidates, copied from any other page (the toast says so, with "Open <name> in Cast"). */
  addToProfile: (pid: string, ids: string[], role: ProfileAdded['role'], vid?: string) => Promise<ProfileAdded | null>   // vid: an open version, else the current one
  expand: (preset: string, seeds: number, tier: 'draft' | 'full') => Promise<{ batch_id: string; job_ids: string[]; cells: number } | null>
  pick: (id: string | null, additive?: boolean) => void
  setCastFilter: (f: ProfileClass | 'all') => void
  loadBoard: () => Promise<void>
  setBoardFilter: (f: BoardFilter) => void
  setLinkFor: (f: { shotId: string; version: string } | null) => void
  linkStage: (shotId: string, version: string, stageId: string | null, cameraId: string | null) => Promise<boolean>
  setCastSearch: (s: string) => void
  /** RC1 (proto01_animate 28): the Flow shows this node's shot as its recipe graph, in place of the canvas (null: the canvas). */
  /** D125 (S5, SP5): each profile's shots and each version's reference count (GET /story/cast/uses) — Cast's readiness reads them. */
  castUses: Record<string, CastReadiness>
  loadCastUses: () => Promise<void>
  // SY2 · Shots
  loadShots: () => Promise<void>
  selectShot: (id: string | null, version?: string | null) => void
  /** The clips the selected shot's versions and takes point at, and the stages' revisions (for the stale mark). */
  loadShotDetails: () => Promise<void>
  shot: () => Shot | undefined
  shotVersion: () => ShotVersion | undefined
  createShot: (name: string, src?: { stage_id?: string; camera_id?: string; clip_id?: string; frame_asset_id?: string }) => Promise<Shot | null>
  patchShot: (patch: { name?: string; current?: string; owner_node?: string | null }) => Promise<void>
  /** D90 (B14): the name as typed — shown at once, saved after a pause. */
  renameShot: (name: string) => void
  finalizeShot: () => Promise<boolean>
  useTake: (kind: 'image' | 'clip', id: string) => Promise<void>
  /** D125 (I2, A4): a result made in Image or Animate for a shot (the For chip) becomes that version's frame / clip where it is picked. */
  takeFor: (f: { shot_id: string; version: string; name: string }, kind: 'image' | 'clip', id: string) => Promise<boolean>
  deleteShot: () => Promise<void>
  /** Why the version cannot be finalized, or null (mirrors the server's gate: a clip at the project format's size). */
  finalizeWhy: (v: ShotVersion) => string | null
  /** The stage moved after the version's frame / clip was taken (advisory, loom R62). */
  shotStale: (v: ShotVersion) => boolean
  // SY3 · Flow
  loadFlow: () => Promise<void>
  selectNode: (id: string | null) => void
  selectEdge: (edge: { from: string; port: string } | null) => void
  setAddAt: (at: { x: number; y: number } | null) => void
  node: () => FlowNode | undefined
  addNode: (type: FlowNode['type'], title?: string, at?: { x: number; y: number } | null, extra?: { text?: string }) => Promise<FlowNode | null>
  patchNode: (id: string, patch: Partial<Pick<FlowNode, 'type' | 'title' | 'lines' | 'options' | 'cond' | 'set' | 'target' | 'text' | 'colour' | 'board_group_id' | 'place_id' | 'speaker_versions'>>) => Promise<void>
  deleteNode: (id: string, withShot?: boolean) => Promise<void>
  duplicateNode: (id: string) => Promise<void>
  moveNodes: (positions: { id: string; x: number; y: number }[]) => void
  /** RC2c: scene groups — made around nodes, renamed, joined or left, dissolved (the nodes stay); a frame picked; the canvas's selection. */
  makeScene: (name: string, nodeIds: string[]) => Promise<void>
  renameScene: (sceneId: string, name: string) => Promise<void>
  sceneMembers: (sceneId: string, add: string[], remove: string[]) => Promise<void>
  dissolveScene: (sceneId: string) => Promise<void>
  selectScene: (sceneId: string | null) => void
  setFlowSel: (ids: string[]) => void
  /** RC2c / O2: *New Shot from this Shot* — a sibling in its scene (the stage, the place and the pins shared; the lines and a camera copied). */
  newShotFrom: (nodeId: string) => Promise<void>
  /** RC2f: a Shot's part in its scene kept for itself (`own`) or the scene's again — the Cast pins; its stage copied for itself. */
  ownCast: (nodeId: string, own: boolean) => Promise<void>
  ownStage: (shotId: string, version: string) => Promise<void>
  connect: (from: string, port: string, to: string) => Promise<void>
  disconnect: (from: string, port: string) => Promise<void>
  bindShot: (nodeId: string, shotId: string, version?: string | null) => Promise<void>
  unbindShot: (nodeId: string) => Promise<void>
  spawnShot: (nodeId: string, name: string) => Promise<void>
  validate: () => Promise<void>
  playStart: () => void
  playNext: (option?: string) => void
  playStop: () => void
  /** World: a Shot node made from a beat by hand (loom R55 — never synced). */
  nodeFromBeat: (beatId: string) => Promise<void>
  /** D125 (S4): a Start and one Shot node per beat not yet made, in a row, connected in the spine's order (asked first by the command). */
  flowFromSpine: () => Promise<number>
}

const uid = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}`
const EMPTY: World = { schema_version: 1, logline: '', synopsis: '', styles: [], default_style: null, spine: [], variables: [], sample_scene: '', revision: 0, created_at: '', updated_at: '' }
const toast = (text: string, kind: 'error' | 'info' = 'error') => useSession.getState().toast(text, kind)
const detail = (e: unknown) => (e as ApiError).detail ?? String(e)

let saveTimer: number | null = null
let saveSeq = 0

/** V71: the world's saves one after another — a second save during a slow PUT used to carry the old revision (a 409 and "changed
 *  elsewhere" for the author's own keystrokes); each waits for the last reply, whose revision it then carries. */
let saveChain: Promise<void> = Promise.resolve()
function save(get: () => StoryState, set: (p: Partial<StoryState>) => void): Promise<void> {
  const run = saveChain.then(() => saveNow(get, set))
  saveChain = run.catch(() => undefined)
  return run
}

async function saveNow(get: () => StoryState, set: (p: Partial<StoryState>) => void): Promise<void> {
  const cur = get().world
  if (!cur) return
  const seq = ++saveSeq
  set({ saving: true })
  try {
    const next = await unwrap(http.PUT('/story/world', { body: cur as never }))
    if (seq === saveSeq && get().world) set({ world: { ...get().world!, revision: next.revision, updated_at: next.updated_at } })
  } catch (e) {
    const err = e as ApiError
    if (err.status === 409) {
      toast('The world changed elsewhere — reloaded; your last change was not saved')
      await get().load()
    } else toast(`World not saved: ${err.detail ?? e}`)
  } finally { if (seq === saveSeq) set({ saving: false }) }
}

function schedule(get: () => StoryState, set: (p: Partial<StoryState>) => void): void {
  if (saveTimer) window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => { saveTimer = null; void save(get, set) }, 300)
}

// SY1: the stub saves after a pause, with the profile's revision. D90 (B14): the name too — one pending body per profile, the saves one
// after another (each with the revision the last one returned), so a stub and a name typed together never send the same revision.
// D93 (B4): the stub is a sheet now — every field of it rides the same pending body
const TYPED = new Set(['appearance', 'outfit', 'colours', 'marks', 'label', 'body', 'height_m', 'hand_words', 'feet_words'])   // K75: every setSheet field
export type ProfileBody = { name?: string; versions?: { id: string; [k: string]: unknown }[]; [k: string]: unknown }
let profTimer: number | null = null
let profPending: { pid: string; body: ProfileBody } | null = null
let profSending: { pid: string; body: ProfileBody } | null = null     // K75: the body of the PATCH in flight — a reload meanwhile still shows it
/** What the server returned, with the name / sheet fields typed since still showing (they save next). K75: every reply that carries a
 *  profile goes through it — a shell, a model or an anim ref landing put the old hand / feet words back mid-typing. */
function overlayPending(p: Profile): Profile {
  const sending = profSending?.pid === p.id ? profSending.body : null, pending = profPending?.pid === p.id ? profPending.body : null
  const b = sending && pending ? mergeProfileBody(sending, pending) : sending ?? pending
  if (!b) return p
  return { ...p, ...(b.name !== undefined ? { name: b.name } : {}), versions: p.versions.map((v) => { const pv = b.versions?.find((x) => x.id === v.id); return pv ? { ...v, ...Object.fromEntries(Object.entries(pv).filter(([k]) => TYPED.has(k))) } : v }) }
}
/** K75: a profile a route returned, in its place in the list (the order kept), with what is typed still showing — the set builder's and the
 *  things sheet's replies too. */
export function storeProfile(p: Profile): void {
  useStory.setState({ profiles: useStory.getState().profiles.map((x) => (x.id === p.id ? overlayPending(p) : x)) })
}
let profChain: Promise<unknown> = Promise.resolve()
/** D191: the refits one after another, in the order they were asked — two points let go in quick succession sent two refits, and the
 *  first one's answer, landing last, kept one point moved of two (the CS2 scenario, 1 of 92 in a full run). */
let refitChain: Promise<unknown> = Promise.resolve()
const inTurn = <T>(fn: () => Promise<T>): Promise<T> => { const run = refitChain.then(fn); refitChain = run.catch(() => null); return run }
let shotTimer: number | null = null
let shotPending: { sid: string; body: { name?: string } } | null = null
let shotChain: Promise<unknown> = Promise.resolve()
/** Two profile bodies as one: the later wins per field, the versions merged by id. */
export function mergeProfileBody(a: ProfileBody, b: ProfileBody): ProfileBody {
  const out: ProfileBody = { ...a, ...b }
  if (a.versions || b.versions) {
    const vs = new Map<string, { id: string; [k: string]: unknown }>()
    for (const v of [...(a.versions ?? []), ...(b.versions ?? [])]) vs.set(v.id, { ...vs.get(v.id), ...v })
    out.versions = [...vs.values()]
  }
  return out
}
// SY3: graph saves (positions, edges) go one after another, each with the index's revision; node saves likewise per node, coalesced
let graphChain: Promise<void> = Promise.resolve()
let graphPending = 0                                   // saves queued or running: no reload from the socket while one is pending
const nodeChains: Record<string, Promise<void>> = {}
const nodeQueued = new Set<string>()
const pinsChanged = new Set<string>()            // RC2f: a node whose speakers' pins were changed — only then are they sent (a linked node's are its scene's)
let nodeSaving = 0
/** K73: a node's typed edits wait out a pause before they are sent (a keystroke each was a PATCH, and its broadcast a Flow reload that could
 *  land over the next keystroke); the save carries the node's latest local state. A pick (a select, a place, a board) is sent at once. */
const NODE_PAUSE_MS = 400
const NODE_TYPED = new Set(['title', 'text', 'lines', 'options'])
const nodeTimers: Record<string, number> = {}
const nodeWaiters: Record<string, (() => void)[]> = {}
const nodePorts = new Set<string>()
const nodeSending = new Set<string>()
/** K73: an edit of ours on the node is not on the server yet (waiting out its pause, queued or being sent) — a Flow read keeps the local node. */
const nodeBusy = (id: string): boolean => id in nodeTimers || nodeQueued.has(id) || nodeSending.has(id)
/** K73: the Flow reads in order — a reply of a read that a later one overtook is not applied (the later one's is). */
let flowSeq = 0
let flowLatest: Promise<void> = Promise.resolve()
/** K81: the project whose Shot templates are loaded — they load with the Flow (New Shot from a template ▸), not only with Episode. */
let templatesFor: string | null = null
/** K83: the board's read — asks made before it starts are one read; asks during it, one more after. */
let boardNext: Promise<void> | null = null
let boardLast: Promise<void> = Promise.resolve()

/** K83: the same records (the server's reply equal to what is shown) — the list is kept, so the views reading it (the board's loads) stay. */
export function sameRecords<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((x, i) => JSON.stringify(x) === JSON.stringify(b[i]))
}
/** K79: a variable's name as typed — letters, digits and _ (a leading digit gets a _); refused when empty or another variable's. */
export function variableName(raw: string, others: string[]): { name: string } | { why: string } {
  let n = raw.trim().replace(/[^A-Za-z0-9_]/g, '_')
  if (!n) return { why: 'A variable needs a name' }
  if (/^\d/.test(n)) n = `_${n}`
  if (others.includes(n)) return { why: `There is a variable named ${n} already` }
  return { name: n }
}
/** K80: an enum's values as typed — comma-separated, trimmed, each once. */
export const enumValues = (text: string): string[] => [...new Set(text.split(',').map((x) => x.trim()).filter(Boolean))]
/** K77: the line a shot's lip-sync uses — the one picked when it is among the shot's own lines, else the shot's first that fits the window. */
export function lipsyncLine<L extends { node_id: string; index: number; too_long: boolean }>(lines: L[], o: { node_id: string | null; index: number | null }): L | undefined {
  return lines.find((l) => l.node_id === o.node_id && l.index === o.index) ?? lines.find((l) => !l.too_long)
}

export const useStory = create<StoryState>()((set, get) => {
  const edit: StoryState['edit'] = (patch) => { const w = get().world ?? EMPTY; set({ world: { ...w, ...patch } }); schedule(get, set) }
  const replaceProfile = (p: Profile) => set({ profiles: [overlayPending(p), ...get().profiles.filter((x) => x.id !== p.id)] })   // K75: what is typed stays on screen
  const updateProfile = (p: Profile) => set({ profiles: get().profiles.map((x) => (x.id === p.id ? p : x)) })           // a local edit: the list keeps its order
  const patchWith = (body: ProfileBody, pid: string | null = get().profileId): Promise<Profile | null> => {
    const run = profChain.then(async (): Promise<Profile | null> => {
      const p = get().profiles.find((x) => x.id === pid)
      if (!p) return null
      let b = body
      if (profPending?.pid === p.id) { b = mergeProfileBody(profPending.body, body); profPending = null; if (profTimer) { window.clearTimeout(profTimer); profTimer = null } }   // a typed name / stub rides along
      if (!Object.keys(b).length) return p
      const send = (rev: number) => unwrap(http.PATCH('/story/profiles/{pid}', { params: { path: { pid: p.id } }, body: { revision: rev, ...b } as never }))
      profSending = { pid: p.id, body: b }
      try {
        const next = await send(p.revision)
        profSending = null
        replaceProfile(next)
        return next
      } catch (e) {
        if ((e as ApiError).status === 409) {
          await get().loadProfiles()
          // K8: a job moved the profile on (a hand read, a Fill's face, a shell) while this was typed — the typed fields are the author's
          // and no job writes them, so they go again on the new revision; a body (one object a fit also writes) is a real conflict
          const fresh = get().profiles.find((x) => x.id === p.id)
          const typedOnly = !(b.versions ?? []).some((v) => 'body' in v)
          if (fresh && typedOnly) {
            try { const next = await send(fresh.revision); profSending = null; replaceProfile(next); return next } catch { /* told below */ }
          }
          profSending = null
          await get().loadProfiles()                                       // what the server holds now (a body conflict is not overlaid)
          toast('The profile changed elsewhere — reloaded; your last change was not saved')
        } else { profSending = null; toast(`Profile not saved: ${detail(e)}`) }
        return null
      }
    })
    profChain = run.catch(() => null)
    return run
  }
  /** D90 (B14): a shot PATCH with its revision, one at a time; a typed name waiting for its pause rides along. */
  const patchShotWith = (patch: { name?: string; current?: string; owner_node?: string | null }, sid: string | null = get().shotId): Promise<void> => {
    const run = shotChain.then(async () => {
      const s = get().shots.find((x) => x.id === sid); if (!s) return
      let body: typeof patch = patch
      if (shotPending?.sid === s.id) { body = { ...shotPending.body, ...patch }; shotPending = null; if (shotTimer) { window.clearTimeout(shotTimer); shotTimer = null } }
      if (!Object.keys(body).length) return
      try {
        const next = await unwrap(http.PATCH('/story/shots/{sid}', { params: { path: { sid: s.id } }, body: { revision: s.revision, ...body } as never }))
        const typed = shotPending?.sid === next.id ? shotPending.body.name : undefined                      // typed since: still shown, saved next
        set({ shots: get().shots.map((x) => (x.id === next.id ? (typed !== undefined ? { ...next, name: typed } : next) : x)) })
      } catch (e) {
        if ((e as ApiError).status === 409) { toast('The shot changed elsewhere — reloaded; your last change was not saved'); await get().loadShots() }
        else toast(`Shot not saved: ${detail(e)}`)
      }
    })
    shotChain = run.catch(() => undefined)
    return run
  }
  /** D125 (SP3): what the board's cells read (`loadBoard` coalesces the asks, K83). */
  const readBoard = async (): Promise<void> => {
    const want = new Set<string>()
    for (const s of get().shots) { const v = s.versions.find((x) => x.id === s.current); if (v?.clip_id) want.add(v.clip_id) }
    const missing = [...want].filter((id) => !get().clipsById[id])
    const [got, finals, cuts, cards] = await Promise.all([
      Promise.all(missing.map((id) => unwrap(http.GET('/clips/{clip_id}', { params: { path: { clip_id: id } } })).catch(() => null))),
      unwrap(http.GET('/finals')).catch(() => null), unwrap(http.GET('/timelines')).catch(() => null), unwrap(http.GET('/story/shots/cards')).catch(() => null)])
    const next = { ...get().clipsById }
    got.forEach((c, i) => { if (c) next[missing[i]] = c })
    set({ ...(missing.length ? { clipsById: next } : {}), ...(finals ? { boardFinals: finals.items } : {}), ...(cuts ? { boardCuts: cuts.items.map((t) => ({ clips: t.clips.map((c) => ({ shot_id: c.shot_id ?? null, shot_version: c.shot_version ?? null, clip_id: c.clip_id })) })) } : {}),
      ...(cards ? { cards: Object.fromEntries(cards.items.map((c) => [c.shot_id, c])), cardGuide: cards.guide_s } : {}) })
  }
  /** D90 (B14): a typed field joins the profile's pending body; the save follows a 400 ms pause (another profile's pending one goes first). */
  const queueProfile = (pid: string, body: ProfileBody) => {
    if (profPending && profPending.pid !== pid) { const prev = profPending; profPending = null; if (profTimer) { window.clearTimeout(profTimer); profTimer = null } void patchWith(prev.body, prev.pid) }
    profPending = { pid, body: mergeProfileBody(profPending?.pid === pid ? profPending.body : {}, body) }
    if (profTimer) window.clearTimeout(profTimer)
    profTimer = window.setTimeout(() => { profTimer = null; if (profPending) void patchWith({}, profPending.pid) }, 400)
  }
  return {
    world: null, loading: false, saving: false, section: 'logline', selected: null,
    profiles: [], profilesLoaded: false, profileId: null, versionId: null, refPage: null, candPage: null, pagesFor: null, skeleton: false,
    loras: [], trainOpts: DEFAULT_TRAIN, voices: [], voiceId: null, voiceForm: false, lipsyncOpts: { node_id: null, index: null, preset: 'draft' }, audioSecs: {},
    castFilter: 'all', castSearch: '', castUses: {}, picked: [], expanding: false, busy: false, boardFinals: [], boardCuts: [], boardFilter: 'all', cards: {}, cardGuide: 30, scenes: [], sceneId: null, flowSel: [], boardSearch: '', boardSort: 'story', shotTemplates: [], linkFor: null,
    shots: [], shotsLoaded: false, shotId: null, shotVersionId: null, clipsById: {}, stagesLite: [],
    flowNodes: {}, flowGraph: null, flowLoaded: false, nodeId: null, problems: null, play: null, addAt: null, edge: null,
    load: async () => {
      set({ loading: true })
      try { set({ world: await unwrap(http.GET('/story/world')) }) }
      catch (e) { if ((e as ApiError).status !== 409) toast(`World: ${detail(e)}`); set({ world: null }) }
      finally { set({ loading: false }) }
    },
    flush: async () => {                                                     // K96: a save already on its way is waited for too
      if (saveTimer) { window.clearTimeout(saveTimer); saveTimer = null; void save(get, set) }
      await saveChain
    },
    settleFlow: () => settleNodes(get, set),
    settleProfiles: async () => { if (profPending) await patchWith({}, profPending.pid); await profChain },
    setSection: (section) => set({ section }),
    select: (selected) => set({ selected }),
    edit,
    addStyle: (name) => {
      const w = get().world ?? EMPTY
      const id = uid('sty')
      const n = name?.trim() || `Style ${w.styles.length + 1}`
      edit({ styles: [...w.styles, { id, name: n, fragment: '', group_id: null }], default_style: w.default_style ?? (w.styles.length ? w.default_style : id) })
      set({ selected: { kind: 'style', id }, section: 'styles' })
      return id
    },
    setStyle: (id, patch) => { const w = get().world; if (w) edit({ styles: w.styles.map((s) => (s.id === id ? { ...s, ...patch } : s)) }) },
    removeStyle: (id) => {
      const w = get().world; if (!w) return
      edit({ styles: w.styles.filter((s) => s.id !== id), default_style: w.default_style === id ? null : w.default_style })
      if (get().selected?.id === id) set({ selected: null })
    },
    setDefaultStyle: (id) => edit({ default_style: id }),
    addBeat: (title) => {
      const w = get().world ?? EMPTY
      const id = uid('beat')
      edit({ spine: [...w.spine, { id, title: title?.trim() || `Beat ${w.spine.length + 1}`, line: '' }] })
      set({ selected: { kind: 'beat', id }, section: 'spine' })
      return id
    },
    setBeat: (id, patch) => { const w = get().world; if (w) edit({ spine: w.spine.map((b) => (b.id === id ? { ...b, ...patch } : b)) }) },
    removeBeat: (id) => { const w = get().world; if (!w) return; edit({ spine: w.spine.filter((b) => b.id !== id) }); if (get().selected?.id === id) set({ selected: null }) },
    moveBeat: (id, delta) => {
      const w = get().world; if (!w) return
      const i = w.spine.findIndex((b) => b.id === id), j = i + delta
      if (i < 0 || j < 0 || j >= w.spine.length) return
      const spine = [...w.spine]; const [b] = spine.splice(i, 1); spine.splice(j, 0, b)
      edit({ spine })
    },
    addVariable: (name) => {
      const w = get().world ?? EMPTY
      let n = name?.trim().replace(/[^A-Za-z0-9_]/g, '_') || `flag_${w.variables.length + 1}`
      if (/^\d/.test(n)) n = `_${n}`
      while (w.variables.some((v) => v.name === n)) n = `${n}_`
      edit({ variables: [...w.variables, { name: n, type: 'bool', values: [], default: false }] })
      set({ selected: { kind: 'variable', id: n }, section: 'variables' })
      return n
    },
    setVariable: (name, patch) => {
      const w = get().world; if (!w) return
      if (patch.name !== undefined && patch.name !== name && w.variables.some((v) => v.name === patch.name)) { toast(`There is a variable named ${patch.name} already`); return }   // K79: two of one name were changed and removed together
      const vars = w.variables.map((v) => {
        if (v.name !== name) return v
        const next = { ...v, ...patch }
        if (next.type === 'enum') { if (!next.values.length) next.values = ['a', 'b']; if (typeof next.default !== 'string' || !next.values.includes(next.default)) next.default = next.values[0] }
        else { next.values = []; if (typeof next.default !== 'boolean') next.default = false }
        return next
      })
      edit({ variables: vars })
      if (patch.name && get().selected?.kind === 'variable' && get().selected?.id === name) set({ selected: { kind: 'variable', id: patch.name } })
    },
    removeVariable: (name) => { const w = get().world; if (!w) return; edit({ variables: w.variables.filter((v) => v.name !== name) }); if (get().selected?.id === name) set({ selected: null }) },
    removeSelected: () => {
      const s = get().selected; if (!s) return
      if (s.kind === 'entry') { set({ selected: null }); void useLibrary.getState().remove(s.id); return }
      if (s.kind === 'panel') {
        void askConfirm({ title: `Delete the saved panel "${s.id}"?`, text: 'Its fields and picture go; what it made stays in the Bin.', okLabel: 'Delete', danger: true })
          .then(async (ok) => { if (!ok) return; const { useGenerate } = await import('../generate/generateStore'); await useGenerate.getState().deletePreset(s.id); if (get().selected?.id === s.id) set({ selected: null }) })
        return
      }
      if (s.kind === 'template') {                                             // K81: a Shot template is deleted, asked first (never taken for a variable's name)
        const t = get().shotTemplates.find((x) => x.id === s.id); if (!t) return
        void askConfirm({ title: `Delete the template ${t.name}?`, okLabel: 'Delete', danger: true, text: 'The Shots made from it stay.' }).then((ok) => { if (ok) void get().deleteTemplate(t.id) })
        return
      }
      if (s.kind === 'style') get().removeStyle(s.id); else if (s.kind === 'beat') get().removeBeat(s.id); else get().removeVariable(s.id)
    },
    onChanged: (data) => {
      if (data?.kind === 'profile') {                                        // SY1: a profile moved on the server (an Expand's candidates page, a lock, a copy)
        void get().loadProfiles()                                            // K8: even while a typed edit waits — it is overlaid, and saves on the new revision
        return
      }
      if (data?.kind === 'shot') { if (!shotPending) void get().loadShots(); return }   // SY2: a take arrived, a finalize, a copy (not while a typed name waits)
      if (data?.kind === 'voice') { void get().loadVoices(); return }
      if (data?.kind === 'idea') { void import('./ideasStore').then((m) => m.useIdeas.getState().onChanged(data)); return }   // CW1: an idea's variant or clay moved
      if (data?.kind === 'templates') { void get().loadTemplates(); return }   // RC2e: a Shot template saved, renamed or deleted        // CN2: a voice made, changed, measured or deleted
      if (data?.kind === 'library') { useLibrary.getState().onChanged(data.revision); return }   // D92: the World library moved
      if (data?.kind === 'panels') { void import('../generate/generateStore').then((m) => void m.useGenerate.getState().loadPresets()); return }   // D92: a saved panel (its picture)
      if (data?.kind === 'flow') { if (graphPending === 0 && nodeSaving === 0) void get().loadFlow(); return }   // SY3: a node or the index moved on the server (not while ours are pending)
      if (data?.kind && data.kind !== 'world') return
      const w = get().world
      if (!w || saveTimer !== null || get().saving) return
      if (data?.revision !== undefined && data.revision <= w.revision) return
      void get().load()
    },
    onGroupChanged: (ids) => {
      const v = get().version()
      if (v && ids.some((g) => g === v.group_id || g === v.candidates_group_id)) void get().loadPages()
    },
    // ---- SY1 · Cast
    loadProfiles: async () => {
      void get().loadLoras()                                                                     // LT2: the records the versions point at
      void get().loadVoices()                                                                    // CN2: the voices the speakers point at
      try {
        const r = await unwrap(http.GET('/story/profiles'))
        set({ profiles: r.items.map(overlayPending), profilesLoaded: true })                    // K74: what is typed and not yet saved stays on screen
        const cur = get().profileId
        if (cur && !r.items.some((p) => p.id === cur)) set({ profileId: null, versionId: null, refPage: null, candPage: null, pagesFor: null })
        else if (cur) {
          const p = r.items.find((x) => x.id === cur)!
          if (!p.versions.some((v) => v.id === get().versionId)) set({ versionId: p.current })
          void get().loadPages()
        }
      } catch (e) { if ((e as ApiError).status !== 409) toast(`Profiles: ${detail(e)}`) }
    },
    selectProfile: (id, version) => {
      const p = id ? get().profiles.find((x) => x.id === id) : undefined
      set({ profileId: p ? id : null, versionId: p ? (version && p.versions.some((v) => v.id === version) ? version : p.current) : null, picked: [] })
      if (p) void get().loadPages()
      else set({ refPage: null, candPage: null, pagesFor: null })
    },
    loadPages: async () => {
      const v = get().version()
      if (!v) { set({ refPage: null, candPage: null, pagesFor: null }); return }
      const key = `${get().profileId}/${v.id}`
      try {
        const [ref, cand] = await Promise.all([
          unwrap(http.GET('/groups/{gid}', { params: { path: { gid: v.group_id } } })),
          v.candidates_group_id ? unwrap(http.GET('/groups/{gid}', { params: { path: { gid: v.candidates_group_id } } })) : Promise.resolve(null),
        ])
        if (get().version()?.id === v.id && get().profileId === key.split('/')[0]) set({ refPage: ref, candPage: cand, pagesFor: key })
      } catch (e) { if ((e as ApiError).status !== 404) toast(`Reference set: ${detail(e)}`) }
    },
    profile: () => get().profiles.find((p) => p.id === get().profileId),
    version: () => { const p = get().profile(); return p?.versions.find((v) => v.id === (get().versionId ?? p.current)) },
    createProfile: async (name, cls, hero, appearance) => {
      try {
        const p = await unwrap(http.POST('/story/profiles', { body: { name, cls, hero_asset_id: hero ?? null, appearance: appearance ?? '' } }))
        replaceProfile(p)
        get().selectProfile(p.id)
        return p
      } catch (e) { toast(`Profile: ${detail(e)}`); return null }
    },
    patchProfile: async (patch) => { await patchWith(patch) },
    setSheet: (patch) => {
      const p = get().profile(); const v = get().version()
      if (!p || !v || (v.state !== 'open' && Object.keys(patch).some((k) => k !== 'label'))) return
      updateProfile({ ...p, versions: p.versions.map((x) => (x.id === v.id ? { ...x, ...patch } : x)) })
      queueProfile(p.id, { versions: [{ id: v.id, ...patch }] })
    },
    renameProfile: (name) => {
      const p = get().profile(); if (!p) return
      updateProfile({ ...p, name })
      if (name.trim()) queueProfile(p.id, { name: name.trim() })                                     // a blank name is not sent (the server refuses it)
    },
    makeAnimRef: async (side, opts) => {
      const p = get().profile(); const v = get().version(); if (!p || !v) return
      await get().settleProfiles()                                                                  // M3: the A-pose reads the sheet as it is now
      try {
        const part = side === 'hand' || side === 'feet'
        const gen = await import('../generate/generateStore')
        const model_id = opts?.model_id !== undefined ? opts.model_id : part ? gen.partModel() : gen.referenceModel()   // D186: the Make column's card when it draws from references; D190: a hand or feet picture on the card picked (any t2i)
        const r = await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/anim-ref', { params: { path: { pid: p.id, vid: v.id } }, body: { side, count: opts?.count ?? 2, model_id } }))
        const what = side === 'back' ? 'back views' : side === 'side' ? 'side views' : side === 'hand' ? 'hand pictures' : side === 'feet' ? 'feet pictures' : p.cls === 'place' ? 'set pictures' : 'animation references'
        const pick = side === 'back' ? 'back' : side === 'side' ? 'side' : side === 'hand' ? 'hand' : side === 'feet' ? 'feet' : p.cls === 'place' ? 'set picture' : 'front'
        useSession.getState().toast(`${r.job_ids.length} ${what} queued for ${p.name} — they land among its candidates; pick the ${pick} from them`, 'info')   // D161: nothing is picked for the author; D175: the side
        if (!v.candidates_group_id) await get().loadProfiles()
      } catch (e) { toast(`Animation reference: ${detail(e)}`) }
    },
    refitPart: (part, points) => inTurn(async () => {
      const p = get().profile(); const v = get().version(); if (!p || !v) return false
      await patchWith({})                                                    // D191: an edit still queued goes first (a refit replaces the body)
      try {
        replaceProfile(await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/parts/{part}/refit', { params: { path: { pid: p.id, vid: v.id, part } }, body: { points } })))
        return true
      } catch (e) { toast(`Fit the ${part} again: ${detail(e)}`); return false }
    }),
    readPart: async (part) => {
      const p = get().profile(); const v = get().version(); if (!p || !v) return
      try {
        await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/parts/{part}/fit', { params: { path: { pid: p.id, vid: v.id, part } } }))
        useSession.getState().toast(`Reading ${p.name}'s ${part === 'hand' ? 'hand' : 'feet'} — the shape lands on the body in a few seconds`, 'info')
      } catch (e) { toast(`Read the ${part}: ${detail(e)}`) }
    },
    fitBody: async () => {
      const p = get().profile(); const v = get().version(); if (!p || !v) return
      try {
        await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/body/fit', { params: { path: { pid: p.id, vid: v.id } } }))
        useSession.getState().toast(`Measuring ${p.name}'s animation reference — the body's proportions follow in a few seconds (the height and build stay)`, 'info')
      } catch (e) { toast(`Fit the body: ${detail(e)}`) }
    },
    makeModel: async () => {
      const p = get().profile(); const v = get().version(); if (!p || !v) return
      try {
        const draft = get().meshDraft[meshKey(p.id, v.id)]                           // RS2: what the run form shows (none: what the version keeps)
        await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/model', { params: { path: { pid: p.id, vid: v.id } }, ...(draft ? { body: draft } : {}) } as never))
        if (draft) set({ meshDraft: Object.fromEntries(Object.entries(get().meshDraft).filter(([k]) => k !== meshKey(p.id, v.id))) })
        useSession.getState().toast(`Making ${p.name}'s 3D model in the background — it is stood upright and shown here when it lands (minutes)`, 'info')
      } catch (e) { toast(`3D model: ${detail(e)}`) }
    },
    setSkeleton: (on) => set({ skeleton: on }),
    meshDraft: {},
    testDraft: {},
    setTestDraft: (pid, vid, t) => set({ testDraft: t ? { ...get().testDraft, [meshKey(pid, vid)]: t } : Object.fromEntries(Object.entries(get().testDraft).filter(([k]) => k !== meshKey(pid, vid))) }),
    putSetRun: async (pid, vid, run) => {
      try { replaceProfile(await unwrap(http.PUT('/story/profiles/{pid}/versions/{vid}/set/run', { params: { path: { pid, vid } }, body: run }))) }
      catch (e) { toast(`The set's settings: ${detail(e)}`) }
    },
    putMesh: async (pid, vid, m) => {
      try { replaceProfile(await unwrap(http.PUT('/story/profiles/{pid}/versions/{vid}/mesh', { params: { path: { pid, vid } }, body: m }))) }
      catch (e) { toast(`The 3D settings: ${detail(e)}`) }
    },
    setMeshDraft: (pid, vid, m) => set({ meshDraft: { ...get().meshDraft, [meshKey(pid, vid)]: m } }),
    refitBody: (points) => inTurn(async () => {
      const p = get().profile(); const v = get().version(); if (!p || !v) return false
      await patchWith({})                                                    // D191: an edit still queued (an unlock) goes first
      try {
        const r = await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/body/refit', { params: { path: { pid: p.id, vid: v.id } }, body: { points: points as never } }))
        replaceProfile(r.profile as Profile)
        return true
      } catch (e) { toast(`Fit again: ${detail(e)}`); return false }
    }),
    makeShell: async (target) => {
      const p = target ? get().profiles.find((x) => x.id === target.pid) : get().profile()
      const v = target ? p?.versions.find((x) => x.id === target.vid) : get().version()
      if (!p || !v) return
      const blocked = shellBlocked(v)                                                // JF4 (review J12): the command's check, for any target
      if (blocked) { toast(`Shell: ${blocked}`); return }
      try {
        const draft = get().meshDraft[meshKey(p.id, v.id)]                           // RS2: what the run form shows (none: what the version keeps)
        await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/shell', { params: { path: { pid: p.id, vid: v.id } }, ...(draft ? { body: draft } : {}) } as never))
        if (draft) set({ meshDraft: Object.fromEntries(Object.entries(get().meshDraft).filter(([k]) => k !== meshKey(p.id, v.id))) })
        useSession.getState().toast(`Making ${p.name}'s shell in the background — the 3D model of the animation reference, about four minutes; the bench shows it when it lands`, 'info')
        ranOn(adjustKey.shell(p.id, v.id))                                           // JF4 (review J13): the run remembers itself, once it ran
      } catch (e) { toast(`Shell: ${detail(e)}`) }
    },
    setShell: async (assetId) => {
      const p = get().profile(); const v = get().version(); if (!p || !v) return
      try { replaceProfile(await unwrap(http.PUT('/story/profiles/{pid}/versions/{vid}/shell', { params: { path: { pid: p.id, vid: v.id } }, body: { asset_id: assetId } }))) }
      catch (e) { toast(`Shell: ${detail(e)}`) }
    },
    saveCharacterPose: async (pid, vid, name, pose) => {
      try { replaceProfile(await unwrap(http.PUT('/story/profiles/{pid}/versions/{vid}/poses/{name}', { params: { path: { pid, vid, name } }, body: pose }))); return true }
      catch (e) { toast(`Save the pose: ${detail(e)}`); return false }
    },
    deleteCharacterPose: async (pid, vid, name) => {
      try { replaceProfile(await unwrap(http.DELETE('/story/profiles/{pid}/versions/{vid}/poses/{name}', { params: { path: { pid, vid, name } } }))); return true }
      catch (e) { toast(`Delete the pose: ${detail(e)}`); return false }
    },
    setModel: async (assetId) => {
      const p = get().profile(); const v = get().version(); if (!p || !v) return
      try { replaceProfile(await unwrap(http.PUT('/story/profiles/{pid}/versions/{vid}/model', { params: { path: { pid: p.id, vid: v.id } }, body: { asset_id: assetId } }))) }
      catch (e) { toast(`3D model: ${detail(e)}`) }
    },
    setPropModel: async (pid, vid, assetId) => {
      try { const p = await unwrap(http.PUT('/story/profiles/{pid}/versions/{vid}/model', { params: { path: { pid, vid } }, body: { asset_id: assetId } })); replaceProfile(p); return p }
      catch (e) { toast(`3D model: ${detail(e)}`); return null }
    },
    importModel: async (path) => {
      const p = get().profile(); const v = get().version(); if (!p || !v) return
      try {
        replaceProfile(await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/model/import', { params: { path: { pid: p.id, vid: v.id } }, body: { path } })))
        useSession.getState().toast(`${p.name}'s 3D model imported — Clay places it as it is`, 'success')
      } catch (e) { toast(`3D model: ${detail(e)}`) }
    },
    setAnimRef: async (side, assetId) => {
      const p = get().profile(); const v = get().version(); if (!p || !v) return
      try { replaceProfile(await unwrap(http.PUT('/story/profiles/{pid}/versions/{vid}/anim-ref', { params: { path: { pid: p.id, vid: v.id } }, body: { side, asset_id: assetId } }))) }
      catch (e) { toast(`Animation reference: ${detail(e)}`) }
    },
    setMouth: async (key, assetId) => {
      const p = get().profile(); const v = get().version(); if (!p || !v) return
      try { replaceProfile(await unwrap(http.PUT('/story/profiles/{pid}/versions/{vid}/mouth', { params: { path: { pid: p.id, vid: v.id } }, body: { key, asset_id: assetId } }))) }
      catch (e) { toast(`Mouth chart: ${detail(e)}`) }
    },
    setHero: async (assetId) => {                                            // D93 (A2): a hero joins the reference set as its cover (the add route)
      const p = get().profile(); const v = get().version(); if (!p || !v) return
      if (!assetId) { await patchWith({ versions: [{ id: v.id, hero_asset_id: null }] }); return }
      try {
        replaceProfile((await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/add', { params: { path: { pid: p.id, vid: v.id } }, body: { asset_ids: [assetId], role: 'hero' } }))).profile)
        set({ picked: get().picked.filter((i) => i !== assetId) })
        await get().loadPages()
      } catch (e) { toast(`Make it the hero: ${detail(e)}`) }
    },
    ensureCandidates: async (pid, vid) => {
      await get().settleProfiles()                                                                  // M3: its answer replaces the profile — a pending sheet edit goes first
      try {
        const next = overlayPending(await unwrap(http.POST('/story/profiles/{pid}/candidates', { params: { path: { pid } }, body: { version: vid } })))   // K75
        set({ profiles: get().profiles.some((x) => x.id === next.id) ? get().profiles.map((x) => (x.id === next.id ? next : x)) : [next, ...get().profiles] })
        return next.versions.find((v) => v.id === vid)?.candidates_group_id ?? null
      } catch (e) { toast(`Candidates: ${detail(e)}`); return null }
    },
    addToProfile: async (pid, ids, role, vid) => {
      const p = get().profiles.find((x) => x.id === pid)
      if (!p || !ids.length) return null
      const into = vid ?? p.current
      try {
        const r = await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/add', { params: { path: { pid, vid: into } }, body: { asset_ids: ids, role } }))
        storeProfile(r.profile)                                                                     // K75: what is typed stays on screen
        if (get().profileId === pid) void get().loadPages()
        const copies = Object.keys(r.copied).length
        const what = role === 'hero' ? `is ${p.name}'s hero` : role === 'reference' ? `${ids.length === 1 ? 'is' : 'are'} in ${p.name}'s reference set` : `${ids.length === 1 ? 'is a candidate' : 'are candidates'} of ${p.name}`
        useSession.getState().toast(`${ids.length === 1 ? 'The image' : `${ids.length} images`} ${what}${copies ? ` — ${copies === ids.length ? 'as a copy' : `${copies} as copies`}; the original${copies === 1 ? ' stays' : 's stay'} on ${copies === 1 ? 'its page' : 'their pages'}` : ''}`, 'success',
          inWorldOn(pid) ? undefined : { label: `Open ${p.name} in World`, run: () => void import('../../store/origin').then((m) => m.goToStory({ tab: 'cast', id: pid, version: into })) })   // W59: not while there
        return r
      } catch (e) { toast(`Add to ${p.name}: ${detail(e)}`); return null }
    },
    newVersion: async () => {
      const p = get().profile(); if (!p) return
      set({ busy: true })
      try { const next = await unwrap(http.POST('/story/profiles/{pid}/versions', { params: { path: { pid: p.id } } })); replaceProfile(next); get().selectProfile(next.id, next.current) }
      catch (e) { toast(`New version: ${detail(e)}`) } finally { set({ busy: false }) }
    },
    lockVersion: async () => {
      const p = get().profile(); const v = get().version(); if (!p || !v) return
      set({ busy: true })
      try { replaceProfile(await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/lock', { params: { path: { pid: p.id, vid: v.id } } }))) }
      catch (e) { toast(`Mark final: ${detail(e)}`) } finally { set({ busy: false }) }
    },
    deleteProfile: async () => {
      const p = get().profile(); if (!p) return
      try { await unwrap(http.DELETE('/story/profiles/{pid}', { params: { path: { pid: p.id } } })); set({ profiles: get().profiles.filter((x) => x.id !== p.id) }); get().selectProfile(null) }
      catch (e) { toast(`Delete: ${detail(e)}`) }
    },
    addRefs: async (ids) => {
      const p = get().profile(); const v = get().version(); if (!p || !v || !ids.length) return
      try {
        await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/add', { params: { path: { pid: p.id, vid: v.id } }, body: { asset_ids: ids, role: 'reference' } }))
        set({ picked: get().picked.filter((i) => !ids.includes(i)) })
        await get().loadPages()
      } catch (e) { toast(`Add to the reference set: ${detail(e)}`) }
    },
    loadLoras: async () => {
      try { set({ loras: (await unwrap(http.GET('/story/loras'))).items }) } catch { set({ loras: [] }) }
    },
    setTrainOpts: (patch) => set({ trainOpts: { ...get().trainOpts, ...patch } }),
    train: async () => {
      const p = get().profile(); const v = get().version(); if (!p || !v) return null
      const o = get().trainOpts
      const caps = useSession.getState().capabilities?.train
      const model_id = o.model_id ?? caps?.bases.find((b) => b.health !== 'missing')?.model_id ?? null
      try {
        const r = await unwrap(http.POST('/story/profiles/{pid}/train', { params: { path: { pid: p.id } },
          body: { version: v.id, model_id, steps: o.steps, rank: o.rank, resolution: o.resolution, name: o.name, setting: o.setting, stage: o.stage } }))
        await get().loadProfiles()
        await useSession.getState().refreshAll()
        toast(r.staged ? `Training ${p.name} ${v.id} queued for later — Run now when the rig is free (trigger ${r.trigger})` : `Training ${p.name} ${v.id} queued (trigger ${r.trigger})`, 'info')
        return r
      } catch (e) { toast(`Train: ${detail(e)}`); return null }
    },
    trainAlbum: async (gid, name) => {
      const o = get().trainOpts
      const caps = useSession.getState().capabilities?.train
      const model_id = o.model_id ?? caps?.bases.find((b) => b.health !== 'missing')?.model_id ?? null
      try {
        const r = await unwrap(http.POST('/groups/{gid}/train', { params: { path: { gid } },
          body: { model_id, steps: o.steps, rank: o.rank, resolution: o.resolution, name: o.name, setting: o.setting, stage: o.stage } }))
        await get().loadProfiles()
        await useSession.getState().refreshAll()
        toast(r.staged ? `Training on ${name} queued for later — Run now when the rig is free (trigger ${r.trigger})` : `Training on ${name} queued (trigger ${r.trigger})`, 'info')
        return r
      } catch (e) { toast(`Train: ${detail(e)}`); return null }
    },
    deleteLora: async (id) => {
      try {
        await unwrap(http.DELETE('/story/loras/{lid}', { params: { path: { lid: id } } }))
        await get().loadLoras(); await get().loadProfiles()
        toast('LoRA deleted — the version keeps its trigger', 'info')
      } catch (e) { toast(`Delete LoRA: ${detail(e)}`) }
    },
    useLora: async (id) => {                                                                     // 18 §5: Generate with the slot and the trigger
      const rec = get().loras.find((l) => l.id === id)
      if (!rec) { toast('that LoRA is not in the project'); return }
      const s = useSession.getState()
      const models = s.capabilities?.models ?? {}
      const { useGenerate } = await import('../generate/generateStore')
      const g = useGenerate.getState()
      const cur = g.panel.model_id
      const fits = (m: string) => models[m]?.base === rec.base && models[m]?.wired
      const model_id = fits(cur) ? cur : Object.keys(models).find(fits)
      if (!model_id) { toast(`no model of the ${rec.base} base is offered in this build`); return }
      const text = g.panel.text.includes(rec.trigger) ? g.panel.text : `${rec.trigger}, ${g.panel.text}`.replace(/, $/, '')
      g.set({ model_id, loras: [{ model_id: rec.id, strength: 1 }], prompt_mode: 'text', text })
      navigate({ suite: 'generate' })
      toast(`Generate: ${rec.name} in slot 1 with its trigger`, 'info')
    },
    checkLora: async (id) => {
      try {
        const r = await unwrap(http.POST('/story/loras/{lid}/check', { params: { path: { lid: id } } }))
        await useSession.getState().refreshAll()
        toast(`${r.job_ids.length} check images queued on ${r.model_id} — FaceSim against the hero as they land`, 'info')
        return r
      } catch (e) { toast(`Check: ${detail(e)}`); return null }
    },
    requeueTrain: async (jobId) => {
      try { await unwrap(http.POST('/jobs/{job_id}/requeue', { params: { path: { job_id: jobId } } })); await useSession.getState().refreshAll() }
      catch (e) { toast(`Resume: ${detail(e)}`) }
    },
    onLoraChanged: () => { void get().loadLoras(); void get().loadProfiles() },
    loadVoices: async () => {
      try { set({ voices: (await unwrap(http.GET('/story/voices'))).items }) } catch { set({ voices: [] }) }
    },
    setVoiceId: (id) => set({ voiceId: id }),
    setVoiceForm: (open) => set({ voiceForm: open }),
    createVoice: async (body) => {
      try {
        const r = await unwrap(http.POST('/story/voices', { body }))
        await get().loadVoices()
        const p = get().profile()
        if (p && p.cls === 'character') await get().patchProfile({ voice_id: r.id })                              // D125 (S5): the character the form was opened from speaks with it
        toast(`Voice ${r.name} added (${r.tier})${p && p.cls === 'character' ? ` — ${p.name} speaks with it` : ''}`, 'info')
        return r
      } catch (e) { toast(`New voice: ${detail(e)}`); return null }
    },
    deleteVoice: async (id) => {
      try {
        await unwrap(http.DELETE('/story/voices/{vid}', { params: { path: { vid: id } } }))
        if (get().voiceId === id) set({ voiceId: null })
        await get().loadVoices(); await get().loadProfiles()
        toast('Voice deleted — its spoken lines stay in the Bin', 'info')
      } catch (e) { toast(`Delete voice: ${detail(e)}`) }
    },
    voiceLine: async (nodeId, index) => {                                                           // the speaker's voice, else the fallback picked under the lines
      await get().settleFlow()                                                                      // K73: the line as typed
      try {
        const r = await unwrap(http.POST('/story/flow/nodes/{nid}/lines/{i}/voice', { params: { path: { nid: nodeId, i: index } }, body: { voice_id: get().voiceId, speed: 1, stage: false } }))
        await useSession.getState().refreshAll()
        const v = get().voices.find((x) => x.id === r.voice_ids[0])
        toast(`Line ${index + 1} queued${v ? ` — ${v.name} (${v.tier}${v.tier === 'cloning' ? ', the engine stops for it' : ''})` : ''}`, 'info')
      } catch (e) { toast(`Voice: ${detail(e)}`) }
    },
    voiceNode: async (nodeId) => {
      await get().settleFlow()
      try {
        const r = await unwrap(http.POST('/story/flow/nodes/{nid}/voice', { params: { path: { nid: nodeId } }, body: { voice_id: get().voiceId, speed: 1, stage: false } }))
        await useSession.getState().refreshAll()
        toast(`${r.lines} line${r.lines === 1 ? '' : 's'} queued in ${r.job_ids.length} job${r.job_ids.length === 1 ? '' : 's'}`, 'info')
      } catch (e) { toast(`Voice all lines: ${detail(e)}`) }
    },
    voiceEpisode: async () => {
      await get().settleFlow()
      try {
        const r = await unwrap(http.POST('/story/flow/voice', { body: { voice_id: get().voiceId, speed: 1, stage: false } }))
        await useSession.getState().refreshAll()
        toast(`${r.lines} line${r.lines === 1 ? '' : 's'} of the episode queued in ${r.job_ids.length} job${r.job_ids.length === 1 ? '' : 's'}`, 'info')
      } catch (e) { toast(`Voice all lines: ${detail(e)}`) }
    },
    setLipsyncOpts: (patch) => set({ lipsyncOpts: { ...get().lipsyncOpts, ...patch } }),
    loadAudioSecs: async (ids) => {
      const want = [...new Set(ids)].filter((id) => !(id in get().audioSecs))
      if (!want.length) return
      set({ audioSecs: { ...get().audioSecs, ...Object.fromEntries(want.map((id) => [id, null])) } })                 // asked once
      const got = await Promise.all(want.map((id) => unwrap(http.GET('/assets/{asset_id}', { params: { path: { asset_id: id } } })).then((a) => a.duration_s ?? null).catch(() => null)))
      set({ audioSecs: { ...get().audioSecs, ...Object.fromEntries(want.map((id, i) => [id, got[i]])) } })
    },
    lipsyncLines: () => voicedLines(get().flowNodes, get().shot()?.owner_node ?? null, get().audioSecs, useSession.getState().capabilities?.experimental?.lipsync?.seconds_max),
    lipsync: async () => {
      const s = get().shot(); const v = get().shotVersion(); if (!s || !v) return
      const o = get().lipsyncOpts
      await get().settleFlow()                                                                      // K73: the lines as typed
      const lines = get().lipsyncLines()
      const line = lipsyncLine(lines, o)                                                            // K77: never another shot's line (its words on this shot's frame)
      if (!line) { toast(lines.length ? 'Every voiced line runs past the lip-sync window — shorten one in the Flow' : 'No voiced line — voice one in the Flow (🎙) first'); return }
      if (line.too_long) { toast(`That line runs ${line.seconds} s — past the lip-sync window; pick a shorter one`); return }
      try {
        const r = await unwrap(http.POST('/story/shots/{sid}/versions/{vid}/lipsync', { params: { path: { sid: s.id, vid: v.id } },
          body: { node_id: line.node_id, index: line.index, preset: o.preset, stage: true } as never }))
        await useSession.getState().refreshAll()
        toast(`Lip-sync queued for later (experimental): ${r.frames} frames, ≈ ${Math.round((r.seconds ?? 0) / 60)} min — Run now in the Dock when the rig is free; it lands as a take`, 'info')
      } catch (e) { toast(`Lip-sync: ${detail(e)}`) }
    },
    playLine: (assetId) => {
      const a = new Audio(api.assetUrl(assetId))
      void a.play().catch(() => toast('Could not play the line'))
    },
    expand: async (preset, seeds, tier) => {
      const p = get().profile(); const v = get().version(); if (!p || !v) return null
      set({ expanding: true })
      await get().settleProfiles()                                                                  // M3
      try {
        const r = await unwrap(http.POST('/story/profiles/{pid}/expand', { params: { path: { pid: p.id } }, body: { version: v.id, preset, seeds_per_cell: seeds, tier, style_id: get().world?.default_style ?? null } }))
        await get().loadProfiles()
        toast(`${r.cells} jobs queued for ${p.name} ${v.id} — the candidates land on "${p.name} · ${v.id} · candidates"`, 'info')
        return r
      } catch (e) { toast(`Expand: ${detail(e)}`); return null } finally { set({ expanding: false }) }
    },
    pick: (id, additive) => {
      if (!id) { set({ picked: [] }); return }
      const cur = get().picked
      set({ picked: additive ? (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]) : [id] })
    },
    setCastFilter: (castFilter) => set({ castFilter }),
    loadBoard: () => {                                                                              // K83: the Flow and the board both asked on every change — one read
      if (boardNext) return boardNext
      const run = boardLast.then(() => { boardNext = null; return readBoard() })
      boardNext = run
      boardLast = run.catch(() => undefined)
      return run
    },
    setBoardFilter: (boardFilter) => set({ boardFilter }),
    setBoardSearch: (boardSearch) => set({ boardSearch }),
    setBoardSort: (boardSort) => set({ boardSort }),
    setLinkFor: (linkFor) => set({ linkFor }),
    linkStage: async (shotId, version, stageId, cameraId) => {                                       // D125 (S11): the version's stage source
      try {
        const next = await unwrap(http.PUT('/story/shots/{sid}/versions/{vid}/source', { params: { path: { sid: shotId, vid: version } }, body: { stage_id: stageId, camera_id: cameraId } }))
        set({ shots: get().shots.map((x) => (x.id === next.id ? next : x)) })
        void get().loadShotDetails()
        return true
      } catch (e) { toast(`Link: ${detail(e)}`); return false }
    },
    setCastSearch: (castSearch) => set({ castSearch }),
    loadCastUses: async () => {
      try { const r = await unwrap(http.GET('/story/cast/uses')); set({ castUses: Object.fromEntries(r.items.map((x) => [x.profile_id, x])) }) } catch { /* the row shows what it has */ }
    },
    // ---- SY2 · Shots
    loadShots: async () => {
      try {
        const r = await unwrap(http.GET('/story/shots'))
        // K83: a node's save broadcasts its shot whether or not it changed — the same shots keep the list (no board reload, no details)
        const same = get().shotsLoaded && sameRecords(get().shots, r.items)
        if (!same) set({ shots: r.items, shotsLoaded: true })
        const cur = get().shotId
        if (cur && !r.items.some((s) => s.id === cur)) set({ shotId: null, shotVersionId: null })
        else if (cur) { const s = r.items.find((x) => x.id === cur)!; if (!s.versions.some((v) => v.id === get().shotVersionId)) set({ shotVersionId: s.current }) }
        if (!same) void get().loadShotDetails()
      } catch (e) { if ((e as ApiError).status !== 409) toast(`Shots: ${detail(e)}`) }
    },
    selectShot: (id, version) => {
      const s = id ? get().shots.find((x) => x.id === id) : undefined
      set({ shotId: s ? id : null, shotVersionId: s ? (version && s.versions.some((v) => v.id === version) ? version : s.current) : null,
        ...(s?.owner_node && get().flowNodes[s.owner_node] ? { nodeId: s.owner_node } : {}),                   // D125 (S10): a shot selects its node
        ...((s ? id : null) !== get().shotId ? { lipsyncOpts: { ...get().lipsyncOpts, node_id: null, index: null } } : {}) })   // K77: a line picked for another shot is not this one's
      void get().loadShotDetails()
    },
    loadShotDetails: async () => {
      const s = get().shot()
      const want = new Set<string>()
      for (const v of s?.versions ?? []) { if (v.clip_id) want.add(v.clip_id); for (const t of v.takes) if (t.kind === 'clip') want.add(t.id) }
      const have = get().clipsById
      const missing = [...want].filter((id) => !have[id])
      try {
        const got = await Promise.all(missing.map((id) => unwrap(http.GET('/clips/{clip_id}', { params: { path: { clip_id: id } } })).catch(() => null)))
        const next = { ...get().clipsById }
        got.forEach((c, i) => { if (c) next[missing[i]] = c })
        const stages = await unwrap(http.GET('/stages')).catch(() => null)
        set({ ...(missing.length ? { clipsById: next } : {}),                  // V77: the same map when nothing was missing — a new one made Flow re-measure its nodes mid-drag
          ...(stages ? { stagesLite: stages.items.map((x) => ({ id: x.id, name: x.name, revision: x.revision })) } : {}) })
      } catch { /* the board shows what it has */ }
    },
    shot: () => get().shots.find((s) => s.id === get().shotId),
    shotVersion: () => { const s = get().shot(); return s?.versions.find((v) => v.id === (get().shotVersionId ?? s.current)) },
    createShot: async (name, src) => {
      try {
        const s = await unwrap(http.POST('/story/shots', { body: { name, stage_id: src?.stage_id ?? null, camera_id: src?.camera_id ?? null, clip_id: src?.clip_id ?? null, frame_asset_id: src?.frame_asset_id ?? null } }))
        set({ shots: [s, ...get().shots.filter((x) => x.id !== s.id)] })
        get().selectShot(s.id)
        return s
      } catch (e) { toast(`Shot: ${detail(e)}`); return null }
    },
    patchShot: async (patch) => { await patchShotWith(patch) },
    renameShot: (name) => {
      const s = get().shot(); if (!s) return
      set({ shots: get().shots.map((x) => (x.id === s.id ? { ...x, name } : x)) })
      if (!name.trim()) return                                                                        // a blank name is not sent
      if (shotPending && shotPending.sid !== s.id) { const prev = shotPending; shotPending = null; if (shotTimer) { window.clearTimeout(shotTimer); shotTimer = null } void patchShotWith(prev.body, prev.sid) }
      shotPending = { sid: s.id, body: { name: name.trim() } }
      if (shotTimer) window.clearTimeout(shotTimer)
      shotTimer = window.setTimeout(() => { shotTimer = null; if (shotPending) void patchShotWith({}, shotPending.sid) }, 400)
    },
    finalizeShot: async () => {
      const s = get().shot(); const v = get().shotVersion(); if (!s || !v) return false
      try {
        const next = await unwrap(http.POST('/story/shots/{sid}/versions/{vid}/finalize', { params: { path: { sid: s.id, vid: v.id } } }))
        set({ shots: get().shots.map((x) => (x.id === next.id ? next : x)) })
        toast(`${s.name} ${v.id} marked final`, 'info')
        return true
      } catch (e) { toast(`Mark final: ${detail(e)}`); return false }
    },
    useTake: async (kind, id) => {
      const s = get().shot(); const v = get().shotVersion(); if (!s || !v) return
      try {
        const next = await unwrap(http.POST('/story/shots/{sid}/versions/{vid}/take', { params: { path: { sid: s.id, vid: v.id } }, body: { kind, id, use: true } }))
        set({ shots: get().shots.map((x) => (x.id === next.id ? next : x)) })
        void get().loadShotDetails()
      } catch (e) { toast(`Take: ${detail(e)}`) }
    },
    takeFor: async (f, kind, id) => {
      try {
        const next = await unwrap(http.POST('/story/shots/{sid}/versions/{vid}/take', { params: { path: { sid: f.shot_id, vid: f.version } }, body: { kind, id, use: true } }))
        set({ shots: get().shots.some((x) => x.id === next.id) ? get().shots.map((x) => (x.id === next.id ? next : x)) : [...get().shots, next] })
        if (get().shotId === next.id) void get().loadShotDetails()
        useSession.getState().toast(`${f.name}: this ${kind === 'image' ? 'image is its frame' : 'clip is its clip'} now`, 'success')
        return true
      } catch (e) { toast(`Use for ${f.name}: ${detail(e)}`); return false }
    },
    deleteShot: async () => {
      const s = get().shot(); if (!s) return
      try { await unwrap(http.DELETE('/story/shots/{sid}', { params: { path: { sid: s.id } } })); set({ shots: get().shots.filter((x) => x.id !== s.id) }); get().selectShot(null) }
      catch (e) { toast(`Delete: ${detail(e)}`) }
    },
    finalizeWhy: (v) => {
      if (v.state === 'final') return null
      if (!v.clip_id) return 'no clip yet — Make clip ▸, then use a take as its clip'
      if (!get().clipsById[v.clip_id]) return `clip ${v.clip_id} is not loaded`
      return null                                                         // D125 (#6): any size — a clip below the format is the export checklist's note
    },
    shotStale: (v) => {
      if (!v.stage_id || v.stage_revision === null || v.stage_revision === undefined) return false
      const holder = get().shots.find((x) => x.versions.some((y) => y.id === v.id && y.created_at === v.created_at))
      const card = holder ? get().cards[holder.id] : undefined
      if (card && card.version === v.id) return card.stale_steps.includes('stage')                // D178: the server read it part by part
      const st = get().stagesLite.find((x) => x.id === v.stage_id)
      return !!st && st.revision > v.stage_revision
    },
    // ---- SY3 · Flow
    loadFlow: () => {
      const seq = ++flowSeq
      const path = useSession.getState().project?.path ?? null
      if (path && templatesFor !== path) { templatesFor = path; void get().loadTemplates() }            // K81: the templates load with the Flow
      const run = (async () => {
      try {
        const [r, sc] = await Promise.all([unwrap(http.GET('/story/flow')), unwrap(http.GET('/story/scenes')).catch(() => null)])
        if (seq !== flowSeq) { await flowLatest; return }                                               // K73: a later read overtook this one — its reply is applied
        const flowNodes: Record<string, FlowNode> = {}
        const mine = get().flowNodes
        // K73: a node with an edit of ours still on its way keeps what is typed; a reply older than our last save's keeps our node too
        for (const n of r.nodes) { const m = mine[n.id]; flowNodes[n.id] = m && (nodeBusy(n.id) || m.revision > n.revision) ? m : n }
        const scenes = sc?.items ?? get().scenes
        set({ flowNodes, flowGraph: r.graph, flowLoaded: true, scenes, ...(get().nodeId && !flowNodes[get().nodeId!] ? { nodeId: null } : {}),
          ...(get().sceneId && !scenes.some((s) => s.id === get().sceneId) ? { sceneId: null } : {}) })
      } catch (e) { if ((e as ApiError).status !== 409) toast(`Flow: ${detail(e)}`) }
      })()
      flowLatest = run
      return run
    },
    selectNode: (nodeId) => {                                                                       // D125 (S10): a node selects its shot (one panel)
      set({ nodeId, ...(nodeId ? { edge: null } : {}) })
      const n = nodeId ? get().flowNodes[nodeId] : undefined
      if (n?.shot_id && (n.shot_id !== get().shotId || (n.shot_version ?? null) !== get().shotVersionId)) get().selectShot(n.shot_id, n.shot_version)
    },
    selectEdge: (edge) => set({ edge, ...(edge ? { nodeId: null } : {}) }),
    setAddAt: (addAt) => set({ addAt }),
    node: () => { const id = get().nodeId; return id ? get().flowNodes[id] : undefined },
    addNode: async (type, title, at, extra) => {
      const pin = at ?? get().addAt                                                                  // D90 (B11): read before the await — the pane menu's close clears it
      set({ addAt: null })
      const g = get().flowGraph
      const n0 = g?.nodes.length ?? 0
      const c = pin ? null : (await import('./storyCommands')).flowView.centre?.()
      const pos = pin ?? freeSpot(c ? { x: c.x - 110, y: c.y - 40 } : { x: 60 + (n0 % 6) * 240, y: 60 + Math.floor(n0 / 6) * 160 }, g?.nodes ?? [])   // W24 (= F20): the view's centre, or the nearest place beside it no node takes
      try {
        const n = await unwrap(http.POST('/story/flow/nodes', { body: { type, title: title ?? '', x: pos.x, y: pos.y, text: extra?.text ?? '', target: null, shot: true } }))
        await get().loadFlow()
        if (n.shot_id) void get().loadShots()                                                         // D125 (#4): a visual node is made with its shot
        set({ nodeId: n.id })
        return n
      } catch (e) { toast(`Node: ${detail(e)}`); return null }
    },
    patchNode: async (id, patch) => {
      const n = get().flowNodes[id]; if (!n) return
      set({ flowNodes: { ...get().flowNodes, [id]: { ...n, ...patch } as FlowNode } })               // at once; the save follows (one at a time per node, the latest state)
      if ('speaker_versions' in patch) pinsChanged.add(id)
      const saved = queueNode(get, set, id, !!(patch.type || patch.options))                       // K73: typed words after a pause, a pick at once
      if (!Object.keys(patch).every((k) => NODE_TYPED.has(k))) void flushNode(get, set, id)
      await saved
    },
    deleteNode: async (id, withShot = false) => {   // D125 (#4) / RC2a: its shot moves to a Shot node of its own, or goes too
      dropNode(id); await nodeChains[id]                                                            // K73: no save of it after it went
      try { await unwrap(http.DELETE('/story/flow/nodes/{nid}', { params: { path: { nid: id }, query: { shot: withShot ? 'delete' : 'keep' } } })); if (get().nodeId === id) set({ nodeId: null }); await get().loadFlow(); void get().loadShots() }
      catch (e) { toast(`Delete: ${detail(e)}`) }
    },
    duplicateNode: async (id) => {
      const n = get().flowNodes[id]; const p = get().flowGraph?.nodes.find((x) => x.id === id); if (!n) return
      const made = await get().addNode(n.type, n.title ? `${n.title} copy` : '', { x: (p?.x ?? 0) + 40, y: (p?.y ?? 0) + 40 }, { text: n.text })
      if (made) await get().patchNode(made.id, { lines: n.lines, options: n.options.map((o) => ({ ...o, id: `opt_${crypto.randomUUID().replace(/-/g, '').slice(0, 8)}` })), cond: n.cond, set: n.set, target: n.target, colour: n.colour, board_group_id: n.board_group_id, place_id: n.place_id, speaker_versions: n.speaker_versions })
    },
    makeScene: async (name, nodeIds) => {
      await get().settleFlow()                                                                      // K73: the scene moves its nodes on the server — ours land first
      try { const r = await unwrap(http.POST('/story/scenes', { body: { name, node_ids: nodeIds } })); set({ scenes: r.items }); await get().loadFlow() }
      catch (e) { toast(`Scene: ${detail(e)}`) }
    },
    renameScene: async (sceneId, name) => {
      try { const r = await unwrap(http.PATCH('/story/scenes/{sid}', { params: { path: { sid: sceneId } }, body: { name } as never })); set({ scenes: r.items }) }
      catch (e) { toast(`Scene: ${detail(e)}`) }
    },
    sceneMembers: async (sceneId, add, remove) => {
      await get().settleFlow()
      try { const r = await unwrap(http.POST('/story/scenes/{sid}/nodes', { params: { path: { sid: sceneId } }, body: { add, remove } })); set({ scenes: r.items }); await get().loadFlow() }
      catch (e) { toast(`Scene: ${detail(e)}`) }
    },
    dissolveScene: async (sceneId) => {
      await get().settleFlow()
      try { await unwrap(http.DELETE('/story/scenes/{sid}', { params: { path: { sid: sceneId } } })); set({ sceneId: null }); await get().loadFlow() }
      catch (e) { toast(`Scene: ${detail(e)}`) }
    },
    selectScene: (sceneId) => set({ sceneId, ...(sceneId ? { edge: null } : {}) }),
    setFlowSel: (flowSel) => { const cur = get().flowSel; if (cur.length !== flowSel.length || cur.some((x, i) => x !== flowSel[i])) set({ flowSel }) },
    loadTemplates: async () => {
      try { set({ shotTemplates: (await unwrap(http.GET('/story/shot-templates'))).items }) } catch (e) { if ((e as ApiError).status !== 409) toast(`Shot templates: ${detail(e)}`) }
    },
    saveTemplate: async (nodeId, name) => {
      await get().settleFlow()                                                                      // K73: the template keeps the lines as typed
      try { set({ shotTemplates: (await unwrap(http.POST('/story/shot-templates', { body: { node_id: nodeId, name } }))).items }); useSession.getState().toast(`Saved as the Shot template ${name} — the Flow's column lists it under Shot templates`, 'success') }   // K81: World › Presets is not in the shell
      catch (e) { toast(`Template: ${detail(e)}`) }
    },
    renameTemplate: async (id, name) => {
      try { set({ shotTemplates: (await unwrap(http.PATCH('/story/shot-templates/{tid}', { params: { path: { tid: id } }, body: { node_id: '', name } }))).items }) }
      catch (e) { toast(`Template: ${detail(e)}`) }
    },
    deleteTemplate: async (id) => {
      try { await unwrap(http.DELETE('/story/shot-templates/{tid}', { params: { path: { tid: id } } })); set({ shotTemplates: get().shotTemplates.filter((t) => t.id !== id) }) }
      catch (e) { toast(`Template: ${detail(e)}`) }
    },
    useTemplate: async (id, near, at) => {
      await get().settleFlow()
      try {
        const n = await unwrap(http.POST('/story/shot-templates/{tid}/use', { params: { path: { tid: id } }, body: { near, x: at?.x ?? null, y: at?.y ?? null } }))
        await Promise.all([get().loadFlow(), get().loadShots()])
        get().selectNode(n.id)
      } catch (e) { toast(`New Shot: ${detail(e)}`) }
    },
    ownCast: async (nodeId, own) => {
      await get().settleFlow()
      try { await unwrap(http.POST('/story/flow/nodes/{nid}/own', { params: { path: { nid: nodeId } }, body: { part: 'cast', own } })); await get().loadFlow() }
      catch (e) { toast(`Cast: ${detail(e)}`) }
    },
    ownStage: async (shotId, version) => {
      try {
        await unwrap(http.POST('/story/shots/{sid}/versions/{vid}/own-stage', { params: { path: { sid: shotId, vid: version } } }))
        await get().loadShots()
        useSession.getState().toast('Its own stage now — a copy of the shared one; the other Shots keep theirs', 'success')
      } catch (e) { toast(`Stage: ${detail(e)}`) }
    },
    newShotFrom: async (nodeId) => {
      await get().settleFlow()                                                                      // K73: the sibling copies the lines as typed
      try {
        const n = await unwrap(http.POST('/story/flow/nodes/{nid}/sibling', { params: { path: { nid: nodeId } } }))
        await Promise.all([get().loadFlow(), get().loadShots()])
        get().selectNode(n.id)
        useSession.getState().toast(`${n.title}: a sibling in its scene — the stage, the place and the cast shared; its camera and lines its own`, 'success')
      } catch (e) { toast(`New Shot: ${detail(e)}`) }
    },
    moveNodes: (positions) => {
      const g = get().flowGraph; if (!g) return
      const byId = new Map(positions.map((p) => [p.id, p]))
      const nodes = g.nodes.map((p) => (byId.has(p.id) ? { ...p, x: byId.get(p.id)!.x, y: byId.get(p.id)!.y } : p))
      set({ flowGraph: { ...g, nodes } })
      saveGraph(get, set, { nodes })
    },
    connect: async (from, port, to) => {
      const g = get().flowGraph; if (!g) return
      const edges = [...g.edges.filter((e) => !(e.from === from && e.port === port)), { from, port, to }]
      set({ flowGraph: { ...g, edges } })
      saveGraph(get, set, { edges })
      const target = get().flowNodes[to]                                                            // D125 (S7): a node connected without a place takes the one before it
      if (target?.type === 'shot' && !target.place_id) {
        const place = placeBefore(from, edges, get().flowNodes)
        if (place) void get().patchNode(to, { place_id: place })
      }
    },
    disconnect: async (from, port) => {
      const g = get().flowGraph; if (!g) return
      const edges = g.edges.filter((e) => !(e.from === from && e.port === port))
      const sel = get().edge
      set({ flowGraph: { ...g, edges }, ...(sel?.from === from && sel.port === port ? { edge: null } : {}) })
      saveGraph(get, set, { edges })
    },
    bindShot: async (nodeId, shotId, version) => {
      await get().settleFlow()
      try { await unwrap(http.POST('/story/flow/nodes/{nid}/bind', { params: { path: { nid: nodeId } }, body: { shot_id: shotId, version: version ?? null } })); await Promise.all([get().loadFlow(), get().loadShots()]) }
      catch (e) { toast(`Bind: ${detail(e)}`) }
    },
    unbindShot: async (nodeId) => {
      await get().settleFlow()
      try { await unwrap(http.POST('/story/flow/nodes/{nid}/unbind', { params: { path: { nid: nodeId } } })); await Promise.all([get().loadFlow(), get().loadShots()]) }
      catch (e) { toast(`Unbind: ${detail(e)}`) }
    },
    spawnShot: async (nodeId, name) => {
      await get().settleFlow()
      try { await unwrap(http.POST('/story/flow/nodes/{nid}/shot', { params: { path: { nid: nodeId } }, body: { name } })); await Promise.all([get().loadFlow(), get().loadShots()]) }
      catch (e) { toast(`New shot: ${detail(e)}`) }
    },
    validate: async () => {
      await get().settleFlow()                                                                      // K73: validated as typed
      try { const r = await unwrap(http.POST('/story/flow/validate')); set({ problems: r.problems }) }
      catch (e) { toast(`Validate: ${detail(e)}`) }
    },
    playStart: () => {
      const g = get().flowGraph; if (!g) return
      set({ play: startPlay(g, get().flowNodes, get().world?.variables ?? []) })
    },
    playNext: (option) => { const g = get().flowGraph; const p = get().play; if (!g || !p) return; set({ play: stepPlay(p, g, get().flowNodes, option) }) },
    playStop: () => set({ play: null }),
    flowFromSpine: async () => {
      const w = get().world
      if (!w) return 0
      if (!get().flowLoaded) await get().loadFlow()
      const todo = spineTodo(w.spine, Object.values(get().flowNodes))
      if (!todo.length) return 0
      const g = get().flowGraph
      const row = spineRow(g?.nodes ?? [], todo.length, !g?.start)
      try {
        const start = g?.start ?? (await unwrap(http.POST('/story/flow/nodes', { body: { type: 'start', title: 'Start', x: row.start!.x, y: row.start!.y } }))).id
        const made: Record<string, string> = Object.fromEntries(Object.values(get().flowNodes).filter((n) => n.beat_id).map((n) => [n.beat_id!, n.id]))
        for (const [i, b] of todo.entries()) {
          const n = await unwrap(http.POST('/story/flow/nodes', { body: { type: 'shot', title: b.title, text: b.line, beat_id: b.id, x: row.beats[i].x, y: row.beats[i].y } }))
          made[b.id] = n.id
        }
        const cur = await unwrap(http.GET('/story/flow'))
        const edges = spineEdges(w.spine, todo, cur.graph.edges, made, start)
        if (edges.length) await unwrap(http.PUT('/story/flow/graph', { body: { revision: cur.graph.revision, edges: [...cur.graph.edges, ...edges] } as never }))
        await Promise.all([get().loadFlow(), get().loadShots()])
        return todo.length
      } catch (e) { toast(`Make the Flow: ${detail(e)}`); await get().loadFlow(); return 0 }
    },
    nodeFromBeat: async (beatId) => {
      const b = get().world?.spine.find((x) => x.id === beatId); if (!b) return
      const made = await get().addNode('shot', b.title, null, { text: b.line })
      if (made) setRailTab('story', 'flow')
    },
  }
})

/** SY3: a node saved with its revision, one save at a time per node and never two queued — the save sends the node's latest local state, so
 *  keystrokes coalesce; a 409 reloads (the last change lost and said so). A type or options change (`nodePorts`): the index is refreshed
 *  after, an edge may have gone. */
function saveNode(get: () => StoryState, set: (p: Partial<StoryState>) => void, id: string): Promise<void> {
  if (nodeQueued.has(id)) return nodeChains[id]
  nodeQueued.add(id)
  nodeChains[id] = (nodeChains[id] ?? Promise.resolve()).then(async () => {
    nodeQueued.delete(id)
    const ports = nodePorts.delete(id)
    const n = get().flowNodes[id]; if (!n) return
    nodeSaving += 1
    nodeSending.add(id)
    try {
      const { type, title, lines, options, cond, set: sets, target, text, colour, board_group_id, place_id, speaker_versions } = n     // D90 (02 §4.2): the board rides along; D93 (C7): where; D93 follow-up: the speakers' versions
      const pins = pinsChanged.delete(id) ? { speaker_versions } : {}
      const next = await unwrap(http.PATCH('/story/flow/nodes/{nid}', { params: { path: { nid: id } }, body: { revision: n.revision, type, title, lines, options, cond, set: sets, target, text, colour, board_group_id, place_id, ...pins } as never }))
      const cur = get().flowNodes[id]
      if (cur) set({ flowNodes: { ...get().flowNodes, [id]: { ...cur, revision: next.revision, updated_at: next.updated_at } } })
      if (ports) { const r = await unwrap(http.GET('/story/flow')); set({ flowGraph: r.graph }) }
    } catch (e) {
      if ((e as ApiError).status === 409) {
        nodeSending.delete(id); dropNode(id)                                                         // K73: the server's node is read, not ours kept
        toast('The node changed elsewhere — reloaded; your last change was not saved'); await get().loadFlow()
      } else toast(`Node not saved: ${detail(e)}`)
    } finally { nodeSaving -= 1; nodeSending.delete(id) }
  })
  return nodeChains[id]
}

/** K73: a node's edit joins its pending save, sent after a pause (`flushNode` sends it at once); resolves when that save is done. */
function queueNode(get: () => StoryState, set: (p: Partial<StoryState>) => void, id: string, ports: boolean): Promise<void> {
  if (ports) nodePorts.add(id)
  if (id in nodeTimers) window.clearTimeout(nodeTimers[id])
  const done = new Promise<void>((resolve) => { (nodeWaiters[id] ??= []).push(resolve) })
  nodeTimers[id] = window.setTimeout(() => { void flushNode(get, set, id) }, NODE_PAUSE_MS)
  return done
}
/** K73: the node's edit waiting out its pause is sent now (its save, or the save already on its way when none waits). */
function flushNode(get: () => StoryState, set: (p: Partial<StoryState>) => void, id: string): Promise<void> {
  if (!(id in nodeTimers)) return nodeChains[id] ?? Promise.resolve()
  window.clearTimeout(nodeTimers[id]); delete nodeTimers[id]
  const waiting = nodeWaiters[id] ?? []; delete nodeWaiters[id]
  const run = saveNode(get, set, id)
  void run.then(() => { for (const w of waiting) w() })
  return run
}
/** K73: the node's waiting edit is dropped (the node went, or the server's is read after a conflict); who waited for it is let go. */
function dropNode(id: string): void {
  if (id in nodeTimers) { window.clearTimeout(nodeTimers[id]); delete nodeTimers[id] }
  for (const w of nodeWaiters[id] ?? []) w()
  delete nodeWaiters[id]
  nodePorts.delete(id)
}
/** K73: every waiting node edit sent, and every node save waited for. */
async function settleNodes(get: () => StoryState, set: (p: Partial<StoryState>) => void): Promise<void> {
  await Promise.all(Object.keys(nodeTimers).map((id) => flushNode(get, set, id)))
  await Promise.all(Object.values(nodeChains))
}

/** SY3: the index saved with its revision, one save at a time; a 409 reloads (the last change lost and said so). */
function saveGraph(get: () => StoryState, set: (p: Partial<StoryState>) => void, patch: { nodes?: FlowGraph['nodes']; edges?: FlowGraph['edges']; start?: string | null }): void {
  graphPending += 1
  graphChain = graphChain.then(async () => {
    const g = get().flowGraph; if (!g) { graphPending -= 1; return }
    try {
      void patch                                                                                   // the local index is the truth of what to send: later edits ride along
      const next = await unwrap(http.PUT('/story/flow/graph', { body: { revision: g.revision, nodes: g.nodes, edges: g.edges, start: g.start } as never }))
      const cur = get().flowGraph
      if (cur) set({ flowGraph: { ...cur, revision: next.revision, updated_at: next.updated_at, start: next.start } })     // only the revision moves: edits made meanwhile stay
    } catch (e) {
      if ((e as ApiError).status === 409) { toast('The flow changed elsewhere — reloaded; your last change was not saved'); await get().loadFlow() }
      else toast(`Flow not saved: ${detail(e)}`)
    } finally { graphPending -= 1 }
  })
}

/** Other suites' way in (Stage's "New shot from this camera", Animate's "Make a shot from this clip"): the shot is made, Story opens on it. */
export async function makeShotAndOpen(name: string, src: { stage_id?: string; camera_id?: string; clip_id?: string; frame_asset_id?: string }): Promise<void> {
  const st = useStory.getState()
  if (!st.shotsLoaded) await st.loadShots()
  const s = await st.createShot(name, src)
  if (!s) return
  navigate({ suite: 'story', tab: 'shots' })
}

export const sy = () => useStory.getState()

/** D85: the style Generate carries — the panel's own choice, or the world's default when it has none; null = no style. */
export function styleFor(choice: string | null | undefined): string | null {
  if (choice !== undefined) return choice
  return useStory.getState().world?.default_style ?? null
}

/** The profiles Generate's @ picker offers (loaded on first ask). */
/** JF4 (review J12): the place version's set jobs still on their way (its fit, a Fill, a clean) — what greys Fill ▶, its redo and the set's
 *  other verbs (storyCommands' setBusy is this for the open version). */
export function setBusyFor(pid: string, vid: string): boolean {
  const on = Object.values(useSession.getState().jobs).some((j) => ['set_fit', 'set_fill', 'place_things_clean'].includes(j.origin?.surface ?? '') && j.origin?.ref === pid
    && (j.origin?.payload as { version?: string } | null)?.version === vid && !['done', 'failed', 'cancelled'].includes(j.status))
  const v = useStory.getState().profiles.find((x) => x.id === pid)?.versions.find((x) => x.id === vid)
  return on || !!v?.place_set?.faces.some((f) => f.fill_job_id)
}

/** CS2 / CS3: the points of the Cast version a shell asset is (its reference's SDPose read) — proxy.ts binds the shell in that stance. */
type ShellVersion = Pick<Profile['versions'][number], 'anim_ref_asset_id' | 'body_points' | 'body_fit_from' | 'anim_ref_note' | 'shell_asset_id' | 'shell_from'>
/** D139 (story.py shell_blocked): why the version's shell cannot be made from its animation reference now — the shell is made only from an
 *  A-pose picture, which the fit has read; null: it can. */
export function shellBlocked(v: ShellVersion | undefined | null): string | null {
  if (!v?.anim_ref_asset_id) return 'make the animation reference first: the shell is made from it'
  if (v.anim_ref_note === 'arms_close') return 'the animation reference holds its arms against the body, and Pixal3D would make them part of it: draw the reference again in the A-pose (arms about 30° out), fit the body, then make the shell'
  if (!v.body_points || v.body_fit_from !== v.anim_ref_asset_id) return 'fit the body to the animation reference first: the fit reads its stance, and the shell needs the A-pose'
  return null
}
/** W24 (= F20): a place for a new Flow node at or near `at` that no node takes (a node is about 220 × 80; one more step right, then
 *  down a row, until free) — a new node landed on the last one. */
export function freeSpot(at: { x: number; y: number }, nodes: { x: number; y: number }[]): { x: number; y: number } {
  const taken = (x: number, y: number) => nodes.some((n) => Math.abs(n.x - x) < 240 && Math.abs(n.y - y) < 110)
  for (let row = 0; row < 12; row++) for (let col = 0; col < 6; col++) {
    const x = at.x + col * 260, y = at.y + row * 130
    if (!taken(x, y)) return { x, y }
  }
  return at
}

/** W59: World is showing this entity now (a toast's "Open … in World" would lead where the author is). */
function inWorldOn(pid: string): boolean {
  return layerOf(currentPlace()) === 'world' && useStory.getState().profileId === pid
}

/** W9 (story.py NOT_WHOLE): the fit found no whole figure in the reference. */
export const NOT_WHOLE = "the animation reference does not show the whole figure, head to feet (the fit needs the nose, the neck, the hips and the ankles): pick or make one that does — Build's Make A-pose candidates ▶ frames the whole figure"
/** W11 (story.py SEVERAL): the fit found more than one figure in the reference. */
export const SEVERAL = 'the animation reference shows more than one figure (W11): Wan Animate would be given them all — pick or make one with the character alone'
/** D140 (story.py fit_blocked): why the body cannot be fitted to the version's reference now — only on an A-pose; an arms-down picture is
 *  known once a fit has read it. Null: it can. */
export function fitBlocked(v: Pick<ShellVersion, 'anim_ref_asset_id' | 'anim_ref_note'> | undefined | null): string | null {
  if (!v?.anim_ref_asset_id) return 'make the animation reference first: the body is fitted to it'
  return v.anim_ref_note === 'arms_close' ? 'the animation reference holds its arms against the body: the body is fitted only on an A-pose, with the fingers straight and spread — draw the reference again, then fit'
    : v.anim_ref_note === 'not_whole' ? NOT_WHOLE : v.anim_ref_note === 'several' ? SEVERAL : null   // W9: a cut figure; W11: several
}
/** D139: the version's shell was made from the reference it has now, and that reference holds its arms against the body (fused arms). */
export const shellFromArmsDown = (v: ShellVersion | undefined | null): boolean =>
  !!(v?.shell_asset_id && v.shell_from && v.shell_from === v.anim_ref_asset_id && v.anim_ref_note === 'arms_close')

export function versionPointsOfShell(asset: string): { pose?: number[][] } | null {
  for (const p of useStory.getState().profiles) for (const v of p.versions) if (v.shell_asset_id === asset) return (v.body_points ?? null) as { pose?: number[][] } | null
  return null
}

export function profilesForMentions(): Profile[] {
  const s = useStory.getState()
  if (!s.profilesLoaded) void s.loadProfiles()
  return s.profiles
}
