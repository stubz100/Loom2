// C0 (D181, propo02 04 §4.3): Clay's commands (rule 3: every action a command with a mouse home; keys are accelerators). They act on the
// Library's animations and on the scene open in the editor. RS1 (D197): an entity's 3D, its bench and the line-up are World's Clay mode
// (world.mode.clay, world.clay.*, world.lineup) — *Open in Clay ▸* and *Open in World ▸* are gone (one home per thing).
import { ArrowLeft, Box, Clapperboard, Copy, FilePlus, Film, FolderOpen, Frame, Hammer, Images, Layers, Library, Mic, Network, PenLine, Pencil, Play, Save, SaveAll, Square, SquarePlus, Trash2 } from 'lucide-react'
import { activeGraph, useDraftWindows } from './draftStore'
import { drafting, nodeTarget, setDraftShows } from './graphCommands'
import { useStory } from '../../suites/story/storyStore'
import { askConfirm, askText } from '../../store/session'
import { registerCommands, type Command } from '../../frame/commands'
import { useSession } from '../../store/session'
import { useClay } from './clayStore'
import { useLevel } from '../levels/levelStore'
import { hasVoicedLine, ready, starterTiles, type LayeredState, type StarterKind } from './starters'
import { newestFinal, useFinals } from '../../suites/stage/finalShot'

const c = () => useClay.getState()
const open = () => !!useSession.getState().project?.open
const d = () => activeGraph().getState()
setDraftShows(() => c().mode === 'draft' || useLevel.getState().part === 'draft')   // K6b: Story's too

/** KY3: the open shot has shot keys (Clay › Scene, the Shot keys lane). */
const hasKeys = (): boolean => (useStory.getState().shotVersion()?.keys.length ?? 0) > 0
/** KY3: a draft made from the keys — asked first when the shot has a draft already (the new one replaces it as the shot's draft); Draft shown. */
async function fromKeys(kind: 'from_keys' | 'from_keys_depth'): Promise<void> {
  const v = useStory.getState().shotVersion(), s = useStory.getState().shot()
  if (!v || !s) return
  await useClay.getState().openShot(s.id, 'draft')
  await d().newDraft(kind, false, !!v.draft_graph_id)                              // D260: beside the draft's ways when it has one, never in its place
}

/** D260 (proto04_UI UQ3): the open shot has a draft — a starter adds a way beside it. */
const hasDraft = (): boolean => open() && !!useStory.getState().shotVersion()?.draft_graph_id && useStory.getState().shotVersion()?.state === 'open'
const shotLines = () => { const st = useStory.getState(), s = st.shot(); return s?.owner_node ? st.flowNodes[s.owner_node]?.lines : undefined }
/** D267: the open shot's newest final shot (made for this shot and version on its scene) and how far it is. */
const shotFinal = () => { const s = useStory.getState().shot(), v = useStory.getState().shotVersion()
  return v?.stage_id ? newestFinal(useFinals.getState().finals, v.stage_id, s?.id) : undefined }
export const layeredState = (): LayeredState => { const f = shotFinal()
  return { layers: !!f, plate: !!f?.layers.some((l) => l.kind === 'plate' && l.status === 'done') } }
const tileOf = (kind: StarterKind) => { const v = useStory.getState().shotVersion(); return v ? starterTiles(v, hasVoicedLine(shotLines()), layeredState(), useSession.getState().capabilities?.i2v?.references).find((t) => t.kind === kind) : undefined }
/** KY7: a draft (or a way beside the draft's) made from pictures, its node picked — the pictures are put in its Properties. */
async function fromReferences(add: boolean): Promise<void> {
  await d().newDraft('from_references', false, add)
  const mine = (d().graph?.nodes ?? []).filter((n) => n.kind === 'clip_from_references')
  if (mine.length) d().select(mine[mine.length - 1].id)
}
const addWay = (kind: StarterKind, label: string, icon: typeof Network): Command => ({ id: `clay.draft.add.${kind}`, scope: 'clay', label, icon, placement: ['panel'],
  when: () => hasDraft() && !!tileOf(kind) && ready(tileOf(kind)!), hint: `${tileOf(kind)?.makes ?? ''} — beside the draft's nodes; Use as the graph's output picks the one Post reads`,
  run: () => void (kind === 'from_references' ? fromReferences(true) : kind === 'from_keys' || kind === 'from_keys_depth' ? fromKeys(kind) : d().newDraft(kind, false, true)) })

