// proto01_UIcast CW6 (D143): what a place's set builder says — its fit running or failed, a set changed since its bake, the faces to fill
// and how much of the set they are; D180: the picture being cleaned under its things, and the bake due again after it.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../../api/client'
import { useStory } from './storyStore'
import type { Job, Profile } from '../../api/types'
import { bakeKey, type SourceCam } from '../stage/setOverlay'
import type { PlaceSetDoc } from '../stage/placeSet'
import { messages, useSession } from '../../store/session'
import { setFaces } from '../stage/placeSet'
import { bakeBlankSet, bakeDue, bakedFresh, blankFaces, saveSet, setStatus, unseenShare, type PlaceSet } from './setBuilder'

// what draws the faces needs a browser's canvas; here it only fails or gives nothing, as each test says
const bake = vi.hoisted(() => ({ blank: vi.fn() }))
vi.mock('../stage/setBake', () => ({ bakeBlank: bake.blank, bakeSet: vi.fn(), texelOf: () => 0.01 }))

type Version = Profile['versions'][number]
const cam: SourceCam = { pos: [0.3, 1.6, 2], target: [0.1, 1.3, -3], roll: 0, focal_mm: 24, sensor_mm: 36 }
const face = (id: string, bad: number, extra: Partial<PlaceSet['faces'][number]> = {}): PlaceSet['faces'][number] => ({ id, texture_asset_id: 'ast_t', baked_asset_id: 'ast_t', coverage_asset_id: 'ast_c',
  texel_m: 0.01, seen: 1 - bad, bad, filled: false, material: '', fill_job_id: null, ...extra })
const set = (faces: PlaceSet['faces'], key: string | null = null): PlaceSet => ({ kind: 'room', sizes: { width: 5, depth: 6, height: 2.8 }, parts: {}, faces, baked_key: key, things: [], model_id: null, blocks: null, surfaces: {}, things_document_id: null, clean_job_id: null, keep_fills_key: null,
  sources: [{ asset_id: 'ast_pic', camera: cam, relief_asset_id: null, assumed: [], lens_deg: 73.7, made_at: '2026-10-25T18:00:00Z' }] })
const ver = (ps: PlaceSet | null): Version => ({ id: 'v1', anim_ref_asset_id: 'ast_pic', hero_asset_id: null, place_set: ps } as unknown as Version)
const job = (status: Job['status'], result: Record<string, unknown> = {}, created_at = '2026-10-25T18:30:00Z'): Record<string, Job> =>
  ({ j1: { id: 'j1', status, result, created_at, progress: 0.4, origin: { suite: 'story', surface: 'set_fit', ref: 'prf_k', payload: { version: 'v1' } } } as unknown as Job })

describe("a place's set builder (CW6)", () => {
  it('says what the fit is doing, and why it fitted nothing', () => {
    expect(setStatus(ver(null), {}, 'prf_k', false).text).toBe('no set yet')
    expect(setStatus(ver(null), job('running'), 'prf_k', false).text).toBe('fitting the set… 40 %')
    const no = setStatus(ver(null), job('done', { set_error: 'too little floor in the picture' }), 'prf_k', false)
    expect(no).toEqual({ text: 'not fitted: too little floor in the picture', warn: true })
    expect(setStatus(ver(set([])), {}, 'prf_k', false).text).toBe('fitted · not baked yet')
  })
  it('knows a bake made for another set or camera, and the faces still to fill', () => {
    const key = bakeKey(set([]) as PlaceSetDoc, cam)
    const fresh = set([face('floor', 0.5), face('wall_back', 0), face('ceiling', 0.3, { filled: true })], key)
    expect(bakedFresh(fresh)).toBe(true)
    expect(bakedFresh({ ...fresh, sizes: { ...fresh.sizes, depth: 7 } })).toBe(false)
    expect(setStatus(ver({ ...fresh, sizes: { ...fresh.sizes, depth: 7 } }), {}, 'prf_k', false)).toEqual({ text: 'changed since the bake', warn: true })
    expect(unseenShare(fresh)).toBeCloseTo((0.5 * 30) / (30 + 14 + 30), 3)                     // the floor's half of its 5 × 6 m; the filled ceiling counts as seen
    expect(setStatus(ver(fresh), {}, 'prf_k', false).text).toBe('1 face to fill · 20 % of the set')
    expect(setStatus(ver(set([face('floor', 0.5, { filled: true })], key)), {}, 'prf_k', false).text).toBe('baked and filled')
    expect(setStatus(ver(fresh), {}, 'prf_k', true).text).toBe('baking the faces…')
  })
  it('says the picture is being cleaned, and bakes again by itself after it (D180)', () => {
    const key = bakeKey(set([]) as PlaceSetDoc, cam)
    const baked = set([face('floor', 0.5, { filled: true })], key)
    const cleaning = job('running')
    cleaning.j1.origin = { suite: 'story', surface: 'place_things_clean', ref: 'prf_k', payload: { version: 'v1' } } as Job['origin']
    expect(setStatus(ver(baked), cleaning, 'prf_k', false).text).toBe('cleaning the set picture under its things…')
    expect(bakeDue(set([]))).toBe(true)                                                          // never baked
    expect(bakeDue(baked)).toBe(false)
    const cleaned = { ...baked, baked_key: null, keep_fills_key: key }                           // the clean landed: the bake is due, the Fills kept
    expect(bakeDue(cleaned)).toBe(true)
    expect(setStatus(ver(cleaned), {}, 'prf_k', false)).toEqual({ text: 'changed since the bake', warn: true })
  })
})

