// proto05 wave 4 (D304): what can be done with a shot — made out of the picked keyframes, played, its keyframes put elsewhere in it or taken
// out, renamed, taken apart. All of it stands in the menu *Motion*; the keys hold in the Shot room only.
import { createElement } from 'react'
import { ChevronFirst, ChevronLast, Clapperboard, Eraser, Film, PenLine, Play, Plus, Redo2, Repeat, SkipBack, SkipForward, StepBack, StepForward, Undo2, Unlink } from 'lucide-react'
import { registerCommands, type Command, type IconType, type MenuItem } from '../frame/commands'
import { useSession } from '../store/session'
import * as act from './actions'
import { useBoard } from './boardStore'
import { addTo, canStep, goToShot, graphOpen, keyframeIn, keyframeNow, makeShot, openShot, renameShot, seek, setTime, shotWith, step, takeApart, takeOut, useShots, within } from './shotStore'
import { asOnBoard, atFrame, playsFrom, whyNoShot, withLength, type Pace } from './shotTime'
import { enter, useStudio } from './studioStore'

const project = () => !!useSession.getState().project?.open
const room = () => useStudio.getState().room
/** The keyframes a shot would be made of, or that would join one: those picked on the board, which the Shot room has at its foot. */
export const pickedOnBoard = (): string[] => (room() === 'shot' || (room() === 'storyboard' && useStudio.getState().view === 'board') ? useBoard.getState().picked : [])
const whyNot = (): string | null => (!project() ? 'open a project first' : whyNoShot(pickedOnBoard(), useBoard.getState().view?.board.order ?? [], within()))
/** Picked, on the board and in no shot. */
export const freePicked = (): string[] => { const w = within(); return pickedOnBoard().filter((k) => !w[k]) }
const here = () => project() && !!openShot()
const noShot = () => (!project() ? 'open a project first' : room() !== 'shot' ? 'open the Shot room first' : 'make a shot first')
const free = () => here() && !openShot()!.fixed
const noChange = () => (here() ? 'it is finished in today’s loom2: a new version there takes it further' : noShot())
/** The shot on its timeline, which the graph takes the place of: what acts on the frame there is not done unseen. */
const seen = () => here() && !graphOpen()
const unseen = 'the graph shows: go back to the keyframes, the clay or the clip first'
const noSeen = () => (here() ? unseen : noShot())
const now = () => (seen() ? keyframeNow() : null)
const several = () => (openShot()?.time.moments.length ?? 0) > 1
/** Of a keyframe on the board: the shot it stands in. */
const itsShot = () => (room() === 'storyboard' ? shotWith(act.keyframe()?.id) : null)

/** To the keyframe before or after the one that shows; back to its own beginning first. */
function toKeyframe(d: 1 | -1): void {
  const b = openShot()
  if (!b) return
  const f = useShots.getState().frame, i = atFrame(b.time, f), m = b.time.moments
  seek(d > 0 ? m[i + 1]?.frame ?? b.time.frames - 1 : f > m[i].frame ? m[i].frame : m[Math.max(0, i - 1)].frame)
}
/** Plays, or stops whatever plays; asked to go backwards while it goes forwards, it turns round. */
export function play(way: 1 | -1 = 1): void {
  const b = openShot(), s = useShots.getState()
  if (!b) return
  if (s.playing && !(way < 0 && s.way > 0)) { useShots.setState({ playing: false }); return }
  useShots.setState({ playing: true, way, frame: playsFrom(s.frame, b.time.frames, way) })
}
const PlayBack: IconType = (p) => createElement(Play, { ...p, style: { transform: 'scaleX(-1)' } })
const pace = (id: string, label: string, to: Pace, hint?: string) => C({ id: `studio.shot.pace.${id}`, label, placement: ['toolbar', 'topbar'], when: seen, why: noSeen, hint, run: () => useShots.setState({ pace: to }) })

