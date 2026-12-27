// A link followed while a layer's records load wins over the one the layer was opened at (traced 2026-12-27: Clay opened the first one after the
// load and wrote over the new address before `hashchange` was told of it).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useSession } from '../store/session'
import { useStory } from '../suites/story/storyStore'
import { startClay, useClay } from './clay/clayStore'
import { useLayer } from './layers'
import { startWorld, useWorld } from './world/worldStore'

const go = (h: string) => history.replaceState(null, '', h)                       // the address alone: `hashchange` has not been told yet
const was = { story: useStory.getState(), clay: useClay.getState(), world: useWorld.getState() }
let stop: (() => void) | null = null
afterEach(() => { stop?.(); stop = null; useStory.setState(was.story); useClay.setState(was.clay); useWorld.setState(was.world); go('#'); vi.unstubAllGlobals() })

function loading(): () => void {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ items: [] })))
  let done = () => {}
  const p = new Promise<void>((r) => { done = r })
  useStory.setState({ loadProfiles: () => p, load: async () => undefined } as never)
  useSession.setState({ project: { open: true, path: '/p', name: 'p' } as never })
  return done
}

describe('a link followed while the records load', () => {
  it("Clay opens the newest address's shot", async () => {
    const done = loading(), openShot = vi.fn(async () => undefined)
    useLayer.setState({ layer: 'clay' }); useClay.setState({ openShot })
    go('#clay/shot/sht_1/draft'); stop = startClay()
    go('#clay/shot/sht_2'); done()
    await vi.waitFor(() => expect(openShot).toHaveBeenCalled())
    expect(openShot.mock.calls).toEqual([['sht_2', 'scene']])
  })
  it("World opens the newest address's entity", async () => {
    const done = loading(), pick = vi.fn()
    useLayer.setState({ layer: 'world' }); useWorld.setState({ pick } as never)
    go('#world/character/prf_1/v1'); stop = startWorld()
    go('#world/character/prf_2/v3'); done()
    await vi.waitFor(() => expect(pick).toHaveBeenCalled())
    expect(pick.mock.calls).toEqual([['prf_2', 'v3']])
  })
})
