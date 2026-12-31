// proto05 wave 2, step 2g (D295): the look a keyframe and the next picture have, the grade over the board and where it is left off, a look's
// pictures and words, and keyframes made again in it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../api/client'
import type { Capabilities, Job } from '../api/types'
import { useSession } from '../store/session'
import { DEFAULT_PANEL, panelFromRecipe, recipeFromPanel, useGenerate } from '../suites/generate/generateStore'
import { styleFor } from '../suites/story/storyStore'
import { useBoard, type BoardView, type Keyframe } from './boardStore'
import { shown, useCast, type CastView } from './castStore'
import { asked, lookRedoSettings, madeAgain, newestOf, passOver, setLookRedo, takeRedone, useLookRedo } from './lookRedo'
import { asLayers, boardPicture, giveLook, intoLook, leavePart, lookAsMade, lookFromHere, lookItems, madeWith, nextLook, NONE, notIn, ofKeyframe, picturesWith, sameLook, savedWithGrade, setGraded, showLook, someGrade, takeLook, useLooks, withWords, type Look, type LooksView } from './looks'
import { useStudio } from './studioStore'
import { useWall } from './wallStore'

const step = (type: string, on = true) => ({ type, params: { amount: 1 }, opacity: 0.5, on })
const look = (id: string, name: string, more: Partial<Look> = {}) => ({ id, name, words: '', sentence: 'Take {pictures} for the light.', own_sentence: false, pictures: [], shown: false, loras: [], grade: [], grade_key: '', ...more }) as Look
const rain = look('s1', 'Rain', { words: 'cold rain light', pictures: [{ asset_id: 'x', w: 4, h: 3, state: 'here' }, { asset_id: 'y', w: 4, h: 3, state: 'here' }] as Look['pictures'], grade: [step('levels'), step('curves', false), step('exposure')] as Look['grade'], grade_key: 'g1' })
const ink = look('s2', 'Ink')
const at = (keyframe: string, l: string | null, made: string, redone: { picture: string; look: string | null }[] = [], made_name: string | null = null) => ({ keyframe, picture: `p${keyframe[1]}`, asked: null, look: l, made, made_name, redone })
const view = (board: string | null = 's1') => ({ board, looks: [rain, ink], keyframes: [at('k1', 's1', 'this', [{ picture: 'n2', look: 's1' }, { picture: 'n1', look: 's1' }]), at('k2', 's2', 'other', [{ picture: 'n3', look: 's1' }], 'Rain'), at('k3', null, 'without')] }) as unknown as LooksView
const kf = (id: string, l: string | null = null, graded: string[] = []) => ({ id, picture: `p${id[1]}`, look: l, graded, passed: [], cast: {}, sketches: [], revision: 1 }) as unknown as Keyframe
const board = () => ({ board: { order: ['k1', 'k2', 'k3'], chapters: [], revision: 1 }, keyframes: [kf('k1'), kf('k2', 's2'), kf('k3', NONE)], pictures: {}, aspect: 1.78 }) as unknown as BoardView
const caps = { models: {}, params: { look_redo: [{ key: 'count', kind: 'number', default: 1 }, { key: 'sentence', kind: 'text', default: 'the same picture' }, { key: 'without', kind: 'list', default: [] }] } } as unknown as Capabilities

