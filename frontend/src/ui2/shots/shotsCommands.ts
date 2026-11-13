// U4 (D157, proto01_UI2 04 §8): Shots' commands (rule 3: every action a command with a mouse home; keys are accelerators). They act on the
// shot the header shows (the Story store's selection) and the level the rail shows.
import { Box, Clapperboard, GitBranch, List, MonitorPlay, Play, Plus, SquarePlus, Text, Workflow } from 'lucide-react'
import { registerCommands } from '../../frame/commands'
import { useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'
import { rescene } from './scene'
import { newShot, useShots, type ShotLevel } from './shotsStore'

const open = () => !!useSession.getState().project?.open
const shot = () => useStory.getState().shot()
const level = (id: ShotLevel) => () => useShots.getState().setLevel(id)

registerCommands([
  // B2a (D159, 11 §7): the Flow's two views; the shot's recipe graph over its level (Animate's Graph)
  { id: 'shots.flow.canvas', scope: 'shots', label: 'The Flow as a canvas', icon: GitBranch, placement: ['strip'], when: open, run: () => useShots.getState().setFlowView('canvas') },
  { id: 'shots.flow.list', scope: 'shots', label: 'The Flow as a list', icon: List, placement: ['strip'], hint: "the shots in the Flow's order with their steps, by sequence, searched (the Shots board)", when: open,
    run: () => useShots.getState().setFlowView('list') },
  { id: 'shots.graph', scope: 'shots', label: 'Graph', icon: Workflow, placement: ['rail'], hint: "the shot's recipe — what it is made of, what is stale; a node opens where it is made",
    when: () => !!shot(), run: () => { const s = useSession.getState(); s.setUi({ graph: !s.ui.graph }) } },   // RS4: on Clay's rail, over Process and Final
  { id: 'shots.level.flow', scope: 'shots', label: 'Flow', icon: GitBranch, placement: ['rail'], when: open, run: level('flow'), hint: 'the story\'s graph — its shots, lines and choices' },
  // RS5 (D197, proto02 01 §6): Shots is the overview — the shot is made on Clay's bench; the old levels open it there in that mode
  { id: 'shots.openInClay', scope: 'shots', label: 'Open in Clay ▸', icon: Box, placement: ['panel', 'context'], when: () => !!shot(),
    hint: "the shot on Clay's bench — its scene, its process, its final (in the mode last used)",
    run: () => { const s = shot(); if (s) void import('../clay/clayStore').then((m) => m.useClay.getState().openShot(s.id)) } },
  { id: 'shots.level.clay', scope: 'shots', label: 'Clay', icon: Box, placement: ['panel'], when: () => !!shot(), run: level('clay'), hint: "the shot's scene on Clay's bench, through its camera" },
  { id: 'shots.level.performance', scope: 'shots', label: 'Process', icon: Clapperboard, placement: ['panel'], when: () => !!shot(), run: level('performance'), hint: "the shot's Process on Clay's bench" },
  { id: 'shots.level.final', scope: 'shots', label: 'Final', icon: MonitorPlay, placement: ['panel'], when: () => !!shot(), run: level('final'), hint: "the shot's Final on Clay's bench" },
  // 04 §2.1: the header's scene menu (the same scene as the shot before is the menu's own entry: it names that shot)
  { id: 'shots.scene.new', scope: 'shots', label: 'New scene', icon: SquarePlus, placement: ['panel'], when: () => useStory.getState().shotVersion()?.state === 'open',
    hint: "a scene and a stage of this shot's own — its place's set when the shot has a place, else an empty stage",
    run: () => void rescene('new').then((ok) => { if (ok) useShots.getState().reopen() }) },
  { id: 'shots.words.toggle', scope: 'shots', label: 'Show the words', icon: Text, placement: ['panel'], when: () => !!shot(),
    hint: "what the shot's pictures are told, part by part, with where each part comes from", run: () => useShots.getState().toggleWords() },
  { id: 'shots.toPerformance', scope: 'shots', label: 'To Performance ▸', icon: Clapperboard, placement: ['panel'], when: () => !!shot(), run: level('performance') },
  { id: 'shots.performOwed', scope: 'shots', label: 'Perform the owed layers ▶', icon: Clapperboard, placement: ['panel'], when: () => !!useShots.getState().owed?.queued,
    hint: "the shot's final's plate, every character layer not performed yet and their face work (D164: the face pass for a small head, lip-sync for a speaking character), queued in turn (one GPU job at a time)",
    run: () => { const o = useShots.getState().owed; if (!o) return
      void import('../../suites/stage/finalShot').then(({ useFinals }) => useFinals.getState().performOwed(o.fid)) } },
  { id: 'shots.toFinal', scope: 'shots', label: 'To Final ▸', icon: MonitorPlay, placement: ['panel'], when: () => !!shot(), run: level('final') },
  // C4 (04 §4.4): the storyboard plays — each card's current picture in order, the animatic cut before Episode has anything
  { id: 'shots.board.play', scope: 'shots', label: 'Play the storyboard', icon: Play, placement: ['strip', 'context'], when: () => open() && !useShots.getState().playing,
    hint: "every card's current picture in order — the final where there is one, else the performance, else the animatic — for the shot's length",
    run: () => useShots.getState().setPlaying(true) },
  { id: 'shots.board.stop', scope: 'shots', label: 'Stop', icon: Play, placement: ['strip'], when: () => useShots.getState().playing, run: () => useShots.getState().setPlaying(false) },
  // G12 (04 §7): a new shot after the open one
  { id: 'shots.new.scene', scope: 'shots', label: 'New shot', icon: SquarePlus, placement: ['strip', 'context'], when: open,
    hint: 'a Shot after this one, and its scene — the place\'s set when the shot before has a place (RS3: a shot is its scene)',
    run: () => void newShot('new') },
  { id: 'shots.new.same', scope: 'shots', label: 'Another angle', icon: Plus, placement: ['strip', 'context'],
    when: () => { const v = useStory.getState().shotVersion(); return open() && !!v?.stage_id && !!v.camera_id },
    hint: 'a new shot on a copy of this shot\'s scene — its blocking and its camera; a later edit of either does not reach the other (RS3)',
    run: () => void newShot('same') },
])
