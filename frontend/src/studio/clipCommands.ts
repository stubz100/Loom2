// proto05 wave 4b (D304): the commands of a shot's clips — a way opened, a clip made, the one the shot shows, what the middle shows.
import { Clapperboard, Columns2, Copy, Film, FileVideo, Hand, Image, ImagePlus, Images, Layers, Move3d, Pin, PinOff, SlidersHorizontal, Sparkles, Unlink, Users } from 'lucide-react'
import { registerCommands, type Command } from '../frame/commands'
import { useSession } from '../store/session'
import { useStage } from '../suites/stage/stageStore'
import { clipNow, drawNow, keepFrame, makeClip, openWay, pickedByHand, planOf, removeWay, settingsOf, stepNow, takeNow, theWay, useClips, putInShot, useShotGraph, whyNoStep } from './clipStore'
import { drawnFor, followedBy, wayOf, waysIn } from './clips'
import { fitFirst, poseFirst } from './shotScene'
import { clayOf, graphOpen, keyframeNow, openShot, useShots } from './shotStore'

const project = () => !!useSession.getState().project?.open
const here = () => project() && !!openShot()
const noShot = () => (!project() ? 'open a project first' : 'open a shot first')
const free = () => here() && !openShot()!.fixed
const noChange = () => (here() ? 'it is finished in today’s loom2: a new version there takes it further' : noShot())
const way = () => (here() ? theWay() : null)
const noWay = () => (free() ? 'pick a way to a clip first' : noChange())
const clip = () => (here() ? clipNow() : null)
const itsShots = () => !!clip() && clip() === openShot()?.clip

