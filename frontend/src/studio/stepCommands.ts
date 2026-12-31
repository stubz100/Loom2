// proto05 4f (D304): the commands of a shot's steps — the graph shown in the middle, a step made, looked at or taken out, a line taken out.
// Adding a step, groups and the Library are the editor's own (ui2/clay/graphCommands.ts), which says them in this version's words.
import { Clapperboard, Eraser, Maximize2, Unlink, Workflow } from 'lucide-react'
import { registerCommands, type Command } from '../frame/commands'
import { useSession } from '../store/session'
import { useStage } from '../suites/stage/stageStore'
import { nodeAt } from '../ui2/clay/draftStore'
import { nodeTarget, removable } from '../ui2/clay/graphCommands'
import { drawStep, lookAtStep, makeStep, picturesOf, removeSteps, stepNow, stepWhy, planOf, takeLineOut, useClips, useShotGraph } from './clipStore'
import { graphOpen, openShot, useShots } from './shotStore'

const here = () => !!useSession.getState().project?.open && !!openShot()
const noShot = () => (!useSession.getState().project?.open ? 'open a project first' : 'open a shot first')
const steps = () => here() && graphOpen()
const free = () => steps() && !openShot()!.fixed
const noStep = () => (!here() ? noShot() : openShot()!.graph ? 'show the graph first' : 'begin a way to a clip first')
const noChange = () => (steps() ? 'it is finished in today’s loom2: a new version there takes it further' : noStep())
const S = () => useShotGraph.getState()
const kind = () => { const n = stepNow(); return n ? S().kinds.find((k) => k.name === n.kind) : undefined }
/** The step that is picked cannot be made: why; null: a press makes it. */
const whyNotMade = (): string | null => {
  const n = stepNow()
  if (!free()) return noChange()
  if (!n) return S().selected ? 'it is a way to a clip: Make a clip makes it' : 'pick a step first'
  if (n.kind === 'scene_sequence') return openShot()!.scene ? (useStage.getState().rendering ? 'the clay is being drawn' : null) : 'make the shot’s clay first'
  if (!kind()?.gpu) return n.graph ? 'open the group and make what is in it' : 'no model runs for it: it is made along with what it feeds'
  return useClips.getState().asking ? 'the one before is on its way to the queue' : stepWhy(n, planOf(S().selected))
}
const its = () => { const t = steps() ? nodeTarget() : null; return t ? nodeAt(S().graph, t) : null }

const C = (c: Omit<Command, 'scope' | 'placement'> & { placement?: Command['placement'] }): Command => ({ scope: 'studio', placement: ['context', 'topbar'], ...c })
registerCommands([
  C({ id: 'studio.shot.showGraph', label: 'Open as a graph', icon: Workflow, placement: ['toolbar', 'topbar'], when: () => here() && !!openShot()!.graph, why: () => (here() ? 'begin a way to a clip first' : noShot()), hint: 'every step to its clips and what feeds it; the ways at the left are steps of it',
    run: () => useShots.setState({ graph: true, beginning: false, playing: false }) }),
  C({ id: 'studio.step.make', label: 'Make this step', icon: Clapperboard, keys: 'Ctrl+Enter', placement: ['context', 'toolbar', 'topbar'], when: () => !whyNotMade(), why: whyNotMade, hint: 'this one alone; what a model has to make before it is made by itself first',
    run: () => { const n = stepNow(); if (n) void (n.kind === 'scene_sequence' ? drawStep(n) : makeStep(S().selected)) } }),
  C({ id: 'studio.step.look', label: 'Look at it', icon: Maximize2, when: () => { const n = its(); return !!n && picturesOf(n).length > 0 }, why: () => (steps() ? 'pick a step that has a picture or a clip' : noStep()), hint: 'its clip plays in the middle, a picture opens large', run: () => { const t = nodeTarget(); if (t) lookAtStep(t) } }),
  C({ id: 'studio.step.unwire', label: 'Take the line out', icon: Unlink, when: () => free() && !!S().target?.edge, why: () => (free() ? 'click a line in the graph first' : noChange()), run: () => { const e = S().target?.edge; if (e) void takeLineOut(e.node, e.input) } }),
  C({ id: 'studio.step.remove', label: 'Take it out of the graph', icon: Eraser, keys: 'Delete', when: () => free() && (!!S().target?.edge || removable().length > 0), why: () => (free() ? 'pick a step or a line first' : noChange()), hint: 'what it made stays in the Bin',
    run: () => { const e = S().target?.edge; void (e ? takeLineOut(e.node, e.input) : removeSteps(removable())) } }),
])
