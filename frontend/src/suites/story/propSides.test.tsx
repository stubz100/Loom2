// D282: a prop's four sides — what each slot is, what a build needs, when a model is stale, which model and rows the form offers, and the slots drawn.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { command } from '../../frame/commands'
import { useSession } from '../../store/session'
import type { Capabilities, Profile } from '../../api/types'
import { REF_FRAMINGS, refFrame, refTree } from '../../ui2/world/make'
import { MOVES, useGenerate } from '../generate/generateStore'
import { meshModels, meshRows } from './MeshRunForm'
import { SidesCentre } from './PropSides'
import { builtFromSides, pictureOf, SIDES, sidesModel, sidesSeconds, sidesWhy, turnSide } from './sidesStore'
import './storyCommands'
import { modelStale, useStory } from './storyStore'

type V = Profile['versions'][number]
const pic = (asset_id: string, from_asset_id: string | null = null) => ({ asset_id, from_asset_id })
const sides = (s: object) => ({ front: null, left: null, back: null, right: null, framing: { pad: 1.1, scale: 'height', cut: 0.5, edge: 'soft' }, ...s })
const version = (v: object = {}) => ({ id: 'v1', state: 'open', sides: null, model_sides: {}, model_asset_id: null, model_from: null, anim_ref_asset_id: null, hero_asset_id: 'ast_h', mesh: null, ...v }) as unknown as V
const CAPS = { mesh: { model_id: 'one', health: 'present', seconds: 243, models: [{ id: 'one', label: 'One', sides: false, seconds: 243, health: 'present' }, { id: 'four', label: 'Four', sides: true, seconds: 750, side_seconds: 165, health: 'missing' }] } } as unknown as Capabilities
const show = (v: V) => useStory.setState({ profiles: [{ id: 'prf_c', name: 'Chest', cls: 'prop', current: 'v1', versions: [v] } as unknown as Profile], profileId: 'prf_c', versionId: 'v1', meshDraft: {} })

let root: Root, host: HTMLElement
beforeEach(() => { useSession.setState({ capabilities: CAPS }); useGenerate.setState({ refreshAnglePreview: () => Promise.resolve() }); host = document.body.appendChild(document.createElement('div')); root = createRoot(host) })
afterEach(() => { act(() => root.unmount()); host.remove(); useStory.setState({ profiles: [], profileId: null, versionId: null, meshDraft: {} }); useSession.setState({ capabilities: null }); useGenerate.setState({ angleOpen: false, angleOrigin: null }) })

describe('what a build needs', () => {
  it('is the front and at least one other side', () => {
    expect(sidesWhy(version())).toContain('front picture first')
    expect(sidesWhy(version({ sides: sides({ back: pic('b') }) }))).toContain('front picture first')
    expect(sidesWhy(version({ sides: sides({ front: pic('f') }) }))).toContain('at least one other')
    expect(sidesWhy(version({ sides: sides({ front: pic('f'), right: pic('r') }) }))).toBeNull()
  })
  it('takes longer with each side', () => {
    const m = sidesModel(CAPS)!
    expect([2, 3, 4].map((n) => sidesSeconds(m, n))).toEqual([420, 585, 750])
  })
  it('is stale once a side it was built from is another, gone or new', () => {
    const built = { model_asset_id: 'm', model_from: 'f', model_sides: { front: 'f', back: 'b' } }
    expect(modelStale(version({ ...built, sides: sides({ front: pic('f'), back: pic('b') }) }))).toBe(false)
    expect(modelStale(version({ ...built, sides: sides({ front: pic('f'), back: pic('b2') }) }))).toBe(true)
    expect(modelStale(version({ ...built, sides: sides({ front: pic('f') }) }))).toBe(true)
    expect(modelStale(version({ ...built, sides: sides({ front: pic('f'), back: pic('b'), left: pic('l') }) }))).toBe(true)
  })
})