const C = (c: Omit<Command, 'scope' | 'placement'> & { placement?: Command['placement'] }): Command => ({ scope: 'studio', placement: ['context', 'topbar'], ...c })
registerCommands([
  C({ id: 'studio.clip.fromKeyframes', label: 'From the keyframes', icon: Images, placement: ['toolbar', 'topbar'], when: () => free() || (here() && !!way()), why: noChange, hint: 'each keyframe is held at its moment, and a model makes what happens between them', run: () => void openWay('keyframes') }),
  C({ id: 'studio.clip.fromClay', label: 'From the clay’s movement', icon: Move3d, placement: ['toolbar', 'topbar'], when: () => (free() && !!openShot()!.scene) || (here() && waysIn(useShotGraph.getState().graph).some((n) => wayOf(n, useShotGraph.getState().graph) === 'clay')),
    why: () => (free() ? 'make the shot’s clay first' : noChange()), hint: 'the camera and everybody move as they do in the shot’s clay', run: () => void openWay('clay') }),
  C({ id: 'studio.clip.drawClay', label: 'Draw the clay for it', icon: Layers, placement: ['toolbar', 'topbar'], when: () => free() && !!drawnFor(planOf(useClips.getState().node))?.owed && !useStage.getState().rendering,
    why: () => (!free() ? noChange() : drawnFor(planOf(useClips.getState().node)) ? 'it is drawn as it is now' : 'open the way that follows the clay first'), hint: 'what the model will follow, to be looked at; no model runs', run: () => void drawNow() }),
  C({ id: 'studio.clip.moveClay', label: 'Move the clay', icon: Hand, placement: ['toolbar', 'topbar'], when: () => here() && !!openShot()!.scene, why: () => (here() ? 'this shot has no clay yet' : noShot()), hint: 'its first moment, the openpose over the first keyframe, until the two stand alike', run: fitFirst }),
  C({ id: 'studio.clip.inThisPose', label: 'A picture in this pose…', icon: Sparkles, placement: ['toolbar', 'topbar'], when: () => here() && !!clayOf(), why: () => (here() ? (openShot()!.scene ? 'its clay is still being opened' : 'this shot has no clay yet') : noShot()), hint: 'the clay’s first moment behind the next picture: held to everybody’s poses by a model that can, as a guide for any other; nothing is made yet', run: () => void poseFirst() }),
  C({ id: 'studio.clip.fromOne', label: 'From one keyframe', icon: Image, placement: ['toolbar', 'topbar'], when: () => free() || (here() && !!way()), why: noChange, hint: 'it begins with one keyframe and moves by your words, to another picture if you want', run: () => void openWay('one', null, keyframeNow()?.id) }),
  C({ id: 'studio.clip.fromCast', label: 'From pictures of the cast', icon: Users, placement: ['toolbar', 'topbar'], when: () => free() || (here() && !!way()), why: noChange, hint: 'pictures of who and what is in it, and your words; no keyframe is held', run: () => void openWay('cast') }),
  C({ id: 'studio.clip.fromFilm', label: 'A film of one’s own', icon: FileVideo, placement: ['toolbar', 'topbar'], when: () => free() || (here() && !!way()), why: noChange, hint: 'as much of a film as the shot is long; no model runs', run: () => void openWay('film') }),
  C({ id: 'studio.clip.make', label: 'Make a clip', icon: Clapperboard, keys: 'Ctrl+Enter', placement: ['toolbar', 'topbar'], when: () => free() && !!way() && !stepNow() && !useClips.getState().asking && !whyNoStep(useClips.getState().node),
    why: () => (!way() || !free() ? noWay() : stepNow() ? 'another step is picked in the graph: Make this step makes that one' : whyNoStep(useClips.getState().node) ?? 'the one before is on its way to the queue'), run: () => void makeClip() }),
  C({ id: 'studio.clip.another', label: 'One more way like this', icon: Copy, when: () => free() && !!way(), why: noWay, hint: 'with the same settings, to be changed beside it', run: () => { const n = way()!; void openWay(wayOf(n, useShotGraph.getState().graph) ?? 'keyframes', n.id) } }),
  C({ id: 'studio.clip.remove', label: 'Take this way out', icon: Unlink, when: () => free() && !!way(), why: noWay, hint: 'its clips stay in the Bin', run: () => void removeWay(way()!.id) }),
  C({ id: 'studio.clip.use', label: 'Use it in the shot', icon: Pin, placement: ['context', 'toolbar', 'topbar'], when: () => free() && !!takeNow() && !(itsShots() && pickedByHand()), why: () => (!free() ? noChange() : itsShots() ? 'it is the shot’s' : 'look at a clip first'), hint: 'a newer one does not take its place', run: () => void putInShot(takeNow()) }),
  C({ id: 'studio.clip.letGo', label: 'The newest again', icon: PinOff, placement: ['context', 'toolbar', 'topbar'], when: () => free() && itsShots() && pickedByHand(), why: () => (free() ? 'no clip was picked for the shot' : noChange()), hint: 'the shot shows whichever clip of this way was made last', run: () => void putInShot(takeNow(), false) }),
  C({ id: 'studio.clip.settings', label: 'Its settings again', icon: SlidersHorizontal, placement: ['context', 'toolbar', 'topbar'], when: () => free() && !!takeNow()?.take.props, why: () => (free() ? 'look at a clip first' : noChange()), hint: 'the form filled as it was for this clip', run: () => void settingsOf(takeNow()!) }),
  C({ id: 'studio.clip.keepFrame', label: 'Keep this frame', icon: ImagePlus, placement: ['context', 'toolbar', 'topbar'], when: () => !!clip() && useShots.getState().shows === 'clip' && !graphOpen(), why: () => (clip() ? 'show the clip first' : here() ? 'there is no clip yet' : noShot()), hint: 'as a picture among the Sketches', run: () => void keepFrame() }),
  C({ id: 'studio.clip.beside', label: 'Beside what it followed', icon: Columns2, placement: ['context', 'toolbar', 'topbar'], when: () => useShots.getState().shows === 'clip' && !graphOpen() && !!followedBy(useClips.getState().clips[clip() ?? '']),
    why: () => (!clip() ? (here() ? 'there is no clip yet' : noShot()) : useShots.getState().shows !== 'clip' || graphOpen() ? 'show the clip first' : 'this clip did not follow the clay'), hint: 'the film of the clay its model was given, at the same moment', run: () => useClips.setState((s) => ({ beside: !s.beside })) }),
  C({ id: 'studio.shot.showKeyframes', label: 'Show the keyframes', icon: Images, when: here, why: noShot, run: () => useShots.setState({ shows: 'keyframes', beginning: false, graph: false }) }),
  C({ id: 'studio.shot.showClip', label: 'Show the clip', icon: Film, when: () => !!clip(), why: () => (here() ? 'there is no clip yet' : noShot()), run: () => useShots.setState({ shows: 'clip', beginning: false, graph: false }) }),
])
