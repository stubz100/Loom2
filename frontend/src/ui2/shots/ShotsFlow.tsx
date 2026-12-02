// B2a (D159, proto01_UI2 11 §7): Story's Flow — the episode's level (K6c, proto03 16: the top of the node editor's path). The canvas or its
// List view (D157 Q11: the Shots board, by scene, a search, each shot's steps), the Flow played through (Story's Play), and the level's bar,
// the same bar every level has: the episode's crumb, the two views, *Add ▾* (this level's nodes and the templates), the problems, *Voice all
// lines (N)*, Validate, Play / Stop, Fit. A shot node's double-click opens its level (K6a). A stage camera is linked from its sheet.
import { CommandButton, MenuButton } from '../../frame/CommandButton'
import { runCommand } from '../../frame/commands'
import { FlowCanvas } from '../../suites/story/flow/FlowCanvas'
import { LinkStageSheet, ShotsBoard, VoiceAllButton } from '../../suites/story/ShotsBoard'
import { PlayView } from '../../suites/story/StoryParts'
import { flowView, templateItems } from '../../suites/story/storyCommands'
import { useStory } from '../../suites/story/storyStore'
import { useSession } from '../../store/session'
import type { MenuItem } from '../../frame/commands'
import { Plus } from 'lucide-react'
import { useShots } from './shotsStore'
import { useLevel } from '../levels/levelStore'
import { LevelBar, ShotLevelView } from '../levels/ShotLevelView'

const TYPES = ['start', 'shot', 'choice', 'condition', 'action', 'hub', 'jump', 'comment'] as const

/** The episode level's Add ▾: its node types (as the canvas's right-click offers them) and the shot templates, at the canvas's centre. */
const addItems = (): MenuItem[] => [...TYPES.map((t) => ({ cmd: `story.flow.add.${t}` })), ...templateItems(null, flowView.centre?.() ?? null)]

export function ShotsFlow({ paneItems }: { paneItems: MenuItem[] }) {
  const play = useStory((s) => s.play)
  const problems = useStory((s) => s.problems)
  const view = useShots((s) => s.flowView)
  const inside = useLevel((s) => s.shotId)
  const project = useSession((s) => s.project)
  if (inside && !play) return <div className="s-flow-wrap"><div className="s-flow"><ShotLevelView /></div><LinkStageSheet /></div>   // K6a: the shot's level in the editor
  return (
    <div className="s-flow-wrap">
      <LevelBar testid="shots-flow-strip" crumbs={[{ label: (project as { name?: string } | null)?.name ?? 'the episode' }]} left={<>
        <span className="segmented" role="group" aria-label="the Flow as">
          <button className={view === 'canvas' ? 'active' : ''} onClick={() => runCommand('shots.flow.canvas')} title="the Flow's nodes and their routes">Canvas</button>
          <button className={view === 'list' ? 'active' : ''} onClick={() => runCommand('shots.flow.list')} title="the shots in the Flow's order, each with its steps (the Shots board)">List</button>
        </span>
        {view === 'canvas' && !play && <MenuButton label="Add" icon={Plus} text items={addItems} />}
      </>}>
        {problems && <span className={`hint${problems.length ? ' warn' : ''}`}>{problems.length ? `${problems.length} problem${problems.length === 1 ? '' : 's'}` : 'valid'}</span>}
        <VoiceAllButton />
        <CommandButton id="story.flow.validate" />
        {play ? <CommandButton id="story.flow.stop" /> : <CommandButton id="story.flow.play" />}
        {view === 'canvas' && <CommandButton id="story.flow.fit" />}
      </LevelBar>
      <div className="s-flow">
        {play ? <PlayView /> : view === 'list' ? <div className="s-list shots-stage"><ShotsBoard /></div>
          : <FlowCanvas onOpen={(id) => void useLevel.getState().openShot(id)} paneItems={paneItems} />}{/* K6a: a shot node opens its level */}
      </div>
      <LinkStageSheet />
    </div>
  )
}