describe("K78: the set's edits one after another", () => {
  afterEach(() => vi.unstubAllGlobals())
  it("a width and a part clicked together: two saves, each on the last one's revision, the second keeping the first", async () => {
    let rev = 4
    const puts: { revision: number; sizes: Record<string, number>; parts: Record<string, boolean> }[] = []
    const prof = (ps: PlaceSet) => ({ id: 'prf_k', name: 'Quay', cls: 'place', current: 'v1', revision: rev, versions: [{ ...ver(ps), state: 'open' }] })
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = input instanceof Request ? input : null
      const body = JSON.parse(await (req ? req.text() : Promise.resolve(String(init?.body)))) as { revision: number; place_set: PlaceSet }
      puts.push({ revision: body.revision, sizes: body.place_set.sizes as Record<string, number>, parts: body.place_set.parts as Record<string, boolean> })
      if (body.revision !== rev) return Response.json({ detail: 'stale' }, { status: 409 })
      rev += 1
      return Response.json(prof(body.place_set))
    }))
    setBackend({ host: '127.0.0.1', port: 8766, token: 't' })
    useStory.setState({ profiles: [prof(set([])) as never], profileId: 'prf_k', versionId: 'v1' })
    const a = saveSet((cur) => ({ ...cur, sizes: { ...cur.sizes, width: 6 } }))
    const b = saveSet((cur) => ({ ...cur, parts: { ...cur.parts, ceiling: false } }))
    expect(await Promise.all([a, b])).toEqual([true, true])
    expect(puts.map((p) => p.revision)).toEqual([4, 5])
    expect(puts[1]).toMatchObject({ sizes: { width: 6 }, parts: { ceiling: false } })
  })
})

describe('a place laid out of blocks, in the new version', () => {
  afterEach(() => { messages.plain = false; vi.unstubAllGlobals(); useSession.setState({ toasts: [] }) })
  const laid = (more: Partial<PlaceSet> = {}): PlaceSet => ({ ...set([]), sources: [], ...more })
  it('counts as blank only a face with nothing on it: a painted one is not, nor one with a colour or a picture of its own', () => {
    messages.plain = true
    const ids = setFaces(laid() as PlaceSetDoc).map((f) => f.id), all = ids.length
    expect(all).toBeGreaterThan(3)
    expect(blankFaces(laid())).toBe(all)
    const some = laid({ faces: [face(ids[0], 0, { filled: true }), face(ids[1], 1)], surfaces: { [ids[1]]: { colour: '#a05030' }, [ids[0]]: { colour: '#a05030' } } as unknown as PlaceSet['surfaces'] })
    expect(blankFaces(some)).toBe(all - 2)                                                         // the painted one that also has a colour is counted once
    expect(setStatus(ver(some), {}, 'prf_k', false).text).toBe(`laid out of blocks; ${all - 2} faces are blank`)
    const every = laid({ surfaces: Object.fromEntries(ids.map((i) => [i, { colour: '#a05030' }])) as unknown as PlaceSet['surfaces'] })
    expect(setStatus(ver(every), {}, 'prf_k', false).text).toBe('laid out of blocks, its faces painted')
  })
  const casting = async (left: PlaceSet | null) => {                                               // the faces fail on their way; `left` is the set the server still has
    const prof = (ps: PlaceSet | null) => ({ id: 'prf_k', name: 'Quay', cls: 'place', current: 'v1', revision: 1, versions: [{ ...ver(ps), state: 'open' }] })
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(prof(left))))
    setBackend({ host: '127.0.0.1', port: 8766, token: 't' })
    useStory.setState({ profiles: [prof(laid()) as never], profileId: 'prf_k', versionId: 'v1' })
    bake.blank.mockRejectedValueOnce(new Error('no such set'))
    expect(await bakeBlankSet()).toBe(false)
    return useSession.getState().toasts.map((t) => t.text)
  }
  it('says nothing when the set was taken out while its faces were on their way, and says it when the set is still there', async () => {
    expect(await casting(null)).toEqual([])
    expect(await casting(laid())).toEqual([expect.stringContaining('no such set')])
  })
})
