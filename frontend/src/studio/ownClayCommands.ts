// proto05 wave 3 (D300): the commands of a keyframe's own clay. The tools inside it are today's Clay's (stageCommands.ts), named in the
// Clay menu (menus.ts).
import { ArrowDownToLine, Blend, Box, Eraser, Hand, Image, ImageDown, Sparkles, SquareStack, UserRound } from 'lucide-react'
import { registerCommands, type Command } from '../frame/commands'
import { useSession } from '../store/session'
import { useStage } from '../suites/stage/stageStore'
import { memberOf, useCast, versionOf } from './castStore'
import { cameraIntoBasis } from './clay'
import { askCast, castNow, placeHere } from './onPlace'
import { drawOver, inView, openKeyframe, showSide, takeAway, useOwnClay } from './ownClay'
import { show, sideNow, useStudio } from './studioStore'

const project = () => !!useSession.getState().project?.open
const noKeyframe = () => (project() ? 'open a keyframe first' : 'open a project first')
const noClay = () => (!openKeyframe() ? noKeyframe() : openKeyframe()!.arrangement ? 'show its clay first' : 'it has no clay yet')
/** Whoever or whatever of the cast is picked in the clay. */
const pickedMember = () => { const id = inView() ? useStage.getState().object(useStage.getState().selected)?.profile_id : null; return id && useCast.getState().view?.members.some((m) => m.id === id) ? id : null }

/** The picked one's version as it stands here, when a picture can be added to its basis. */
const pickedVersion = () => { const id = pickedMember(), o = id ? useStage.getState().object(useStage.getState().selected) : null, v = o ? versionOf(memberOf(id), o.version) : null; return v && !v.final ? { id: id!, version: v.id } : null }
const noPlace = () => (!inView() ? noClay() : inView()!.objects.some((o) => memberOf(o.profile_id)?.cls === 'place') ? 'pick the place in the clay first' : 'no place of the cast stands in this clay')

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
  C({ id: 'studio.ownClay.draw', label: 'Draw over it…', icon: Sparkles, placement: ['toolbar', 'context', 'topbar'], when: () => !!inView()?.cameras.length, why: noClay, hint: 'the clay as its camera sees it goes behind the next picture; its settings open at the right', run: () => void drawOver() }),
  C({ id: 'studio.ownClay.cast', label: 'Cast a picture on the place…', icon: ImageDown, placement: ['panel', 'context', 'topbar'], when: () => !!placeHere(), why: noPlace, hint: 'the keyframe’s picture onto the walls and the ground of its place; the form opens at the right', run: askCast }),
  C({ id: 'studio.ownClay.castNow', label: 'Cast it on the place', icon: ImageDown, placement: ['panel', 'topbar'], when: () => !!placeHere(), why: noPlace, hint: 'as the form of it stands; it can be undone, and taken off later', run: () => void castNow() }),
  C({ id: 'studio.ownClay.basis', label: 'As the camera sees it, into the basis', icon: ArrowDownToLine, placement: ['panel', 'context', 'topbar'], when: () => !!pickedVersion() && !!inView()?.cameras.length, why: () => (pickedMember() ? 'the look of this version is fixed: make a new version' : inView() ? 'pick somebody or something of the cast in the clay first' : noClay()),
    hint: 'the picked one alone: a place from where the camera stands in it, anybody else whole and from that side', run: () => { const x = pickedVersion(), d = inView(); if (x && d) void cameraIntoBasis(x.id, x.version, { stage_id: d.id, camera_id: useStage.getState().activeCamera()?.id ?? d.active_camera ?? null, frame: 0 }) } }),
  C({ id: 'studio.ownClay.member', label: 'Show them in the Cast', icon: UserRound, placement: ['panel', 'context', 'topbar'], when: () => !!pickedMember(), why: () => (inView() ? 'pick somebody of the cast in the clay first' : noClay()),
    run: () => { const id = pickedMember(); if (id) { useCast.getState().show(id); show('cast') } } }),
])
