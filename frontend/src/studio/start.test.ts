import { describe, expect, it } from 'vitest'
import { startWish } from './studioStore'

const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) } }

describe('which version a start opens (scripts/dev.ps1)', () => {
  it('asks once for each start: after a reload the choice made in the app stands', () => {
    const kept = memory()
    expect(startWish('new@1', '?token=t&port=8766', kept)).toBe(true)
    expect(startWish('new@1', '?token=t&port=8766', kept)).toBeNull()
    expect(startWish('today@2', '', kept)).toBe(false)                      // the next start, in the same browser tab
    expect(startWish('new@3', '', kept)).toBe(true)
  })
  it('leaves it to the address, and to a window of its own', () => {
    const kept = memory()
    expect(startWish('new@1', '?next=0', kept)).toBeNull()
    expect(startWish('new@1', '?view=loupe', kept)).toBeNull()
    expect(startWish('new@1', '', kept)).toBe(true)                         // neither used the start up
  })
  it('says nothing without the script, or with a word it does not know', () => {
    expect(startWish(undefined, '', memory())).toBeNull()
    expect(startWish('@1', '', memory())).toBeNull()
  })
})
