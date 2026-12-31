// proto05 wave 4e (D304): drawings kept with a shot's clay are no change of it.
import { describe, expect, it } from 'vitest'
import type { StageDoc } from '../api/types'
import { changedAt } from './shotScene'

const doc = (revision: number, ...drawnFrom: Record<string, number>[]): StageDoc => ({ revision, passes: drawnFrom.map((g, i) => ({ camera_id: `c${i}`, guides: Object.fromEntries(Object.entries(g).map(([k, r]) => [k, { revision: r }])) })) }) as unknown as StageDoc

describe('when the clay was changed last', () => {
  it('is where it stands, less the drawings made of it since', () => {
    expect(changedAt(doc(7))).toBe(7)
    expect(changedAt(doc(7, { depth: 6 }))).toBe(6)                       // drawn from 6: kept with it at 7
    expect(changedAt(doc(8, { depth: 6, pose: 7 }))).toBe(6)
    expect(changedAt(doc(9, { depth: 6, pose: 7 }))).toBe(9)              // and changed after that
    expect(changedAt(doc(8, { depth: 6 }, { depth: 7 }))).toBe(6)         // through another camera
  })
})
