import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Capabilities } from '../api/types'
import { useSession } from '../store/session'
import { DEFAULT_PANEL, panelFromRecipe, recipeFromPanel, useGenerate, type Panel } from '../suites/generate/generateStore'
import { useCast, type CastView, type Member } from './castStore'
import { behind, cannot, clayForRun, clayNow, drawAgain, drawingOf, facesGo, inHand, memberBehind, moves, nearer, noClay, notNamed, ofArrangement, saysPictures, setClay, sideways, takeFrom, turnClay, useClay, withoutFaces } from './clay'
import { followWords } from './names'
import { useStudio } from './studioStore'

const drawn = vi.hoisted(() => ({ drawClay: vi.fn(), keepClay: vi.fn() }))
vi.mock('../suites/stage/clayPicture', () => drawn)

const pic = (asset_id: string, shows: string) => ({ asset_id, shows, cut_from: null, w: 10, h: 10, state: 'here', copy_of_basis: false })
const mara = { id: 'm1', name: 'Mara', cls: 'character', current: 'v1', versions: [{ id: 'v1', label: 'raincoat', group: 'g1', final: false, chosen: true, clay: 'mesh1', has_set: false, basis: [pic('a', 'face'), pic('b', 'front'), pic('c', 'back')] }] } as unknown as Member
const walter = { id: 'm2', name: 'Walter', cls: 'character', current: 'v1', versions: [{ id: 'v1', label: 'first', group: 'g2', final: false, chosen: true, clay: null, has_set: false, basis: [] }] } as unknown as Member
const all = [mara, walter]
const P = (key: string, def: unknown) => ({ key, default: def, label: key, kind: 'number' })
const caps = { params: { clay: [P('way', 'guide'), P('sentence', null), P('say_pictures', null), P('strength', 0.85), P('ground', '#b8b8b8'), P('behind', false)] },
  models: { dev: { label: 'FLUX.2 dev · JSON', max_refs: 10, recipes: { t2i: true, i2i: true } }, plain: { label: 'Plain', max_refs: 0, recipes: { t2i: true, i2i: false } } } } as unknown as Capabilities
const now = () => useGenerate.getState().panel
const both = [{ name: 'Mara', profile_id: 'm1', turned: 'behind' as const }, { name: 'Walter', profile_id: 'm2', turned: 'front' as const }]
const from = { stage_id: 'st1', camera_id: 'c1', frame: 4 }
beforeEach(() => {
  drawn.drawClay.mockReset(); drawn.keepClay.mockReset()
  useSession.setState({ capabilities: caps, toasts: [] })
  useCast.setState({ view: { members: all, keyframes: [] } as unknown as CastView, member: 'm1', version: null })
  useGenerate.setState({ panel: { ...DEFAULT_PANEL, prompt_mode: 'text', text: '', refs: [], model_id: 'dev', width: 1280, height: 720 } as Panel, preview: null })
  useClay.setState({ mine: {}, picture: null, error: null, turned: {}, open: false, hand: 'form' }); useStudio.setState({ room: 'storyboard', view: 'sketches', beside: null, making: 'new' })
})

describe('the clay behind the next picture', () => {
  it('goes along with the recipe as declared, and leaves with one click', () => {
    behind(from)
    expect(recipeFromPanel(now()).clay).toEqual({ way: 'guide', sentence: null, say_pictures: null, strength: 0.85, ground: '#b8b8b8', behind: false, asset_id: null, taken: from, who: [] })
    noClay()
    expect('clay' in recipeFromPanel(now())).toBe(false)
  })
  it('keeps a setting for the next clay too, and only what differs from the declared ones', () => {
    behind(from); setClay({ way: 'over', strength: 0.7 })
    noClay(); behind({ member: 'm1', version: 'v1' })
    expect(clayNow()).toMatchObject({ way: 'over', strength: 0.7, taken: { member: 'm1' } })
    setClay({ way: 'guide', strength: 0.85 })
    expect(useClay.getState().mine).toEqual({})
  })
  it('says what the basis pictures show as the way needs it, or as it is set', () => {
    expect([{ way: 'guide' }, {}, { way: 'over' }, { way: 'over', say_pictures: true }, { way: 'guide', say_pictures: false }].map((c) => saysPictures(c as never))).toEqual([true, true, false, true, false])
  })
  it('is another picture from another camera, frame, ground or shape — and the same one with another sentence', () => {
    behind(from)
    const of = drawingOf(now())
    setClay({ sentence: 'like this' }); expect(drawingOf(now())).toBe(of)
    for (const change of [() => takeFrom({ camera_id: 'c2' }), () => takeFrom({ frame: 9 }), () => setClay({ ground: '#000000' }), () => useGenerate.getState().set({ width: 720 })]) { const was = drawingOf(now()); change(); expect(drawingOf(now())).not.toBe(was) }
  })
  it('is drawn at the size of the new picture, once Make is pressed', async () => {
    behind(from); setClay({ behind: true })
    drawn.drawClay.mockResolvedValue({ blob: new Blob(['x']), who: both, name: 'shop', revision: 7 }); drawn.keepClay.mockResolvedValue({ id: 'ast_clay1' })
    const over = await clayForRun({ width: 1280, height: 704 })
    expect(drawn.drawClay).toHaveBeenCalledWith(from, 1280, 704, { ground: '#b8b8b8', behind: true })
    expect(over).toMatchObject({ clay: { asset_id: 'ast_clay1', who: both, taken: { ...from, revision: 7 } } })
    expect(clayNow()!.asset_id).toBeNull()                                                                    // the next one is drawn again, from the arrangement as it is then
  })
  it('stops the run and says so when it cannot be drawn', async () => {
    behind(from); drawn.drawClay.mockRejectedValue(new Error('the arrangement has no camera'))
    expect(await clayForRun({ width: 64, height: 64 })).toBe(false)
    expect(useSession.getState().toasts.at(-1)?.text).toContain('the arrangement has no camera')
  })
  it('comes back with More like this as the very picture it was, until it is drawn again or changed', async () => {
    behind(from)
    const recipe = { ...recipeFromPanel(now()), clay: { ...clayNow()!, asset_id: 'ast_clay1', who: both }, refs: [{ asset_id: 'ast_clay1', mention: 'clay' }, { asset_id: 'x' }] }
    noClay(); useGenerate.getState().set(panelFromRecipe(recipe as never))
    expect(clayNow()).toMatchObject({ asset_id: 'ast_clay1' }); expect(now().refs.map((r) => r.asset_id)).toEqual(['x'])
    expect(await clayForRun({ width: 64, height: 64 })).toBeNull()
    setClay({ strength: 0.5 }); expect(clayNow()!.asset_id).toBe('ast_clay1')
    drawAgain(); expect(clayNow()!.asset_id).toBeNull()
  })
  it('says what a model cannot be given', () => {
    expect([cannot('guide'), cannot('over')]).toEqual([null, null])
    useGenerate.getState().set({ model_id: 'plain' })
    expect([cannot('guide'), cannot('over')]).toEqual(['Plain takes no pictures beside the words', 'Plain cannot start from a picture'])
  })
  it('starts at an arrangement’s own camera and first frame', () => {
    expect(ofArrangement({ id: 's', name: 'shop', cameras: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], camera: 'b', keyframe: 0, first: 12, last: 40, members: [] })).toEqual({ stage_id: 's', camera_id: 'b', frame: 12 })
  })
})

