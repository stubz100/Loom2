// PO0 (D204): Post's own verbs (rule 3: each with a mouse home) — the way back to the shot's Clay. Post's compositor verbs are Final's
// (anim.final.*, animateCommands.ts); the recipe graph's toggle is Shots' (shots.graph).
import { Shapes } from 'lucide-react'
import { registerCommands } from '../../frame/commands'
import { useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'
import '../shots/shotsCommands'

registerCommands([
  { id: 'post.toClay', scope: 'global', label: 'Clay', icon: Shapes, placement: ['panel'], when: () => !!useSession.getState().project?.open && !!useStory.getState().shot(),
    hint: "the shot's scene and its process in Clay — where its draft is made",
    run: () => { const sid = useStory.getState().shotId; if (sid) void import('../clay/clayStore').then((m) => m.useClay.getState().openShot(sid, 'process')) } },
])
