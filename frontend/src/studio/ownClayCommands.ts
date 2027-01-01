// proto05 wave 3 (D300): the commands of a keyframe's own clay. The tools inside it are today's Clay's (stageCommands.ts), named in the
// Clay menu (menus.ts).
import { ArrowDownToLine, Blend, Box, BrickWall, ChartSpline, Eraser, FoldVertical, Hand, Image, ImageDown, PencilLine, PersonStanding, Sparkles, SquareStack, UserRound } from 'lucide-react'
import { registerCommands, type Command } from '../frame/commands'
import { useSession } from '../store/session'
import { isCalm } from '../suites/stage/calm'
import { useStage } from '../suites/stage/stageStore'
import { memberOf, useCast, versionOf } from './castStore'
import { cameraIntoBasis } from './clay'
import { clipNow } from './clipStore'
import { askCast, castNow, placeHere } from './onPlace'
import { drawnHere, drawOver, inView, openKeyframe, POSES, showPoses, showSide, takeAway, useOwnClay } from './ownClay'
import { drawMoment } from './shotScene'
import { clayOpen } from './shotStore'
import { show, sideNow, useStudio } from './studioStore'

const project = () => !!useSession.getState().project?.open
const noKeyframe = () => (project() ? 'open a keyframe first' : 'open a project first')
const noClay = () => (useStudio.getState().room === 'shot' ? 'show the clay of the shot first' : !openKeyframe() ? noKeyframe() : openKeyframe()!.arrangement ? 'show its clay first' : 'it has no clay yet')
/** The clay of a shot is shown, and the shot has a clip. */
const theClip = () => clayOpen() && !!clipNow()
/** Whoever or whatever of the cast is picked in the clay. */
const pickedMember = () => { const id = inView() ? useStage.getState().object(useStage.getState().selected)?.profile_id : null; return id && useCast.getState().view?.members.some((m) => m.id === id) ? id : null }

/** The picked one's version as it stands here, when a picture can be added to its basis. */
const pickedVersion = () => { const id = pickedMember(), o = id ? useStage.getState().object(useStage.getState().selected) : null, v = o ? versionOf(memberOf(id), o.version) : null; return v && !v.final ? { id: id!, version: v.id } : null }
const noPlace = () => (!inView() ? noClay() : inView()!.objects.some((o) => memberOf(o.profile_id)?.cls === 'place') ? 'pick the place in the clay first' : 'no place of the cast stands in this clay')

/** S3c: the figure its calm curves are about: the picked one, in a shot's clay (a keyframe's stands still). */
export const pickedFigure = () => { const s = useStage.getState(), o = inView() && clayOpen() ? s.object(s.selected) : undefined; return o?.kind === 'mannequin' ? o : undefined }
const noFigure = () => (!inView() ? noClay() : clayOpen() ? 'pick somebody in the clay first' : 'nobody moves in a keyframe’s clay: open the clay of a shot')

/** The place whose walls it is about: the picked one, else the first that stands here. */
export const withWalls = () => { const all = inView()?.objects.filter((o) => o.kind === 'set' && !!o.place_set) ?? []; return all.find((o) => o.id === useStage.getState().selected) ?? all[0] }

