import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_PANEL, recipeFromPanel, useGenerate, type Panel, type Preview } from '../suites/generate/generateStore'
import { startWith } from './castActions'
import { useCast, type CastView, type Member } from './castStore'
import { along, asking, asMade, calledAs, coloursAs, follow, followWords, inVersion, leaveOut, leaveWords, matching, namedAs, namesIn, POINTED, saysCalled, stateWords, take, useNames, type Made } from './names'

const pic = (asset_id: string, shows = 'front') => ({ asset_id, shows, cut_from: null, w: 10, h: 10, state: 'here', copy_of_basis: false })
const who = (id: string, name: string, versions: [string, string, string[]][], cls = 'character') => ({ id, name, cls, current: versions[0][0], versions: versions.map(([v, label, basis]) => ({ id: v, label, group: `grp_${id}_${v}`, final: false, chosen: true, basis: basis.map((b) => pic(b)), words: '' })) }) as unknown as Member
const mara = who('m1', 'Mara', [['v1', 'raincoat', ['a', 'b', 'c']], ['v2', 'soaked', ['b', 'd']]]), mar = who('m2', 'Mar', [['v1', 'first', ['x']]]), pump = who('m3', 'The pump', [['v1', 'first', ['p']]], 'prop')
const all = [mar, mara, pump]
const T = { called: null, colours: 'words' } as const                                                              // what the model is told for a new name (D302)
const panel = (p: Partial<Panel>): Panel => ({ ...DEFAULT_PANEL, prompt_mode: 'text', refs: [], ...p })
const now = () => useGenerate.getState().panel
beforeEach(() => { useCast.setState({ view: { members: all, keyframes: [] } as unknown as CastView }); useGenerate.setState({ panel: panel({ text: '' }), preview: null }); useNames.setState({ at: null, q: '', i: 0 }) })

describe('names in the words', () => {
  it('finds whole names, the longest that fits, each once and in order', () => {
    expect(namesIn('@The pump beside @Mara, and @Mara again', all).map((m) => m.name)).toEqual(['The pump', 'Mara'])
    expect(namesIn('@Mara’s coat; @Mar.', all).map((m) => m.name)).toEqual(['Mara', 'Mar'])
    expect(namesIn('@Maraschino, Mara and mail@Marble', all)).toEqual([])
  })
  it('keeps what was chosen for a name, takes a new one in the version asked for, and drops one that is gone', () => {
    const group = { group_id: 'grp_old', name: 'tavern' }
    const had = namedAs('@Mara', [group], all, { m1: 'v2' })
    expect(had).toEqual([group, { ...T, group_id: 'grp_m1_v2', name: 'Mara', profile_id: 'm1', version: 'v2' }])
    expect(namedAs('@Mara and @The pump', had, all)).toEqual([...had, { ...T, group_id: 'grp_m3_v1', name: 'The pump', profile_id: 'm3' }])
    expect(namedAs('Mara', had, all)).toEqual([group])
    expect(namedAs('@Mara', [{ group_id: 'grp_m1_v1', name: 'Mara', profile_id: 'm1', without: ['a'] }], all)).toEqual([{ ...T, group_id: 'grp_m1_v1', name: 'Mara', profile_id: 'm1', without: ['a'] }])
  })
  it('goes into the recipe with the version and without the pictures left out', () => {
    useGenerate.getState().set({ text: '@Mara waits' }); followWords()
    inVersion('m1', 'v2'); leaveOut('m1', 'd', true)
    expect(recipeFromPanel(now()).mentions).toEqual([{ colours: 'words', group_id: 'grp_m1_v2', name: 'Mara', profile_id: 'm1', version: 'v2', without: ['d'] }])
    leaveOut('m1', 'd', false); inVersion('m1', 'v1')
    expect(recipeFromPanel(now()).mentions).toEqual([{ colours: 'words', group_id: 'grp_m1_v1', name: 'Mara', profile_id: 'm1' }])
  })
  it('goes without the words about them when those are left out, whatever version, and comes back so with a picture', () => {
    useGenerate.getState().set({ text: '@Mara waits' }); followWords()
    leaveWords('m1', true); inVersion('m1', 'v2'); followWords()
    expect(recipeFromPanel(now()).mentions).toEqual([{ colours: 'words', group_id: 'grp_m1_v2', name: 'Mara', profile_id: 'm1', version: 'v2', unsaid: true }])
    const made = recipeFromPanel(now()).mentions!
    leaveWords('m1', false)
    expect(recipeFromPanel(now()).mentions![0]).not.toHaveProperty('unsaid')
    expect(asMade(now().mentions!, made as Made[], all)[0]).toMatchObject({ unsaid: true, version: 'v2' })
    expect(asMade(asMade(now().mentions!, made as Made[], all), [{ profile_id: 'm1', version: 'v1' }], all)[0]).not.toHaveProperty('unsaid')
  })
  it('makes a picture with somebody in the version on the screen, and keeps the words there are', () => {
    useGenerate.getState().set({ text: 'by the window' })
    startWith(mara, 'v2')
    expect(now().text).toBe('by the window @Mara ')
    expect(now().mentions).toEqual([{ ...T, group_id: 'grp_m1_v2', name: 'Mara', profile_id: 'm1', version: 'v2' }])
    startWith(mara)                                                                                           // … and once more in the one the name means
    expect(now().text).toBe('by the window @Mara ')
    expect(now().mentions).toEqual([{ ...T, group_id: 'grp_m1_v1', name: 'Mara', profile_id: 'm1' }])
  })
  it('keeps a picture left out in another version only when that version has it', () => {
    useGenerate.getState().set({ text: '@Mara' }); followWords()
    leaveOut('m1', 'a', true); leaveOut('m1', 'b', true); inVersion('m1', 'v2')
    expect(now().mentions![0].without).toEqual(['b'])
  })
  it('comes back from a picture as it was made', () => {
    const plain = [{ group_id: 'grp_m1_v1', name: 'Mara', profile_id: 'm1' }], before = { called: null, colours: 'codes' }        // made before there was a choice: the name, and codes
    expect(asMade(plain, [{ profile_id: 'm1', version: 'v2', without: ['d', 'gone'] }], all)).toEqual([{ ...before, group_id: 'grp_m1_v2', name: 'Mara', profile_id: 'm1', version: 'v2', without: ['d'] }])
    expect(asMade(plain, [{ profile_id: 'm1', version: 'v1', without: [] }], all)).toEqual([{ ...plain[0], ...before }])
    expect(asMade(plain, [{ profile_id: 'm1', version: 'v9' }], all)).toEqual(plain)                         // a version that is gone: the one the name means
  })
})

