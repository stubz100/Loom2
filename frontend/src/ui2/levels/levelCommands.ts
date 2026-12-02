// K6a (D211, proto03 16): the levels' commands (rule 3: each with a mouse home — the node's right-click, the bar, the Inspector; keys are
// accelerators). Open the shot's level from a shot node; on the Shot level: open the picked part (its double-click), render a graph's stale
// nodes, ◂ Up to the episode.
import { ArrowUpLeft, FolderOpen, Network, Play } from 'lucide-react'
import { http, unwrap } from '../../api/client'
import { registerCommands } from '../../frame/commands'
import { useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'
import { useLevel, type PartId } from './levelStore'

const lv = () => useLevel.getState()
const part = () => { const { level, picked } = lv(); return level?.nodes.find((n) => n.id === picked) ?? null }
// the shot of the Flow node picked, else the shot picked (a board row, the shot page) — K6c: every way in that the recipe graph had
const flowShot = () => { const st = useStory.getState(); return (st.nodeId ? st.flowNodes[st.nodeId]?.shot_id : null) ?? st.shotId ?? null }

/** A part opened — where it is made (K6b brings Draft and Post inside the editor). */
export async function openPart(id: PartId): Promise<void> {
  const { level, shotId } = lv()
  const n = level?.nodes.find((x) => x.id === id)
  if (!n || !shotId) return
  lv().pick(id)
  if (id === 'scene') {
    if (n.state === 'none') { useSession.getState().toast('The shot has no scene yet — make one from the header', 'info'); return }
    const { openInClay } = await import('../shots/shotsStore')
    await openInClay('scene')
  } else if (id === 'draft' || id === 'post') {
    lv().openInside(id)                                                              // K6b: inside Story — no draft yet: the starters, asked
  } else if (id === 'lines') {
    const node = n.ref.node_id
    lv().up()
    if (node) useStory.getState().selectNode(node)                                 // the Flow's Inspector shows its lines
  }                                                                                // output: picked — the Inspector shows the take
}

registerCommands([
  { id: 'story.level.openShot', scope: 'shots', label: "Open the shot's level", icon: Network, placement: ['context', 'panel'], when: () => !!flowShot(),
    hint: "the shot as its parts — Scene, Lines, Draft, Post, Output — each with what it holds and its state (double-click a shot node)",
    run: () => { const s = flowShot(); if (s) void import('./LevelCrumbs').then((m) => m.goLevel('shot', s)) } },   // from any layer: Story at the shot's level
  { id: 'story.level.up', scope: 'shots', label: 'Up', icon: ArrowUpLeft, keys: 'Backspace', placement: ['panel', 'context'], when: () => !!lv().shotId,
    hint: 'one level up — back to the episode', run: () => lv().up() },
  { id: 'story.level.open', scope: 'shots', label: 'Open', icon: FolderOpen, placement: ['panel', 'context'], when: () => !!part() && part()!.id !== 'output',
    hint: 'where the picked part is made (its double-click)', run: () => { const p = part(); if (p) void openPart(p.id) } },
  { id: 'story.level.render', scope: 'shots', label: 'Render the stale ▶', icon: Play, placement: ['panel', 'context'],
    when: () => { const p = part(); return !!p?.ref.graph_id && p.state !== 'done' && p.state !== 'running' && p.state !== 'none' },
    hint: "the picked graph's nodes not made or made from settings since changed, in order — the GPU nodes one job at a time on the queue",
    run: async () => {
      const gid = part()?.ref.graph_id
      if (!gid) return
      try { await unwrap(http.POST('/graphs/{gid}/run', { params: { path: { gid } } })); void lv().reload() }
      catch (e) { useSession.getState().toast(`Render: ${(e as { detail?: string }).detail ?? e}`, 'error') }
    } },
])
