// D287: Make a clip of it… — what an imported film's sheet sends: the declared defaults, the project's rate and format over them, what the
// author set over those; where the clip goes; what it says before the click.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../../api/client'
import type { Asset } from '../../api/types'
import { useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'
import { useFilmClip } from './filmClipStore'
import { filmCost, filmFrames, filmOrigin, filmRecipe, filmValues, queueFilmClip } from './filmClip'
import { pickVerbs, verbsHere } from './verbs'

const posted: Record<string, unknown>[] = []
const P = (key: string, def: unknown, kind = 'number') => ({ key, label: key, kind, default: def })
const film = { id: 'ast_f', kind: 'video', params: { imported_from: 'C:\\films\\quay.mp4' }, trashed_at: null } as unknown as Asset
const shot = { id: 'sht_1', name: 'Quay', owner_node: 'node_1', current: 'v1', versions: [{ id: 'v1', state: 'open', keys: [], takes: [] }] }

beforeEach(() => {
  posted.length = 0
  vi.stubGlobal('fetch', vi.fn(async (i: RequestInfo | URL) => { posted.push(await (i as Request).json()); return Response.json({ jobs: [{ id: 'job_1' }] }) }))
  setBackend({ host: '127.0.0.1', port: 1, token: 't' } as never)
  useSession.setState({ toast: vi.fn() as never, project: { open: true, format: { width: 1280, height: 720, fps: 25 } } as never,
    capabilities: { params: { film_clip: [P('start_s', 0), P('end_s', 0), P('fps', 24), P('size', 'own', 'choice'), P('w', 1920), P('h', 1080), P('sound', true, 'toggle')] } } as never })
  useFilmClip.setState({ asset: null, use: 'bin', stretch: { start_s: 0, end_s: 0 }, values: {}, busy: false })
})
afterEach(() => { vi.unstubAllGlobals(); useStory.setState({ shots: [], shotId: null, shotVersionId: null } as never) })

describe('a clip of a film (D287)', () => {
  it('runs what the form shows; the rate and the frame stay for the next film, the stretch does not', async () => {
    expect(filmValues()).toEqual({ start_s: 0, end_s: 0, fps: 25, size: 'own', w: 1280, h: 720, sound: true })
    const s = useFilmClip.getState()
    s.open('ast_f', 'bin'); s.set('start_s', 1.5); s.set('end_s', 3); s.set('fps', 12); s.set('sound', false)
    expect(await queueFilmClip()).toBe(true)
    expect(posted[0]).toEqual({ stage: false, recipe: { kind: 'film_clip', asset_id: 'ast_f', start_s: 1.5, end_s: 3, fps: 12, size: 'own', w: 1280, h: 720, sound: false },
      origin: { suite: 'catalogue', surface: 'film_clip', ref: 'ast_f', payload: {} } })
    expect(useFilmClip.getState().asset).toBeNull()
    s.open('ast_g', 'bin')
    expect(filmRecipe('ast_g', filmValues())).toMatchObject({ start_s: 0, end_s: 0, fps: 12, sound: false })
  })

  it('goes to the open shot, a new shot after it, or the Bin', () => {
    expect(filmOrigin('ast_f', 'new')).toMatchObject({ surface: 'film_clip', payload: { use: 'new', after: null } })
    useStory.setState({ shots: [shot], shotId: 'sht_1', shotVersionId: 'v1' } as never)
    expect(filmOrigin('ast_f', 'shot')).toEqual({ suite: 'catalogue', surface: 'for_shot', ref: 'ast_f', payload: { shot_id: 'sht_1', version: 'v1' } })
    expect(filmOrigin('ast_f', 'new')).toMatchObject({ payload: { use: 'new', after: 'node_1' } })
    expect(filmOrigin('ast_f', 'bin')).toMatchObject({ payload: {} })
  })

  it('says how many frames, the size and the room on the disk', () => {
    const v = { start_s: 1, end_s: 0, fps: 24, size: 'own', w: 1280, h: 720 }
    expect(filmFrames(v, 3)).toBe(48)
    expect(filmFrames({ ...v, end_s: 2 }, 3)).toBe(24)
    expect(filmFrames({ ...v, end_s: 9 }, 3)).toBe(48)                       // past the film's end: its end
    expect(filmFrames(v, null)).toBeNull()
    expect(filmCost(v, 48, { w: 1921, h: 1080 })).toBe('48 frames · 2.0 s · 1920×1080 · ≈ 149 MB on the disk')
    expect(filmCost({ ...v, size: 'fit' }, 48, { w: 1920, h: 1080 })).toContain('1280×720')
    expect(filmCost(v, null, null)).toBe('')
  })

  it("is the film's double-click in the drawer and its pick for a new shot", () => {
    expect(verbsHere(film, 'story').map((x) => x.label)).toEqual(['Make a clip of it…'])
    expect(pickVerbs(film).map((x) => x.id)).toEqual(['shot.new'])
    useStory.setState({ shots: [shot], shotId: 'sht_1', shotVersionId: 'v1' } as never)
    const [v] = verbsHere(film, 'stage')
    expect(v.label).toBe('A stretch of it as the clip of Quay…')
    v.run()
    expect(useFilmClip.getState()).toMatchObject({ asset: 'ast_f', use: 'shot' })
  })
})