describe('what the model is told for a name', () => {
  const yard = who('m4', 'The yard', [['v1', 'first', ['y']]], 'place'), wide = [...all, yard]
  const at = (name: string) => now().mentions!.find((r) => r.name === name)!
  beforeEach(() => { useCast.setState({ view: { members: wide, keyframes: [] } as unknown as CastView }); useGenerate.getState().set({ text: '@Mara in @The yard', mentions: [] }); followWords() })
  it('is its picture for a place and the name for anybody else, until something else is chosen', () => {
    expect(at('The yard')).toMatchObject({ called: 'the place in {pictures}', colours: 'words' }); expect(at('Mara').called).toBeNull()
    calledAs('m4', null); followWords()
    expect(at('The yard').called).toBeNull()                                                                  // the name was chosen: it stays
    calledAs('m1', 'the woman in {pictures}'); coloursAs('m1', 'codes'); inVersion('m1', 'v2'); followWords()
    expect(at('Mara')).toMatchObject({ called: 'the woman in {pictures}', colours: 'codes', version: 'v2' })
    expect(recipeFromPanel(now()).mentions!.map((x) => [x.name, x.called ?? null, x.colours ?? 'codes'])).toEqual([['Mara', 'the woman in {pictures}', 'codes'], ['The yard', null, 'words']])
    expect(saysCalled(POINTED.place)).toBe('the place in its picture')
  })
  it('of a picture made before stays the name, also after the words are followed again', () => {
    useGenerate.getState().set({ mentions: asMade(now().mentions!, [{ profile_id: 'm4', version: 'v1' }, { profile_id: 'm1', version: 'v1', called: 'the woman', colours: 'words' }], wide) }); followWords()
    expect(at('The yard')).toMatchObject({ called: null, colours: 'codes' }); expect(at('Mara')).toMatchObject({ called: 'the woman', colours: 'words' })
  })
})

