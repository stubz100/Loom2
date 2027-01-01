// proto05 (D302): the row of runs — whose fields these are, and that a click brings all of them back.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../api/client'
import { useSession } from '../store/session'
import { DEFAULT_PANEL, useGenerate, type Panel } from '../suites/generate/generateStore'
import { asItsPicture, bringBack } from './actions'
import { fits } from './RunRow'
import { enterKind } from './kinds'
import { fieldsOf, fill, loadRuns, madeNow, picked, runItems, runNow, saysRun, useRuns, type Run } from './runs'
import { asAtFirst, changed } from './settings'
import { useStudio } from './studioStore'

const panel = (p: Partial<Panel> = {}): Panel => ({ ...structuredClone(DEFAULT_PANEL), prompt_mode: 'text', text: 'a street', refs: [], ...p })
const run = (id: string, p: Partial<Run> = {}): Run => ({ id, kind: 'picture', name: '', front: false, off: false, picture: `ast_${id}`, pictures: [`ast_${id}`], thrown: 0, last: `bat_${id}`, words: `words of ${id}`, model_id: 'flux', w: 960, h: 544, made_at: '2026-12-30T10:00:00+00:00', ...p })
const now = () => useGenerate.getState().panel
let runs: Run[] = [], made: Record<string, unknown> = {}
const json = (x: unknown) => new Response(JSON.stringify(x), { status: 200, headers: { 'content-type': 'application/json' } })
beforeEach(() => {
  runs = [run('a'), run('b', { name: 'Wet street', front: true })]; made = {}
  setBackend({ host: '127.0.0.1', port: 8766, token: 't' } as never)
  vi.stubGlobal('fetch', async (r: Request) => { const u = new URL(r.url)
    return u.pathname.endsWith('/board/runs') ? json({ runs, total: runs.length, off: 0, thrown: 0 }) : u.pathname.includes('/board/runs/') ? json(made) : json({}) })
  useSession.setState({ project: { open: true, path: 'x' } as never, toasts: [] })
  useStudio.setState({ kind: 'picture', view: 'sketches' }); useRuns.setState({ of: {}, now: {}, sheet: false, listed: null, pick: null })
  enterKind('picture'); useGenerate.setState({ panel: panel() })
})

afterEach(() => { vi.unstubAllGlobals() })

describe('whose fields these are', () => {
  it('are the same however many are made, however the seed is drawn, and whatever is done with the pictures', () => {
    const f = fieldsOf(panel())
    expect(fieldsOf(panel({ count: 9, seed: 77, count_after: { words: 'person' } as never, tier: 'custom', json_text: '{"a":1}', negative: '' }))).toBe(f)
    expect(fieldsOf(panel({ mentions: [{ name: 'Mara', group_id: 'g' }] }))).toBe(fieldsOf(panel({ mentions: [{ group_id: 'g', name: 'Mara' }] })))
    for (const other of [{ text: 'a street.' }, { steps: 30 }, { width: 1024 }, { seed_mode: 'fixed' as const }, { style_id: null }, { refs: [{ asset_id: 'x' }] }, { mentions: [{ group_id: 'g', name: 'Mara', called: 'her' }] }]) expect(fieldsOf(panel(other))).not.toBe(f)
  })
  it('do not change with the clay’s picture, which is drawn for every press', () => {
    const clay = (asset_id: string | null, turn = 0) => ({ clay: { asset_id, way: 'guide', taken: { stage_id: 's', turn } } }) as unknown as Partial<Panel>
    expect(fieldsOf(panel(clay(null)))).toBe(fieldsOf(panel(clay('ast_1')))); expect(fieldsOf(panel(clay(null)))).not.toBe(fieldsOf(panel(clay(null, 90))))
  })
  it('become the run that was just made, and nobody’s with the next word', async () => {
    madeNow([{ id: 'job_1', batch_id: 'bat_a' }], fieldsOf(now()))
    await loadRuns('picture')
    expect(runNow('picture', now())).toBe('a'); expect(picked()?.id).toBe('a')
    useGenerate.getState().set({ text: 'a street at night' }); expect(runNow('picture', now())).toBeNull()
    useGenerate.getState().set({ text: 'a street' }); expect(runNow('picture', now())).toBe('a')
  })
  it('of a run that is not listed yet wait for it', async () => {
    madeNow([{ id: 'job_9', batch_id: null }], fieldsOf(now())); await loadRuns('picture')
    expect(runNow('picture', now())).toBeNull()
    runs = [run('c', { last: 'job_9' }), ...runs]; await loadRuns('picture')
    expect(runNow('picture', now())).toBe('c')
  })
})

