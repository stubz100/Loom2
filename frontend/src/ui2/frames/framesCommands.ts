// FB0 (D221, D222): the Frames bench's verbs — the transport, the range, the onion skin, writing back, the session dropped. Each has a
// button (D32); the keys are accelerators shown in the tooltips. The way in is Post's layer menu (Open in Frames · …, animateCommands).
import { Brush, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, Crosshair, Eraser, Layers, MousePointer2, Pause, Play, SquareX, Stamp, Trash2, Upload } from 'lucide-react'
import { registerCommands } from '../../frame/commands'
import { askConfirm } from '../../store/session'
import { useFrames } from './framesStore'

const fr = () => useFrames.getState()
const ready = () => fr().current?.state === 'ready'

registerCommands([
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
  { id: 'frames.write', scope: 'frames', label: 'Write back', hint: 'the frames where they came from: a step of the Post over the layer (the stack), or a take of the layer — the same one each time', icon: Upload,
    keys: 'Ctrl+Enter', placement: ['toolbar', 'inspector'], when: () => ready() && !fr().busy, run: () => void fr().write() },
  { id: 'frames.delete', scope: 'frames', label: 'Drop the session…', hint: 'its folder goes; what it wrote back stays in Post', icon: Trash2, placement: ['inspector', 'context'], danger: true, when: () => fr().current !== null,
    run: () => void askConfirm({ title: 'Drop the session?', text: 'Its frames and its list go. What it wrote back stays in Post.', okLabel: 'Drop', danger: true }).then((yes) => { if (yes) void fr().remove() }) },
])

/** The play button's icon follows the state (the command's own is Play). */
export const PlayIcon = Play, PauseIcon = Pause
