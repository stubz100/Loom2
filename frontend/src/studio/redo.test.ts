// proto05 wave 2, step 2e (D295): somebody made again — what is asked of the server, only what the author changed is kept, what is being done
// to whom, a new picture taken onto the board with its version, and names in the words of a masked change.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../api/client'
import type { Capabilities, Job } from '../api/types'
import { useSession } from '../store/session'
import { useAiPanel } from '../suites/edit/aiPanelStore'
import { useEditor } from '../suites/edit/editorStore'
import { useBoard, type BoardView } from './boardStore'
import { useCast, type CastView, type Place } from './castStore'
import { CHANGE, inChange, leaveOut, shareOut, useChangeNames, type Along } from './names'
import { makeThis, usePick } from './pick'
import { asked, goingOn, kept, lookIn, newest, setRedo, takeNew, target, useRedo } from './redo'
import { useStudio } from './studioStore'
import { useWall } from './wallStore'

const pic = (asset_id: string) => ({ asset_id, shows: 'front', cut_from: null, w: 10, h: 10, state: 'here', copy_of_basis: false })
const version = (id: string, basis: string[]) => ({ id, label: id, group: `g_${id}`, final: false, chosen: true, basis: basis.map(pic), words: '', appearance: '', outfit: '', colours: [], marks: '', height_m: null, clay: null, has_set: false })
const mara = { id: 'm1', name: 'Mara', cls: 'character', current: 'v1', revision: 1, picture: null, voice_id: null, versions: [version('v1', ['a', 'b']), version('v2', ['c'])] }
const joe = { ...mara, id: 'm2', name: 'Joe', versions: [version('v1', ['x', 'y', 'z'])] }
const who = (id: string, member: string, box: number[] | null = [0, 0, 1, 1]) => ({ id, member, version: 'v1', how: 'said', box, older: [], left: false })
const one = (picture: string, v = 'v2') => ({ picture, who: 'e1', version: v, revision: 1 })
const cast = { members: [mara, joe], keyframes: [
  { keyframe: 'k1', picture: 'p1', revision: 0, who: [who('e1', 'm1')], asked: {}, redone: { m1: [one('n2'), one('n1')] } },
  { keyframe: 'k2', picture: 'p2', revision: 0, who: [who('e1', 'm1', null), who('e2', 'm2')], asked: { m1: 'v1' }, redone: {} },
  { keyframe: 'k3', picture: 'p3', revision: 0, who: [who('e1', 'm1')], asked: { m1: 'v1' }, redone: { m1: [one('n3')] } }] } as unknown as CastView
const kf = (id: string, picture: string, asks: Record<string, string> = {}) => ({ id, picture, cast: asks, sketches: [], revision: 1 })
const board = () => ({ board: { order: ['k1', 'k2', 'k3'], chapters: [], revision: 1 }, keyframes: [kf('k1', 'p1'), kf('k2', 'p2', { m1: 'v1' }), kf('k3', 'p3', { m1: 'v1' })], pictures: {}, aspect: 1.78 }) as unknown as BoardView
const caps = { params: { cast_redo: [{ key: 'model_id', kind: 'choice', default: null }, { key: 'count', kind: 'number', default: 1 }, { key: 'expand', kind: 'number', default: 16 }], cast_find: [{ key: 'grow', kind: 'number', default: 24 }] } } as unknown as Capabilities

const sent: { url: string; method: string; body: Record<string, unknown> | null }[] = []
beforeEach(() => {
  sent.length = 0
  setBackend({ host: '127.0.0.1', port: 8766, token: 't' } as never)
  vi.stubGlobal('fetch', async (r: Request) => { const t = r.method === 'GET' ? '' : await r.text(); sent.push({ url: new URL(r.url).pathname, method: r.method, body: t ? JSON.parse(t) : null }); return new Response(JSON.stringify(new URL(r.url).pathname === '/cast' ? cast : {}), { status: 200, headers: { 'content-type': 'application/json' } }) })
  useSession.setState({ capabilities: caps, jobs: {} })
  useCast.setState({ view: cast, member: 'm1', version: null, tiles: [], pick: null })
  useBoard.setState({ view: board() }); useWall.setState({ home: 'grp_s', pile: null })
  useStudio.setState({ view: 'cast', opened: null }); useRedo.setState({ redo: {}, find: {}, form: null, version: null, without: [], plan: null, error: null, busy: false })
  usePick.setState({ again: null, form: false }); useChangeNames.setState({ mentions: [] })
})
afterEach(() => { vi.unstubAllGlobals() })

