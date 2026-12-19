// Animate commands (11 §9, 07 §3c, D32): one definition each for the transport buttons, the strip, the inspector verbs,
// the right-click menus and the keys. Keys are accelerators for buttons that exist anyway.
import { ArrowLeftRight, Copy, Diff, SeparatorVertical, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, Clapperboard, Columns2, Diamond, Film, Layers, PersonStanding, Play, RotateCcw, Scissors, SkipBack, SkipForward, SwatchBook, SquarePlus, SquareX, StepBack, StepForward, X } from 'lucide-react'
import { registerCommands, setReach, type Command } from '../../frame/commands'
import { useSession } from '../../store/session'
import { useAnimate } from './animateStore'
import { useComposition } from './compositionStore'
import { useStory } from '../story/storyStore'
import { neighbour, transport, TRANSPORT_IDS } from './transport'
import { keyAt, trackOf, useWindows } from './windowsStore'

const wn = () => useWindows.getState()
/** D165: the Windows view's selected box — its layer's boxes and the kind. */
const winSel = () => { const { sel, data } = wn(); const l = sel ? data?.layers.find((x) => x.id === sel.lid) : null; return sel && l ? { l, kind: sel.kind } : null }
import { ArrowDown as ArrowDownIcon, ArrowUp as ArrowUpIcon, Circle as EllipseIcon, Crosshair as SoloIcon, Diamond as KeyIcon, EyeOff as HideIcon, Lock as LockIcon, Redo2 as RedoIcon,
  Square as RectIcon, Undo2 as UndoIcon, ArrowLeftToLine as TrimInIcon, ArrowRightToLine as TrimOutIcon, Columns2 as BeforeIcon, PenTool as PenIcon,
  Scan as FromLayerIcon, MousePointerClick as ObjectIcon, PaintBucket as FillIcon, Route as TrackIcon, Wand2 as PassIcon } from 'lucide-react'
import { navigate } from '../../frame/router'

const an = () => useAnimate.getState()
const cp = () => useComposition.getState()
/** FB0 (D222): the picked layer opened on the Frames bench — the stack from it down, or its own frames — and the bench shown when it opens. */
const openFrames = (scope: 'below' | 'layer') => {
  const fid = cp().finalId, lid = cp().pointLayerId()
  if (!fid || !lid) return
  void import('../../ui2/frames/framesStore').then(async ({ useFrames }) => { if (await useFrames.getState().openFrom(fid, lid, scope)) navigate({ suite: 'frames' }) })
}
/** D121 (AW2): the transport of the level on screen (transport.ts); the clip player's own verbs only at Performance. */
const tp = () => transport()
const ready = () => !!tp()?.ready()
const hasStart = () => !!an().panel.start
/** D121: the Final level is the `final` suite; Performance's own commands stay off there (they share the animate scope's keys). */
const atFinal = () => useSession.getState().ui.suite === 'final' && !!cp().comp
/** The open final's composition is being rendered (a comp_render job queued or running). */
const compRendering = () => { const id = cp().finalId; return !!id && Object.values(useSession.getState().jobs).some((j) => j.kind === 'comp_render' && j.origin?.ref === id && (j.status === 'queued' || j.status === 'running')) }
const selLayer = () => (atFinal() ? cp().layers.find((l) => l.id === cp().selected) ?? null : null)
const hasSel = () => !!selLayer()

