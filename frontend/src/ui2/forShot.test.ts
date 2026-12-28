// D259 (proto04_UI WD2): a picture or a clip of the Bin into a shot — what a selection gives, the shot's still marked as brought from the
// Bin, and *For a shot ▸*'s entries with and without an open shot.
import { afterEach, describe, expect, it } from 'vitest'
import { useStory } from '../suites/story/storyStore'
import { useFilmClip } from './bin/filmClipStore'
import { forShotMenu, material, stillFromBin } from './forShot'

const pic = (id: string) => ({ id, kind: 'image', params: {}, trashed_at: null }) as never
const vid = (id: string, clip?: string) => ({ id, kind: 'video', params: clip ? { clip_id: clip } : {}, trashed_at: null }) as never
const labels = (m: ReturnType<typeof forShotMenu>): string[] => (m && 'items' in m ? m.items.map((x) => ('label' in x ? x.label ?? '' : '')) : [])

const shot = { id: 'shot_1', name: 'Mara waits', owner_node: 'node_1', current: 'v1',
  versions: [{ id: 'v1', state: 'open', keys: [{ id: 'key_a', frame: 12 }], takes: [], frame_asset_id: null }] }

afterEach(() => useStory.setState({ shots: [], shotId: null, shotVersionId: null } as never))

describe('material into shots (D259)', () => {
  it('takes pictures and clips loom2 made; footage without a clip and trashed things are left out', () => {
    expect(material([pic('ast_a'), vid('ast_v', 'clp_1'), vid('ast_f'), { id: 'ast_t', kind: 'image', params: {}, trashed_at: '2026' } as never]))
      .toEqual([{ kind: 'image', id: 'ast_a' }, { kind: 'clip', id: 'clp_1' }])
  })

  it("marks a still brought from the Bin, not one made for the shot", () => {
    expect(stillFromBin({ frame_asset_id: 'ast_a', takes: [{ kind: 'image', id: 'ast_a', at: '', source: 'bin' }] })).toBe(true)
    expect(stillFromBin({ frame_asset_id: 'ast_a', takes: [{ kind: 'image', id: 'ast_a', at: '', source: 'made' }] })).toBe(false)
    expect(stillFromBin({ frame_asset_id: null, takes: [] })).toBe(false)
  })

  it('offers a new shot with no shot open, and the open shot\'s still and keys with one', () => {
    expect(labels(forShotMenu([pic('ast_a')]))).toEqual(['A new shot from it'])
    expect(labels(forShotMenu([vid('ast_f')]))).toEqual(['A new shot from it…'])                // D287: a film — the sheet asks which stretch
    expect(forShotMenu([vid('ast_f'), vid('ast_g')])).toBeNull()                                // several films: one at a time
    useStory.setState({ shots: [shot], shotId: 'shot_1', shotVersionId: 'v1' } as never)
    expect(labels(forShotMenu([pic('ast_a')]))).toEqual(['The still of Mara waits', 'A picture of a key of Mara waits', 'A new shot from it, after Mara waits'])
    expect(labels(forShotMenu([vid('ast_v', 'clp_1')]))).toEqual(['The clip of Mara waits', 'A new shot from it, after Mara waits'])
  })

  it('opens the film sheet for an imported film, for the shot or a new one (D287)', () => {
    useStory.setState({ shots: [shot], shotId: 'shot_1', shotVersionId: 'v1' } as never)
    const m = forShotMenu([vid('ast_f')])
    expect(labels(m)).toEqual(['The clip of Mara waits…', 'A new shot from it, after Mara waits…'])
    const items = (m as { items: { run: () => void }[] }).items
    items[0].run()
    expect(useFilmClip.getState()).toMatchObject({ asset: 'ast_f', use: 'shot' })
    items[1].run()
    expect(useFilmClip.getState()).toMatchObject({ asset: 'ast_f', use: 'new' })
    useFilmClip.setState({ asset: null })
  })

  it('makes several shots from several things, in order', () => {
    expect(labels(forShotMenu([pic('ast_a'), pic('ast_b'), pic('ast_c')]))).toEqual(['3 shots from these, in order'])
    expect(labels(forShotMenu([pic('ast_a'), vid('ast_v', 'clp_1')]))).toEqual(['2 shots from these, in order', 'A shot from the picture only'])
  })
})