const C = (c: Omit<Command, 'scope' | 'placement'> & { placement?: Command['placement'] }): Command => ({ scope: 'studio', placement: ['topbar'], ...c })
registerCommands([
  C({ id: 'studio.shot', label: 'Shot', icon: Film, when: project, why: () => 'open a project first', run: () => enter('shot') }),
  C({ id: 'studio.shot.make', label: 'Make a shot', icon: Clapperboard, placement: ['context', 'toolbar', 'topbar'], when: () => !whyNot(), why: whyNot, hint: 'out of the picked keyframes, each held for its seconds', run: () => void makeShot(pickedOnBoard()) }),
  C({ id: 'studio.shot.open', label: 'Open its shot', icon: Film, placement: ['context', 'topbar'], when: () => !!itsShot(), why: () => (room() === 'shot' ? 'it is open' : 'pick a keyframe that stands in a shot'), run: () => { const b = itsShot(); if (b) goToShot(b.id, act.keyframe()?.id) } }),
  C({ id: 'studio.shot.add', label: 'Add to this shot', icon: Plus, placement: ['toolbar', 'topbar'], when: () => free() && freePicked().length > 0, why: () => (free() ? 'pick keyframes in the strip that stand in no shot' : noChange()), run: () => void addTo(openShot()!.id, freePicked()) }),
  C({ id: 'studio.shot.rename', label: 'Rename the shot…', placement: ['context', 'topbar'], when: here, why: noShot, run: () => void renameShot(openShot()!) }),
  C({ id: 'studio.shot.apart', label: 'Take the shot apart', icon: Unlink, placement: ['context', 'topbar'], when: here, why: noShot, hint: 'its keyframes stay on the board', run: () => void takeApart(openShot()!) }),
  // the keyframe that shows
  C({ id: 'studio.shot.picture', label: 'Edit its picture', icon: PenLine, keys: 'Enter', placement: ['context', 'toolbar', 'topbar'], when: () => !!now(), why: noSeen, run: () => { const k = now()!; void act.openPicture(k.picture, k.id) } }),
  C({ id: 'studio.shot.out', label: 'Take the keyframe out of the shot', icon: Eraser, keys: 'Delete', placement: ['context', 'topbar'], when: () => free() && !!now() && several(), why: () => (!free() ? noChange() : graphOpen() ? unseen : 'a shot keeps at least one keyframe'), run: () => void takeOut(openShot()!, openShot()!.time.moments[atFrame(openShot()!.time, useShots.getState().frame)].keyframe) }),
  // its time
  C({ id: 'studio.shot.times', label: 'Times as on the board', placement: ['context', 'topbar'], when: free, why: noChange, hint: 'each keyframe holds for the seconds it has there', run: () => { const b = openShot()!; setTime(b, asOnBoard(b.time, (k) => keyframeIn(k)?.seconds ?? null), true) } }),
  C({ id: 'studio.shot.endHere', label: 'The shot ends here', placement: ['context', 'topbar'], when: () => free() && atFrame(openShot()!.time, useShots.getState().frame) === openShot()!.time.moments.length - 1, why: () => (free() ? 'a keyframe stands after it' : noChange()), run: () => { const b = openShot()!; setTime(b, withLength(b.time, useShots.getState().frame + 1), true) } }),
  C({ id: 'studio.shot.undo', label: 'Undo in the shot', icon: Undo2, keys: 'Ctrl+Z', placement: ['toolbar', 'topbar'], when: () => free() && !graphOpen() && canStep('back'), why: () => (!free() ? noChange() : graphOpen() ? unseen : 'nothing was changed yet'), run: () => step('back') }),
  C({ id: 'studio.shot.redo', label: 'Redo in the shot', icon: Redo2, keys: 'Ctrl+Y', alt: ['Ctrl+Shift+Z'], placement: ['toolbar', 'topbar'], when: () => free() && !graphOpen() && canStep('on'), why: () => (!free() ? noChange() : graphOpen() ? unseen : 'nothing was undone'), run: () => step('on') }),
  // playing
  C({ id: 'studio.shot.play', label: 'Play or stop', icon: Play, keys: 'Space', placement: ['toolbar', 'topbar'], when: seen, why: noSeen, run: () => play() }),
  C({ id: 'studio.shot.playBack', label: 'Play backwards, or stop', icon: PlayBack, keys: 'Shift+Space', placement: ['toolbar', 'topbar'], when: seen, why: noSeen, run: () => play(-1) }),
  pace('full', 'Full speed', 1), pace('half', 'Half speed', 0.5), pace('quarter', 'A quarter of the speed', 0.25),
  C({ id: 'studio.shot.loop', label: 'Again and again', icon: Repeat, placement: ['toolbar', 'topbar'], when: seen, why: noSeen, hint: 'it plays until it is stopped', run: () => useShots.setState({ loop: !useShots.getState().loop }) }),
  C({ id: 'studio.shot.start', label: 'To the beginning', icon: ChevronFirst, keys: 'Home', placement: ['toolbar', 'topbar'], when: seen, why: noSeen, run: () => seek(0) }),
  C({ id: 'studio.shot.end', label: 'To the end', icon: ChevronLast, keys: 'End', placement: ['toolbar', 'topbar'], when: seen, why: noSeen, run: () => seek(Infinity) }),
  C({ id: 'studio.shot.back', label: 'One frame back', icon: StepBack, keys: 'ArrowLeft', placement: ['toolbar', 'topbar'], when: seen, why: noSeen, run: () => seek(useShots.getState().frame - 1) }),
  C({ id: 'studio.shot.on', label: 'One frame on', icon: StepForward, keys: 'ArrowRight', placement: ['toolbar', 'topbar'], when: seen, why: noSeen, run: () => seek(useShots.getState().frame + 1) }),
  C({ id: 'studio.shot.keyBefore', label: 'Keyframe before', icon: SkipBack, keys: 'ArrowUp', placement: ['toolbar', 'topbar'], when: seen, why: noSeen, run: () => toKeyframe(-1) }),
  C({ id: 'studio.shot.keyAfter', label: 'Keyframe after', icon: SkipForward, keys: 'ArrowDown', placement: ['toolbar', 'topbar'], when: seen, why: noSeen, run: () => toKeyframe(1) }),
])

/** *Add to a shot ▸* on the board: every shot by its name, those beside the picked ones first. */
export function addToShotItems(): MenuItem[] {
  const ids = freePicked(), v = useShots.getState().view, order = useBoard.getState().view?.board.order ?? [], w = within()
  if (!ids.length || !v?.shots.length) return []
  const beside = new Set(ids.flatMap((k) => [order[order.indexOf(k) - 1], order[order.indexOf(k) + 1]]).map((k) => w[k]?.id).filter(Boolean))
  return [...v.shots].filter((b) => !b.fixed).sort((a, b) => Number(beside.has(b.id)) - Number(beside.has(a.id))).map((b) => ({ label: b.name, run: () => void addTo(b.id, ids) }))
}
