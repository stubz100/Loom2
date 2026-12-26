// PW2c (D273, D269): a block's faces painted from words — which faces, at what size, what a model can run, what becomes of a face's marker
import { describe, expect, it } from 'vitest'
import type { Job, StageDoc } from '../../api/types'
import openapi from '../../api/openapi.json'
import { facePx, facesToPaint, marked, PAINT_FIELDS, PAINT_OWN, runnable, settledPaints, type SurfacePaint } from './paint'
import { SURFACE_START, surfaceOf, type Surface } from './surface'

const job = (status: string, surface?: Surface) => ({ status, result: surface ? { surface } : {} }) as unknown as Job
const objs = (surfaces: Record<string, Surface>) => [{ id: 'b', kind: 'prop', name: 'Bench', surfaces }] as unknown as StageDoc['objects']

describe('painting faces from words (PW2c)', () => {
  it("names a face by its own words, else all its faces'", () => {
    expect(facesToPaint({ top: 'worn oak' })).toEqual([{ face: 'top', words: 'worn oak' }])
    const all = facesToPaint({ all: 'black iron', top: 'worn oak', left: '  ' })
    expect(all.length).toBe(6)
    expect(all.find((x) => x.face === 'top')!.words).toBe('worn oak')
    expect(all.find((x) => x.face === 'left')!.words).toBe('black iron')
    expect(facesToPaint({})).toEqual([])
  })

  it('sizes a face by its texel, within 64 to 2048', () => {
    expect(facePx(1.6, 0.5, 0.004)).toEqual({ px: [400, 125], texel: 0.004 })
    expect(facePx(20, 10, 0.004).px).toEqual([2048, 1024])
    expect(facePx(1, 0.02, 0.01).px).toEqual([100, 64])
  })

  it('has a control for every setting the server declares (D269)', () => {
    const schemas = (openapi as unknown as { components: { schemas: Record<string, { properties: object }> } }).components.schemas
    const declared = Object.keys(schemas[Object.keys(schemas).find((k) => /^SurfacePaint(-|$)/.test(k))!].properties)
    expect([...PAINT_FIELDS, ...PAINT_OWN].sort()).toEqual(declared.sort())
  })

  it('sends an encoder, its place and references only where the model takes them', () => {
    const p = { te_id: 'enc_b', te_device: 'cpu', refs: [{ asset_id: 'a' }, { asset_id: 'b' }] } as unknown as SurfacePaint
    const caps = { te_options: [{ id: 'enc_a', default: true, gguf: true }, { id: 'enc_b', gguf: false }], max_refs: 1 }
    expect(runnable(p, caps)).toMatchObject({ te_id: 'enc_b', te_device: 'cpu', refs: [{ asset_id: 'a' }] })
    expect(runnable({ ...p, te_id: 'other' }, caps)).toMatchObject({ te_id: null, te_device: null })
    expect(runnable(p, undefined).refs).toEqual([])
  })

  it('keeps what a face shows until its paint lands, and lets a stopped one go', () => {
    const blue = { ...SURFACE_START, colour: '#0000ff' }
    const m = marked({ all: blue, front: { ...blue, colour: '#112233' } }, { top: 'j1', front: 'j2' })
    expect(surfaceOf(m, 'top')).toBe(m.all)                                        // a first paint hides nothing under it
    expect(m.front.colour).toBe('#112233')
    const done = { ...SURFACE_START, kind: 'painted' as const, asset_id: 'ast_oak', words: 'worn oak' }
    const waiting = objs(m)
    expect(settledPaints(waiting, { j1: job('running') })).toBe(waiting)           // nothing over: the same objects
    const s = settledPaints(waiting, { j1: job('done', done), j2: job('cancelled') })[0].surfaces!
    expect(s.top.asset_id).toBe('ast_oak')
    expect(s.front).toMatchObject({ colour: '#112233', paint_job_id: null })
    expect(settledPaints(waiting, { j1: job('failed') })[0].surfaces!.top).toBeUndefined()
  })
})