const sent: { url: string; method: string; body: Record<string, unknown> | null }[] = []
beforeEach(() => {
  sent.length = 0
  setBackend({ host: '127.0.0.1', port: 8766, token: 't' } as never)
  vi.stubGlobal('fetch', async (r: Request) => {
    const t = r.method === 'GET' ? '' : await r.text(), url = new URL(r.url).pathname
    sent.push({ url, method: r.method, body: t ? JSON.parse(t) : null })
    return new Response(JSON.stringify(url.startsWith('/looks') ? view() : url === '/cast' ? { members: [], keyframes: [] } : useBoard.getState().view), { status: 200, headers: { 'Content-Type': 'application/json' } })
  })
  useSession.setState({ capabilities: caps, jobs: {}, toasts: [] })
  useCast.setState({ view: { members: [{ id: 'm1', current: 'v1', versions: [{ id: 'v1', basis: [] }] }], keyframes: [] } as unknown as CastView, member: 'm1', version: null, tiles: [], pick: null, onLook: null })
  useBoard.setState({ view: board(), picked: [] }); useWall.setState({ home: 'grp_s', pile: null }); useLooks.setState({ view: view(), rev: 0 })
  useStudio.setState({ room: 'storyboard', view: 'board', from: 'board', opened: null, beside: null, grade: true }); useLookRedo.setState({ mine: {}, look: null, plan: null, error: null, busy: false })
  useGenerate.setState({ panel: { ...structuredClone(DEFAULT_PANEL), prompt_mode: 'text', text: 'a quay' } })
})
afterEach(() => { vi.unstubAllGlobals() })
const k = (id: string) => useBoard.getState().view!.keyframes.find((x) => x.id === id)!

describe('which look', () => {
  it('a keyframe has: its own, none, or the board’s; one that is gone is the board’s again', () => {
    expect([ofKeyframe(k('k1'))?.id, ofKeyframe(k('k2'))?.id, ofKeyframe(k('k3'))]).toEqual(['s1', 's2', null])
    expect(ofKeyframe(kf('k9', 'gone'))?.id).toBe('s1')
    expect(ofKeyframe(k('k1'), view(null))).toBeNull()
  })
  it('the next picture gets: the open keyframe’s, else the board’s, unless another or none was picked', () => {
    expect(nextLook({})?.id).toBe('s1')
    useStudio.setState({ view: 'picture', opened: { picture: 'p2', keyframe: 'k2' } })
    expect(nextLook({})?.id).toBe('s2')
    useStudio.setState({ opened: { picture: 'p3', keyframe: 'k3' } })
    expect(nextLook({})).toBeNull()
    expect(nextLook({ style_id: 's1' })?.id).toBe('s1')
    expect(nextLook({ style_id: null })).toBeNull()
  })
  it('goes into the request, with the parts left out; today’s loom2 keeps its own way', () => {
    expect(styleFor(undefined)).toBeNull()                                                                    // no world read, and nobody from here
    const stop = lookFromHere(), recipe = () => recipeFromPanel(useGenerate.getState().panel) as unknown as { style_id?: string | null; style_without?: string[] }
    expect(recipe().style_id).toBe('s1'); expect(recipe().style_without).toBeUndefined()
    takeLook('s2'); leavePart('pictures', true); leavePart('words', true); leavePart('pictures', false)
    expect(recipe()).toMatchObject({ style_id: 's2', style_without: ['words'] })
    takeLook(null)
    expect(recipe().style_id ?? null).toBeNull(); expect(useGenerate.getState().panel.style_without).toEqual([])
    stop()
    expect(styleFor(undefined)).toBeNull()
  })
  it('comes back with More like this: the usual one goes on following, one that is gone is the usual', () => {
    const back = (id: string | null) => { useGenerate.getState().set({ style_id: id }); lookAsMade(useGenerate.getState().panel); return useGenerate.getState().panel.style_id }
    expect([back('s1'), back('s2'), back('gone'), back(null)]).toEqual([undefined, 's2', undefined, null])
  })
  it('leaves its own pictures and files out of the bar when a picture is made more of', () => {
    const p = panelFromRecipe({ kind: 't2i', model_id: 'm', prompt: { mode: 'text', text: 'a quay' }, style_id: 's1', style_without: ['words'], refs: [{ asset_id: 'mine' }, { asset_id: 'x', mention: 'Rain' }], loras: [{ model_id: 'L', strength: 1 }, { model_id: 'own', strength: 1 }], look: { name: 'Rain', loras: [{ model_id: 'L', strength: 1 }] } })
    expect(p.refs!.map((r) => r.asset_id)).toEqual(['mine'])
    expect(p.loras!.map((l) => l.model_id)).toEqual(['own'])
    expect(p.style_without).toEqual(['words'])
  })
  it('is offered on keyframes with a tick, and given to all of them', () => {
    const items = lookItems(() => ['k1', 'k2']) as { label: string; checked?: boolean; run: () => void }[]
    expect(items.map((i) => [i.label, !!i.checked])).toEqual([['The board’s: Rain', false], ['None', false], ['Ink', true]])
    giveLook(['k1', 'k2'], NONE)
    expect([k('k1').look, k('k2').look]).toEqual([NONE, NONE])
    expect(sameLook(['s1', 's1'])?.name).toBe('Rain'); expect(sameLook(['s1', null])).toBeNull(); expect(sameLook([])).toBeNull()
  })
})

