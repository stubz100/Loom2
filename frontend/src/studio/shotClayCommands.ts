// proto05 wave 4d (D304): the commands of a shot's clay — shown in the middle, begun, taken from the keyframes again, recorded, taken away.
// What is done inside it are the 3D view's own commands (stageCommands.ts), named in the menu *Motion ▸ Clay* and *Keys* (menus.ts).
import { ArrowDownToLine, Box, Circle, Diamond, DiamondMinus, Eraser, ListRestart, SquareStack, SquareArrowOutUpRight } from 'lucide-react'
import { registerCommands, type Command } from '../frame/commands'
import { useSession } from '../store/session'
import { keyframesOf } from '../suites/stage/anim'
import { jointWord } from '../suites/stage/jointNames'
import { KEY_WAYS } from '../suites/stage/partKeys'
import { pickedJoint, useStage } from '../suites/stage/stageStore'
import { useOwnClay } from './ownClay'
import { openItsClay, recordShotClay, standingOf, takeClayOf, takeShotClayAway, useShotScene, withOwn } from './shotScene'
import { clayOf, keyframeNow, openShot, useShots } from './shotStore'

const project = () => !!useSession.getState().project?.open
const here = () => project() && !!openShot()
const free = () => here() && !openShot()!.fixed
const noShot = () => (!project() ? 'open a project first' : 'open a shot first')
const noChange = () => (here() ? 'it is finished in today’s loom2: a new version there takes it further' : noShot())
const noClay = () => (!here() ? noShot() : openShot()!.scene ? 'its clay is being opened' : 'the shot has no clay yet')
const has = () => here() && !!clayOf()
/** Of the keyframe at the playhead: what taking its clay would change. */
const taking = () => { const k = has() ? keyframeNow() : null; return k ? standingOf(clayOf(), k.id) : null }

/** The joint of a figure that is picked, and the key at the playhead that holds it. */
const picked = () => { const s = useStage.getState(); return has() && s.object(s.selected)?.kind === 'mannequin' ? pickedJoint(s) : null }
const keyedHere = () => { const s = useStage.getState(), j = picked(); return j && s.selected ? keyframesOf(s.current!).objects[s.selected]?.find((k) => k.frame === s.frame && !k.correction && (!k.holds || k.holds.includes(j))) : undefined }

const C = (c: Omit<Command, 'scope' | 'placement'> & { placement?: Command['placement'] }): Command => ({ scope: 'studio', placement: ['toolbar', 'topbar'], ...c })
registerCommands([
  C({ id: 'studio.shot.showClay', label: 'Show the clay', icon: Box, when: here, why: noShot, hint: 'who and what stands where, and how it moves; without any yet, the ways to begin it', run: () => useShots.setState({ shows: 'clay', beginning: false, graph: false }) }),
  C({ id: 'studio.shot.clay.begin', label: 'Begin its clay again…', icon: SquareStack, when: () => free() && !!openShot()!.scene && !useOwnClay.getState().busy, why: () => (free() ? noClay() : noChange()), hint: 'the clay there is now stays until another is made',
    run: () => useShots.setState({ shows: 'clay', beginning: true, graph: false }) }),
  C({ id: 'studio.shot.clay.away', label: 'Take the clay of the shot away', icon: Eraser, when: () => free() && !!openShot()!.scene, why: () => (free() ? noClay() : noChange()), hint: 'the clay of its keyframes stays theirs', run: () => void takeShotClayAway() }),
  C({ id: 'studio.shot.clay.take', label: 'Take in this keyframe’s clay', icon: ArrowDownToLine, when: () => free() && !!taking() && taking() !== 'none', why: () => (!free() ? noChange() : !has() ? noClay() : 'this keyframe has no clay yet'),
    hint: 'as it is now, at its moment, in the place of what it gave before', run: () => { const k = keyframeNow(); if (k) void takeClayOf([k.id]) } }),
  C({ id: 'studio.shot.clay.takeAll', label: 'Take in the clay of every keyframe', icon: ListRestart, when: () => free() && has() && withOwn(openShot()!).length > 0, why: () => (!free() ? noChange() : !has() ? noClay() : 'none of its keyframes has clay yet'),
    hint: 'as it is now, each at its moment; what was keyed there by hand goes', run: () => { const b = openShot(); if (b) void takeClayOf(withOwn(b)) } }),
  C({ id: 'studio.shot.clay.open', label: 'Open this keyframe’s own clay', icon: SquareArrowOutUpRight, when: () => here() && !!keyframeNow(), why: noShot, hint: 'or the ways to begin it', run: () => { const k = keyframeNow(); if (k) void openItsClay(k.id) } }),
  C({ id: 'studio.shot.clay.record', label: 'Record the clay', icon: Circle, when: () => has() && useShotScene.getState().recording === null, why: () => (has() ? 'it is being recorded' : noClay()), hint: 'as a film, through its camera, over the whole shot; no model runs', run: () => void recordShotClay() }),
  // S2c (D315, 19 §3): what a key of somebody gets, and the key of one joint taken out
  ...KEY_WAYS.map(({ way, holds, text }) => C({ id: `studio.shot.clay.keys.${way}`, label: `A key holds ${holds}`, icon: Diamond, when: has, why: noClay, hint: text, run: () => useStage.getState().setKeyHolds(way) })),
  C({ id: 'studio.shot.clay.keyOut', label: 'Take the key of the picked joint out', icon: DiamondMinus, when: () => !!keyedHere(), why: () => (!has() ? noClay() : !picked() ? 'pick a joint of somebody in the clay' : `no key at the playhead holds the ${jointWord(picked()!)}`),
    hint: 'or its part of the body, or the whole key, by what a key holds', run: () => { const s = useStage.getState(), j = picked(); if (s.selected && j) s.removeHeld(s.selected, s.frame, j) } }),
])
