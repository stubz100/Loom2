import { beforeEach, describe, expect, it } from 'vitest'
import type { Capabilities } from '../api/types'
import { useSession } from '../store/session'
import { DEFAULT_PANEL, recipeFromPanel, useGenerate } from '../suites/generate/generateStore'
import { countAfter, counted, countHow, noteMenu, noteOn, setHow, useCounts } from './counts'

const P = (key: string, def: unknown) => ({ key, default: def, label: key, kind: 'number' })
const c = (n: number, named: number, right = false, words = 'person') => ({ n, named, right, words, more: named > 0 && n > named && !right })
beforeEach(() => {
  useSession.setState({ capabilities: { params: { count: [P('words', 'person'), P('most', 8), P('least', 0.2), P('threshold', 0.5)] }, models: {} } as unknown as Capabilities })
  useGenerate.setState({ panel: { ...DEFAULT_PANEL, prompt_mode: 'text' } }); useCounts.setState({ mine: {}, counts: { a: c(3, 2), b: c(2, 2), d: c(3, 2, true), e: c(4, 1, false, 'horse') } })
})

describe('the people in a picture', () => {
  it('are a note only where there are more than the words name, and nobody said it is right', () => {
    expect(['a', 'b', 'd', 'gone', null].map((x) => !!noteOn(x))).toEqual([true, false, false, false, false])
    expect(noteMenu('a').map((i) => ('label' in i ? i.label : 'heading' in i ? i.heading : ''))).toEqual(['3 people in it; the words name 2', 'That is right', 'Count them again', 'How they are counted…'])
    expect(noteMenu('b')).toEqual([])
  })
  it('say how many, in words', () => {
    expect([counted(c(1, 0)), counted(c(3, 2), true), counted(c(4, 1, false, 'horse'), true)]).toEqual(['one person in it; the words name 0', '3 people, 2 named', '4 × horse, 1 named'])
  })
  it('are counted after each new picture when the author says so, the way that is set', () => {
    expect('count_after' in recipeFromPanel(useGenerate.getState().panel)).toBe(false)
    setHow({ least: 0.3 }); countAfter(true)
    expect(recipeFromPanel(useGenerate.getState().panel).count_after).toEqual({ words: 'person', most: 8, least: 0.3, threshold: 0.5 })
    setHow({ least: 0.2, most: 4 })                                                                           // a change goes along with the switch on
    expect(recipeFromPanel(useGenerate.getState().panel).count_after).toEqual({ words: 'person', most: 4, least: 0.2, threshold: 0.5 }); expect(useCounts.getState().mine).toEqual({ most: 4 })
    countAfter(false); expect('count_after' in recipeFromPanel(useGenerate.getState().panel)).toBe(false); expect(countHow().most).toBe(4)
  })
})
