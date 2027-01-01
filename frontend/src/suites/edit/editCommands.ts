// Edit commands (10 §4/§6/§10, 07 §3c): one definition each for the strip icons, the Layers toolbar, the
// canvas and layer right-click menus, the keys and the help overlay.
import { Type, ArrowDown, ArrowUp, Bandage, Check, Circle, CircleDashed, Clapperboard, ClipboardCopy, Contrast, Orbit, ClipboardPaste, Copy, Crop, Dices, Expand, Eraser, Eye, EyeOff, FileDown, FileImage, FlipHorizontal, FlipVertical, FolderPlus, Group, Hand, Hourglass, Images, ImageUpscale, Lasso, Layers, Layers2, Link, Lock, LockOpen, Maximize, Merge, Minus, MousePointer2, Paintbrush, PaintBucket, Pencil, Pipette, Plus, Redo2, RotateCcw, RotateCw, Save, Scan, ScanFace, Scissors, Shuffle, SlidersHorizontal, Sparkles, SquareStack, Square, SquareCheck, SquareDashed, SquareX, Trash, Undo2, Wand2, WandSparkles, X, ZoomIn, ZoomOut } from 'lucide-react'
import { QuickMaskIcon } from './QuickMaskIcon'
import { registerCommands, sep, type MenuItem } from '../../frame/commands'
import { http, unwrap } from '../../api/client'
import { askText, useSession } from '../../store/session'
import { useMakeFor } from '../../store/origin'
import type { JobOrigin } from '../../api/types'
import { ADJUSTMENT_DEFAULTS, FILTER_DEFAULTS, findNode, madeNow, madeWith, useEditor, type Node, type Tool } from './editorStore'
import { magnetic } from './smartselect/magnetic'
import { typeLabel } from './labels'
import { flattenBlocker } from './flatten'
import { greyMask } from './plainGrey'
import { DEV_HOOKS } from '../../devHooks'
import { useAiPanel, type AiOp } from './aiPanelStore'
import { aiReason, aiRecipe, opCandidates, rerunRecipe, subjectPlan, type AiCtx } from './aiRecipes'
import { setRailTab } from '../../frame/router'

const ed = () => useEditor.getState()
const hasDoc = () => !!ed().doc
/** FB3 (D222): the open document came from a Frames session — its session and frame. */
export const framesOrigin = (): { session: string; frame: number } | null => (ed().doc as unknown as { meta?: { frames?: { session: string; frame: number } } } | null)?.meta?.frames ?? null
/** D246 (KY2): a shot key opened in Edit — the document names its shot, version, key and frame. */
export const keyOrigin = (): { shot: string; version: string; key: string; frame: number } | null =>
  (ed().doc as unknown as { meta?: { shot_key?: { shot: string; version: string; key: string; frame: number } } } | null)?.meta?.shot_key ?? null
const active = (): Node | null => findNode(ed().doc, ed().activeId)
const textNode = (): Node | null => { const n = active(); return n && n.kind === 'raster' && n.text ? n : null }   // D154
const activeRaster = () => { const n = active(); return !!n && n.kind === 'raster' }
const hasSel = () => !!ed().selection
const brushInHand = () => ['brush', 'eraser', 'heal'].includes(ed().tool)
const setTool = (t: Tool) => () => ed().setTool(t)
const cropOpen = () => ed().tool === 'crop' && hasSel() && !ed().transform && !ed().lassoPoly && !magnetic.active
/** D90 (02 §9): the AI tab's inputs as they are now — what the `edit.ai.*` commands' `when`s and runs read (aiRecipes.ts). */
export const aiCtx = (): AiCtx => {
  const st = ed(), s = useSession.getState()
  return { p: useAiPanel.getState(), caps: s.capabilities, health: (id) => s.models.find((m) => m.id === id)?.health ?? 'missing', doc: st.doc, hasSel: !!st.selection,
    activeId: st.activeId, activeKind: active()?.kind ?? null, aiPrompt: st.aiPrompt, refineParams: () => ({ ...st.refineParams() }) }
}
/** Run an AI operation with the AI tab's settings (or stage it: queued for later). */
const runAiOp = (op: AiOp, stage = false) => { const c = aiCtx(); if (aiReason(c, op)) return; if (op === 'angle') void makeAngle(stage); else void ed().runAi(aiRecipe(c, op), stage) }
/** D314: where a new angle of the open picture goes; the new version says so while a picture is open there (proto05), else where the New angle sheet's go. */
export const angleGoes: { to: (() => JobOrigin) | null } = { to: null }
/** D314: the picture as it shows, all its layers together, is saved as Save does, and the new angle is made of what was saved: a picture of its own, nothing here changes. */
async function makeAngle(stage: boolean): Promise<void> {
  const of = await ed().saveVersion()
  if (!of) return
  const { useGenerate } = await import('../generate/generateStore')
  await useGenerate.getState().generateAngle(angleGoes.to?.(), { of, stage })
}
/** Panel › AI on an operation (the canvas menu's AI ▸ entries that need more input: a prompt, a model, the sides to grow). */
let onShowAi: (() => void) | null = null
/** proto05: where the new version has these settings, they are opened by this. */
export const setShowAi = (f: (() => void) | null): void => { onShowAi = f }
export const showAiOp = (op: AiOp) => {
  const a = useAiPanel.getState()
  if (a.op !== op) a.set({ op, candidates: opCandidates(aiCtx(), op) })
  setRailTab('edit', 'ai')
  onShowAi?.()
}
const AI_RUNS: [AiOp, string, typeof Hand, string][] = [
  ['select', 'AI select ▶', ScanFace, 'with the AI tab\'s model and prompt; the mask joins the selection'],
  ['inpaint', 'Inpaint the selection ▶', Sparkles, 'with the AI tab\'s mode and prompt; results arrive as candidate layers'],
  ['refine', 'Refine ▶', Wand2, 'image to image with the AI tab\'s model and strength; results arrive as candidate layers'],
  ['upscale', 'Upscale ▶', ImageUpscale, 'with the AI tab\'s upscaler (Upscale (detailed) when it is ticked)'],
  ['outpaint', 'Outpaint ▶', Expand, 'grows the canvas by the AI tab\'s sides; results arrive as candidate layers'],
  ['instruct', 'Instruct ▶', WandSparkles, 'the AI tab\'s instruction on the picture or the active layer (Qwen-Image-Edit); results arrive as candidate layers'],   // D151
  ['angle', 'New angle ▶', Orbit, 'the picture as it shows, seen from elsewhere, with the AI tab\'s settings; it is saved first, and the new angle is a picture of its own'],   // D95, D314
  ['apart', 'Take apart ▶', SquareStack, 'the picture or the active layer into layers: the place, and each person or thing with what is behind them painted in'],   // D306
]
const AI_SHOW: [Exclude<AiOp, 'select'>, string, typeof Hand][] = [['inpaint', 'Inpaint the selection…', Sparkles], ['refine', 'Refine…', Wand2], ['upscale', 'Upscale…', ImageUpscale], ['outpaint', 'Outpaint…', Expand],
  ['instruct', 'Instruct…', WandSparkles], ['angle', 'Angle…', Orbit], ['apart', 'Take apart…', SquareStack]]   // D151, D306
