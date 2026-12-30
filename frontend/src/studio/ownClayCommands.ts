// proto05 wave 3 (D300): the commands of a keyframe's own clay. The tools inside it are today's Clay's (stageCommands.ts), named in the
// Clay menu (menus.ts).
import { Blend, Box, Eraser, Hand, Image, Sparkles, SquareStack, UserRound } from 'lucide-react'
import { registerCommands, type Command } from '../frame/commands'
import { useSession } from '../store/session'
import { useStage } from '../suites/stage/stageStore'
import { useCast } from './castStore'
import { drawOver, inView, openKeyframe, showSide, takeAway, useOwnClay } from './ownClay'
import { show, sideNow, useStudio } from './studioStore'

const project = () => !!useSession.getState().project?.open
const noKeyframe = () => (project() ? 'open a keyframe first' : 'open a project first')
const noClay = () => (!openKeyframe() ? noKeyframe() : openKeyframe()!.arrangement ? 'show its clay first' : 'it has no clay yet')
/** Whoever or whatever of the cast is picked in the clay. */
const pickedMember = () => { const id = inView() ? useStage.getState().object(useStage.getState().selected)?.profile_id : null; return id && useCast.getState().view?.members.some((m) => m.id === id) ? id : null }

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
  C({ id: 'studio.ownClay.member', label: 'Show them in the Cast', icon: UserRound, placement: ['panel', 'context', 'topbar'], when: () => !!pickedMember(), why: () => (inView() ? 'pick somebody of the cast in the clay first' : noClay()),
    run: () => { const id = pickedMember(); if (id) { useCast.getState().show(id); show('cast') } } }),
])
