// proto05 (D298): the band makes a picture, a place, a character or a prop — each with a panel of its own, the fields of the Tree that belong
// to it, and the ways of showing one written into those fields where they can be read.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BinNode } from '../api/types'
import { DEFAULT_PANEL, makeContext, useGenerate, type Tree } from '../suites/generate/generateStore'
import { homesHere } from './BasisPart'
import { alone, enterKind, filled, isKind, KINDS, mainOf, pickKind, shapeOf, showAs, showsField, wayNow, waysOf, writeMain } from './kinds'
import { bandOpen, setBand, useStudio } from './studioStore'

const g = () => useGenerate.getState(), p = () => g().panel, st = () => useStudio.getState()
const empty: Tree = structuredClone(DEFAULT_PANEL.tree)
beforeEach(() => {
  useStudio.setState({ room: 'storyboard', view: 'sketches', from: 'sketches', kind: 'picture', band: { sketches: true, board: false, cast: false, picture: false }, parts: { basis: true, look: false, clay: false, count: false, change: true } })
  vi.spyOn(g(), 'refreshPreview').mockResolvedValue(undefined as never)                                             // there is no server here to ask what would run
  enterKind('picture'); g().set(structuredClone(DEFAULT_PANEL))                                                   // the picture's own panel anew; the others are kept as each left them
})

describe('the selector', () => {
  it('has a whole picture, a place, a character and a prop', () => {
    expect(KINDS.map((k) => k.label)).toEqual(['Picture', 'Place', 'Character', 'Prop'])
    expect([isKind('place'), isKind('world'), isKind(null)]).toEqual([true, false, false]); expect(KINDS.filter((k) => alone(k.id)).map((k) => k.id)).toEqual(['character', 'prop'])
  })
  it('opens on a kind, and folds when that one is clicked again', () => {
    pickKind('place', true); expect([st().kind, bandOpen()]).toEqual(['place', true])
    pickKind('place', true); expect([st().kind, bandOpen()]).toEqual(['place', false])
    pickKind('prop', false); expect([st().kind, bandOpen()]).toEqual(['prop', true])
  })
  it('is folded where the room is needed, each view for itself; a part asked for is unfolded with it', () => {
    useStudio.setState({ view: 'cast' }); expect(bandOpen()).toBe(false)
    setBand(true, 'clay'); expect([bandOpen(), st().parts.clay, st().parts.look]).toEqual([true, true, false])
    useStudio.setState({ view: 'board' }); expect(bandOpen()).toBe(false)
  })
})

describe('a panel for each', () => {
  it('keeps the words, the basis pictures and the shape of one apart from the others’', () => {
    writeMain('a bookshop'); g().set({ refs: [{ asset_id: 'a', note: '' }] as never })
    enterKind('character'); expect([mainOf(p()), p().refs.length]).toEqual(['', 0]); expect(p().height).toBeGreaterThan(p().width)
    writeMain('an old man'); expect(p().tree.subjects?.[0]?.description).toBe('an old man')
    enterKind('prop'); expect(p().width).toBe(p().height)
    enterKind('picture'); expect([mainOf(p()), p().refs.length]).toEqual(['a bookshop', 1])
    enterKind('character'); expect(mainOf(p())).toBe('an old man')
    expect(makeContext.key).toBe('studio/character')
  })
  it('starts in the shape of what it is', () => {
    const [cw, ch] = shapeOf('character', 1280, 720), [pw, ph] = shapeOf('prop', 1280, 720), [w, h] = shapeOf('place', 1024, 1024)
    expect(cw / ch).toBeCloseTo(2 / 3, 1); expect(pw).toBe(ph); expect(w / h).toBeCloseTo(16 / 9, 1)
    for (const n of [cw, ch, pw, w, h]) expect(n % 16).toBe(0)
  })
})

describe('the fields', () => {
  it('are those of the kind, and any other that says something, since it goes to the model', () => {
    expect([showsField('place', empty, 'subjects'), showsField('place', empty, 'camera'), showsField('character', empty, 'scene')]).toEqual([false, true, false])
    expect(showsField('character', { ...empty, scene: 'a quay' }, 'scene')).toBe(true)
    expect(showsField('place', { ...empty, subjects: [{ description: '', color_match: 'exact' }] }, 'subjects')).toBe(false)       // an empty one says nothing
    expect(filled({ ...empty, mood: 'calm', camera: { ...empty.camera, lens: '35mm', angle: 'low' } }, ['mood', 'lighting', 'camera'])).toBe(3)
  })
  it('take the way one is shown, visibly; the same way again takes its sentence out', () => {
    enterKind('character')
    const refs = { character: { front: 'Standing, seen from the front.' } } as never, ways = waysOf('character', refs, p()), front = ways.find((w) => w.tree.composition?.includes('from the front'))
    expect(waysOf('picture', refs, p())).toEqual([]); expect(ways.length).toBeGreaterThan(1); expect(front).toBeTruthy()
    showAs(front!); expect(p().tree.composition).toContain('from the front'); expect(wayNow(ways, p().tree)).toBe(front!.id)
    showAs(front!); expect([p().tree.composition, wayNow(ways, p().tree)]).toEqual(['', null])
  })
})

describe('the small Bin', () => {
  const node = (path: string, name: string, total: number, children: BinNode[] = []) => ({ id: path, path, name, total, children }) as unknown as BinNode
  it('has no heading that only holds headings, the Sketches first, and nothing empty', () => {
    const homes = [node('world', 'World', 5, [node('world/characters', 'Characters', 5), node('world/props', 'Props', 0)]), node('story/sketches', 'Sketches', 9), node('imports', 'Imports', 2)]
    expect(homesHere(homes).map((h) => h.name)).toEqual(['Sketches', 'Characters', 'Imports'])
  })
})