/** D90 (02 §9, §10): the toolbox shows the storyboard essentials; these sit behind its More tools button (keys and Tool ▸ unchanged). */
export const MORE_TOOLS: Tool[] = ['wand', 'heal', 'eyedropper']
/** The tools: id, label, accelerator, icon — the toolbox (EditSuite) and the canvas menu's Tool submenu both read this. */
export const TOOLS: [Tool, string, string, typeof Hand][] = [
  ['move', 'Move', 'V', MousePointer2], ['marquee', 'Marquee', 'M', Square], ['lasso', 'Lasso', 'L', Lasso], ['wand', 'Magic wand', 'W', Wand2], ['quick', 'Quick selection', '', WandSparkles], ['heal', 'Spot healing', 'J', Bandage], ['ai', 'AI select', 'A', Sparkles],
  ['brush', 'Brush', 'B', Paintbrush], ['eraser', 'Eraser', 'E', Eraser], ['fill', 'Fill / gradient', 'G', PaintBucket], ['text', 'Text', 'T', Type], ['eyedropper', 'Eyedropper', 'I', Pipette], ['crop', 'Crop / canvas', 'C', Crop], ['hand', 'Hand', 'H', Hand], ['zoom', 'Zoom', 'Z', ZoomIn],
]

const OPACITY_DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0] as const

/** FB3: the document synced, put back at its frame, the Frames session shown on it. */
async function putBack(): Promise<void> {
  const o = framesOrigin(), doc = ed().doc
  if (!o || !doc) return
  if (!(await ed().sync())) return
  try {
    await unwrap(http.POST('/frames/{sid}/put-back', { params: { path: { sid: o.session } }, body: { document_id: doc.id } }))
    useSession.getState().toast(`Put back as frame ${o.frame} of the Frames session`, 'success')
    const { useFrames } = await import('../../ui2/frames/framesStore')
    await useFrames.getState().back(o.session, o.frame)
  } catch (e) { useSession.getState().toast(`Put back: ${(e as { detail?: string }).detail ?? String(e)}`, 'error') }
}

/** KY2: the document saved as a new version, made the key's picture (its newest version), and the shot's Clay shown again. */
async function keyBack(): Promise<void> {
  const o = keyOrigin()
  if (!o || !ed().doc) return
  const id = await ed().saveVersion()
  if (!id) return
  try {
    const next = await unwrap(http.POST('/story/shots/{sid}/versions/{vid}/keys/{kid}/picture', { params: { path: { sid: o.shot, vid: o.version, kid: o.key } }, body: { asset_id: id, edited: true } }))
    const { useStory } = await import('../story/storyStore')
    useStory.setState({ shots: useStory.getState().shots.map((x) => (x.id === next.id ? next : x)) })
    useSession.getState().toast(`The key at frame ${o.frame} now shows this picture`, 'success')
    const { useClay } = await import('../../ui2/clay/clayStore')
    await useClay.getState().openShot(o.shot, 'scene')
  } catch (e) { useSession.getState().toast(`The key's picture: ${(e as { detail?: string }).detail ?? String(e)}`, 'error') }
}

