// PO0 (D204): Post's own verbs (rule 3: each with a mouse home) — the way back to the shot's Clay. Post's compositor verbs are Final's
// (anim.final.*, animateCommands.ts); the recipe graph's toggle is Shots' (shots.graph).
import { FileOutput, Layers, Network, Replace, Shapes, SquarePlus, Workflow } from 'lucide-react'
import { registerCommands } from '../../frame/commands'
import { useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'
import '../shots/shotsCommands'
import { composeFromGraph, makeItAGraph, takeDraftOutput, usePostView } from './postStore'
import { useComposition } from '../../suites/animate/compositionStore'

const openFinal = () => useComposition.getState().final as ({ shot_id?: string | null; from_graph?: string | null; draft_kept?: boolean } | null)

const shotOpen = () => !!useSession.getState().project?.open && !!useStory.getState().shot()

registerCommands([
  { id: 'post.toClay', scope: 'global', label: 'Clay', icon: Shapes, placement: ['panel'], when: () => !!useSession.getState().project?.open && !!useStory.getState().shot(),
    hint: "the shot's scene and its process in Clay — where its draft is made",
    run: () => { const sid = useStory.getState().shotId; if (sid) void import('../clay/clayStore').then((m) => m.useClay.getState().openShot(sid, 'process')) } },
  // K4b (proto03 14): Post's two views — the compositor, and the shot's Post graph reading the draft's output (one way, D204)
  { id: 'post.view.composition', scope: 'global', label: 'Composition', icon: Layers, placement: ['panel'], when: shotOpen,
    hint: "the shot's composition: its layers, masks, effects and the steps over everything below", run: () => usePostView.getState().setView('composition') },
  { id: 'post.view.graph', scope: 'global', label: 'Graph', icon: Network, placement: ['panel'], when: shotOpen,
    hint: "the shot's Post as nodes: the draft's output at the bottom (nothing copied — a change in Clay shows here as stale), the steps above",
    run: () => usePostView.getState().setView('graph') },
  { id: 'post.graph.new', scope: 'global', label: 'Make the Post graph', icon: SquarePlus, placement: ['panel'],
    when: () => shotOpen() && !!useStory.getState().shotVersion()?.draft_graph_id && !useStory.getState().shotVersion()?.post_graph_id,
    why: () => (useStory.getState().shotVersion()?.draft_graph_id ? null : "the shot has no draft yet — make it in Clay › Draft"),
    hint: "a Post graph reading the draft's output", run: () => void import('../clay/draftStore').then((m) => m.usePost.getState().newDraft()) },
  // K4d: the composition written from the Post graph — a layer per step, the draft at the bottom, each layer's edits kept when written again
  { id: 'post.graph.compose', scope: 'global', label: 'Write the composition', icon: FileOutput, placement: ['panel'],
    when: () => shotOpen() && !!useStory.getState().shotVersion()?.post_graph_id,
    why: () => (useStory.getState().shotVersion()?.post_graph_id ? null : 'the shot has no Post graph yet'),
    hint: "the Post graph as the shot's composition: a layer per step over the draft, nothing copied — written again, each layer's edits are kept",
    run: () => void composeFromGraph() },
  // K4e: a final made before K4 — offered, never forced; a converted one's draft layers swapped for the draft graph's output when asked
  { id: 'post.makeGraph', scope: 'global', label: 'Make it a graph…', icon: Workflow, placement: ['panel'],
    when: () => shotOpen() && !!useComposition.getState().comp && !!openFinal()?.shot_id && !openFinal()?.from_graph,
    hint: "this Post's steps as nodes of the shot's Post graph, each keeping what it made — the composition stays as it is (asks first)",
    run: () => void makeItAGraph() },
  { id: 'post.graph.useDraft', scope: 'global', label: "Use the draft graph's output…", icon: Replace, placement: ['panel'],
    when: () => shotOpen() && !!openFinal()?.draft_kept,
    hint: "the layers kept from before out, the draft graph's output in at the bottom — the steps stay (asks first)", run: () => void takeDraftOutput() },
])
