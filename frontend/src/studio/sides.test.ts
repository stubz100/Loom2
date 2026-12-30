import { describe, expect, it, vi } from 'vitest'
import { goFor, hasSide, others, outFor, sideItems } from './sides'

const b = (asset_id: string, shows: string, state: 'here' | 'gone' = 'here') => ({ asset_id, shows, state })
const all = [b('face', 'face'), b('front', 'front'), b('side', 'side'), b('back', 'back'), b('hand', 'detail'), b('own', 'her scarf')] as never[]

describe('the basis pictures that fit a side', () => {
  it('are those from there, and what fits every side: a detail, or words of the author’s own', () => {
    expect((['front', 'side', 'behind'] as const).map((s) => others(s, all as { asset_id: string; shows: string; state: 'here' }[]).map((x) => x.asset_id))).toEqual([['side', 'back'], ['face', 'front', 'back'], ['face', 'front', 'side']])
    expect((['front', 'side', 'behind'] as const).map((s) => goFor(s, all, []))).toEqual([4, 3, 3])
  })
  it('are found by what they show, and only among those that are there', () => {
    expect([hasSide('behind', all), hasSide('side', all.slice(0, 2)), hasSide('front', all.slice(0, 1)), hasSide('behind', [b('x', 'back', 'gone')] as never[])]).toEqual([true, false, true, false])
    expect(others('behind', [b('x', 'face', 'gone')] as never[])).toEqual([])
  })
  it('leave the rest out, bring back what fits, and keep what was set about the ones that fit every side', () => {
    expect(outFor('behind', all, ['back', 'own'])).toEqual(['own', 'face', 'front', 'side'])
    expect(outFor('side', all, outFor('behind', all, []))).toEqual(['face', 'front', 'back'])
    expect(outFor(null, all, ['own', 'face'])).toEqual([])
  })
  it('stand in a menu with how many go, grey where nothing would be left out', () => {
    const pick = vi.fn(), items = sideItems(all.slice(0, 2), ['face', 'front'], pick) as { label: string; disabled: boolean; checked: boolean; run: () => void }[]
    expect(items.map((i) => [i.label, i.disabled, i.checked])).toEqual([['from the front (2)', true, false], ['from the side (0)', false, true], ['from behind (0)', false, true]])
    sideItems(all, [], pick).forEach((i) => (i as { run: () => void }).run())
    expect(pick.mock.calls.map((c) => c[0].length)).toEqual([2, 3, 3])
  })
})