registerCommands([
  // D314: several results wait for no choice. 1–4 show one of them while they stand side by side, except with a brush in hand: then the digits set its
  // opacity (0 = 100 %), as they always do otherwise. Nothing of it takes Enter.
  ...([1, 2, 3, 4] as const).map((n) => ({ id: `edit.cand.${n}`, scope: 'edit' as const, label: `Show number ${n}`, keys: String(n), placement: ['strip'] as ['strip'],
    hint: 'of what was made; the others stay in the layers, hidden', when: () => !!ed().candidates?.ids[n - 1] && !brushInHand(), run: () => { const id = ed().candidates?.ids[n - 1]; if (id) ed().showCandidate(id) } })),
  { id: 'edit.cand.keep', scope: 'edit', label: 'Leave only the one shown', icon: Check, placement: ['strip'], when: () => !!ed().candidates && !ed().transform, hint: 'the others leave the picture; Undo brings them back',
    // D90 (B18): the one the canvas shows — the strip's hovered candidate first
    run: () => { const st = ed(); if (!st.candidates) return; st.pickCandidate(st.candPreview ?? st.candidates.ids.find((id) => findNode(st.doc, id)?.visible) ?? st.candidates.ids[0]) } },
  { id: 'edit.cand.strip', scope: 'edit', label: 'What was made, side by side', icon: Images, placement: ['strip', 'context'], hint: 'small pictures over the picture, to compare them; again: closed. What shows counts, the others stay hidden in the layers',
    when: () => !!ed().candidates || !!madeNow(ed().doc, ed().activeId), run: () => { if (ed().candidates) ed().pickCandidate(null); else ed().compareMade() } },
  ...OPACITY_DIGITS.map((n) => ({ id: `edit.brush.opacity.${n}`, scope: 'edit' as const, label: `Brush opacity ${n === 0 ? 100 : n * 10} %`, keys: String(n), placement: ['context'] as ['context'],
    hint: 'the canvas menu\'s Opacity ▸ while painting, or the Opacity field in Tool options', when: () => !(n >= 1 && n <= 4 && ed().candidates?.ids[n - 1] && !brushInHand()), run: () => ed().setBrush({ opacity: n === 0 ? 1 : n / 10 }) })),
  // history / files
  { id: 'edit.undo', scope: 'edit', label: 'Undo', icon: Undo2, keys: 'Ctrl+Z', placement: ['strip', 'context'], when: () => ed().history.length > 0, run: () => ed().undo() },
  { id: 'edit.redo', scope: 'edit', label: 'Redo', icon: Redo2, keys: 'Ctrl+Shift+Z', alt: ['Ctrl+Y'], placement: ['strip', 'context'], when: () => ed().future.length > 0, run: () => ed().redo() },
  // D95 (IM1, UX0 #4): one Save — the document and a new Catalogue version with lineage (Save to Catalogue merged into it); #23 with a Shot
  { id: 'edit.shotKey.back', scope: 'edit', label: "Use as the key's picture and back to Clay", hint: 'a new version of this picture becomes the shot key\'s picture (its earlier ones stay its versions)', icon: Undo2,
    placement: ['panel'], when: () => hasDoc() && keyOrigin() !== null, run: () => void keyBack() },
  { id: 'edit.frames.putBack', scope: 'edit', label: 'Put back into Frames', hint: 'this picture, flattened (the reference frames left out), stands for its frame in the Frames session it came from', icon: Undo2,
    placement: ['panel'], when: () => hasDoc() && framesOrigin() !== null, run: () => void putBack() },
  { id: 'edit.save', scope: 'edit', label: 'Save', icon: Save, keys: 'Ctrl+S', placement: ['panel', 'context'], when: hasDoc, hint: 'the document and a new version in the Bin, with lineage; unchanged since the last version: no second one', run: () => void ed().saveVersion() },
  { id: 'edit.saveForShot', scope: 'edit', label: 'Save and use as the Shot\'s frame', icon: Clapperboard, keys: 'Ctrl+Shift+S', placement: ['panel', 'context'], when: () => hasDoc() && !!useMakeFor.getState().generate,
    hint: 'Image is making for a Shot (the For chip): save, and the new version becomes that Shot version\'s frame', run: () => { const f = useMakeFor.getState().generate; if (f) void ed().saveVersion({ forShot: f }) } },
  { id: 'edit.exportPng', scope: 'edit', label: 'Export PNG', icon: FileImage, keys: 'Ctrl+Shift+E', placement: ['panel', 'context'], when: hasDoc, run: () => void ed().exportPng() },
  { id: 'edit.exportPsd', scope: 'edit', label: 'Export PSD', icon: FileDown, placement: ['panel', 'context'], when: hasDoc, run: () => void ed().exportPsd() },
  { id: 'edit.close', scope: 'edit', label: 'Close document', icon: X, placement: ['panel', 'context'], when: hasDoc, run: () => { void ed().leaveDocument().then((ok) => { if (ok) ed().closeDocument() }) } },   // K6: saved first (the idle flush clears docDirty while the .ora lags); asked only when that fails
  // D90 (01 §11.6): a developer check — registered in dev builds only, shown in Info › Diagnostics
  ...(DEV_HOOKS ? [{ id: 'edit.compare', scope: 'edit' as const, label: 'Compare preview with the exact flatten', icon: Scan, placement: ['inspector'] as ['inspector'], when: hasDoc, run: () => void ed().compareWithExact() }] : []),
  // layers
  { id: 'edit.layer.new', scope: 'edit', label: 'New layer', icon: Plus, keys: 'Ctrl+Shift+N', placement: ['toolbar', 'context'], when: hasDoc, run: () => { ed().addLayer('raster') } },
  { id: 'edit.layer.newGroup', scope: 'edit', label: 'New empty group', icon: FolderPlus, placement: ['toolbar', 'context'], when: hasDoc, run: () => { ed().addLayer('group') } },
  // D56: these act on the layer selection (the active layer alone when nothing else is selected)
  { id: 'edit.layer.group', scope: 'edit', label: 'Group layers', icon: Group, keys: 'Ctrl+G', placement: ['toolbar', 'context'], when: () => !!active(), hint: 'or drop rows on this button', run: () => ed().groupNodes(ed().targetIds()) },
  { id: 'edit.layer.ungroup', scope: 'edit', label: 'Ungroup', icon: Group, placement: ['context', 'inspector'], when: () => active()?.kind === 'group', hint: 'the group\'s layers take its place', run: () => ed().ungroupNode(ed().activeId!) },
  { id: 'edit.layer.duplicate', scope: 'edit', label: 'Duplicate layer', icon: Copy, keys: 'Ctrl+J', placement: ['toolbar', 'context'], when: () => !!active(), hint: 'or drop rows on this button', run: () => ed().duplicateNodes(ed().targetIds()) },
  // D90 (01 §5 E46): Merge visible — the visible top-level pixel layers into the bottom one (merge down's canvas blends; hidden ones stay)
  { id: 'edit.layer.mergeVisible', scope: 'edit', label: 'Merge visible', icon: Layers2, placement: ['context'], when: () => !ed().transform && (ed().doc?.layers.filter((n) => n.visible).length ?? 0) > 1, hint: 'pixel layers only — Flatten image folds in everything exactly', run: () => {
      const shown = ed().doc!.layers.filter((n) => n.visible)
      if (shown.some((n) => n.kind !== 'raster')) { useSession.getState().toast('Merge visible merges pixel layers only: hide the groups, adjustment and filter layers first, or use Flatten image (it folds in everything exactly)', 'info'); return }
      ed().mergeNodes(shown.map((n) => n.id)) } },
  // D90 (UI6, owed): Flatten image — everything (groups, masks, modes, adjustment and filter layers) into one layer, exactly as Save renders its version
  { id: 'edit.layer.flatten', scope: 'edit', label: 'Flatten image', icon: Layers, placement: ['context'], when: () => !ed().transform && !flattenBlocker(ed().doc), hint: 'every layer into one, exactly as Save renders its version in the Bin; hidden layers are discarded', run: () => { void ed().flattenImage() } },
  { id: 'edit.layer.mergeDown', scope: 'edit', label: 'Merge down', icon: Merge, keys: 'Ctrl+E', placement: ['toolbar', 'context'], when: () => activeRaster() || ed().targetIds().length > 1, hint: 'with several layers selected: merge them', run: () => ed().mergeNodes(ed().targetIds()) },
  { id: 'edit.layer.up', scope: 'edit', label: 'Move layer up', icon: ArrowUp, placement: ['toolbar', 'context'], when: () => !!active(), run: () => ed().moveNode(ed().activeId!, 'up') },
  { id: 'edit.layer.down', scope: 'edit', label: 'Move layer down', icon: ArrowDown, placement: ['toolbar', 'context'], when: () => !!active(), run: () => ed().moveNode(ed().activeId!, 'down') },
  { id: 'edit.layer.rename', scope: 'edit', label: 'Rename…', icon: Pencil, placement: ['context'], when: () => !!active(), hint: 'double-click the layer', run: () => { const n = active(); if (!n) return; void askText({ title: 'Layer name', initial: n.name }).then((name) => { if (name && name !== n.name) ed().updateNode(n.id, { name }, 'rename') }) } },
  { id: 'edit.layer.visibility', scope: 'edit', label: 'Hide / show layer', icon: Eye, placement: ['toolbar', 'context'], when: () => !!active(), run: () => { const n = active(); if (n) ed().setPropsFor(ed().targetIds(), { visible: !n.visible }, n.visible ? 'hide layers' : 'show layers') } },
  { id: 'edit.layer.solo', scope: 'edit', label: 'Solo layer (show only this)', icon: EyeOff, placement: ['context'], when: () => !!active(), hint: 'Alt-click the eye', run: () => ed().solo(ed().activeId!) },
  { id: 'edit.layer.lock', scope: 'edit', label: 'Lock / unlock layer', icon: Lock, placement: ['toolbar', 'context'], when: () => !!active(), run: () => { const n = active(); if (n) ed().setPropsFor(ed().targetIds(), { locked: !n.locked }, n.locked ? 'unlock layers' : 'lock layers') } },
  { id: 'edit.layer.delete', scope: 'edit', label: 'Delete layer', icon: Trash, danger: true, placement: ['toolbar', 'context'], when: () => !!active(), run: () => { const n = active(); if (!n) return
      if (ed().editingMask && n.mask) { ed().removeMask(n.id); return }                     // D52: Delete follows the target — the mask while it is edited
      const ids = ed().targetIds(); ed().deleteNodes(ids); const depth = ed().history.length, label = ed().history[depth - 1]?.label   // undoable, so no confirm
      useSession.getState().toast(ids.length > 1 ? `Deleted ${ids.length} layers` : `Deleted layer "${n.name}"`, 'info', () => { const s = ed(); if (s.history.length === depth && s.history[depth - 1]?.label === label) s.undo() }) } },
  // D55: latched modifiers — the strip's ⇧ / Ctrl / Alt modify every canvas gesture until clicked off
  ...(['shift', 'ctrl', 'alt'] as const).map((k) => ({
    id: `edit.latch.${k}`, scope: 'edit' as const, label: `Latch ${k === 'shift' ? 'Shift' : k === 'ctrl' ? 'Ctrl' : 'Alt'}`, placement: ['strip'] as ['strip'],
    hint: 'stays on for every canvas gesture until clicked again', run: () => { const l = ed().latched; ed().setView({ latched: { ...l, [k]: !l[k] } }) },
  })),
  // masks
  // D54 (PhotoCraft): Reveal All / Hide All / Reveal Selection / Hide Selection; the + box in the layer row picks by selection and Alt
  { id: 'edit.mask.add', scope: 'edit', label: 'Add mask: reveal all', icon: SquareDashed, placement: ['toolbar', 'context'], when: () => !!active() && !active()!.mask, hint: 'reveal all; Alt-click the + box in the row: hide all', run: () => ed().addMask(ed().activeId!, 'reveal') },
  { id: 'edit.mask.hideAll', scope: 'edit', label: 'Add mask: hide all', icon: SquareDashed, placement: ['context'], when: () => !!active() && !active()!.mask, run: () => ed().addMask(ed().activeId!, 'hide') },
  { id: 'edit.mask.fromSelection', scope: 'edit', label: 'Add mask: reveal selection', icon: SquareDashed, placement: ['toolbar', 'context'], when: () => !!active() && !active()!.mask && hasSel(), hint: 'reveals the selection', run: () => ed().addMask(ed().activeId!, 'revealSelection') },
  { id: 'edit.mask.hideSelection', scope: 'edit', label: 'Add mask: hide selection', icon: SquareDashed, placement: ['context'], when: () => !!active() && !active()!.mask && hasSel(), hint: 'Alt-click the + box in the row', run: () => ed().addMask(ed().activeId!, 'hideSelection') },
  { id: 'edit.mask.view', scope: 'edit', label: 'Show mask alone', placement: ['context'], when: () => !!active()?.mask, hint: 'Alt-click the mask thumbnail', run: () => { const st = ed(); st.setView({ maskView: st.maskView === 'gray' ? 'off' : 'gray' }) } },
  { id: 'edit.mask.remove', scope: 'edit', label: 'Remove mask', icon: SquareX, placement: ['toolbar', 'context'], when: () => !!active()?.mask, run: () => ed().removeMask(ed().activeId!) },
  { id: 'edit.mask.toggle', scope: 'edit', label: 'Enable / disable mask', placement: ['context'], when: () => !!active()?.mask, hint: 'Shift-click the mask thumbnail', run: () => { const n = active(); if (n?.mask) ed().updateNode(n.id, { mask: { ...n.mask, enabled: !n.mask.enabled } }, 'toggle mask') } },
  { id: 'edit.mask.edit', scope: 'edit', label: 'Edit mask / edit pixels', placement: ['context'], when: () => !!active()?.mask, hint: 'click the mask thumbnail', run: () => { const st = ed(), on = st.quickMask || !st.editingMask; if (!on) st.setView({ maskView: 'off' }); st.setActive(st.activeId, on) } },
  { id: 'edit.mask.invert', scope: 'edit', label: 'Invert mask', icon: Contrast, keys: 'Ctrl+I', placement: ['strip', 'context'], when: () => !ed().transform && hasDoc() && (ed().quickMask || !!active()?.mask), hint: 'inside the selection when there is one', run: () => ed().invertMask(ed().activeId ?? '') },
  { id: 'edit.mask.link', scope: 'edit', label: 'Link / unlink mask', icon: Link, placement: ['context'], when: () => !!active()?.mask, hint: 'click the chain left of the mask thumbnail', run: () => ed().toggleMaskLink(ed().activeId!) },
  { id: 'edit.mask.apply', scope: 'edit', label: 'Apply mask', placement: ['inspector', 'context'], when: () => active()?.kind === 'raster' && !!active()?.mask, run: () => ed().applyMask(ed().activeId!) },
  { id: 'edit.mask.fromTransparency', scope: 'edit', label: 'Add mask: from transparency', placement: ['context'], when: () => active()?.kind === 'raster' && !active()?.mask, run: () => ed().maskFromTransparency(ed().activeId!) },
  { id: 'edit.mask.load', scope: 'edit', label: 'Load mask as selection', placement: ['panel', 'context'], when: () => !ed().transform && (() => !!active()?.mask)(), run: () => ed().loadSelectionFromMask() },
  // selection
  { id: 'edit.sel.all', scope: 'edit', label: 'Select all', icon: SquareCheck, keys: 'Ctrl+A', placement: ['panel', 'context'], when: () => !ed().transform && (hasDoc)(), run: () => ed().selectAll() },
  { id: 'edit.sel.none', scope: 'edit', label: 'Deselect', icon: SquareX, keys: 'Ctrl+D', placement: ['panel', 'context'], when: () => !ed().transform && (hasSel)(), run: () => ed().deselect() },
  { id: 'edit.sel.invert', scope: 'edit', label: 'Invert selection', keys: 'Ctrl+Shift+I', placement: ['panel', 'context'], when: () => !ed().transform && (hasDoc)(), run: () => ed().invertSelection() },
  // D44: modify by the Selection panel's amount (px); every one is a single undo step
  ...(['expand', 'contract', 'border', 'smooth', 'feather'] as const).map((op) => ({
    id: `edit.sel.${op}`, scope: 'edit' as const, label: `${op[0].toUpperCase()}${op.slice(1)} selection`, placement: ['panel', 'context'] as ['panel', 'context'], when: () => !ed().transform && hasSel(),
    hint: 'by the amount set in the Selection panel', run: () => { const st = ed(); st.modifySelection(op, st.selModifyPx) },
  })),
  // D46 clipboard: Ctrl+V reaches the editor as the browser's paste event (it carries images from other apps without a permission prompt)
  { id: 'edit.copy', scope: 'edit', label: 'Copy', icon: Copy, keys: 'Ctrl+C', placement: ['panel', 'context'], when: activeRaster, hint: 'the selected pixels of the active layer (all of it without a selection)', run: () => { ed().copySelection() } },
  { id: 'edit.cut', scope: 'edit', label: 'Cut', icon: Scissors, keys: 'Ctrl+X', placement: ['panel', 'context'], when: () => !ed().transform && (() => activeRaster() && hasSel())(), run: () => { ed().copySelection({ cut: true }) } },
  { id: 'edit.copyMerged', scope: 'edit', label: 'Copy merged', icon: Copy, keys: 'Ctrl+Shift+C', placement: ['panel', 'context'], when: hasDoc, hint: 'the selected part of the visible composite', run: () => { ed().copySelection({ merged: true }) } },
  { id: 'edit.paste', scope: 'edit', label: 'Paste', icon: ClipboardPaste, keys: 'Ctrl+V', placement: ['panel', 'context'], when: hasDoc, hint: 'as a new layer — an image copied in another app, or the last copy', run: () => void ed().pasteClipboard(false) },
  { id: 'edit.pasteInPlace', scope: 'edit', label: 'Paste in place', icon: ClipboardPaste, keys: 'Ctrl+Shift+V', placement: ['panel', 'context'], when: () => hasDoc() && !!ed().clipboard, hint: 'as a new layer where it was copied from', run: () => void ed().pasteClipboard(true) },
  { id: 'edit.layer.viaCopy', scope: 'edit', label: 'Layer via copy', icon: Copy, keys: 'Ctrl+Alt+J', placement: ['panel', 'context'], when: () => !ed().transform && (() => activeRaster() && hasSel())(), run: () => ed().layerVia(false) },
  { id: 'edit.layer.viaCut', scope: 'edit', label: 'Layer via cut', icon: Scissors, keys: 'Ctrl+Shift+J', placement: ['panel', 'context'], when: () => !ed().transform && (() => activeRaster() && hasSel())(), run: () => ed().layerVia(true) },
  // D51 painting modifiers with a mouse path; D50 lock transparency
  { id: 'edit.brush.line', scope: 'edit', label: 'Straight lines', icon: Minus, placement: ['panel'], when: hasDoc, hint: 'drag draws a straight line (or Shift-click from the last stroke)', run: () => ed().setView({ brushLine: !ed().brushLine }) },
  { id: 'edit.brush.pick', scope: 'edit', label: 'Pick colour', icon: Pipette, placement: ['panel', 'context'], when: hasDoc, hint: 'the next click on the canvas picks the colour (or Alt-click while painting)', run: () => ed().setView({ pickOnce: !ed().pickOnce }) },
  { id: 'edit.layer.lockAlpha', scope: 'edit', label: 'Lock transparency', icon: Lock, placement: ['inspector', 'context'], when: activeRaster, hint: 'painting changes the colour but keeps the layer\'s transparency', run: () => { const n = active(); if (n) ed().updateNode(n.id, { lock_alpha: !n.lock_alpha }, n.lock_alpha ? 'unlock transparency' : 'lock transparency') } },
  { id: 'edit.layer.inkFromWhite', scope: 'edit', label: 'Ink from white', icon: Sparkles, placement: ['inspector', 'context'], when: activeRaster, hint: 'Colour to Alpha with white: line art on paper becomes transparent ink', run: () => ed().inkFromWhite() },
  { id: 'edit.sel.refine', scope: 'edit', label: 'Refine edge', icon: Sparkles, placement: ['panel', 'context'], when: () => !ed().transform && (hasSel)(), hint: 'soft, image-aware edges with the Selection panel\'s settings', run: () => void ed().refineSelection() },
  { id: 'edit.sel.fromLayer', scope: 'edit', label: 'Select layer transparency', icon: SquareDashed, placement: ['panel', 'context'], when: () => !ed().transform && (activeRaster)(), hint: 'or Ctrl-click the layer thumbnail', run: () => ed().selectLayerAlpha(ed().activeId!) },
  // D311: the clay no picture lies on, and the ground behind it, for painting there
  { id: 'edit.sel.grey', scope: 'edit', label: 'Select the plain grey', icon: PaintBucket, placement: ['panel', 'context'], when: () => !ed().transform && (hasDoc)(), hint: 'every part of one even grey, as clay is where no picture lies on it',
    run: () => { const c = ed().extractor?.(), d = c?.getContext('2d', { willReadFrequently: true })?.getImageData(0, 0, c.width, c.height), m = c && d ? greyMask(d.data, c.width, c.height) : null
      if (m) ed().applySelectionShape(m, ed().selectionMode, 'the plain grey'); else useSession.getState().toast(d ? 'There is no plain grey in it' : 'The composite is not available yet', 'info') } },
  { id: 'edit.sel.polyClose', scope: 'edit', label: 'Close the shape', icon: Check, keys: 'Enter', placement: ['panel', 'strip', 'context'], when: () => magnetic.active || (ed().lassoPoly?.length ?? 0) >= 3, hint: 'or click the first corner, or double-click', run: () => magnetic.active ? void magnetic.close() : ed().closeLassoPoly() },
  { id: 'edit.sel.polyCancel', scope: 'edit', label: 'Cancel polygon', icon: X, keys: 'Escape', placement: ['panel', 'strip', 'context'], when: () => !!ed().lassoPoly || magnetic.active, run: () => { if (magnetic.active) magnetic.cancel(); else ed().setLassoPoly(null) } },
  { id: 'edit.sel.quickMask', scope: 'edit', label: 'Quick mask', icon: QuickMaskIcon, keys: 'Q', placement: ['toolbar', 'strip', 'panel', 'context'], when: hasDoc, run: () => ed().setView({ quickMask: !ed().quickMask }) },
  { id: 'edit.sel.quickToLayer', scope: 'edit', label: 'Quick mask to a layer mask', icon: SquareDashed, placement: ['strip', 'context'], when: () => !ed().transform && ed().quickMask && hasSel() && !!active() && !active()!.mask, hint: 'the layer shows only what is selected; for a layer without a mask', run: () => ed().addMask(ed().activeId!, 'revealSelection') },
  { id: 'edit.sel.clear', scope: 'edit', label: 'Clear selected pixels', keys: 'Delete', alt: ['Backspace'], placement: ['context'], when: () => !ed().transform && (ed().quickMask ? hasSel() : activeRaster() || (ed().editingMask && !!active()?.mask)), hint: 'on a mask: fills with the background colour; in the quick mask: starts it again', run: () => ed().clearSelected() },
  { id: 'edit.sel.magBack', scope: 'edit', label: 'Remove the last point', icon: Undo2, keys: 'Backspace', alt: ['Delete'], placement: ['panel', 'strip', 'context'], when: () => magnetic.active, hint: 'magnetic lasso', run: () => void magnetic.removeLast() },   // D59
  { id: 'edit.sel.crop', scope: 'edit', label: 'Crop to selection', icon: Crop, placement: ['panel', 'context'], when: () => !ed().transform && (hasSel)(), run: () => ed().cropToSelection() },
  // D90 (B9): the Crop tool's rectangle is the selection; Enter applies it (after a candidate / polygon / transform, which exclude it), Esc
  // deselects (useEditKeys)
  { id: 'edit.crop.apply', scope: 'edit', label: 'Apply crop', icon: Check, keys: 'Enter', placement: ['panel', 'strip', 'context'], when: cropOpen, hint: 'or double-click inside the rectangle', run: () => ed().cropToSelection() },
  { id: 'edit.crop.cancel', scope: 'edit', label: 'Cancel crop', icon: X, placement: ['panel', 'strip', 'context'], when: cropOpen, hint: 'or Esc', run: () => ed().deselect() },
  // free transform (10 §4)
  { id: 'edit.transform', scope: 'edit', label: 'Free transform', icon: Scan, keys: 'Ctrl+T', placement: ['panel', 'context', 'inspector'], when: () => (activeRaster() || active()?.kind === 'group') && !ed().transform, hint: 'a pixel layer, the selected pixels of one, or all the layers of a group', run: () => ed().beginTransform() },
  // D58: Edit › Transform modes — start a box, or switch the open one (PhotoCraft TransformMode)
  ...(['free', 'skew', 'distort', 'perspective'] as const).map((m) => ({
    id: `edit.transform.mode.${m}`, scope: 'edit' as const, label: m === 'free' ? 'Free transform (scale / rotate)' : m[0].toUpperCase() + m.slice(1), placement: ['context'] as ['context'],
    when: () => !!ed().transform || !!active(), hint: m === 'free' ? undefined : `a plain handle drag ${m === 'skew' ? 'skews (edges)' : m === 'distort' ? 'moves one corner' : 'mirrors a corner'}`,
    run: () => { if (ed().transform) ed().setTransform({ mode: m }); else ed().beginTransform({ mode: m }) },   // review K64: the mode rides the open (a text layer asks first)
  })),
  { id: 'edit.transform.apply', scope: 'edit', label: 'Apply transform', icon: Check, keys: 'Enter', alt: ['Ctrl+Enter'], placement: ['strip', 'context'], when: () => !!ed().transform, hint: 'or double-click inside the box', run: () => ed().applyTransform() },
  { id: 'edit.transform.cancel', scope: 'edit', label: 'Cancel transform', icon: X, keys: 'Escape', placement: ['strip', 'context'], when: () => !!ed().transform, run: () => ed().cancelTransform() },
  // D154: text layers — edit in place, apply / cancel the inline editor, drop the block
  { id: 'edit.text.edit', scope: 'edit', label: 'Edit text…', icon: Type, placement: ['panel', 'context'], when: () => !!textNode() && !ed().editingText, hint: 'or double-click the layer with the Move tool', run: () => { const n = textNode(); if (n) ed().beginTextEdit(n.id) } },
  { id: 'edit.text.apply', scope: 'edit', label: 'Apply text', icon: Check, keys: 'Ctrl+Enter', alt: ['Escape'], placement: ['toolbar'], when: () => !!ed().editingText, run: () => ed().endTextEdit(true) },   // W64: Esc keeps what was typed
  { id: 'edit.text.cancel', scope: 'edit', label: 'Cancel text', icon: X, placement: ['toolbar'], hint: 'the typing since the editor opened is undone (a new text layer goes)', when: () => !!ed().editingText, run: () => ed().endTextEdit(false) },
  { id: 'edit.text.rasterize', scope: 'edit', label: 'Rasterize text', icon: Type, placement: ['panel', 'context'], when: () => !!textNode() && !ed().editingText, hint: 'the pixels stay; the text is no longer editable', run: () => { const n = textNode(); if (n) ed().rasterizeTextLayer(n.id) } },
  { id: 'edit.layer.flipH', scope: 'edit', label: 'Flip horizontal', icon: FlipHorizontal, placement: ['panel', 'context'], when: () => !ed().transform && (activeRaster)(), run: () => ed().flipLayer('h') },
  { id: 'edit.layer.flipV', scope: 'edit', label: 'Flip vertical', icon: FlipVertical, placement: ['panel', 'context'], when: () => !ed().transform && (activeRaster)(), run: () => ed().flipLayer('v') },
  { id: 'edit.layer.rot90', scope: 'edit', label: 'Rotate 90° clockwise', icon: RotateCw, placement: ['panel', 'context'], when: () => !ed().transform && (activeRaster)(), run: () => ed().rotateLayer(90) },
  { id: 'edit.layer.rot270', scope: 'edit', label: 'Rotate 90° counter-clockwise', icon: RotateCcw, placement: ['panel', 'context'], when: () => !ed().transform && (activeRaster)(), run: () => ed().rotateLayer(-90) },
  { id: 'edit.layer.rot180', scope: 'edit', label: 'Rotate 180°', icon: RotateCw, placement: ['context'], when: () => !ed().transform && (activeRaster)(), run: () => ed().rotateLayer(180) },
  // view
  { id: 'edit.view.zoomIn', scope: 'edit', label: 'Zoom in', icon: ZoomIn, keys: 'Ctrl++', alt: ['Ctrl+='], placement: ['strip', 'context'], when: hasDoc, run: () => ed().zoomTo(ed().zoom * 1.25) },
  { id: 'edit.view.zoomOut', scope: 'edit', label: 'Zoom out', icon: ZoomOut, keys: 'Ctrl+-', placement: ['strip', 'context'], when: hasDoc, run: () => ed().zoomTo(ed().zoom / 1.25) },
  { id: 'edit.view.fit', scope: 'edit', label: 'Fit to window', icon: Maximize, keys: 'Ctrl+0', placement: ['strip', 'context'], when: hasDoc, run: () => ed().requestFit() },
  { id: 'edit.view.100', scope: 'edit', label: 'Zoom 100 %', keys: 'Ctrl+Alt+0', placement: ['strip', 'context'], when: hasDoc, run: () => ed().zoomTo(1) },
  { id: 'edit.view.200', scope: 'edit', label: 'Zoom 200 %', placement: ['context'], when: hasDoc, run: () => ed().zoomTo(2) },
  { id: 'edit.view.grid', scope: 'edit', label: 'Pixel grid', placement: ['strip', 'context'], run: () => ed().setView({ pixelGrid: !ed().pixelGrid }) },
  { id: 'edit.view.overlay', scope: 'edit', label: 'Mask overlay', keys: 'Alt+\\', placement: ['strip', 'context'], run: () => ed().setView({ overlay: !ed().overlay }) },
  { id: 'edit.view.before', scope: 'edit', label: 'Before (hide the active layer)', keys: '\\', placement: ['strip', 'context'], hint: 'a click toggles; hold the key, or press and hold the strip\'s before button, to peek', when: hasDoc, run: () => ed().setView({ before: !ed().before }) },   // D72: useEditKeys holds it; D90 (01 §11.3): View ▸ and the strip toggle it
  // colours and brush
  { id: 'edit.colour.swap', scope: 'edit', label: 'Swap colours', icon: Shuffle, keys: 'X', placement: ['panel'], run: () => { const b = ed().brush; ed().setBrush({ color: b.background, background: b.color }) } },
  { id: 'edit.colour.default', scope: 'edit', label: 'Default colours', icon: RotateCcw, keys: 'D', placement: ['panel'], run: () => ed().setBrush({ color: '#000000', background: '#ffffff' }) },
  // ] / [ follow the tool: the brush, Quick Selection's diameter (÷ / × 1.25, PhotoCraft), the Magnetic Lasso's width (± 1)
  { id: 'edit.brush.larger', scope: 'edit', label: 'Larger brush', icon: Plus, keys: ']', placement: ['panel'], run: () => { const s = ed(); if (s.tool === 'quick') s.setView({ quickSize: Math.min(5000, Math.max(s.quickSize + 1, Math.round(s.quickSize * 1.25))) }); else if (s.tool === 'heal') s.setView({ healSize: Math.min(1000, Math.max(s.healSize + 1, Math.round(s.healSize * 1.25))) }); else if (s.tool === 'lasso' && s.lassoKind === 'magnetic') s.setView({ magWidth: Math.min(256, s.magWidth + 1) }); else s.setBrush({ size: Math.min(1024, Math.round(s.brush.size * 1.2)) }) } },
  { id: 'edit.brush.smaller', scope: 'edit', label: 'Smaller brush', icon: Minus, keys: '[', placement: ['panel'], run: () => { const s = ed(); if (s.tool === 'quick') s.setView({ quickSize: Math.max(1, Math.round(s.quickSize / 1.25)) }); else if (s.tool === 'heal') s.setView({ healSize: Math.max(1, Math.round(s.healSize / 1.25)) }); else if (s.tool === 'lasso' && s.lassoKind === 'magnetic') s.setView({ magWidth: Math.max(1, s.magWidth - 1) }); else s.setBrush({ size: Math.max(1, Math.round(s.brush.size / 1.2)) }) } },
  { id: 'edit.brush.harder', scope: 'edit', label: 'Harder brush', icon: Circle, keys: 'Shift+]', alt: ['Shift+}'], placement: ['panel'], run: () => ed().setBrush({ hardness: Math.min(1, Math.round((ed().brush.hardness + 0.1) * 100) / 100) }) },
  { id: 'edit.brush.softer', scope: 'edit', label: 'Softer brush', icon: CircleDashed, keys: 'Shift+[', alt: ['Shift+{'], placement: ['panel'], run: () => ed().setBrush({ hardness: Math.max(0, Math.round((ed().brush.hardness - 0.1) * 100) / 100) }) },
  // tools
  ...TOOLS.map(([tool, label, key, icon]) => ({ id: `edit.tool.${tool}`, scope: 'edit' as const, label: `${label} tool`, icon, keys: key, placement: ['toolbar', 'context'] as ['toolbar', 'context'],
    hint: MORE_TOOLS.includes(tool) ? 'in the toolbox\'s More tools' : undefined, run: setTool(tool) })),
  // layers of a kind, by type
  ...Object.keys(ADJUSTMENT_DEFAULTS).map((t) => ({ id: `edit.layer.adjustment.${t}`, scope: 'edit' as const, label: `Add ${typeLabel(t)} adjustment`, icon: SlidersHorizontal, placement: ['toolbar', 'context'] as ['toolbar', 'context'], when: hasDoc, run: () => { ed().addLayer('adjustment', { type: t }) } })),
  ...Object.keys(FILTER_DEFAULTS).map((t) => ({ id: `edit.layer.filter.${t}`, scope: 'edit' as const, label: `Add ${typeLabel(t)} filter`, icon: Sparkles, placement: ['toolbar', 'context'] as ['toolbar', 'context'], when: hasDoc, run: () => { ed().addLayer('filter', { type: t }) } })),
  // D90 (02 §9, 01 §11.2): the AI runs are commands — the AI tab's buttons run them; each is enabled exactly when the tab's button is
  // (aiReason), so Ctrl+K, the keyboard map and the canvas menu never start a run the tab would refuse
  ...AI_RUNS.map(([op, label, icon, hint]) => ({ id: `edit.ai.${op}`, scope: 'edit' as const, label, icon, placement: ['panel'] as ['panel'], hint, when: () => !aiReason(aiCtx(), op), run: () => runAiOp(op) })),
  { id: 'edit.ai.clearRefs', scope: 'edit', label: 'Clear references', icon: Eraser, placement: ['panel'], hint: "the AI tab's reference deck emptied", when: () => useAiPanel.getState().refs.length > 0, run: () => useAiPanel.getState().clearRefs() },   // D152
  { id: 'edit.ai.stage', scope: 'edit', label: 'Queue the AI job', icon: Hourglass, placement: ['panel'], hint: 'the AI tab\'s operation: add to the queue and run it later — Run now in the Dock', when: () => !aiReason(aiCtx(), useAiPanel.getState().op), run: () => runAiOp(useAiPanel.getState().op, true) },
  { id: 'edit.ai.subject', scope: 'edit', label: 'Select subject', icon: ScanFace, placement: ['context'], hint: 'the main subject\'s matte joins the selection (the AI tab\'s combine, expand and feather)', when: () => !subjectPlan(aiCtx()).reason,
    run: () => { const c = aiCtx(), s = subjectPlan(c); if (!s.reason) void ed().runAi(s.recipe()) } },
  ...AI_SHOW.map(([op, label, icon]) => ({ id: `edit.ai.show.${op}`, scope: 'edit' as const, label, icon, placement: ['context'] as ['context'], hint: `opens the AI tab on ${op}`,
    when: op === 'inpaint' ? () => hasDoc() && hasSel() : hasDoc, run: () => showAiOp(op) })),
  // Properties › AI recipe (01 §5 E80), also in the layer menu of an AI layer
  { id: 'edit.ai.rerun', scope: 'edit', label: 'Re-run (new seed)', icon: Dices, placement: ['inspector', 'context'], hint: 'the same recipe on the current document with a new seed (the selection must still cover the region)',
    when: () => activeRaster() && !!active()?.recipe, run: () => { const n = active(); if (n?.recipe) void ed().runAi(rerunRecipe(n.recipe, Math.floor(Math.random() * 2 ** 31))) } },
  { id: 'edit.ai.copyRecipe', scope: 'edit', label: 'Copy recipe JSON', icon: ClipboardCopy, placement: ['inspector', 'context'], when: () => !!active()?.recipe,
    run: () => { const n = active(); if (n?.recipe) void navigator.clipboard?.writeText(JSON.stringify(n.recipe, null, 2)).then(() => useSession.getState().toast('Recipe copied', 'success'), () => useSession.getState().toast('Could not copy the recipe', 'error')) } },
])

