// FB0 (D221, D222): the Frames bench's verbs — the transport, the range, the onion skin, writing back, the session dropped. Each has a
// button (D32); the keys are accelerators shown in the tooltips. The way in is Post's layer menu (Open in Frames · …, animateCommands).
import { ArrowRightLeft, Film, AudioLines, ChevronsLeft, ChevronsRight, Smile, WandSparkles, BoxSelect, Brush, Sparkles, ImageUp, ChevronFirst, CopyX, Pause as HoldIcon, Replace, ChevronLast, ChevronLeft, ChevronRight, Crosshair, Eraser, Layers, MousePointer2, Pause, Play, SquareX, Stamp, Trash2, Upload } from 'lucide-react'
import { registerCommands, type Command } from '../../frame/commands'
import { askConfirm, useSession } from '../../store/session'
import { regionAt, slipFrom, useFrames } from './framesStore'
import { SHAPES } from '../world/mouth'

const fr = () => useFrames.getState()
const ready = () => fr().current?.state === 'ready'

registerCommands([
  // proto04_UI WF10 (WD4): Frames starts a session itself — a pick in the Dock's Bin: a clip's corner button opens it here (a shot's take as
  // that take, as the Bin's *Open in Frames*); Post's layers and Draft's nodes keep their own *Open in Frames*
  { id: 'frames.open.clip', scope: 'frames', label: 'Open a clip…', icon: Film, placement: ['panel'], when: () => !!useSession.getState().project?.open,
    hint: "pick a clip in the Bin below — a shot's take opens as that take, written back as a new take of the shot; any other clip beside it",
    run: () => { useSession.getState().setUi({ dockTab: 'bin', dockOpen: true, pick: { verb: 'frames.open', cmd: 'frames.open.clip', label: 'Open in Frames' } })
      useSession.getState().toast('Pick a clip in the Bin below (its corner button, or double-click)', 'info') } },
  { id: 'frames.first', scope: 'frames', label: 'First frame', icon: ChevronFirst, keys: 'Home', placement: ['toolbar'], when: ready, run: () => fr().setFrame(fr().range?.[0] ?? 0) },
  { id: 'frames.prev', scope: 'frames', label: 'Previous frame', icon: ChevronLeft, keys: 'ArrowLeft', placement: ['toolbar'], when: ready, run: () => { fr().setPlaying(false); fr().step(-1) } },
  { id: 'frames.play', scope: 'frames', label: 'Play / pause', hint: 'loops the range picked on the strip (else the whole sequence), with the shot\'s lines', icon: Play, keys: 'Space', placement: ['toolbar'], when: ready,
    run: () => fr().setPlaying(!fr().playing) },
  { id: 'frames.next', scope: 'frames', label: 'Next frame', icon: ChevronRight, keys: 'ArrowRight', placement: ['toolbar'], when: ready, run: () => { fr().setPlaying(false); fr().step(1) } },
  { id: 'frames.last', scope: 'frames', label: 'Last frame', icon: ChevronLast, keys: 'End', placement: ['toolbar'], when: ready, run: () => fr().setFrame(fr().range?.[1] ?? (fr().current?.frames ?? 1) - 1) },
  { id: 'frames.range.clear', scope: 'frames', label: 'Clear the range', icon: SquareX, keys: 'Escape', placement: ['toolbar', 'context'], when: () => fr().range !== null, run: () => fr().setRange(null) },
  { id: 'frames.onion', scope: 'frames', label: 'Onion skin', hint: 'the frames before and after, faint over the frame: off, one, two, three each side', icon: Layers, keys: 'O', placement: ['toolbar'], when: ready,
    run: () => fr().setOnion((fr().onion + 1) % 4) },
  // FB1 (FQ3): the tools — EffectCraft's Paint, each stroke an entry of the edit list, lasting the range picked (or the frame shown)
  { id: 'frames.tool.look', scope: 'frames', label: 'Look', hint: 'no tool: the frame is only shown', icon: MousePointer2, keys: 'V', placement: ['toolbar'], when: ready, run: () => fr().setTool('look') },
  { id: 'frames.tool.brush', scope: 'frames', label: 'Brush', hint: 'paints the colour on the frame (or the range picked)', icon: Brush, keys: 'B', placement: ['toolbar'], when: ready, run: () => fr().setTool('brush') },
  { id: 'frames.tool.clone', scope: 'frames', label: 'Clone', hint: 'copies the picture from other frames (earlier or later, or one frame held) and, with a source picked, from another place', icon: Stamp,
    keys: 'S', placement: ['toolbar'], when: ready, run: () => fr().setTool('clone') },
  { id: 'frames.tool.eraser', scope: 'frames', label: 'Eraser', hint: "takes back the bench's paint where it passes — the frame as opened shows again", icon: Eraser, keys: 'E', placement: ['toolbar'], when: ready, run: () => fr().setTool('eraser') },
  { id: 'frames.clone.pick', scope: 'frames', label: 'Pick the clone source', hint: 'then click the frame where the clone should read: the next stroke reads from there (the offset kept for the strokes after)', icon: Crosshair,
    placement: ['inspector'], when: () => ready() && fr().tool === 'clone', run: () => fr().setPickSource(fr().pickSource === 'waiting' ? 'off' : 'waiting') },
  // FB2: the frames themselves, over the range picked (else the frame shown) — before any paint
  { id: 'frames.op.hold', scope: 'frames', label: 'Hold a frame over the range', hint: "every frame of the range shows the frame named (a clean frame over a bad stretch)", icon: HoldIcon,
    placement: ['inspector', 'context'], when: () => ready() && !fr().busy, run: () => void fr().frameOp('hold') },
  { id: 'frames.op.replace', scope: 'frames', label: 'Replace the range by other frames', hint: 'the range shows the frames from the one named on', icon: Replace,
    placement: ['inspector', 'context'], when: () => ready() && !fr().busy, run: () => void fr().frameOp('replace') },
  { id: 'frames.op.slip', scope: 'frames', label: 'Slip the range', hint: 'the range shows its frames that many frames later (+) or earlier (−)', icon: ArrowRightLeft,
    placement: ['inspector', 'context'], when: () => { const s = fr().current; return ready() && !fr().busy && !!s && slipFrom(fr().range ?? [fr().frame, fr().frame], fr().opSlip, s.frames) !== null },
    run: () => { const s = fr().current; const from = s ? slipFrom(fr().range ?? [fr().frame, fr().frame], fr().opSlip, s.frames) : null; if (from !== null) void fr().frameOp('replace', from) } },
  { id: 'frames.op.drop', scope: 'frames', label: 'Drop the range and fill it', hint: 'the frames of the range made from the frames either side, blended', icon: CopyX,
    placement: ['inspector', 'context'], when: () => { const s = fr().current, r = fr().range ?? [fr().frame, fr().frame]; return ready() && !fr().busy && !!s && r[0] >= 1 && r[1] <= s.frames - 2 },
    run: () => void fr().frameOp('drop') },
  // FB3: a frame in Edit and back
  { id: 'frames.edit', scope: 'frames', label: 'Open the frame in Edit', hint: 'the frame as the list makes it now (under the paint), with the frames before and after beside it (hidden); Put back brings it here', icon: ImageUp,
    placement: ['inspector', 'context'], when: () => ready() && !fr().busy, run: () => void fr().openInEdit(fr().frame) },
  // FB4: make again here — a region over the range through a model (one job on the GPU at a time, through the queue)
  { id: 'frames.tool.region', scope: 'frames', label: 'Region', hint: 'drag a box on the frame: the region a model makes again — a box at another frame makes it move between them',
    icon: BoxSelect, keys: 'R', placement: ['toolbar'], when: ready, run: () => fr().setTool('region') },
  { id: 'frames.region.clear', scope: 'frames', label: 'Clear the region', hint: 'every box of the region goes', icon: SquareX, placement: ['inspector'], when: () => fr().regionKeys.length > 0,
    run: () => fr().clearRegion() },
  { id: 'frames.remake', scope: 'frames', label: 'Make again here', hint: 'the region of the range made again by the model picked; outside the region the frames stay exactly as they are',
    icon: Sparkles, placement: ['inspector', 'context'], when: () => ready() && !fr().busy && regionAt(fr().regionKeys, fr().frame) !== null, run: () => void fr().remake() },
  // FB5: lip-sync frame by frame — the words on the frames
  { id: 'frames.words.place', scope: 'frames', label: 'Place the words', hint: "the line's words placed on its sound by the aligner (a job in the Queue, on the CPU); a word you moved stays where you put it",
    icon: AudioLines, placement: ['inspector'], when: () => ready() && !fr().busy && fr().lipLine !== null && !fr().aligner && !fr().wordsJob, run: () => void fr().placeWords() },
  { id: 'frames.mouth.propose', scope: 'frames', label: 'Propose the mouth from the words', hint: "the mouth lane over the line's frames: each word's letters read as the chart's shapes (where the lane starts — set the frames by hand)",
    icon: WandSparkles, placement: ['inspector'], when: () => ready() && !fr().busy && !!fr().current?.lip.lines.find((x) => x.layer === fr().lipLine)?.words.length, run: () => void fr().proposeShapes() },
  { id: 'frames.mouth.earlier', scope: 'frames', label: 'Slip the mouth a frame earlier', hint: 'the whole mouth lane against the sound', icon: ChevronsLeft, placement: ['inspector'],
    when: () => ready() && !!fr().current?.lip.shapes.some(Boolean), run: () => void fr().slipShapes(-1) },
  { id: 'frames.mouth.later', scope: 'frames', label: 'Slip the mouth a frame later', hint: 'the whole mouth lane against the sound', icon: ChevronsRight, placement: ['inspector'],
    when: () => ready() && !!fr().current?.lip.shapes.some(Boolean), run: () => void fr().slipShapes(1) },
  ...SHAPES.map((m): Command => ({ id: `frames.mouth.shape.${m.key}`, scope: 'frames', label: m.label, hint: `the mouth shape ${m.label} on the range picked (else the frame shown)`, icon: Smile,
    placement: ['inspector'], when: ready, run: () => void fr().setShape(m.key) })),
  { id: 'frames.mouth.clear', scope: 'frames', label: 'No shape', hint: 'no mouth shape on the range picked (else the frame shown): the mouth is left as it is there', icon: SquareX, placement: ['inspector'],
    when: ready, run: () => void fr().setShape(null) },
  { id: 'frames.mouth.make', scope: 'frames', label: 'Make the mouth', hint: "the mouth over the range picked, inside the head's region (draw it with the Region tool), the way picked: the chart's mouths pasted, the head made again following the lane, or LatentSync from the sound",
    icon: Sparkles, placement: ['inspector', 'context'], when: () => ready() && !fr().busy && fr().lipLine !== null && regionAt(fr().regionKeys, fr().frame) !== null, run: () => void fr().makeMouth() },
  { id: 'frames.write', scope: 'frames', label: 'Write back', hint: 'the frames where they came from: a step of the Post over the layer (the stack), or a take of the layer — the same one each time', icon: Upload,
    keys: 'Ctrl+Enter', placement: ['toolbar', 'inspector'], when: () => ready() && !fr().busy, run: () => void fr().write() },
  { id: 'frames.delete', scope: 'frames', label: 'Drop the session…', hint: 'its folder goes; what it wrote back stays in Post', icon: Trash2, placement: ['inspector', 'context'], danger: true, when: () => fr().current !== null,
    run: () => void askConfirm({ title: 'Drop the session?', text: 'Its frames and its list go. What it wrote back stays in Post.', okLabel: 'Drop', danger: true }).then((yes) => { if (yes) void fr().remove() }) },
])

/** The play button's icon follows the state (the command's own is Play). */
export const PlayIcon = Play, PauseIcon = Pause
