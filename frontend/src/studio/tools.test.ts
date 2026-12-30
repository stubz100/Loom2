// proto05 (D301): the open picture's tools: every tool has its place in the column, and the column widens before it is cut off.
import { describe, expect, it } from 'vitest'
import { TOOLS } from '../suites/edit/editCommands'
import { columnsFor, GROUPS, toolName } from './Tools'

describe('the tools of the open picture', () => {
  it('shows every tool of the editor once, none hidden behind another', () => {
    expect(GROUPS.flat().slice().sort()).toEqual(TOOLS.map((t) => t[0]).slice().sort())
    expect(toolName('ai')).toBe('Pick a thing')
    expect(toolName('brush')).toBe('Brush')
  })
  it('takes one column when there is height for it, more when there is less, four at the most', () => {
    const n = [6, 6, 4]                                                 // 16 icons of 34 px, 2 px between, two lines of 9 px, 8 px of edge
    expect(columnsFor(602, n)).toBe(1)
    expect(columnsFor(601, n)).toBe(2)
    expect(columnsFor(314, n)).toBe(2)
    expect(columnsFor(313, n)).toBe(3)
    expect(columnsFor(100, n)).toBe(4)
  })
})
