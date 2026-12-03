// K6b (D211, proto03 16 §2.3): Draft or Post opened inside Story — the same three-way layout as Clay's Draft (Q6 c): the stack in the left
// column under the shot's header, the viewer over the node editor in the centre, the Inspector on the right; the same components on the same
// store, so a node picked here is picked in Clay's Draft and Post's Graph. The editor's breadcrumb starts at the episode (AboveCrumbs). A
// link's groups are opened once the graph is read, and the hash follows the groups opened.
import { useEffect } from 'react'
import { CommandButton } from '../../frame/CommandButton'
import { useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'
import { DraftCentre, DraftFoot, DraftProperties, DraftStack } from '../clay/DraftView'
import { Properties } from '../../frame/Properties'
import { GraphStoreCtx, setActiveGraph, useDraft, useDraftOfShot, usePost, usePostOfShot, type GraphStore } from '../clay/draftStore'
import { ShotHeader } from '../shots/ShotHeader'
import { goLevel } from './LevelCrumbs'
import { useLevel, type Inside } from './levelStore'
import { LevelBar } from './ShotLevelView'

function Bench({ part, gid, store }: { part: Inside; gid: string | null; store: GraphStore }) {
  const graph = store((s) => s.graph)
  const path = store((s) => s.path)
  const project = useSession((s) => s.project)
  const shot = useStory((s) => s.shot())
  useEffect(() => { setActiveGraph(store); return () => setActiveGraph(useDraft) }, [store])   // the commands act on the graph on screen
  useEffect(() => {                                                                 // a link's groups, once the graph is read
    const pend = useLevel.getState().pendingGroups
    if (!graph || !pend.length) return
    useLevel.setState({ pendingGroups: [] })
    for (const g of pend) store.getState().openGroup(g)
  }, [graph, store])
  useEffect(() => { if (graph) useLevel.getState().groupsMoved(path) }, [graph, path])
  const label = part === 'post' ? 'Post' : 'Draft'
  const bar = <LevelBar crumbs={[{ label: (project as { name?: string } | null)?.name ?? 'the episode', go: () => void goLevel('episode') },
    { label: shot?.name ?? '…', go: () => useLevel.getState().up() }, { label }]}><CommandButton id="story.level.up" text label="◂ Up" /></LevelBar>
  return (
    <GraphStoreCtx.Provider value={store}>
      <section className="w-left" data-testid="story-inside" data-part={part}><ShotHeader />
        <div className="w-panel">{gid ? <DraftStack />
          : part === 'draft' ? <div className="w-empty" data-testid="story-draft-none">No draft yet — make one: <CommandButton id="clay.draft.new.onePass" text /><CommandButton id="clay.draft.new.fromStill" text /><CommandButton id="clay.draft.new.fromSketch" text /><CommandButton id="clay.draft.new.layered" text /><CommandButton id="clay.draft.new" text /></div>
          : <div className="w-empty" data-testid="story-post-none">No Post graph yet <CommandButton id="post.graph.new" text /></div>}</div>
        {gid && <DraftFoot />}</section>
      <section className="w-centre">{gid ? <DraftCentre /> : <div className="lv-level">{bar}<div className="w-empty">No {label.toLowerCase()} yet</div></div>}</section>
      {gid ? <DraftProperties place={`story.${part}`} /> : <Properties place={`story.${part}`} tabs={[]} />}
    </GraphStoreCtx.Provider>
  )
}

function DraftInside() { const gid = useDraftOfShot(); return <Bench part="draft" gid={gid} store={useDraft} /> }
function PostInside() { const gid = usePostOfShot(); return <Bench part="post" gid={gid} store={usePost} /> }

export default function InsideBench({ part }: { part: Inside }) {
  return part === 'post' ? <PostInside /> : <DraftInside />
}
