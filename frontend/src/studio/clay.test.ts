import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Capabilities } from '../api/types'
import { useSession } from '../store/session'
import { DEFAULT_PANEL, panelFromRecipe, recipeFromPanel, useGenerate, type Panel } from '../suites/generate/generateStore'
import { useCast, type CastView, type Member } from './castStore'
import { behind, cameraIntoBasis, cannot, clayForRun, clayNow, drawAgain, drawingOf, givenAs, showOf, sentenceOf, linesIn, inHand, memberBehind, moves, nearer, noClay, notNamed, ofArrangement, onlyTheir, saysPictures, setClay, roundFrom, sideIntoBasis, sideways, sizeFor, standThere, takeFrom, turnClay, seenFrom, useClay } from './clay'
import { followWords } from './names'
import { useStudio } from './studioStore'

const drawn = vi.hoisted(() => ({ drawClay: vi.fn(), keepClay: vi.fn(), arrangement: vi.fn(), cameraOf: vi.fn(), cameraIn: vi.fn(), cameraView: vi.fn((c: { pos: number[] }) => ({ x: c.pos[0], mm: 35 })) }))
vi.mock('../suites/stage/clayPicture', () => drawn)

const pic = (asset_id: string, shows: string) => ({ asset_id, shows, cut_from: null, w: 10, h: 10, state: 'here', copy_of_basis: false })
const mara = { id: 'm1', name: 'Mara', cls: 'character', current: 'v1', versions: [{ id: 'v1', label: 'raincoat', group: 'g1', final: false, chosen: true, clay: 'mesh1', has_set: false, basis: [pic('a', 'face'), pic('b', 'front'), pic('c', 'back')] }] } as unknown as Member
const walter = { id: 'm2', name: 'Walter', cls: 'character', current: 'v1', versions: [{ id: 'v1', label: 'first', group: 'g2', final: false, chosen: true, clay: null, has_set: false, basis: [] }] } as unknown as Member
const all = [mara, walter]
const P = (key: string, def: unknown) => ({ key, default: def, label: key, kind: 'number' })
const caps = { params: { clay: [P('way', 'guide'), P('sentence', null), P('say_pictures', null), P('strength', 0.85), P('ground', '#b8b8b8'), P('behind', false), P('hold', 0.8), P('hold_until', 1)] },
  clay_holds: { depth: { hold: 0.8, hold_until: 1 }, pose: { hold: 0.8, hold_until: 1 }, lines: { hold: 0.6, hold_until: 0.5 } },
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
    expect(recipeFromPanel(now()).clay).toEqual({ way: 'guide', sentence: null, say_pictures: null, strength: 0.85, hold: 0.8, hold_until: 1, ground: '#b8b8b8', behind: false, asset_id: null, taken: from, who: [] })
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
  it('holds the picture by its depth, its poses or its lines, and shows the clay itself for the other ways (D307)', async () => {
    behind(from); showOf('lines'); setClay({ way: 'held' })
    expect([clayNow()!.shows, givenAs(clayNow()!), sentenceOf(clayNow()!), saysPictures(clayNow()!)]).toEqual(['lines', 'held to its lines', 'held', true])       // what is drawn by hand can hold it too
    setClay({ way: 'guide' }); showOf('clay'); const was = drawingOf(now()); setClay({ way: 'held', hold: 0.6 })
    expect(clayNow()).toMatchObject({ way: 'held', shows: 'depth', hold: 0.6, asset_id: null }); expect(drawingOf(now())).not.toBe(was)
    showOf('pose'); behind({ member: 'm1', version: 'v1' }); expect(clayNow()).toMatchObject({ way: 'held', shows: 'pose', hold: 0.6 })                              // another clay is held the same way …
    behind(from); showOf('lines'); behind({ member: 'm1', version: 'v1' }); expect(clayNow()!.shows).toBe('depth')                                                     // … but nothing is drawn over that one
    drawn.drawClay.mockResolvedValue({ blob: new Blob(['x']), who: both, name: 'shop', revision: 1 }); drawn.keepClay.mockResolvedValue({ id: 'ast_d' })
    expect(await clayForRun({ width: 1280, height: 704 })).toMatchObject({ clay: { way: 'held', shows: 'depth', asset_id: 'ast_d' } })
    expect(drawn.drawClay.mock.calls[0][3]).toMatchObject({ shows: 'depth' }); expect(drawn.keepClay.mock.calls[0][2]).toMatchObject({ shows: 'depth' })
    setClay({ way: 'over' }); expect([clayNow()!.shows, givenAs(clayNow()!)]).toEqual(['clay', 'painted over'])
    noClay(); setClay({ way: 'held' }); behind(from); expect(clayNow()!.shows).toBe('depth')                                                                          // set before a clay was picked
    // the very picture an earlier one was made with is the clay itself: held, its depth has to be drawn
    noClay(); setClay({ way: 'guide' }); behind(from); useGenerate.getState().set({ clay: { ...clayNow()!, asset_id: 'ast_old' } })
    setClay({ way: 'over' }); expect(clayNow()!.asset_id).toBe('ast_old'); setClay({ way: 'held' }); expect(clayNow()!.asset_id).toBeNull()
  })
  it('begins to hold as strongly as what holds it needs, lines by hand less than its depth, unless the author set it (D307)', () => {
    const held = () => { const c = clayNow()!; return [c.shows, c.hold, c.hold_until] }
    behind(from); setClay({ way: 'held' }); expect(held()).toEqual(['depth', 0.8, 1])
    showOf('lines'); expect(held()).toEqual(['lines', 0.6, 0.5]); expect(useClay.getState().mine).toEqual({ way: 'held' })             // a beginning, not something the author set
    behind({ ...from, frame: 9 }); expect(held()).toEqual(['lines', 0.6, 0.5])
    behind({ member: 'm1', version: 'v1' }); expect(held()).toEqual(['depth', 0.8, 1])                                                    // no lines are drawn over that one
    showOf('lines'); setClay({ hold: 0.8 }); expect(held()).toEqual(['lines', 0.8, 0.5]); showOf('pose'); expect(held()).toEqual(['pose', 0.8, 1])
    showOf('lines'); expect(held()).toEqual(['lines', 0.8, 0.5]); setClay({ hold: 0.6 }); expect(useClay.getState().mine).toEqual({ way: 'held' })
    noClay(); setClay({ way: 'guide' }); behind(from); showOf('lines'); setClay({ way: 'held' }); expect(held()).toEqual(['lines', 0.6, 0.5])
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
  it('goes along with what is drawn over it by hand, or that alone: another picture, and another sentence', async () => {
    behind(from); setClay({ sentence: 'Mine.' })
    const line = (frame: number) => ({ id: 'l', name: 'Layer', colour: '#fff', shown: true, keys: [{ frame, strokes: [{ points: [[0, 0, 0], [1, 0, 0]], width: 3, colour: '' }] }] })
    const scene = (at: number) => useClay.setState({ arrangements: [{ id: 'st1', name: 'Shop', keyframe: 1, cameras: [], camera: 'c1', first: 0, last: 9, members: [], sketch: [line(at)] }] })
    scene(5); expect(linesIn(clayNow())).toBe(false)                                          // drawn later than the moment it is taken at
    scene(3); expect(linesIn(clayNow())).toBe(true)
    const was = drawingOf(now())
    showOf('clay'); expect(clayNow()!.sentence).toBe('Mine.')                                 // as it was: nothing of the author's goes
    showOf('lines')
    expect([clayNow()!.shows, clayNow()!.sentence, sentenceOf(clayNow()!), drawingOf(now()) === was]).toEqual(['lines', null, 'lines', false])
    expect(sentenceOf({ way: 'over', shows: 'lines' })).toBe('over')
    // with the clay it is called what the picked model needs it called
    const caps = useSession.getState().capabilities, of = (called: string) => { useSession.setState({ capabilities: { ...caps, models: { m1: { inputs: { clay_drawn: called } } } } as never }); return sentenceOf({ way: 'guide', shows: 'both' }, { ...now(), model_id: 'm1' }) }
    expect([of('outline'), of('lines')]).toEqual(['both_outline', 'both']); useSession.setState({ capabilities: caps })
    drawn.drawClay.mockResolvedValue({ blob: new Blob(), who: [], name: 'Shop', revision: 2 }); drawn.keepClay.mockResolvedValue({ id: 'ast_l' })
    expect((await clayForRun({ width: 1280, height: 720 })) as unknown).toMatchObject({ clay: { asset_id: 'ast_l', shows: 'lines', who: [] } })
    expect(drawn.drawClay.mock.calls[0][3]).toMatchObject({ shows: 'lines' })
    behind({ ...from, frame: 7 }); expect(clayNow()!.shows).toBe('lines')                     // another moment of it
    behind({ member: 'm1', version: 'v1' }); expect(clayNow()!.shows).toBeUndefined()          // another clay: nothing is drawn over that
  })
  it('says what a model cannot be given', () => {
    expect([cannot('guide'), cannot('over')]).toEqual([null, null]); expect(cannot('held')).toBe('FLUX.2 dev has no control model that holds a picture')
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
  const said = (text: string) => { useGenerate.getState().set({ text }); followWords() }, without = () => now().mentions!.find((m) => m.profile_id === 'm1')!.without
  const seen = (who: unknown[]) => { behind(from); useGenerate.getState().set({ clay: { ...clayNow()!, who: who as never } }) }
  it('says whom the words do not name, and which basis pictures show another side of those they do', () => {
    seen(both); said('@Walter at the counter')
    expect(notNamed(now(), all).map((m) => m.name)).toEqual(['Mara']); expect(seenFrom(now(), all).map((x) => [x.m.name, x.go, x.lacks])).toEqual([['Walter', [], true]])     // he has no basis picture at all
    said('@Mara and @Walter')
    expect(notNamed(now(), all)).toEqual([])
    const [x, ...rest] = seenFrom(now(), all)
    expect(rest.map((y) => y.m.name)).toEqual(['Walter']); expect([x.m.name, x.side, x.go.map((b) => b.asset_id), x.out, x.lacks]).toEqual(['Mara', 'behind', ['a', 'b'], [], false])
    onlyTheir(x)
    expect(without()).toEqual(['a', 'b'])
    expect(seenFrom(now(), [mara]).map((y) => [y.go.length, y.out.map((b) => b.asset_id)])).toEqual([[0, ['a', 'b']]])
    onlyTheir(x, true); expect(without()).toBeUndefined()
  })
  it('offers a picture of the side nobody has taken yet, from their own clay just as the camera sees it', async () => {
    seen([{ name: 'Mara', profile_id: 'm1', turned: 'side', turn: -84, tilt: 12 }]); said('@Mara by the shelf')
    const [x] = seenFrom(now(), all)
    expect([x.go.length, x.lacks, x.view]).toEqual([3, true, { turn: -84, tilt: 12, reach: 1 }])
    const setBasis = vi.fn().mockResolvedValue(true), was = useCast.getState().setBasis
    useCast.setState({ setBasis }); drawn.drawClay.mockResolvedValue({}); drawn.keepClay.mockResolvedValue({ id: 'ast_side' })
    await sideIntoBasis(x)
    expect(drawn.drawClay.mock.calls[0][0]).toEqual({ member: 'm1', version: 'v1', view: { turn: -84, tilt: 12, reach: 1 } })
    expect(setBasis.mock.calls[0][2].at(-1)).toEqual({ asset_id: 'ast_side', shows: 'side', cut_from: null })
    expect(useClay.getState().turned['m1/v1'].turn).toBe(-84)
    useSession.getState().toasts.at(-1)!.action!.run()
    expect(setBasis.mock.calls[1][2].map((b: { asset_id: string }) => b.asset_id)).toEqual(mara.versions[0].basis.map((b) => b.asset_id))
    useCast.setState({ setBasis: was })
  })
  it('says it of somebody who faces the camera too, whose picture from behind goes along; and the clay of one alone lacks nothing', () => {
    seen([{ name: 'Mara', profile_id: 'm1', turned: 'front' }]); said('@Mara')
    expect(seenFrom(now(), all).map((x) => [x.go.map((b) => b.asset_id), x.lacks])).toEqual([[['c'], false]])
    behind({ member: 'm1', version: 'v1' }); useGenerate.getState().set({ clay: { ...clayNow()!, who: [{ name: 'Mara', profile_id: 'm1', turned: 'side' }] } })
    expect(seenFrom(now(), all)[0].lacks).toBe(false)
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

describe('a basis picture as a camera sees them', () => {
  const yard = { id: 'p1', name: 'Yard', cls: 'place', current: 'v1', versions: [{ id: 'v1', label: 'first', group: 'g3', final: false, chosen: true, clay: null, has_set: true, basis: [pic('y', '')] }] } as unknown as Member
  const cup = { id: 'p2', name: 'Cup', cls: 'prop', current: 'v1', versions: [{ id: 'v1', label: 'first', group: 'g4', final: true, chosen: true, clay: 'mesh2', has_set: false, basis: [] }] } as unknown as Member
  const camera = { id: 'c1', name: 'Camera', pos: [0, 1.6, 6], target: [0, 1, 0], roll: 0, focal_mm: 35, sensor_mm: 36 }
  const doc = { id: 'st1', size: { w: 1280, h: 720 }, objects: [{ id: 's', profile_id: 'p1', version: 'v1' }, { id: 'f', profile_id: 'm1', version: 'v1' }, { id: 'c', profile_id: 'p2', version: 'v1' }], cameras: [camera] }
  let sent: { asset_id: string; shows: string }[] | null = null
  beforeEach(() => {
    sent = null
    useCast.setState({ view: { members: [...all, yard, cup], keyframes: [] } as unknown as CastView, setBasis: async (_m, _v, b) => { sent = b as never; return true } })
    drawn.arrangement.mockResolvedValue(doc); drawn.cameraOf.mockReturnValue(camera); drawn.cameraIn.mockReturnValue({ ...camera, pos: [2, 1.6, 1] }); drawn.keepClay.mockResolvedValue({ id: 'new' })
    drawn.drawClay.mockResolvedValue({ blob: new Blob(['x']), who: [{ name: 'Mara', profile_id: 'm1', turned: 'behind', turn: 170, tilt: 8 }], name: 'x', revision: 3 })
  })
  it('takes a place from where the camera stands in it, in the shape of the picture', async () => {
    await cameraIntoBasis('p1', 'v1', from)
    expect(drawn.drawClay).toHaveBeenCalledExactlyOnceWith({ member: 'p1', version: 'v1', view: { x: 2, mm: 35 } }, 1360, 768, { ground: '#b8b8b8', behind: false }, null)
    expect(sent).toEqual([{ asset_id: 'y', shows: '', cut_from: null }, { asset_id: 'new', shows: '', cut_from: null }])
    expect(useSession.getState().toasts.at(-1)).toMatchObject({ text: 'One more basis picture of Yard' })
  })
  it('takes anybody else whole, from the side it sees', async () => {
    await cameraIntoBasis('m1', 'v1', from)
    expect(drawn.drawClay.mock.calls.at(-1)!.slice(0, 3)).toEqual([{ member: 'm1', version: 'v1', view: { turn: 170, tilt: 8, reach: 1 } }, 832, 1024])
    expect(sent!.at(-1)).toEqual({ asset_id: 'new', shows: 'back', cut_from: null })
  })
  it('leaves a version alone whose look is fixed, and says so', async () => {
    await cameraIntoBasis('p2', 'v1', from)
    expect(sent).toBeNull(); expect(useSession.getState().toasts.at(-1)!.text).toContain('is fixed')
  })
  it('is offered for the places and props that are named and stand there', () => {
    behind(from)
    useGenerate.getState().set({ mentions: ['m1', 'p1', 'p2'].map((profile_id) => ({ profile_id, name: profile_id })) as never })
    const a = { id: 'st1', name: 'Keyframe 1', keyframe: 1, cameras: [], camera: null, first: 0, last: 0, members: ['m1', 'p1'] }
    expect(standThere(now(), [...all, yard, cup], [a]).map((x) => x.m.name)).toEqual(['Yard'])
    expect(standThere(now(), [...all, yard, cup], [])).toEqual([])
  })
  it('knows the side and the size', () => {
    expect(roundFrom([3, 1, 0], [0, 1, 0])).toEqual({ turn: 90, tilt: 0, reach: 1 }); expect(roundFrom([0, 4, -4], [0, 0, 0])).toEqual({ turn: 180, tilt: 45, reach: 1 })
    expect(sizeFor(1)).toEqual({ width: 1024, height: 1024 }); expect(sizeFor(16 / 9)).toEqual({ width: 1360, height: 768 })
  })
})
