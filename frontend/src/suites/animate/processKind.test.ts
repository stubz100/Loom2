// RS6b (D197 Q9 · Q12): Process's kind — the version's method, Layered when none, Extend while it is picked.
import { describe, expect, it } from 'vitest'
import { processKind } from './processKind'

describe('RS6b: the kind Process shows', () => {
  it("is the version's method, Layered when none or unknown, Extend while picked", () => {
    expect([processKind(null, false), processKind('one_pass', false), processKind('start_still', false), processKind('speaking', false), processKind('nonsense', false)])
      .toEqual(['layered', 'one_pass', 'start_still', 'speaking', 'layered'])
    expect(processKind('one_pass', true)).toBe('extend')
  })
})