export const adjustmentMenu = (): MenuItem[] => Object.keys(ADJUSTMENT_DEFAULTS).map((t) => ({ cmd: `edit.layer.adjustment.${t}`, label: typeLabel(t) }))
export const filterMenu = (): MenuItem[] => Object.keys(FILTER_DEFAULTS).map((t) => ({ cmd: `edit.layer.filter.${t}`, label: typeLabel(t) }))
const lockLabel = () => (active()?.locked ? 'Unlock layer' : 'Lock layer')
const visLabel = () => (active()?.visible ? 'Hide layer' : 'Show layer')
const maskItems = (): MenuItem[] => {
  const n = active()
  if (!n) return []
  if (!n.mask) return [{ cmd: 'edit.mask.add' }, { cmd: 'edit.mask.hideAll' }, { cmd: 'edit.mask.fromSelection' }, { cmd: 'edit.mask.hideSelection' }, { cmd: 'edit.mask.fromTransparency' }]   // D90 (02 §8.1): one vocabulary with the commands
  return [{ cmd: 'edit.mask.edit', label: ed().editingMask ? 'Edit pixels' : 'Edit mask' }, { cmd: 'edit.mask.view', label: ed().maskView === 'gray' ? 'Show the image' : 'Show mask alone' }, { cmd: 'edit.mask.invert' }, { cmd: 'edit.mask.toggle', label: n.mask.enabled ? 'Disable mask' : 'Enable mask' }, { cmd: 'edit.mask.link', label: n.mask.linked ? 'Unlink mask' : 'Link mask' }, { cmd: 'edit.mask.load' }, { cmd: 'edit.mask.apply' }, { cmd: 'edit.mask.remove' }]
}