registerCommands([
  { id: 'clay.rail.library', scope: 'clay', label: 'Animations', icon: Film, placement: ['rail'], when: open,
    hint: "the animation workshop: your animations, the project's and the downloaded clips — opened on the bench, edited, saved", run: () => c().setRail('library') },
  { id: 'clay.rail.shot', scope: 'clay', label: 'Shot', icon: Clapperboard, placement: ['rail'], when: open,
    hint: 'the open shot on the bench — its scene and its draft (RS4: the shot rail above picks it)', run: () => c().setRail('shot') },
  // RS4 (D197 Q9, proto02 01 §5.4–5.6): the shot's modes — its scene, the footage made from it, the composition
  { id: 'clay.mode.scene', scope: 'clay', label: 'Scene', icon: Box, placement: ['panel'], when: () => open() && !!useStory.getState().shot(),
    hint: "the shot's scene through its camera: Build arranges it, Record writes the animatic, a still and the passes", run: () => c().setMode('scene') },
  // K3b (D210, proto03 13): the version's draft graph — the stack beside the viewer, the node editor below (Q6)
  { id: 'clay.mode.draft', scope: 'clay', label: 'Draft', icon: Network, placement: ['panel'], when: () => open() && !!useStory.getState().shotVersion(),
    hint: "the shot's draft as nodes: the stack beside the viewer, the node editor below — a node picked in one is picked in the other", run: () => c().setMode('draft') },
  // K3d (proto03 13): a draft from a starter — filled from what the version ran, else the scene's renders (made first) and its kept forms
  { id: 'clay.draft.new.onePass', scope: 'clay', label: 'One pass', icon: Network, placement: ['panel'], when: () => open() && !!useStory.getState().shotVersion()?.stage_id && !useStory.getState().shotVersion()?.draft_graph_id,
    hint: "the scene's passes → Redraw → Clip from depth on the scene's depth sequence (rendered first when missing)", run: () => void d().newDraft('one_pass') },
  { id: 'clay.draft.new.fromStill', scope: 'clay', label: 'From a still', icon: Film, placement: ['panel'], when: () => open() && !!useStory.getState().shotVersion() && !useStory.getState().shotVersion()?.draft_graph_id,
    hint: "the shot's still → Picture to clip, with Image to video's kept settings", run: () => void d().newDraft('from_still') },
  // K5d (proto03 15, D212): the strokes drawn on the scene, read as a picture by Klein 9B, then a clip from it
  { id: 'clay.draft.new.fromSketch', scope: 'clay', label: 'From a sketch', icon: PenLine, placement: ['panel'], when: () => open() && !!useStory.getState().shotVersion()?.stage_id && !useStory.getState().shotVersion()?.draft_graph_id,
    hint: "the scene's sketch pass (its strokes, black on white, through the shot's camera) → Redraw, which reads it as a sketch → Picture to clip; the passes rendered first when stale", run: () => void d().newDraft('from_sketch') },
  // KY3 (D246, D241): a clip from the shot's keys — LTX-2.3 holding each key at its frame, or with the clay's depth as well
  { id: 'clay.draft.new.fromKeys', scope: 'clay', label: 'From keys', icon: Frame, placement: ['panel', 'context'], when: () => open() && hasKeys(),
    hint: "the shot's keys (their pictures, else their clay) → Picture to clip holding each at its frame (LTX-2.3); the first key on the shot's first frame starts it. A draft there already is replaced (it stays among the project's graphs)",
    run: () => void fromKeys('from_keys') },
  { id: 'clay.draft.new.fromKeysDepth', scope: 'clay', label: "From keys, with the clay's depth", icon: Frame, placement: ['panel', 'context'], when: () => open() && hasKeys(),
    hint: "the shot's keys → Clip from depth: LTX-2.3 holding each key at its frame and following the scene's depth sequence between them (rendered first when missing) — keeps a close framing (E85)",
    run: () => void fromKeys('from_keys_depth') },
  // KY7 (D278): a clip from pictures of who and what it shows — no still, no scene
  { id: 'clay.draft.new.fromReferences', scope: 'clay', label: 'From references', icon: Images, placement: ['panel'],
    when: () => open() && !!useStory.getState().shotVersion() && !useStory.getState().shotVersion()?.draft_graph_id && !!tileOf('from_references') && ready(tileOf('from_references')!),
    hint: "up to nine pictures — a person, their clothes, a thing, a place — named in the words → a clip that shows them and starts on none of them (H3's reference model)", run: () => void fromReferences(false) },
  { id: 'clay.draft.new.layered', scope: 'clay', label: 'Layered', icon: Layers, placement: ['panel'], when: () => open() && !!useStory.getState().shotVersion() && !useStory.getState().shotVersion()?.draft_graph_id,
    hint: "the shot's final: its plate, and each figure performed on its pose in its window (Animate figure) — the scene's layers and the plate first, as its tile says (D267)", run: () => void d().newDraft('layered') },
  // D260: *＋ Add a way ▾* — each starter beside a draft that has nodes (Empty has nothing to add)
  addWay('one_pass', 'One pass', Network), addWay('from_still', 'From a still', Film), addWay('from_sketch', 'From a sketch', PenLine),
  addWay('from_keys', 'From keys', Frame), addWay('from_keys_depth', "From keys, with the clay's depth", Frame), addWay('from_references', 'From references', Images), addWay('layered', 'Layered', Layers),
  addWay('speaking', 'Speaking (experimental)', Mic),
  // D267 (proto04_UI 06, F1): Draft makes the Layered final shot — the scene's layers (Clay renders them, in place when the shot has a final
  // shot already), then its plate; the starter prepares each figure and its Animate figure nodes perform them
  { id: 'clay.layered.layers', scope: 'clay', label: "Make the scene's layers", icon: Layers, placement: ['panel'],
    when: () => open() && !!useStory.getState().shotVersion()?.stage_id && !useFinals.getState().making,
    hint: "the scene through the shot's camera, split into layers: the plate, each character, each prop, the shadows (rendered here, then kept as the shot's final shot)",
    run: () => void useFinals.getState().make(16) },
  { id: 'clay.layered.plate', scope: 'clay', label: 'Make the plate', icon: Layers, placement: ['panel'],
    when: () => { const f = shotFinal(); return !!f && f.layers.some((l) => l.kind === 'plate' && (l.status === 'passes' || l.status === 'failed')) },
    hint: "the background without the characters, by the method the layers chose (the set's picture, the built set, projected or generated along the path)",
    run: () => { const f = shotFinal(); if (f) void useFinals.getState().plate(f.id) } },
  // D263: Process's Speaking as a starter — the shot's still speaking its first voiced line (Wan 2.2 S2V)
  { id: 'clay.draft.new.speaking', scope: 'clay', label: 'Speaking (experimental)', icon: Mic, placement: ['panel'],
    when: () => open() && !!useStory.getState().shotVersion()?.frame_asset_id && hasVoicedLine(shotLines()) && !useStory.getState().shotVersion()?.draft_graph_id,
    hint: "the shot's still speaking one of its voiced lines (Wan 2.2 S2V): one window ≤ 4.8 s, English only", run: () => void d().newDraft('speaking') },
  // D259: the still a starter needs, picked from the Bin (the Dock's drawer: a tile's corner button or a double-click)
  { id: 'clay.still.fromBin', scope: 'clay', label: 'A still from the Bin…', icon: FolderOpen, placement: ['panel'], when: () => open() && !!useStory.getState().shotVersion(),
    hint: "pick a picture of the Bin: it becomes the shot's still (marked as not of its clay)",
    run: () => { useSession.getState().setUi({ dockTab: 'bin', dockOpen: true, pick: { verb: 'shot.still', cmd: 'clay.still.fromBin', label: `The still of ${useStory.getState().shot()?.name ?? 'the shot'}` } })
      useSession.getState().toast('Pick a picture in the Bin below (its corner button, or double-click)', 'info') } },
  { id: 'clay.draft.new', scope: 'clay', label: 'Empty', icon: SquarePlus, placement: ['panel'], when: () => open() && !!useStory.getState().shotVersion() && !useStory.getState().shotVersion()?.draft_graph_id,
    hint: "a draft with no nodes — add them in the node editor", run: () => void d().newDraft('empty') },
  { id: 'clay.draft.run', scope: 'clay', label: 'Render the stale', icon: Play, placement: ['panel'], when: () => drafting(),
    hint: "every node not made or made from settings since changed, in order — the GPU nodes one job at a time on the queue",
    run: () => void d().run() },
  { id: 'clay.draft.stop', scope: 'clay', label: 'Stop', icon: Square, placement: ['panel'], when: () => drafting(),
    hint: 'the run stops after the node in hand; what it made stays', run: () => void d().stop() },
  // D267 (proto04_UI 06, F4): a character's window and head box keyed by hand (D165) — the Windows view in place of Draft's viewer
  { id: 'clay.draft.windows', scope: 'clay', label: 'Windows and head boxes', icon: Frame, placement: ['context', 'inspector'],
    hint: "each character's window and head box at a frame — moved, resized, keyed or given back to the automatic rule before its performance spends the GPU time",
    when: () => drafting() && d().role === 'draft' && (useDraftWindows.getState().on || (() => { const n = nodeTarget(); return !!n && d().graph?.nodes.find((x) => x.id === n)?.kind === 'animate_figure' })()),
    run: () => useDraftWindows.getState().set(!useDraftWindows.getState().on) },
  { id: 'clay.draft.frames', scope: 'clay', label: 'Open in Frames', icon: Film, placement: ['context', 'inspector'],   // FB6 (D222)
    hint: "the node's frames on the Frames bench; written back as a Frames bench node after it, in this graph",
    when: () => { const n = nodeTarget(); const node = n ? d().graph?.nodes.find((x) => x.id === n) : undefined
      return drafting() && !!node && node.takes.length > 0 && Object.values(node.takes[node.takes.length - 1].outputs).some((o) => o.type === 'frames') },
    run: () => { const n = nodeTarget(), gid = d().graph?.id
      if (n && gid) void import('../frames/framesStore').then(async ({ useFrames }) => { if (await useFrames.getState().openOther({ source: 'graph_node', graph_id: gid, node_id: n })) (await import('../../frame/router')).navigate({ suite: 'frames' }) }) } },
  { id: 'clay.draft.output', scope: 'clay', label: "Use as the graph's output", icon: Network, placement: ['context', 'inspector'], when: () => drafting() && !!nodeTarget() && d().graph?.output !== nodeTarget(),
    hint: "what another graph reads of this one — Post reads its draft's output", run: () => { const n = nodeTarget(); if (n) void d().setOutput(n) } },
  // PO0 (D204): the compositor is the Post layer — the shot opened there (Clay keeps Scene · Process)
  { id: 'clay.toPost', scope: 'global', label: 'Post', icon: Layers, placement: ['panel'], when: () => open() && !!useStory.getState().shot(),
    hint: "the shot's post-processing: its draft as layers — passes, effects, the voice, the output; Render the finished shot ▶",
    run: () => { const sid = useStory.getState().shotId; if (sid) void import('../post/postStore').then((m) => m.openPost(sid)) } },
  { id: 'clay.shot.new', scope: 'clay', label: 'New shot…', icon: SquarePlus, placement: ['strip', 'context'], when: open,
    hint: "a shot after the open one, with its scene — empty, or the place's set when the shot before has a place (RS3: a shot is its scene)",
    run: () => void import('../shots/shotsStore').then((m) => m.newShot('new')) },
  // D182 (C2b): the animation workshop — the tiles' verbs act on the animation under the right-click (animSel); the bench's on the one open
  { id: 'clay.anim.new', scope: 'clay', label: 'New animation…', icon: FilePlus, placement: ['panel', 'context'], hint: 'a figure standing still over a few seconds, on the bench: pose it at the frames you want, then Save',
    when: () => c().rail === 'library' && c().view === 'page',
    run: () => void import('../../suites/stage/animationBench').then(async (m) => { const a = await m.askNewAnimation(); if (!a) return; const t = await m.newAnimation(a.name, a.seconds); if (t) void c().openAnimation({ kind: 'template', id: t.id }) }) },
  { id: 'clay.anim.open', scope: 'clay', label: 'Open on the bench', icon: Hammer, placement: ['context'], hint: 'a figure plays it as its one clip; edit it there and Save',
    when: () => !!c().animSel && c().view === 'page', run: () => { const r = c().animSel; if (r) void c().openAnimation(r) } },
  { id: 'clay.anim.save', scope: 'clay', label: 'Save', icon: Save, placement: ['panel'], hint: "the bench's track — the clip, its corrections and keys over the range — written over the animation",
    when: () => c().view === 'animation' && c().animation?.kind === 'template', run: () => void import('../../suites/stage/animationBench').then((m) => m.saveAnimationOver()) },
  { id: 'clay.anim.saveAs', scope: 'clay', label: 'Save as…', icon: SaveAll, placement: ['panel'], hint: "a new animation of the project's from the bench's track",
    when: () => c().view === 'animation', run: () => void askText({ title: 'Save as a new animation', placeholder: 'its name' }).then(async (name) => { if (!name?.trim()) return
      const m = await import('../../suites/stage/animationBench'); const t = await m.saveAnimationAs(name.trim()); if (t) useClay.setState({ animation: { kind: 'template', id: t.id }, animSel: { kind: 'template', id: t.id } }) }) },
  { id: 'clay.anim.mine', scope: 'clay', label: 'Make it mine', icon: Library, placement: ['panel', 'context'], hint: "a copy of this downloaded clip as an animation of your own (its file and licence kept) — edit it and Save",
    when: () => (c().view === 'animation' ? c().animation?.kind === 'clip' : c().animSel?.kind === 'clip'),
    run: () => void import('../../suites/stage/animationBench').then(async (m) => {
      if (c().view !== 'animation') { const r = c().animSel; if (r) await c().openAnimation(r) }
      const t = await m.makeMine(); if (t) useClay.setState({ animation: { kind: 'template', id: t.id }, animSel: { kind: 'template', id: t.id } }) }) },
  { id: 'clay.anim.back', scope: 'clay', label: 'Back to the Library', icon: ArrowLeft, placement: ['panel', 'strip'], when: () => c().view === 'animation', run: () => c().closeAnimation() },
  { id: 'clay.anim.rename', scope: 'clay', label: 'Rename…', icon: Pencil, placement: ['context', 'inspector'], when: () => c().animSel?.kind === 'template',
    run: () => { const r = c().animSel; if (!r || r.kind !== 'template') return
      void import('../../suites/stage/animationBench').then(async (m) => { const name = await askText({ title: 'Rename the animation', initial: await m.nameOf(r) }); if (name?.trim()) await m.renameAnimation(r, name.trim()) }) } },
  { id: 'clay.anim.duplicate', scope: 'clay', label: 'Duplicate', icon: Copy, placement: ['context', 'inspector'], hint: "a copy of the project's, named after it", when: () => c().animSel?.kind === 'template',
    run: () => { const r = c().animSel; if (r) void import('../../suites/stage/animationBench').then((m) => m.duplicateAnimation(r)) } },
  { id: 'clay.anim.toLibrary', scope: 'clay', label: 'To my library', icon: Library, placement: ['context', 'inspector'], hint: 'every project has it under Mine',
    when: () => c().animSel?.kind === 'template' && !!clayLib().items.some((x) => x.id === (c().animSel as { id: string }).id) && !clayLib().library.some((x) => x.id === (c().animSel as { id: string }).id),
    run: () => { const r = c().animSel; if (r) void import('../../suites/stage/animationBench').then((m) => m.animationToLibrary(r)) } },
  { id: 'clay.anim.remove', scope: 'clay', label: 'Remove', icon: Trash2, placement: ['context', 'inspector'], danger: true, when: () => c().animSel?.kind === 'template',
    run: () => { const r = c().animSel; if (!r) return
      void import('../../suites/stage/animationBench').then(async (m) => { const ok = await askConfirm({ title: `Remove ${await m.nameOf(r)}?`, okLabel: 'Remove', danger: true, text: 'From the project, or from your library — the scenes that play it keep their clips.' })
        if (ok) { await m.removeAnimation(r); if (JSON.stringify(c().animation) === JSON.stringify(r)) c().closeAnimation(); c().selectAnimation(null) } }) } },
])

/** The templates as loaded (the commands' `when` reads them; no hook). */
function clayLib(): { items: { id: string }[]; library: { id: string }[] } {
  return templatesState()
}
let templatesState: () => { items: { id: string }[]; library: { id: string }[] } = () => ({ items: [], library: [] })
void import('../../suites/stage/blockEdit').then((m) => { templatesState = () => m.useTemplates.getState() })