describe('the model that reads sides', () => {
  it("is offered for a prop's own model only, with its own rows", () => {
    expect(meshModels(CAPS.mesh).map((m) => m.id)).toEqual(['one'])
    expect(meshModels(CAPS.mesh, true).map((m) => [m.id, m.health])).toEqual([['one', 'present'], ['four', 'missing']])
    expect(meshRows(true)).toContain('sides_lens_deg'); expect(meshRows(true)).not.toContain('pad'); expect(meshRows(true)).not.toContain('refine')
    expect(meshRows(false)).not.toContain('sides_lens_deg'); expect(meshRows(false)).toContain('pad')
  })
  it('is the one of the draft, else of what the version keeps', () => {
    const v = version({ mesh: { model_id: 'four' } })
    show(v)
    expect(builtFromSides(CAPS, 'prf_c', v)).toBe(true)
    useStory.getState().setMeshDraft('prf_c', 'v1', { model_id: 'one' } as never)
    expect(builtFromSides(CAPS, 'prf_c', v)).toBe(false)
  })
  it('says what is missing on Make the 3D model', () => {
    show(version({ mesh: { model_id: 'four' }, sides: sides({ front: pic('f') }) }))
    const c = command('story.cast.makeModel')!
    expect(c.when!()).toBe(false); expect(c.why!()).toContain('at least one other')
    show(version({ mesh: { model_id: 'four' }, sides: sides({ front: pic('f'), back: pic('b') }) }))
    expect(c.when!()).toBe(true)
  })
})

describe('the sides', () => {
  it('have a framing in Make each: square, their own words', () => {
    expect(REF_FRAMINGS.prop.map((f) => f.side)).toEqual(['front', 'side_front', 'side_left', 'side_back', 'side_right'])
    expect(refFrame('prop', 1344, 768, 'side_left')).toEqual([1024, 1024])
    expect(refTree('prop', 'from its side', { angle: 'low' }, 'side_left')).toEqual({ composition: 'from its side' })
  })
  it('are turned by moves New angle has, each from a side before it', () => {
    for (const s of SIDES) if (s.turn) { expect(MOVES.some((m) => m.id === s.turn!.move)).toBe(true); expect(s.turn.from).not.toBe(s.id) }
    expect(SIDES.find((s) => s.id === 'left')!.turn).toEqual({ from: 'front', move: 'right90' })
    expect(command('cast.prop.side.front.turn')).toBeUndefined()
  })
  it('open New angle with the turn set and its pictures landing on the prop', async () => {
    show(version({ sides: sides({ front: pic('f') }) }))
    const kept = useStory.getState().ensureCandidates
    useStory.setState({ ensureCandidates: () => Promise.resolve('grp_c') })
    await turnSide('left')
    await turnSide('back')                                                     // no left yet: nothing opens on it
    useStory.setState({ ensureCandidates: kept })
    const g = useGenerate.getState()
    expect(g.angleOpen).toBe(true); expect(g.angle).toMatchObject({ asset_id: 'f', move: 'right90' })
    expect(g.angleOrigin).toEqual({ suite: 'story', surface: 'anim_ref', ref: 'prf_c', payload: { version: 'v1', side: 'side_left', group_id: 'grp_c' } })
  })
  it('are drawn four, framed or not, a turn greyed until its neighbour is there', () => {
    const v = version({ sides: sides({ front: pic('f2', 'f'), right: pic('r') }) })
    show(v)
    act(() => root.render(<SidesCentre v={v} />))
    const slots = [...host.querySelectorAll('.side-slot')] as HTMLElement[]
    expect(slots.map((s) => s.dataset.side)).toEqual(['front', 'left', 'back', 'right'])
    expect(slots.map((s) => s.dataset.framed ?? '')).toEqual(['yes', '', '', ''])
    expect(slots.map((s) => !!s.querySelector('img'))).toEqual([true, false, false, true])
    const turn = (i: number) => [...slots[i].querySelectorAll('button')].find((b) => b.textContent?.includes('Turn the')) as HTMLButtonElement
    expect(turn(1).disabled).toBe(false); expect(turn(2).disabled).toBe(true)
    expect(pictureOf(v, 'front')?.from_asset_id).toBe('f')
  })
})
