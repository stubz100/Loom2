// K6b (D211, proto03 16 §2.1): the crumbs above a graph — the episode and the shot — in front of Draft's and Post's own breadcrumb (the graph,
// its groups), wherever the editor is: in Story they walk up inside it, in Clay's Draft and Post's Graph they go to Story at that level.
import { useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'
import { useLevel } from './levelStore'

const inStory = () => location.hash.startsWith('#shots')

/** Story at the episode (the Flow) or at a shot's level — from any layer. */
export async function goLevel(to: 'episode' | 'shot', shotId?: string | null): Promise<void> {
  // the level first, the layer last: Shots' mount reads its place from the hash it writes then (a stale `/draft` sent it back inside)
  const L = useLevel
  if (to === 'shot' && shotId) {
    if (L.getState().shotId !== shotId) await L.getState().openShot(shotId)
    if (L.getState().part) L.getState().up()
  } else {
    if (L.getState().part) L.getState().up()
    if (L.getState().shotId) L.getState().up()
  }
  if (!inStory()) { const m = await import('../shots/shotsStore'); m.useShots.getState().setLevel('flow') }   // the Story layer, its Flow
}

export function AboveCrumbs() {
  const project = useSession((s) => s.project)
  const shot = useStory((s) => s.shot())
  const episode = (project as { name?: string } | null)?.name ?? 'the episode'
  return <>
    <button type="button" className="link" data-crumb="episode" title="the episode — its Flow" onClick={() => void goLevel('episode')}>{episode}</button>
    {shot && <> ▸ <button type="button" className="link" data-crumb="shot" title="the shot's level — its parts" onClick={() => void goLevel('shot', shot.id)}>{shot.name}</button></>} ▸{' '}
  </>
}