describe('the grade', () => {
  it('lies over a keyframe of its look, not when it is off, in the picture already, or there is none', () => {
    const url = (id: string, on = true, l?: Look) => boardPicture(k(id), 512, view(), on, l)
    expect(url('k1')).toContain('/looks/s1/graded/p1/512?v=g1')
    for (const plain of [url('k1', false), url('k2'), url('k3')]) expect(plain).not.toContain('/graded/')
    expect(url('k3', true, rain)).toContain('/looks/s1/graded/p3/512')                                        // a look's own page shows it over all
    useBoard.setState({ view: { ...board(), keyframes: [kf('k1', null, ['p1'])] } as unknown as BoardView })
    expect(url('k1')).not.toContain('/graded/')
    expect([someGrade(), someGrade({ ...view(), looks: [ink] })]).toEqual([true, false])
  })
  it('goes into a picture as layers, the steps that are on, in their order', () => {
    expect(asLayers(rain).map((g) => [g.type, g.opacity])).toEqual([['levels', 0.5], ['exposure', 0.5]])
  })
  it('is not laid over a picture saved with it, and is again when its layers are gone', async () => {
    const graded = () => sent.filter((s) => s.method === 'PATCH').map((s) => (s.body as { changes: { graded?: string[] } }).changes.graded)
    savedWithGrade('v1', [{ id: 'lyr_1', visible: true }], 'k1')
    expect(sent).toEqual([])                                                                                  // nothing of the grade in it
    savedWithGrade('v1', [{ id: 'grp', visible: true, children: [{ id: 'grade_lyr_1', visible: true }] }, { id: 'lyr_1' }], 'k1')
    await vi.waitFor(() => expect(graded()).toEqual([['v1']]))
    savedWithGrade('v1', [{ id: 'grade_lyr_1', visible: false }], 'k1')
    await vi.waitFor(() => expect(graded()).toEqual([['v1'], []]))
    setGraded(k('k1'), true)
    await vi.waitFor(() => expect(graded().at(-1)).toEqual(['p1']))
  })
})

describe('a look', () => {
  it('shows what is being written over what the server has', () => {
    const v = withWords(view(), new Map([['s2', { words: 'pen and ink', sentence: 'Drawn like {pictures}.' }]]))
    expect(v.looks[1]).toMatchObject({ words: 'pen and ink', own_sentence: true, name: 'Ink' })
    expect(v.looks[0]).toBe(rain)
  })
  it('takes pictures in at a place, moves one that is there, and never twice', () => {
    expect(picturesWith(['a', 'b'], ['c'])).toEqual(['a', 'b', 'c'])
    expect(picturesWith(['a', 'b', 'c'], ['c'], 'a')).toEqual(['c', 'a', 'b'])
    expect(picturesWith(['a', 'b', 'c'], ['a'], 'b', true)).toEqual(['b', 'a', 'c'])
    const now = ['a', 'b']
    expect(picturesWith(now, ['a'])).toBe(now); expect(picturesWith(now, ['a'], 'a')).toBe(now)
  })
  it('two quick clicks put both in: the second starts from what the first has made of them', async () => {
    let has = ['x', 'y']
    const now = () => ({ ...view(), looks: [{ ...rain, pictures: has.map((asset_id) => ({ asset_id, w: 4, h: 3, state: 'here' })) }, ink] })
    vi.stubGlobal('fetch', async (r: Request) => {
      if (r.method === 'PATCH') { const b = JSON.parse(await r.text()); await new Promise((ok) => setTimeout(ok, 5)); has = b.pictures }
      return new Response(JSON.stringify(now()), { status: 200, headers: { 'Content-Type': 'application/json' } })
    })
    await Promise.all([intoLook(['c'], 's1'), intoLook(['d'], 's1')])
    expect(has).toEqual(['x', 'y', 'c', 'd'])
    expect(useLooks.getState().view!.looks[0].pictures.map((p) => p.asset_id)).toEqual(has)
  })
  it('stands in the Cast instead of somebody, and goes when somebody is picked', () => {
    showLook('s1')
    expect(useStudio.getState().view).toBe('cast'); expect(useCast.getState().onLook).toBe('s1'); expect(shown()).toBeNull()
    useCast.getState().show('m1')
    expect(useCast.getState().onLook).toBeNull(); expect(shown()?.m.id).toBe('m1')
  })
  it('says what a picture was made with, and which are not made with it', () => {
    const [a, b, c] = view().keyframes
    expect([madeWith(a, rain), madeWith(b, ink), madeWith(c, null), madeWith(c, rain), madeWith({ ...a, made: 'older' }, rain)]).toEqual(['', 'made with Rain', '', 'made without a look', 'made with an older Rain'])
    expect(notIn(rain)).toEqual(['k2', 'k3'])
  })
})