describe('an arrangement', () => {
  it('moves when something in it is keyed or walks a clip', () => {
    expect(moves({ keyframes: { camera: {}, objects: { a: [] } }, tracks: { a: [] } } as never)).toBe(false)
    expect(moves({ keyframes: { camera: {}, objects: { a: [{ frame: 0 }] } }, tracks: {} } as never)).toBe(true); expect(moves({ keyframes: {}, tracks: { a: [{ id: 'b' }] } } as never)).toBe(true)
  })
})

describe('who is in the clay', () => {
  it('says whom the words do not name, and whose face pictures go although they are seen from behind', () => {
    behind(from); useGenerate.getState().set({ clay: { ...clayNow()!, who: both }, text: '@Walter at the counter' }); followWords()
    expect(notNamed(now(), all).map((m) => m.name)).toEqual(['Mara']); expect(facesGo(now(), all)).toEqual([])
    useGenerate.getState().set({ text: '@Mara and @Walter' }); followWords()
    expect(notNamed(now(), all)).toEqual([])
    const f = facesGo(now(), all)
    expect(f.map((x) => [x.m.name, x.ids])).toEqual([['Mara', ['a', 'b']]])
    withoutFaces(f[0])
    expect(now().mentions!.find((m) => m.profile_id === 'm1')!.without).toEqual(['a', 'b']); expect(facesGo(now(), all)).toEqual([])
  })
})

describe('one member’s clay', () => {
  it('is turned by the buttons, in the Cast and in the form', () => {
    expect(inHand()).toBeNull()
    useStudio.setState({ view: 'cast' }); useClay.setState({ open: true })
    turnClay({ turn: 180 }); expect(inHand()!.view.turn).toBe(180)
    sideways(); expect(inHand()!.view.turn).toBe(90); sideways(); expect(inHand()!.view.turn).toBe(-90)
    nearer(1); expect(inHand()!.view.reach).toBeCloseTo(0.8); for (let i = 0; i < 20; i++) nearer(1); expect(inHand()!.view.reach).toBe(0.2)
    memberBehind()                                                                                            // … as it is turned now
    expect(clayNow()!.taken).toMatchObject({ member: 'm1', version: 'v1', view: { turn: -90, reach: 0.2 } }); expect(useStudio.getState().beside).toBe('clay')
    turnClay({ turn: 45 })                                                                                    // the form's own from here on …
    expect(clayNow()!.taken!.view!.turn).toBe(45); expect(useClay.getState().turned['m1/v1'].turn).toBe(-90)
    useClay.setState({ hand: 'cast' }); turnClay({ turn: 180 })                                               // … until the Cast's is touched again
    expect(clayNow()!.taken!.view!.turn).toBe(45); expect(useClay.getState().turned['m1/v1'].turn).toBe(180)
    useStudio.setState({ view: 'board' }); turnClay({ turn: 10 }); expect(clayNow()!.taken!.view!.turn).toBe(10)     // only the form's is in view
  })
  it('is not there for somebody without clay', () => {
    useCast.setState({ member: 'm2' }); useStudio.setState({ view: 'cast' }); useClay.setState({ open: true })
    expect(inHand()).toBeNull(); memberBehind(); expect(clayNow()).toBeNull()
  })
})