registerCommands([
  // render
  { id: 'anim.animate', scope: 'animate', label: 'Make the clip ▶', icon: Clapperboard, placement: ['panel'], when: hasStart, run: () => void an().animate(false) },
  // D121: Ctrl+Enter is the Performance card's verb — Animate ▶ (image to video), Render clip ▶ (the stage clip), the final shot's next step
  // review K95 → D263: Queue is the image-to-video form's (World › Sketches' motion test) — no key: the animate scope's keys are Draft's
  { id: 'anim.stage', scope: 'animate', label: 'Queue', hint: 'add to the queue and run it later — Run now in the Dock', icon: Layers, placement: ['panel'],
    when: hasStart, run: () => void an().animate(true) },
  { id: 'anim.swap', scope: 'animate', label: 'Swap start and end', icon: ArrowLeftRight, placement: ['panel'], when: () => !!an().panel.end, run: () => an().swap() },
  { id: 'anim.clearStart', scope: 'animate', label: 'Clear start frame', icon: X, placement: ['panel', 'context'], when: hasStart, run: () => an().setStart(null) },
  { id: 'anim.clearEnd', scope: 'animate', label: 'Clear end frame', icon: X, placement: ['panel', 'context'], when: () => !!an().panel.end, run: () => an().setEnd(null) },
  // transport — D90 (02 §8.2): the one key set of Animate, the Stage timeline and the Episode lane; `,` `.` and Shift+, / Shift+. stay as alternates
  // D99 (UX0 #19): the viewer levels by number — 1 goes to Clay (the stage) from here; the strip's switch is their mouse home
  // AE1 / AP1 (D114): the Final level — the composition's frames; its own transport (the clip player's keys stay the clip's)
  // RC1 (D96, proto01_animate 28): the Graph — the For chip's shot's recipe over the viewer, in whichever mode is on
  // D121 (AW3): the Shot stepper's steps — each opens the level and card where the step's verb is (the foot); the frame's is stage.frame.make
  // AE2: the editor — each one engine command on the composition (Layers' toolbar, the row's menu; the keys as accelerators)
  { id: 'anim.final.undo', scope: 'animate', label: 'Undo', icon: UndoIcon, keys: 'Ctrl+Z', placement: ['toolbar', 'context'], when: atFinal, run: () => void cp().undo() },
  { id: 'anim.final.redo', scope: 'animate', label: 'Redo', icon: RedoIcon, keys: 'Ctrl+Shift+Z', placement: ['toolbar', 'context'], when: atFinal, run: () => void cp().redo() },
  { id: 'anim.final.layer.up', scope: 'animate', label: 'Layer up', hint: 'above the next layer', icon: ArrowUpIcon, placement: ['toolbar', 'context'], when: () => (selLayer()?.index ?? 1) > 1, run: () => void cp().arrange(cp().selected!, 'forward') },
  { id: 'anim.final.layer.down', scope: 'animate', label: 'Layer down', hint: 'below the next layer', icon: ArrowDownIcon, placement: ['toolbar', 'context'], when: () => !!selLayer() && selLayer()!.index < cp().layers.length, run: () => void cp().arrange(cp().selected!, 'backward') },
  // PO2b (D204, S2): layers by hand — an adjustment layer right above the picked layer (the top when none), the picked layer duplicated
  { id: 'anim.final.layer.adjustment', scope: 'animate', label: 'Adjustment layer', hint: 'a layer whose effects colour everything below it — right above the picked layer (the top when none); not a part of the draft', icon: SquarePlus, placement: ['toolbar', 'context'], when: () => !!cp().comp, run: () => void cp().addLayer('adjustment') },
  // PO6a (F10): the shot's grade — the Colour adjustment layer at the top with Lumetri Color (its look, LUT, basic correction), picked
  { id: 'anim.final.grade', scope: 'animate', label: 'Grade the shot', hint: "the Colour layer: an adjustment layer at the top of the stack with Lumetri Color on it (look, LUT, exposure, white balance…); picked where it is", icon: SwatchBook, placement: ['toolbar', 'context', 'panel'], when: () => !!cp().comp && !cp().busy, run: () => void cp().gradeShot() },
  { id: 'anim.final.layer.duplicate', scope: 'animate', label: 'Duplicate the layer', hint: 'a copy right above it — its footage, masks, effects and keys', icon: Copy, placement: ['toolbar', 'context'], when: () => hasSel() && !cp().audioOf(cp().selected!), run: () => void cp().addLayer('duplicate') },
  { id: 'anim.final.layer.hide', scope: 'animate', label: 'Hide / show the layer', icon: HideIcon, placement: ['toolbar', 'context'], when: hasSel, run: () => void cp().layerSwitch(cp().selected!, 'video', !selLayer()!.switches.video) },
  { id: 'anim.final.layer.solo', scope: 'animate', label: 'Solo the layer', icon: SoloIcon, placement: ['toolbar', 'context'], when: hasSel, run: () => void cp().layerSwitch(cp().selected!, 'solo', !selLayer()!.switches.solo) },
  { id: 'anim.final.layer.lock', scope: 'animate', label: 'Lock / unlock the layer', icon: LockIcon, placement: ['toolbar', 'context'], when: hasSel, run: () => void cp().layerSwitch(cp().selected!, 'lock', !selLayer()!.switches.locked) },
  { id: 'anim.final.key.position', scope: 'animate', label: 'Keyframe: position at the playhead', icon: KeyIcon, placement: ['toolbar', 'context'], when: hasSel, run: () => void cp().keyToggle('transform/position') },
  { id: 'anim.final.key.opacity', scope: 'animate', label: 'Keyframe: opacity at the playhead', icon: KeyIcon, placement: ['toolbar', 'context'], when: hasSel, run: () => void cp().keyToggle('transform/opacity') },
  // AE2c: masks drawn on the frame; AE2d: the layer's in / out at the playhead (the lanes under the transport drag too)
  { id: 'anim.final.mask.rect', scope: 'animate', label: 'Mask: rectangle', hint: 'drag on the frame', icon: RectIcon, placement: ['toolbar', 'context'], when: hasSel, run: () => cp().setMaskTool(cp().maskTool === 'rect' ? 'off' : 'rect') },
  { id: 'anim.final.mask.ellipse', scope: 'animate', label: 'Mask: ellipse', hint: 'drag on the frame', icon: EllipseIcon, placement: ['toolbar', 'context'], when: hasSel, run: () => cp().setMaskTool(cp().maskTool === 'ellipse' ? 'off' : 'ellipse') },
  { id: 'anim.final.mask.poly', scope: 'animate', label: 'Mask: pen', hint: 'click the points of a shape on the frame; the first point again (or a double-click) closes it, Esc drops it', icon: PenIcon, placement: ['toolbar', 'context'], when: hasSel, run: () => cp().setMaskTool(cp().maskTool === 'poly' ? 'off' : 'poly') },
  // D116: the layer's visible content traced into a mask (a character's silhouette from her matte, a prop's alpha, the shadows), keyed on every frame
  { id: 'anim.final.mask.layer', scope: 'animate', label: 'Mask: from the layer', hint: "the layer's visible content at the playhead, traced into a mask that follows it across the shot", icon: FromLayerIcon, placement: ['toolbar', 'context'], when: () => hasSel() && !cp().busy, run: () => void cp().maskFromLayer(true) },
  { id: 'anim.final.mask.object', scope: 'animate', label: 'Mask: object', hint: "click a thing on the frame: EffectCraft's Object Matte cuts the layer to it and follows it across the shot (an effect on the layer)", icon: ObjectIcon, placement: ['toolbar', 'context'], when: hasSel, run: () => cp().setMaskTool(cp().maskTool === 'object' ? 'off' : 'object') },
  { id: 'anim.final.mask.track', scope: 'animate', label: 'Mask: follow the motion', hint: "EffectCraft tracks what is inside the selected mask from the playhead to the end and keys its shape on every frame", icon: TrackIcon, placement: ['toolbar', 'context'], when: () => hasSel() && cp().selectedMask !== null && !cp().busy, run: () => void cp().trackMask() },
  { id: 'anim.final.mask.view', scope: 'animate', label: 'Mask fill', hint: 'show the masks filled instead of as outlines (like Quick mask in Edit)', icon: FillIcon, placement: ['toolbar', 'context'], when: hasSel, run: () => cp().setMaskView(cp().maskView === 'fill' ? 'lines' : 'fill') },
  // D118 (AE4a): a pass on the selected layer — the preset and strength chosen in the Passes part; its take becomes the layer's source
  { id: 'anim.final.pass.run', scope: 'animate', label: 'Run the pass', hint: "the chosen pass over the layer's frames (or the stack from it down) as a GPU job; its result a take the layer shows, or a processing layer above it", icon: PassIcon, placement: ['toolbar', 'context'], when: () => cp().finalLayerId() !== null || cp().pointLayerId() !== null, run: () => void cp().runPass() },
  // AE4e: a processing layer — the pass over the stack below, run again when stale, dropped
  { id: 'anim.final.proc.again', scope: 'animate', label: 'Run again', hint: 'the same pass from the same point as a new attempt above this one — this one is kept, switched off (its eye brings it back)', icon: RotateCcw, placement: ['toolbar', 'context'], when: () => cp().selected !== null && !!cp().processingOf(cp().selected!), run: () => void cp().runProcessingAgain() },
  { id: 'anim.final.proc.remove', scope: 'animate', label: 'Remove the processing layer', hint: 'its frames too; the layers below stay as they are', icon: SquareX, placement: ['toolbar', 'context'], when: () => cp().selected !== null && !!cp().processingOf(cp().selected!), run: () => { const p = cp().selected !== null ? cp().processingOf(cp().selected!) : null; if (p) void cp().removeProcessing(p.id) } },
  // FB0 (D221, D222): the Frames bench — a sequence of Post's worked on frame by frame, written back where it came from
  { id: 'anim.final.frames.below', scope: 'animate', label: 'Open in Frames · everything from here down', hint: 'the stack from this layer down as Post shows it, on the Frames bench; written back as a step over this layer', icon: Film, placement: ['context', 'inspector'],
    when: () => !!cp().finalId && cp().pointLayerId() !== null, run: () => openFrames('below') },
  { id: 'anim.final.frames.layer', scope: 'animate', label: 'Open in Frames · this layer only', hint: "the layer's own frames on the Frames bench; written back as a take of the layer, under its matte", icon: Film, placement: ['context', 'inspector'],
    when: () => !!cp().finalId && cp().pointLayerId() !== null, run: () => openFrames('layer') },
  { id: 'anim.final.trimIn', scope: 'animate', label: 'Trim in to the playhead', icon: TrimInIcon, placement: ['toolbar', 'context'], when: hasSel, run: () => void cp().setTiming(cp().selected!, { in: cp().frame / (cp().final?.rate ?? 16) }) },
  { id: 'anim.final.trimOut', scope: 'animate', label: 'Trim out to the playhead', icon: TrimOutIcon, placement: ['toolbar', 'context'], when: hasSel, run: () => void cp().setTiming(cp().selected!, { out: (cp().frame + 1) / (cp().final?.rate ?? 16) }) },
  // AE3: before / after — the frame with every effect off (nothing saved)
  // D121: the Final level's foot — the composition rendered into the finished shot (effectcraft-cli on the CPU); finalShot loads with the stage's code
  { id: 'anim.final.render', scope: 'animate', label: 'Render the finished shot', hint: "the composition at Best and Full on the CPU; the clip becomes the final's and a take on its shot", icon: Film, keys: 'Ctrl+Enter', placement: ['panel'], when: () => atFinal() && !compRendering(),
    run: () => { const id = cp().finalId; if (id) void import('../stage/finalShot').then((m) => m.useFinals.getState().render(id)) } },
  // RS6a (D197, PG12): a One pass, image-to-video or Speaking take into the compositor — the shot's Final with no Layered performance behind it
  { id: 'anim.final.fromTake', scope: 'animate', label: 'Compose the take ▶', icon: Film, placement: ['panel'],
    hint: "the shot's take becomes the composition's footage (its size and rate): the passes, the effects, the voice and the output, as a layered shot has; its render becomes the shot's clip",
    when: () => { const v = useStory.getState().shotVersion(); return !!v && v.state === 'open' && !!v.clip_id && !!v.stage_id && !cp().finalId },
    run: () => { const s = useStory.getState().shot(), v = useStory.getState().shotVersion(); if (s && v) void import('../stage/finalShot').then((m) => m.useFinals.getState().fromTake(s.id, v.id)) } },
  // PO2c (D204, S4): the picture against the same frame without the picked layer — a wipe, side by side, the difference (again: off)
  { id: 'anim.final.compare.wipe', scope: 'animate', label: 'Wipe', hint: 'the picture with the picked layer left of the line, without it right — drag the line', icon: SeparatorVertical, placement: ['toolbar', 'context'], when: () => atFinal() && cp().selected !== null, run: () => cp().setCompare('wipe') },
  { id: 'anim.final.compare.side', scope: 'animate', label: 'Side by side', hint: 'the picture with the picked layer and without it, side by side', icon: Columns2, placement: ['toolbar', 'context'], when: () => atFinal() && cp().selected !== null, run: () => cp().setCompare('side') },
  { id: 'anim.final.compare.diff', scope: 'animate', label: 'Difference', hint: 'what the picked layer changes: the difference of the picture with it and without it (black: nothing changed)', icon: Diff, placement: ['toolbar', 'context'], when: () => atFinal() && cp().selected !== null, run: () => cp().setCompare('diff') },
  { id: 'anim.final.before', scope: 'animate', label: 'Before', hint: 'the frame with every effect off; again for after', icon: BeforeIcon, placement: ['toolbar', 'context'], when: atFinal, run: () => void cp().compareBefore(!cp().before) },
  // D121 (AW2): the one transport of Animate's three levels — each runs the transport of the level on screen (transport.ts: the stage at Clay,
  // the clip at Performance, the composition at Final); the key set of D90 / D99, the same at every level and in the Episode lane
  { id: 'anim.play', scope: 'animate', label: 'Play / pause', icon: Play, keys: 'Space', placement: ['toolbar'], when: ready, run: () => tp()?.play() },
  { id: 'anim.stepBack', scope: 'animate', label: 'Previous frame', icon: StepBack, keys: 'ArrowLeft', alt: [','], placement: ['toolbar'], when: ready, run: () => tp()?.step(-1) },
  { id: 'anim.stepForward', scope: 'animate', label: 'Next frame', icon: StepForward, keys: 'ArrowRight', alt: ['.'], placement: ['toolbar'], when: ready, run: () => tp()?.step(1) },
  { id: 'anim.back10', scope: 'animate', label: 'Back 10 frames', icon: ChevronLeft, keys: 'Shift+ArrowLeft', alt: ['Shift+,', '<'], placement: ['toolbar'], when: ready, run: () => tp()?.step(-10) },
  { id: 'anim.fwd10', scope: 'animate', label: 'Forward 10 frames', icon: ChevronRight, keys: 'Shift+ArrowRight', alt: ['Shift+.', '>'], placement: ['toolbar'], when: ready, run: () => tp()?.step(10) },
  { id: 'anim.home', scope: 'animate', label: 'First frame', hint: "at Clay the range's start", icon: ChevronFirst, keys: 'Home', placement: ['toolbar'], when: ready, run: () => tp()?.home() },
  { id: 'anim.end', scope: 'animate', label: 'Last frame', hint: "at Clay the range's end", icon: ChevronLast, keys: 'End', placement: ['toolbar'], when: ready, run: () => tp()?.end() },
  { id: 'anim.prevKey', scope: 'animate', label: 'Previous key', hint: "the stage's keys, the clip's beats and harvested frames, the selected layer's keys", icon: SkipBack, keys: 'Alt+ArrowLeft', placement: ['toolbar'],
    when: () => !!tp()?.marks && neighbour(tp()!.marks!(), tp()!.frame(), -1) !== null, run: () => { const t = tp(); const f = t?.marks ? neighbour(t.marks(), t.frame(), -1) : null; if (t && f !== null) t.seek(f) } },
  { id: 'anim.nextKey', scope: 'animate', label: 'Next key', hint: "the stage's keys, the clip's beats and harvested frames, the selected layer's keys", icon: SkipForward, keys: 'Alt+ArrowRight', placement: ['toolbar'],
    when: () => !!tp()?.marks && neighbour(tp()!.marks!(), tp()!.frame(), 1) !== null, run: () => { const t = tp(); const f = t?.marks ? neighbour(t.marks(), t.frame(), 1) : null; if (t && f !== null) t.seek(f) } },
  { id: 'anim.setIn', scope: 'animate', label: 'Set in point', hint: "the work area's start here — at Clay the stage's range", icon: Scissors, keys: 'I', placement: ['toolbar'], when: () => ready() && !!tp()?.setIn, run: () => tp()?.setIn?.() },
  { id: 'anim.setOut', scope: 'animate', label: 'Set out point', hint: "the work area's end here — at Clay the stage's range", icon: Scissors, keys: 'O', placement: ['toolbar'], when: () => ready() && !!tp()?.setOut, run: () => tp()?.setOut?.() },
  { id: 'anim.clearInOut', scope: 'animate', label: 'Clear in / out', icon: SquareX, placement: ['toolbar'], when: () => !!tp()?.hasInOut?.(), run: () => tp()?.clearInOut?.() },
  // D165: the Windows view — each character's window and head box, keyframed by hand before the GPU time is spent
  { id: 'anim.windows.key', scope: 'animate', label: 'Key the box here', icon: Diamond, placement: ['panel', 'context'], when: () => !!winSel(), run: () => void wn().keyHere(),
    hint: 'the box as it is at this frame becomes a key (the automatic keys become yours first)' },
  { id: 'anim.windows.deleteKey', scope: 'animate', label: 'Delete the key here', icon: X, placement: ['panel', 'context'], when: () => { const s = winSel(); return !!s && keyAt(s.l, s.kind, wn().frame) }, run: () => void wn().deleteKey() },
  { id: 'anim.windows.auto', scope: 'animate', label: 'Back to automatic', icon: RotateCcw, placement: ['panel', 'context'], when: () => { const s = winSel(); return !!s && trackOf(s.l, s.kind).mode !== 'auto' },
    run: () => { const s = winSel(); if (s) void wn().setMode({ lid: s.l.id, kind: s.kind }, 'auto') } },
  { id: 'anim.windows.remove', scope: 'animate', label: 'Remove the box', icon: SquareX, placement: ['panel', 'context'], when: () => { const s = winSel(); return !!s && trackOf(s.l, s.kind).mode !== 'none' },
    run: () => { const s = winSel(); if (s) void wn().setMode({ lid: s.l.id, kind: s.kind }, 'none') } },
  { id: 'anim.windows.add', scope: 'animate', label: 'Add the box', icon: SquarePlus, placement: ['panel', 'context'],
    when: () => { const s = winSel(); return !!s && !trackOf(s.l, s.kind).frames.length && trackOf(s.l, s.kind).offer.length > 0 },
    run: () => { const s = winSel(); if (s) void wn().add({ lid: s.l.id, kind: s.kind }) } },
  { id: 'anim.windows.skeletons', scope: 'animate', label: 'Skeletons over the frame', icon: PersonStanding, placement: ['panel'], run: () => useWindows.setState({ skeletons: !wn().skeletons }) },
  // frames
  // clip verbs
  // D125 (A4): with the For chip the clip becomes that shot version's clip where it is played (no second shot)
  // 17 SY2 (D85): the clip becomes a Story shot's clip (version 1); D125 (A4): only without a For chip
  // D90 (02 §9, A8): a clip goes to the Trash as in the Catalogue (Undo in the toast; Empty trash deletes it)
])

// D121: what each mode's keys reach (commands.ts reachOf), one rule for its key hook, the help overlay and the palette. The three share the
// one transport, the mode switches (1 · 2 · 3) and the Shot head's commands (the stepper, the For chip); Clay adds the stage's own,
// Performance the rest of this scope but Final's, Final its own.
const shared = (c: Command) => TRANSPORT_IDS.has(c.id) || /^anim\.for\./.test(c.id)
setReach('stage', [{ scope: 'stage' }, { scope: 'animate', only: shared }])
setReach('animate', [{ scope: 'animate', only: (c) => !c.id.startsWith('anim.final.') }])
setReach('final', [{ scope: 'animate', only: (c) => c.id.startsWith('anim.final.') || shared(c) }])