describe('made again in it', () => {
  it('asks for the picked keyframes in the order of the board, in the look on the screen or the one picked in the form', () => {
    expect(asked()).toBeNull()
    useBoard.setState({ picked: ['k3', 'k1'] }); setLookRedo({ count: 2 })
    expect(asked()).toEqual({ keyframes: ['k1', 'k3'], look: null, group_id: 'grp_s', settings: { count: 2, sentence: 'the same picture', without: [] } })
    useLookRedo.setState({ look: 's2' }); expect(asked()!.look).toBe('s2')
    useLookRedo.setState({ look: 'gone' }); expect(asked()!.look).toBeNull()
    showLook('s1'); useCast.setState({ tiles: ['k2'] })
    expect(asked()).toMatchObject({ keyframes: ['k2'], look: 's1' })
    setLookRedo({ count: 1 })
    expect(useLookRedo.getState().mine).toEqual({}); expect(lookRedoSettings().count).toBe(1)                 // only what is not as declared is kept
  })
  it('says which keyframe is being made again', () => {
    const job = (id: string, status: string, ref: string) => ({ id, status, origin: { surface: 'look-redo', ref } }) as unknown as Job
    expect(madeAgain({ a: job('a', 'queued', 'k1') }, 'k1')).toBe('waits to be made again')
    expect(madeAgain({ a: job('a', 'running', 'k1'), b: job('b', 'queued', 'k1') }, 'k1')).toBe('being made again · 2')
    expect(madeAgain({ a: job('a', 'done', 'k1') }, 'k1')).toBeNull()
  })
  it('puts the newest onto the board, with its look where the keyframe has another, and back again', async () => {
    const news = newestOf(['k1', 'k2', 'k3'])
    expect(news.map((n) => [n.keyframe, n.one.picture])).toEqual([['k1', 'n2'], ['k2', 'n3']])
    await takeRedone(news)
    expect(sent.filter((s) => s.method === 'PATCH').map((s) => s.body)).toEqual([{ changes: { picture: 'n2' } }, { changes: { picture: 'n3', look: null } }])     // Rain is the board's: k2 follows it
    useSession.getState().toasts.at(-1)!.action!.run()
    await vi.waitFor(() => expect(sent.filter((s) => s.method === 'PATCH').slice(2).map((s) => s.body)).toEqual([{ changes: { picture: 'p1', look: null } }, { changes: { picture: 'p2', look: 's2' } }]))
  })
  it('is not offered any more once it is passed over', async () => {
    await passOver('k1', { picture: 'n2', look: 's1' })
    expect(sent.find((s) => s.method === 'PATCH')!.body).toEqual({ changes: { passed: ['n2'] } })
  })
})