/** Right-click on a layer row (the caller makes it active first). */
export function layerMenu(): MenuItem[] {
  const n = active()
  if (!n) return []
  const many = ed().targetIds().length > 1                          // D56: a row inside the selection acts on the set; labels say so
  return [
    { cmd: 'edit.layer.rename' }, sep,
    { cmd: 'edit.layer.visibility', label: many ? (n.visible ? 'Hide layers' : 'Show layers') : visLabel() }, { cmd: 'edit.layer.solo' }, { cmd: 'edit.layer.lock', label: many ? (n.locked ? 'Unlock layers' : 'Lock layers') : lockLabel() }, sep,
    ...(n.kind === 'raster' && n.text && !many ? [{ cmd: 'edit.text.edit' }, { cmd: 'edit.text.rasterize' }, sep] : []),   // D154
    { cmd: 'edit.layer.duplicate', label: many ? 'Duplicate layers' : undefined }, { cmd: 'edit.layer.mergeDown', label: many ? 'Merge layers' : undefined }, { cmd: 'edit.layer.mergeVisible' }, { cmd: 'edit.layer.flatten' }, { cmd: 'edit.layer.group', label: many ? 'Group layers' : 'Group the layer' }, ...(n.kind === 'group' && !many ? [{ cmd: 'edit.layer.ungroup' }] : []), { cmd: 'edit.layer.up' }, { cmd: 'edit.layer.down' }, sep,
    { cmd: 'edit.sel.fromLayer' }, { cmd: 'edit.layer.inkFromWhite' }, { cmd: 'edit.layer.lockAlpha', label: active()?.lock_alpha ? 'Unlock transparency' : 'Lock transparency' },
    { label: 'Transform', icon: Scan, items: transformItems() },
    { label: 'Mask', icon: SquareDashed, items: maskItems() }, sep,
    ...(n.recipe ? [{ cmd: 'edit.ai.rerun' }, { cmd: 'edit.ai.copyRecipe' }, ...(madeWith(ed().doc, n.id) ? [{ cmd: 'edit.cand.strip' }] : []), sep] : []),
    { cmd: 'edit.layer.delete', label: ed().editingMask && n.mask ? 'Delete layer mask' : many ? 'Delete layers' : undefined },
  ]
}
const transformItems = (): MenuItem[] => [{ cmd: 'edit.transform' }, { cmd: 'edit.transform.mode.skew' }, { cmd: 'edit.transform.mode.distort' }, { cmd: 'edit.transform.mode.perspective' }, { cmd: 'edit.transform.apply' }, { cmd: 'edit.transform.cancel' }, sep, { cmd: 'edit.layer.flipH' }, { cmd: 'edit.layer.flipV' }, { cmd: 'edit.layer.rot90' }, { cmd: 'edit.layer.rot270' }, { cmd: 'edit.layer.rot180' }]
/** D55 menu audit (dev builds): the headed `kit` check builds every menu in every tool and state and checks each entry resolves. */
if (DEV_HOOKS) setTimeout(() => { (window as unknown as { __loom2EditMenus?: unknown }).__loom2EditMenus = { layerMenu, canvasMenu } })

