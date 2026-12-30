// proto05 wave 2 (D295), 2b: the cast in the browser — words typed stay on the screen until they are written, one basis picture is in it once,
// and a member's keyframes come in the order of the board.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setBackend } from '../api/client'
import { basisWith, inOrder, olderShort, olderWhy, plain, showsKey, showsWords, shown, useCast, whereIs, withWords, type CastView, type Member } from './castStore'

const version = (id: string, p: object = {}) => ({ id, label: id, group: `g_${id}`, final: false, chosen: true, basis: [], words: '', appearance: '', outfit: '', colours: [], marks: '', height_m: null, clay: null, body: null, has_set: false, ...p })
const member = (id: string, name: string, cls: Member['cls'] = 'character', p: object = {}): Member => ({ id, name, cls, current: 'v1', revision: 1, picture: null, voice_id: null, versions: [version('v1')], ...p }) as Member
const who = (id: string, m: string, p: object = {}) => ({ id, member: m, version: 'v1', how: 'said' as const, box: null, older: [], left: false, ...p })
const view = (p: Partial<CastView> = {}): CastView => ({ members: [member('m1', 'Mara'), member('m2', 'Joe')], keyframes: [], ...p }) as CastView
const b = (asset_id: string, shows = '') => ({ asset_id, shows, cut_from: null })

describe('a basis', () => {
  it('takes pictures at its end, or beside one of it, each once', () => {
    const now = [b('a', 'face'), b('b'), b('c')], ids = (x: { asset_id: string }[]) => x.map((y) => y.asset_id).join('')
    expect(ids(basisWith(now, ['d']))).toBe('abcd')
    expect(ids(basisWith(now, ['d', 'd'], 'b'))).toBe('adbc')
    expect(ids(basisWith(now, ['d', 'e'], 'b', true))).toBe('abdec')
    expect(ids(basisWith(now, ['c'], 'a'))).toBe('cab')                                      // moved, not doubled
    expect(basisWith(now, ['a'], 'c', true).at(-1)).toEqual(b('a', 'face'))                  // … with what it shows
    expect(ids(basisWith(now, ['b'], 'b'))).toBe('abc')                                      // dropped on itself
  })
  it('sends only what is kept of a picture', () => { expect(basisWith([{ ...b('a'), w: 100, state: 'here' } as never], [])).toEqual([b('a')]) })
  it('knows the usual views by name and keeps other words as they are', () => {
    expect([showsKey('the FACE '), showsKey('her left hand'), showsWords('back'), showsWords('her left hand')]).toEqual(['face', 'her left hand', 'From behind', 'her left hand'])
  })
})

describe('the cast', () => {
  it('lists characters, then props, then places, by name', () => {
    expect(inOrder([member('1', 'Quay', 'place'), member('2', 'Pump', 'prop'), member('3', 'Zoe'), member('4', 'Al')]).map((m) => m.name)).toEqual(['Al', 'Zoe', 'Pump', 'Quay'])
  })
  it('finds a member in the keyframes, in the order of the board, with what each asks for', () => {
    const v = view({ keyframes: [{ keyframe: 'k1', picture: 'p1', revision: 0, who: [who('e2', 'm2')], asked: {}, redone: {} }, { keyframe: 'k2', picture: 'p2', revision: 3, who: [who('e2', 'm2'), who('e1', 'm1')], asked: { m1: 'v2' }, redone: { m1: [{ picture: 's1', who: 'e1', version: 'v2', revision: 1 }] } }] } as never)
    expect(whereIs('m1', v)).toMatchObject([{ keyframe: 'k2', picture: 'p2', revision: 3, asked: 'v2', redone: [{ picture: 's1', version: 'v2' }] }])
    expect(whereIs('m2', v).map((p) => p.keyframe)).toEqual(['k1', 'k2'])
    expect(whereIs(null, v)).toEqual([])
  })
  it('says why a picture shows an older one', () => { expect(olderWhy(who('e', 'm1', { older: ['basis', 'words'] }) as never)).toBe('a basis picture it was made from is no longer used; the words about them have changed since')
    const m = member('m1', 'Mara', 'character', { versions: [version('v1'), version('v2', { label: 'soaked' })] })
    expect(olderShort(m, who('e', 'm1', { older: ['version'] }) as never, 'v2')).toBe('should be: soaked')
    expect(olderShort(m, who('e', 'm1', { older: ['words'] }) as never, null)).toBe('made with an older Mara')
  })
  it('lays typed words over the server’s, by member, version and field', () => {
    const v = withWords(view(), new Map([['m1', { name: 'Mar', versions: [{ id: 'v1', outfit: 'a coat' }] }]]))
    expect(v.members[0]).toMatchObject({ name: 'Mar', versions: [{ outfit: 'a coat', appearance: '' }] })
    expect(v.members[1]).toEqual(view().members[1])
  })
})