describe('which pictures go', () => {
  const said = (ids: string[], version = 'v1', others: string[] = []) => ({ ref_list: [...others, ...ids].map((asset_id) => ({ asset_id })), mentions: [{ group_id: 'g', profile_id: 'm1', version, revision: 1, asset_ids: ids }] }) as unknown as Preview
  const states = (p: Panel, pv: Preview | null) => along(p, pv, all)[0].pictures.map((x) => x.state)
  const m = { group_id: 'grp_m1_v1', name: 'Mara', profile_id: 'm1' }
  it('says what goes, what is left out, what is there already and what the model has no room for', () => {
    expect(states(panel({ mentions: [m] }), null)).toEqual(['goes', 'goes', 'goes'])                          // not answered yet
    expect(states(panel({ mentions: [m] }), said(['a', 'b']))).toEqual(['goes', 'goes', 'room'])
    expect(states(panel({ mentions: [{ ...m, without: ['a'] }], refs: [{ asset_id: 'b' }] }), said(['c'], 'v1', ['b']))).toEqual(['out', 'there', 'goes'])
  })
  it('does not call a picture left out while the reply is an older one', () => {
    expect(states(panel({ mentions: [{ ...m, without: ['a'] }] }), said(['a', 'b']))).toEqual(['out', 'goes', 'goes'])
    expect(states(panel({ mentions: [{ ...m, version: 'v2' }] }), said(['a', 'b']))).toEqual(['goes', 'goes'])
  })
  it('gives the reason in words', () => {
    expect(stateWords('room', 'Klein', 4)).toBe('no room: Klein takes 4 basis pictures')
    expect(stateWords('room', 'Klein', 0)).toBe('Klein takes no basis pictures')
  })
})

describe('the list while a name is written', () => {
  it('opens at an @ that starts a word, and finds any word of a name', () => {
    expect(asking('hello @Ma', 9)).toEqual({ at: 6, q: 'Ma' })
    expect(asking('mail@Ma', 7)).toBeNull()
    expect(asking('@ then', 6)).toBeNull()
    expect(asking('@Mara\nwaits', 11)).toBeNull()
    expect(matching('ma', all).map((m) => m.name)).toEqual(['Mar', 'Mara'])
    expect(matching('pu', all).map((m) => m.name)).toEqual(['The pump'])
    expect(matching('mara w', all)).toEqual([])
  })
  it('stays open for somebody who is just coming into the cast, and closes when the caret goes elsewhere', () => {
    useCast.setState({ view: { members: [], keyframes: [] } as unknown as CastView })
    follow('hello @ma', 9, true)
    expect(useNames.getState()).toMatchObject({ at: 6, q: 'ma' })
    follow('hello @ma', 3, false)
    expect(useNames.getState().at).toBeNull()
    follow('hello @ma', 9, false)                                                                            // a click back into it opens nothing
    expect(useNames.getState().at).toBeNull()
  })
  it('puts the name where it was being written', () => {
    useGenerate.getState().set({ text: 'here @ma by the window' }); useNames.setState({ at: 5, q: 'ma', i: 0 })
    take(mara)
    expect(now().text).toBe('here @Mara by the window')
    expect(useNames.getState().at).toBeNull()
  })
  it('lets the letters typed right after a name land behind it, and leaves the caret alone then', async () => {
    const f = document.body.appendChild(document.createElement('textarea')); f.id = 'zz-words'
    const bar = { id: f.id, text: () => f.value, write: (t: string) => { f.value = t; f.setSelectionRange(0, 0) } } as unknown as Parameters<typeof take>[1]
    const type = (t: string) => f.setRangeText(t, f.selectionStart, f.selectionEnd, 'end')
    const frame = () => new Promise((r) => requestAnimationFrame(() => r(null)))
    f.value = '@ma'; f.focus(); useNames.setState({ at: 0, q: 'ma', i: 0 })
    take(mara, bar); type('lea'); await frame(); type('ns in')
    expect(f.value).toBe('@Mara leans in')
    f.value = '@ma'; f.blur(); useNames.setState({ at: 0, q: 'ma', i: 0 })
    take(mara, bar); await frame()                                                                           // from a menu: the field has the caret once that has closed
    expect([document.activeElement === f, f.selectionStart]).toEqual([true, 6])
    f.remove()
  })
})