describe('a click on one', () => {
  const recipe = { kind: 't2i', model_id: 'flux', prompt_mode: 'text', prompt_text: 'a harbour', width: 1024, height: 768, steps: 31, guidance: 3.5, turbo: true, seeds: [0, 0, 0], refs: [{ asset_id: 'ast_ref' }], ref_max_px: 768, style_without: ['pictures'] }
  it('fills every field as it was made, and Undo brings back what stood there', async () => {
    made = { kind: 'picture', recipe, prompt_text: 'a harbour', count: 3, made_at: '' }
    useGenerate.setState({ panel: panel({ text: 'not made yet', steps: 12, seed_mode: 'fixed', seed: 5 }) })
    await loadRuns('picture'); await fill('b')
    expect(now()).toMatchObject({ text: 'a harbour', width: 1024, height: 768, steps: 31, guidance: 3.5, turbo: true, seed_mode: 'random', count: 3, refs: [{ asset_id: 'ast_ref' }], ref_max_px: 768, style_without: ['pictures'] })
    await vi.waitFor(() => expect(runNow('picture', now())).toBe('b'))
    const t = useSession.getState().toasts.at(-1)!
    expect(t.text).toBe('The fields are as it was made'); t.action!.run()
    expect(now()).toMatchObject({ text: 'not made yet', steps: 12, seed_mode: 'fixed', seed: 5 })
  })
  it('asks nothing back when the fields were a run’s own or empty', async () => {
    made = { kind: 'picture', recipe, prompt_text: null, count: 1, made_at: '' }
    useGenerate.setState({ panel: panel({ text: '' }) }); await loadRuns('picture'); await fill('a')
    expect(useSession.getState().toasts).toHaveLength(0)
    await vi.waitFor(() => expect(runNow('picture', now())).toBe('a')); await fill('b')
    expect(useSession.getState().toasts).toHaveLength(0)
  })
  it('keeps a seed that was chosen, and a seed that counts up', async () => {
    await bringBack({ ...recipe, seeds: [7, 7] }, 'picture'); expect(now()).toMatchObject({ seed_mode: 'fixed', seed: 7 })
    await bringBack({ ...recipe, seeds: [7, 8] }, 'picture'); expect(now()).toMatchObject({ seed_mode: 'increment', seed: 7 })
    await bringBack(recipe, 'picture'); expect(now().seed_mode).toBe('random')
  })
})

describe('the row', () => {
  it('shows as many as there is room for', () => { expect([fits(400, 30), fits(400, 3), fits(20, 3), fits(0, 3)]).toEqual([10, 3, 0, 0]) })
  it('says on each what it is, and lists the last ones in the menu', async () => {
    await loadRuns('picture')
    expect(saysRun(runs[1])).toMatch(/^Wet street\nwords of b\nflux · 960 × 544 · one picture · /); expect(saysRun(run('x', { pictures: [], picture: null }))).toContain('its pictures are thrown away')
    expect(runItems().flatMap((i) => ('label' in i ? [i.label] : []))).toEqual(['words of a', 'Wet street'])
  })
})

describe('the settings of a model', () => {
  it('go back to its own, and the words, the pictures, the model and the shape stay', () => {
    useGenerate.setState({ panel: panel({ steps: 12, seed_mode: 'fixed', width: 1024, refs: [{ asset_id: 'x' }] }) })
    expect(changed(now())).toBe(2); asAtFirst()
    expect(changed(now())).toBe(0); expect(now()).toMatchObject({ text: 'a street', width: 1024, refs: [{ asset_id: 'x' }] })
  })
})

describe('a place as its picture has it', () => {
  const asset = (p: object) => vi.stubGlobal('fetch', async (r: Request) => json(new URL(r.url).pathname === '/assets/ast_yard' ? { id: 'ast_yard', w: 960, h: 544, seed: 2062020804, params: { recipe: { kind: 't2i', model_id: 'dev', turbo: true, steps: 8, width: 960, height: 544, seeds: [0], prompt_text: 'a yard', prompt_mode: 'text', refs: [] } }, ...p } : {}))
  it('is made with that picture’s seed, model and shape, one at a time; the words and the basis stay, and Undo brings the rest back', async () => {
    asset({})
    useGenerate.setState({ panel: panel({ text: 'Tom in the yard', refs: [{ asset_id: 'r' }], model_id: 'klein', width: 1280, height: 720, steps: 30, count: 4 }) })
    await asItsPicture('Yard', 'ast_yard')
    expect(now()).toMatchObject({ text: 'Tom in the yard', refs: [{ asset_id: 'r' }], model_id: 'dev', width: 960, height: 544, steps: 8, seed_mode: 'fixed', seed: 2062020804, count: 1 })
    useSession.getState().toasts.at(-1)!.action!.run()
    expect(now()).toMatchObject({ text: 'Tom in the yard', model_id: 'klein', width: 1280, height: 720, steps: 30, seed_mode: 'random', count: 4 })
  })
  it('is not offered by a model that burns a picture going on from one of its own seed (D305)', async () => {
    asset({ model_id: 'q' }); const was = structuredClone(now()), caps = useSession.getState().capabilities
    useSession.setState({ capabilities: { ...caps, models: { ...caps?.models, q: { label: 'Q', inputs: { own_seed: true } } } } as never })
    try { await asItsPicture('image 1', 'ast_yard', 'image 1') } finally { useSession.setState({ capabilities: caps }) }
    expect(now()).toEqual(was); expect(useSession.getState().toasts.at(-1)!.text).toBe('Image 1 was made with Q: with the same seed the next one would burn, harder in its edges and colours')
  })
  it('needs a picture that was made from words here', async () => {
    asset({ seed: null, params: {} }); const was = structuredClone(now())
    await asItsPicture('Yard', 'ast_yard')
    expect(now()).toEqual(was); expect(useSession.getState().toasts.at(-1)!.text).toContain('has no seed')
  })
})