describe('writing about somebody', () => {
  const sent: { url: string; body: unknown }[] = []
  let server: CastView
  beforeEach(() => {
    sent.length = 0; server = view(); vi.useFakeTimers(); setBackend({ host: '127.0.0.1', port: 8766, token: 't' })
    useCast.setState({ view: view(), member: 'm1', version: null, tiles: [], pick: null })
    vi.stubGlobal('fetch', vi.fn(async (r: Request) => {
      const url = new URL(r.url).pathname
      if (r.method !== 'GET') sent.push({ url: `${r.method} ${url}`, body: await r.json() })
      return new Response(JSON.stringify(url === '/cast' ? server : {}), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }))
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
  it('is one change a moment after the last key, and a reading meanwhile does not take it back', async () => {
    const c = useCast.getState()
    void c.write('m1', {}, { id: 'v1', outfit: 'a' }); void c.write('m1', {}, { id: 'v1', outfit: 'a coat' }); void c.write('m1', { name: 'Mara B' })
    await c.load()
    expect(shown()).toMatchObject({ m: { name: 'Mara B' }, v: { outfit: 'a coat' } })
    expect(sent).toEqual([])
    await vi.advanceTimersByTimeAsync(700)
    expect(sent).toEqual([{ url: 'PATCH /story/profiles/m1', body: { name: 'Mara B', versions: [{ id: 'v1', outfit: 'a coat' }] } }])
  })
  it('a basis changed twice in a row starts from the first change, and an older reading does not put it back', async () => {
    const c = useCast.getState(), names = () => shown()!.v.basis.map((x) => x.asset_id).join('')
    server = view({ members: [member('m1', 'Mara', 'character', { versions: [version('v1', { basis: [b('a'), b('b'), b('c')] })] })] })
    await c.load()
    const one = c.setBasis('m1', 'v1', basisWith(shown()!.v.basis, ['c'], 'a'))
    expect(names()).toBe('cab')                                                             // seen at once
    const two = c.setBasis('m1', 'v1', shown()!.v.basis.map(plain).map((x) => (x.asset_id === 'a' ? { ...x, shows: 'front' } : x)))
    await one
    expect(names()).toBe('cab')                                                             // the reading after the first one still holds the old order
    await two
    expect(sent.map((s) => (s.body as { basis: { asset_id: string; shows: string }[] }).basis.map((x) => x.asset_id + x.shows).join(' '))).toEqual(['c a b', 'c afront b'])
    expect(names()).toBe('abc')                                                             // nothing on its way any more: what the server says
  })
  it('never sends an empty name', async () => {
    void useCast.getState().write('m1', { name: '  ' })
    await vi.advanceTimersByTimeAsync(700)
    expect(sent).toEqual([])
  })
  it('shows the first one when the one shown is gone, and lets go of what was picked', async () => {
    useCast.setState({ tiles: ['k9'], pick: 'p9' }); server = view({ members: [member('m2', 'Joe')] })
    await useCast.getState().load()
    expect(useCast.getState()).toMatchObject({ member: 'm2', tiles: [], pick: null })
  })
})