const C = (c: Omit<Command, 'scope' | 'placement'> & { placement?: Command['placement'] }): Command => ({ scope: 'studio', placement: ['toolbar', 'topbar'], ...c })
registerCommands([
  C({ id: 'studio.side.picture', label: 'Picture', icon: Image, when: () => !!openKeyframe(), why: noKeyframe, run: () => showSide('picture') }),
  C({ id: 'studio.side.clay', label: 'Clay', icon: Box, when: () => !!openKeyframe(), why: noKeyframe, hint: 'who and what stands where in this keyframe, and its camera', run: () => showSide('clay') }),
  C({ id: 'studio.side.both', label: 'Both', icon: Blend, when: () => !!openKeyframe(), why: noKeyframe, hint: 'the picture laid over what the clay’s camera sees', run: () => showSide('both') }),
  C({ id: 'studio.ownClay.begin', label: 'Begin again, or copy another…', icon: SquareStack, when: () => !!openKeyframe()?.arrangement, why: noClay, hint: 'the ways to begin; the clay there is now stays until another is made',
    run: () => { if (sideNow() === 'picture') showSide('clay'); useStudio.getState().set({ beginning: true }) } }),
  C({ id: 'studio.ownClay.remove', label: 'Take its clay away', icon: Eraser, when: () => !!openKeyframe()?.arrangement, why: noClay, run: () => void takeAway() }),
  C({ id: 'studio.ownClay.steer', label: 'Move the camera with the mouse', icon: Hand, placement: ['toolbar', 'context', 'topbar'], when: () => !!inView(), why: noClay, hint: 'while you look through it: drag to go around, right-drag to slide, wheel to go closer, Ctrl-drag to turn it where it stands',
    run: () => { const on = !useOwnClay.getState().steer; useOwnClay.setState({ steer: on }); if (on) useStage.getState().setView('camera') } }),
  C({ id: 'studio.ownClay.poses', label: 'Openpose', icon: PersonStanding, when: () => !!inView(), why: noClay, hint: 'everybody as the coloured lines and dots a model follows, live at the playhead', run: () => showPoses(!useOwnClay.getState().poses) }),
  ...POSES.map(([how, label]) => C({ id: `studio.ownClay.poses.${how}`, label: `Openpose ${label}`, when: () => !!inView() && ((how !== 'picture' && how !== 'clip') || !!inView()!.cameras.length) && (how !== 'clip' || theClip()), why: () => (how === 'clip' && inView() ? (clayOpen() ? 'there is no clip of this shot yet' : 'a keyframe has no clip: show the clay of a shot') : noClay()),
    hint: how === 'alone' ? 'as a model gets it' : how === 'picture' ? 'the keyframe’s own, as its framing shows it, looked at through the camera' : how === 'clip' ? 'the clip you look at, at the playhead: where somebody in it stands otherwise than the clay, one sees it' : undefined, run: () => showPoses(true, how) })),
  C({ id: 'studio.ownClay.walls', label: 'Walls seen from behind are left out', icon: BrickWall, placement: ['context', 'topbar'], when: () => !!withWalls(), why: () => (inView() ? 'no place with walls stands in this clay' : noClay()), hint: 'as a wall is taken out of a film set: a camera outside looks into the room, and so do you',
    run: () => { const o = withWalls(); if (o) useStage.getState().updateObject(o.id, { walls_open: !o.walls_open }) } }),
  C({ id: 'studio.ownClay.calm', label: 'Calm curves', icon: ChartSpline, placement: ['context', 'topbar'], when: () => !!pickedFigure(), why: noFigure, hint: 'their joints go where their curves go, told as up and down, forward and back, twist; off: the shortest turn from key to key. At the keys they stand the same either way',
    run: () => { const o = pickedFigure(); if (o) useStage.getState().setCurves(o.id, { calm: !isCalm(o) }) } }),
  C({ id: 'studio.ownClay.limits', label: 'Handles stop at the limits', icon: FoldVertical, placement: ['topbar'], when: () => isCalm(pickedFigure()), why: () => (pickedFigure() ? 'switch their calm curves on first' : noFigure()), hint: 'a handle pulled in the curves stops where the joint does: the thin lines in its row, which can be pulled too',
    run: () => { const o = pickedFigure(); if (o) useStage.getState().setCurves(o.id, { stop: !o.curves?.stop }) } }),
  C({ id: 'studio.ownClay.draw', label: 'Draw over it…', icon: Sparkles, placement: ['toolbar', 'context', 'topbar'], when: () => !!inView()?.cameras.length, why: noClay, hint: 'the clay as its camera sees it goes behind the next picture; its settings open at the right', run: () => void (clayOpen() ? drawMoment() : drawOver()) }),
  C({ id: 'studio.ownClay.lines', label: 'A picture from what is drawn…', icon: PencilLine, when: () => !!inView()?.cameras.length && drawnHere(), why: () => (inView() ? 'draw over the clay by hand first' : noClay()), hint: 'only the lines drawn over the clay by hand go behind the next picture, black on white; its settings open at the right',
    run: () => void (clayOpen() ? drawMoment('lines') : drawOver('lines')) }),
  C({ id: 'studio.ownClay.cast', label: 'Cast a picture on the place…', icon: ImageDown, placement: ['panel', 'context', 'topbar'], when: () => !!placeHere(), why: noPlace, hint: 'the keyframe’s picture onto the walls and the ground of its place; the form opens at the right', run: askCast }),
  C({ id: 'studio.ownClay.castNow', label: 'Cast it on the place', icon: ImageDown, placement: ['panel', 'topbar'], when: () => !!placeHere(), why: noPlace, hint: 'as the form of it stands; it can be undone, and taken off later', run: () => void castNow() }),
  C({ id: 'studio.ownClay.basis', label: 'As the camera sees it, into the basis', icon: ArrowDownToLine, placement: ['panel', 'context', 'topbar'], when: () => !!pickedVersion() && !!inView()?.cameras.length, why: () => (pickedMember() ? 'the look of this version is fixed: make a new version' : inView() ? 'pick somebody or something of the cast in the clay first' : noClay()),
    hint: 'the picked one alone: a place from where the camera stands in it, anybody else whole and from that side', run: () => { const x = pickedVersion(), d = inView(); if (x && d) void cameraIntoBasis(x.id, x.version, { stage_id: d.id, camera_id: useStage.getState().activeCamera()?.id ?? d.active_camera ?? null, frame: 0 }) } }),
  C({ id: 'studio.ownClay.member', label: 'Show them in the Cast', icon: UserRound, placement: ['panel', 'context', 'topbar'], when: () => !!pickedMember(), why: () => (inView() ? 'pick somebody of the cast in the clay first' : noClay()),
    run: () => { const id = pickedMember(); if (id) { useCast.getState().show(id); show('cast') } } }),
])
