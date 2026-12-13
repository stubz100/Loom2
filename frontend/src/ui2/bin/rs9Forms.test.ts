// RS9 (D197 G2; proto02 05 A13, A5): two jobs that ran at fixed values get their run forms — the Bin's Make a 3D prop (the model, the
// resolution, the faces, the seed, all sent) and a style's sample (the model, the size, the seed; the first sample at 90, later new).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../../api/client'
import { useSession } from '../../store/session'
import { sampleRun, useSampleForm } from '../../suites/story/sampleForm'
import { sampleRecipe } from '../../suites/story/styleSamples'
import { meshRecipe, meshValues, useMeshSheet } from './MeshSheet'

const posted: { url: string; body: Record<string, unknown> }[] = []
const P = (key: string, def: number, kind = 'number') => ({ key, label: key, kind, default: def })

beforeEach(() => {
  posted.length = 0
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const req = input instanceof Request ? input : new Request(String(input))
    posted.push({ url: new URL(req.url).pathname, body: await req.json() })
    return Response.json([{ id: 'job_1' }])
  }))
  setBackend({ host: '127.0.0.1', port: 1, token: 't' } as never)
  useSession.setState({ toast: vi.fn() as never, capabilities: { mesh: { model_id: 'pixal3d', seconds: 243, models: [] },
    params: { image_to_mesh: [P('resolution', 1024, 'choice'), P('faces', 50000), { ...P('seeds', 0, 'seed'), key: 'seeds' },
      ...([['texture', true, 'toggle'], ['structure_steps', 12], ['structure_cfg', 7.5], ['shape_steps', 20], ['shape_cfg', 7.5], ['detail_steps', 12], ['detail_cfg', 7.5],
  ['texture_steps', 12], ['texture_cfg', 1], ['remesh', 768], ['pad', 1.1], ['refine', 3]] as [string, number | boolean, string?][]).map(([k, d, kind]) => P(k, d as never, (kind ?? 'number') as never))] } } as never })   // D232
  useMeshSheet.setState({ asset: null, values: {}, busy: false })
  useSampleForm.setState({ byStyle: {} })
})
afterEach(() => { vi.unstubAllGlobals() })

describe('RS9: the run forms', () => {
  it("the Bin's 3D prop runs what its form shows: the declared defaults, then what the author set", async () => {
    expect(meshValues({})).toEqual({ model_id: 'pixal3d', resolution: 1024, faces: 50000, seed: 0, texture: true, structure_steps: 12, structure_cfg: 7.5, shape_steps: 20, shape_cfg: 7.5, detail_steps: 12, detail_cfg: 7.5, texture_steps: 12, texture_cfg: 1, remesh: 768, pad: 1.1, refine: 3 })
    useMeshSheet.getState().open('ast_pic')
    useMeshSheet.getState().set('resolution', 1536); useMeshSheet.getState().set('seed', 7)
    expect(await useMeshSheet.getState().queue()).toBe(true)
    expect(posted[0].url).toBe('/jobs')
    expect(posted[0].body.recipe).toEqual(meshRecipe('ast_pic', { model_id: 'pixal3d', resolution: 1536, faces: 50000, seed: 7, texture: true, structure_steps: 12, structure_cfg: 7.5, shape_steps: 20, shape_cfg: 7.5, detail_steps: 12, detail_cfg: 7.5, texture_steps: 12, texture_cfg: 1, remesh: 768, pad: 1.1, refine: 3 }))
    expect(posted[0].body.recipe).toMatchObject({ texture: true, structure_steps: 12, remesh: 768, pad: 1.1 })   // D232: the graph's own values sent
    expect(posted[0].body.recipe).toMatchObject({ kind: 'image_to_mesh', asset_id: 'ast_pic', resolution: 1536, faces: 50000, seeds: [7] })
    expect(useMeshSheet.getState().asset).toBeNull()                                 // closed; the values kept for the next one
    expect(useMeshSheet.getState().values).toEqual({ resolution: 1536, seed: 7 })
  })

  it("a style's sample: the model's size and seed 90 first, a new seed later; what the author sets runs", () => {
    const models = [{ id: 'klein', style_px: 768 }, { id: 'krea', style_px: 1024 }]
    expect(sampleRun('sty_1', models, models[0], true)).toEqual({ model: models[0], px: 768, seed: 90 })
    expect(sampleRun('sty_1', models, models[0], false).seed).toBe(0)
    useSampleForm.getState().set('sty_1', 'model_id', 'krea')
    expect(sampleRun('sty_1', models, models[0], true)).toMatchObject({ model: models[1], px: 1024 })   // the model's own size
    useSampleForm.getState().set('sty_1', 'px', 512); useSampleForm.getState().set('sty_1', 'seed', 5)
    const r = sampleRun('sty_1', models, models[0], true)
    expect(sampleRecipe('sty_1', r.model!.id, true, null, r.px, r.seed)).toMatchObject({ model_id: 'krea', width: 512, height: 512, seeds: [5] })
    expect(sampleRun('sty_2', models, models[0], true).seed).toBe(90)               // another style: its own
  })
})
