// D142: the chip that says what Clay is opened on when it is not a shot's scene — a World version's bench, the line-up, the animation bench —
// with the way back. (D121's Shot section and stepper lived here; D263 retired Process, the last level that showed them.)
import { Film, Hammer, PersonStanding, Send, Users } from 'lucide-react'
import { CommandButton, MenuButton } from '../../frame/CommandButton'
import { markUsed, sep, type MenuItem } from '../../frame/commands'
import { st, useStage } from './stageStore'

/** D142: Clay opened for a Cast version (*Bench · Mara v1*) or on the line-up (CW5) — what it is and the way back; the line-up's verbs. */
export function BenchChip() {
  const cur = useStage((s) => s.current)
  const stages = useStage((s) => s.stages)
  if (!cur || cur.purpose === 'stage') return null
  markUsed('stage.bench.back'); markUsed('stage.lineup.send'); markUsed('stage.lineup.pose'); markUsed('clay.anim.back')
  if (cur.purpose === 'animation') return (                                                    // D182 (C2b): the animation bench
    <div className="for-chip bench-chip" data-testid="bench-chip" title="The animation bench: a figure playing the animation as its one clip; what you change on its track is saved into the animation">
      <span className="for-what"><Film size={14} /> Animation: <b>{cur.name.replace(/^Animation · /, '')}</b></span>
      <CommandButton id="clay.anim.back" text size={14} label="Back to the Library" />
    </div>
  )
  if (cur.purpose === 'bench') return (
    <div className="for-chip bench-chip" data-testid="bench-chip" title="Clay opened for a World version: its figure (or its prop) follows World; what you change here is the bench's own scene">
      <span className="for-what"><Hammer size={14} /> Bench: <b>{cur.name.replace(/^Bench · /, '')}</b></span>
      <CommandButton id="stage.bench.back" text size={14} label="Back to the Library" />
    </div>
  )
  const figures = cur.objects.filter((o) => o.kind !== 'set').length
  return (
    <div className="for-chip bench-chip" data-testid="bench-chip" title="The line-up: side by side at their sizes before 0.5 m marks — a scratch scene, made again each time">
      <span className="for-what"><Users size={14} /> Line-up · <b>{figures}</b></span>
      <MenuButton label="Pose all" text size={14} icon={PersonStanding} items={() => [{ cmd: 'stage.lineup.pose' }, sep, ...['walk', 'sit', 'wave', 'point'].map((p): MenuItem => ({ label: p, run: () => st().poseAll(p) }))]} />
      <MenuButton label="Send to a stage" text size={14} icon={Send} items={() => { const to = stages.filter((s) => s.purpose === 'stage').slice(0, 12)
        return [{ cmd: 'stage.lineup.send' }, ...(to.length ? [sep] : []), ...to.map((s): MenuItem => ({ label: s.name, run: () => void st().sendLineup(s.id) }))] }} />
      <CommandButton id="stage.bench.back" text size={14} label="Back" />
    </div>
  )
}