/** Right-click on the canvas: tool-aware. */
/** The picture's right-click menu: loom2's own, or the one the new version puts in its place (proto05). */
let menuOf: (() => MenuItem[]) | null = null
export const setCanvasMenu = (f: (() => MenuItem[]) | null): void => { menuOf = f }
export const canvasMenuNow = (): MenuItem[] => (menuOf ?? canvasMenu)()
/** `folded`: every group one entry that opens, whatever is selected. */
export function canvasMenu(folded = false): MenuItem[] {
  const st = ed()
  const px = st.selModifyPx
  const modify: MenuItem[] = (['expand', 'contract', 'border', 'smooth', 'feather'] as const).map((op) => ({ cmd: `edit.sel.${op}`, label: `${op[0].toUpperCase()}${op.slice(1)} by ${px} px` }))
  const selection: MenuItem[] = [{ cmd: 'edit.sel.all' }, { cmd: 'edit.sel.none' }, { cmd: 'edit.sel.invert' }, { label: 'Modify', icon: SquareDashed, items: modify }, { cmd: 'edit.sel.refine' }, { cmd: 'edit.sel.fromLayer' }, { cmd: 'edit.sel.grey' }, { cmd: 'edit.sel.quickMask', label: st.quickMask ? 'Leave quick mask' : 'Quick mask' }, ...(st.quickMask ? [{ cmd: 'edit.mask.invert' }, { cmd: 'edit.sel.quickToLayer' }] : []), { cmd: 'edit.sel.clear', label: st.quickMask ? 'Start the quick mask again' : undefined }, { cmd: 'edit.sel.crop' }, { cmd: 'edit.mask.fromSelection' }]
  const layer: MenuItem[] = [{ cmd: 'edit.layer.new' }, { cmd: 'edit.layer.newGroup' }, { cmd: 'edit.layer.duplicate' }, { cmd: 'edit.layer.mergeDown' }, { cmd: 'edit.layer.mergeVisible' }, { cmd: 'edit.layer.flatten' }, { cmd: 'edit.layer.group' }, { label: 'Add adjustment', icon: SlidersHorizontal, items: adjustmentMenu() }, { label: 'Add filter', icon: Sparkles, items: filterMenu() }, { label: 'Transform', icon: Scan, items: transformItems() }, { cmd: 'edit.layer.delete' }]
  const view: MenuItem[] = [{ cmd: 'edit.view.zoomIn' }, { cmd: 'edit.view.zoomOut' }, { cmd: 'edit.view.fit' }, { cmd: 'edit.view.100' }, { cmd: 'edit.view.200' }, sep, { cmd: 'edit.view.grid', checked: st.pixelGrid }, { cmd: 'edit.view.overlay', checked: st.overlay }, { cmd: 'edit.view.before', checked: st.before }]
  const files: MenuItem[] = [{ cmd: 'edit.save' }, { cmd: 'edit.saveForShot' }, { cmd: 'edit.exportPng' }, { cmd: 'edit.exportPsd' }, sep, { cmd: 'edit.close' }]   // D90 (01 §11.6): Compare moved to Info › Diagnostics
  const tools: MenuItem[] = TOOLS.map(([tool, label]) => ({ cmd: `edit.tool.${tool}`, label, checked: st.tool === tool }))
  // D90 (02 §9): AI ▸ beside the selection — Select subject runs at once, the others open the AI tab on their operation
  const ai: MenuItem = { label: 'AI', icon: Sparkles, items: [{ cmd: 'edit.ai.subject' }, ...AI_SHOW.map(([op]) => ({ cmd: `edit.ai.show.${op}` }))] }
  // D90 (01 §11.3): with a brush tool, the mouse homes of Pick colour and the 0–9 opacity keys
  const brush: MenuItem[] = st.tool === 'brush' || st.tool === 'eraser' ? [{ heading: st.tool }, { cmd: 'edit.brush.pick', checked: st.pickOnce }, { cmd: 'edit.brush.line', checked: st.brushLine },
    { label: 'Opacity', icon: CircleDashed, items: OPACITY_DIGITS.map((n) => ({ cmd: `edit.brush.opacity.${n}`, label: `${n === 0 ? 100 : n * 10} %`, checked: Math.round(st.brush.opacity * 10) === (n === 0 ? 10 : n) })) }, sep] : []
  return [
    ...(st.transform ? [{ heading: 'transform' }, ...(['free', 'skew', 'distort', 'perspective'] as const).map((m) => ({ cmd: `edit.transform.mode.${m}`, label: m === 'free' ? 'Free transform' : m[0].toUpperCase() + m.slice(1), checked: st.transform!.mode === m })), sep, { cmd: 'edit.transform.apply' }, { cmd: 'edit.transform.cancel' }, sep] : []),
    ...(cropOpen() ? [{ heading: 'crop' }, { cmd: 'edit.crop.apply' }, { cmd: 'edit.crop.cancel' }, sep] : []),
    ...(st.lassoPoly || magnetic.active ? [{ heading: magnetic.active ? 'magnetic lasso' : 'polygonal lasso' }, { cmd: 'edit.sel.polyClose' }, ...(magnetic.active ? [{ cmd: 'edit.sel.magBack' }] : []), { cmd: 'edit.sel.polyCancel' }, sep] : []),
    ...brush,
    { cmd: 'edit.undo' }, { cmd: 'edit.redo' }, sep,
    ...(!folded && (st.quickMask || hasSel()) ? [{ heading: 'selection' }, ...selection, ai, sep] : [{ label: 'Selection', icon: SquareDashed, items: selection }, ai]),
    ...(!folded && hasSel() ? [{ heading: 'clipboard' }, { cmd: 'edit.layer.viaCopy' }, { cmd: 'edit.layer.viaCut' }, { cmd: 'edit.copy' }, { cmd: 'edit.cut' }, { cmd: 'edit.copyMerged' }, { cmd: 'edit.paste' }, { cmd: 'edit.pasteInPlace' }, sep]
      : [{ label: 'Clipboard', icon: ClipboardPaste, items: [{ cmd: 'edit.copy' }, { cmd: 'edit.copyMerged' }, { cmd: 'edit.paste' }, { cmd: 'edit.pasteInPlace' }] }]),
    { label: 'Layer', icon: Copy, items: layer }, { label: 'View', icon: Maximize, items: view }, { label: 'Tool', icon: MousePointer2, items: tools }, { label: 'Document', icon: Save, items: files },
  ]
}
export { LockOpen }