describe('what is asked', () => {
  it('takes the picked keyframes in the order of the board, the pictures left out, and every setting', () => {
    expect(asked()).toBeNull()                                                                               // nothing picked
    useCast.setState({ tiles: ['k3', 'k1'] }); useRedo.setState({ without: ['b'], version: 'v2' }); setRedo({ count: 2 })
    expect(asked()).toEqual({ member: 'm1', version: 'v2', without: ['b'], keyframes: ['k1', 'k3'], document_id: null, picture: null, group_id: 'grp_s', settings: { model_id: null, count: 2, expand: 16 }, find: { grow: 24 } })
    useWall.setState({ pile: 'grp_p' })
    expect(asked()!.group_id).toBe('grp_p')
  })
  it('takes the open picture instead, for whom the picked one is to be', () => {
    useStudio.setState({ view: 'picture', opened: { picture: 'p1', keyframe: 'k1' } }); useEditor.setState({ doc: { id: 'doc_1' } as never })
    expect(target()).toBeNull()
    makeThis('m2', 'v1')
    expect(useStudio.getState()).toMatchObject({ column: 'cast', making: 'new' })
    expect(target()).toMatchObject({ here: true, version: 'v1', m: { name: 'Joe' } })
    expect(asked()).toMatchObject({ member: 'm2', version: 'v1', document_id: 'doc_1', picture: 'p1', keyframes: [] })
    useEditor.setState({ doc: null })
  })
  it('keeps only what differs from what is declared', () => {
    expect(kept({ count: 1, expand: 20 }, { count: 1, expand: 16 })).toEqual({ expand: 20 })
    setRedo({ expand: 20 }); setRedo({ expand: 16 })
    expect(useRedo.getState().redo).toEqual({})
  })
  it('looks in the picked keyframes, else where nobody has said where they are', () => {
    expect(lookIn().map((p) => p.keyframe)).toEqual(['k2'])
    useCast.setState({ tiles: ['k1'] })
    expect(lookIn().map((p) => p.keyframe)).toEqual(['k1'])
  })
})

describe('what is being done', () => {
  const p = { keyframe: 'k1', picture: 'p1', who: who('e1', 'm1') } as unknown as Place
  const job = (id: string, status: string, surface: string, ref: string, payload: object) => ({ [id]: { id, status, origin: { suite: 'story', surface, ref, payload } } }) as unknown as Record<string, Job>
  it('is said on the keyframe it is done to, and only for them', () => {
    const redo = job('a', 'queued', 'cast-redo', 'k1', { member: 'm1' })
    expect(goingOn(redo, p)).toBe('waits to be made again')
    expect(goingOn({ ...redo, ...job('b', 'running', 'cast-redo', 'k1', { member: 'm1' }) }, p)).toBe('being made again · 2')
    expect(goingOn(job('a', 'running', 'cast-redo', 'k1', { member: 'm2' }), p)).toBeNull()
    expect(goingOn(job('a', 'running', 'cast-redo', 'k2', { member: 'm1' }), p)).toBeNull()
    expect(goingOn(job('a', 'running', 'cast-find', 'p1', { who: 'e1' }), p)).toBe('looking …')
    expect(goingOn(job('a', 'done', 'cast-find', 'p1', { who: 'e1' }), p)).toBeNull()
  })
})

describe('a new picture', () => {
  it('the newest of each keyframe is the one that is offered first', () => {
    const at = cast.keyframes.map((k) => ({ keyframe: k.keyframe, redone: k.redone.m1 ?? [] })) as unknown as Place[]
    expect(newest(at).map((n) => [n.keyframe, n.one.picture])).toEqual([['k1', 'n2'], ['k3', 'n3']])
  })
  it('goes into its keyframe, which asks for that version only where it asked for another', async () => {
    await takeNew('m1', [{ keyframe: 'k1', one: one('n2') as never }, { keyframe: 'k3', one: one('n3') as never }])
    const at = (k: string) => sent.find((s) => s.method === 'PATCH' && s.url.endsWith(k))!.body!.changes
    expect(at('k1')).toMatchObject({ picture: 'n2' }); expect(at('k1')).not.toHaveProperty('cast')
    expect(at('k3')).toMatchObject({ picture: 'n3', cast: { m1: 'v2' } })
    const undo = useSession.getState().toasts.at(-1)!
    expect(undo.text).toBe('2 keyframes show the new ones')
    sent.length = 0
    undo.action!.run()
    await vi.waitFor(() => expect(sent.filter((s) => s.method === 'PATCH')).toHaveLength(2))
    expect(at('k3')).toMatchObject({ picture: 'p3', cast: { m1: 'v1' } })
  })
})

describe('names in the words of a change', () => {
  it('go along with what was chosen for them, and never into the making bar', () => {
    useAiPanel.setState({ prompt: '@Mara leans in' }); useChangeNames.setState({ mentions: inChange('@Mara leans in') })
    leaveOut('m1', 'b', true, CHANGE)
    expect(inChange('@Mara leans in')).toEqual([{ called: null, colours: 'words', group_id: 'g_v1', name: 'Mara', profile_id: 'm1', without: ['b'] }])
    expect(inChange('somebody leans in')).toEqual([])
  })
  it('take turns until the model has no more room', () => {
    const w = (m: unknown, ids: string[], out: string[] = []) => ({ m, pictures: ids.map((id) => ({ id, shows: '', state: out.includes(id) ? 'out' : 'goes' })) }) as unknown as Along
    const states = (r: Along[]) => r.map((x) => x.pictures.map((y) => y.state).join(' '))
    expect(states(shareOut([w(mara, ['a', 'b']), w(joe, ['x', 'y', 'z'])], 3))).toEqual(['goes goes', 'goes room room'])
    expect(states(shareOut([w(mara, ['a', 'b'], ['a']), w(joe, ['x', 'y', 'z'])], 3))).toEqual(['out goes', 'goes goes room'])
    expect(states(shareOut([w(mara, ['a'])], 0))).toEqual(['room'])
  })
})
