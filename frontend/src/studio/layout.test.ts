import { describe, expect, it } from 'vitest'
import { boardCells, reordered, wallRows } from './layout'
import { dragFraming, framedStyle, framingHeight, pastEdge, wholeFraming } from './framing'

const A = 16 / 9
describe('the wall', () => {
  it('fills every row but the last and shows every picture once, in order', () => {
    const ratios = [1.5, 0.75, 1, 1.78, 1.33, 0.6, 2.35, 1]
    const rows = wallRows(ratios, 1000, 220, 10)
    expect(rows.map((r) => [r.from, r.to]).flat()).toEqual(rows.flatMap((r, i) => [i ? rows[i - 1].to : 0, r.to]))
    expect(rows[rows.length - 1].to).toBe(ratios.length)
    for (const r of rows.slice(0, -1)) {
      const wide = ratios.slice(r.from, r.to).reduce((s, x) => s + x * r.height, 0) + 10 * (r.to - r.from - 1)
      expect(wide).toBeCloseTo(1000, 3)
      expect(r.height).toBeLessThanOrEqual(220)
    }
    expect(wallRows([], 1000, 220, 10)).toEqual([])
  })
})

describe('the board like a comic', () => {
  it('stacks two normal ones beside a large one, then goes on to the right', () => {
    const { cells, rows } = boardCells(['large', 'normal', 'normal', 'normal', 'normal'], 12)
    expect(cells).toEqual([{ col: 0, row: 0, size: 6 }, { col: 6, row: 0, size: 3 }, { col: 6, row: 3, size: 3 }, { col: 9, row: 0, size: 3 }, { col: 9, row: 3, size: 3 }])
    expect(rows).toBe(6)
  })
  it('starts a new row for a larger one, and never lets two overlap or leave the page', () => {
    const kinds = ['small', 'normal', 'large'] as const
    for (let seed = 1; seed < 60; seed++) {
      const sizes = Array.from({ length: 14 }, (_, i) => kinds[(seed * (i + 3) * 7 + i * i) % 3])
      for (const cols of [3, 6, 9, 12, 18]) {
        const { cells, rows } = boardCells(sizes, cols), taken = new Set<string>()
        cells.forEach((c) => { for (let x = c.col; x < c.col + c.size; x++) for (let y = c.row; y < c.row + c.size; y++) {
          expect(x).toBeLessThan(cols); expect(y).toBeLessThan(rows)
          expect(taken.has(`${x},${y}`)).toBe(false); taken.add(`${x},${y}`) } })
      }
    }
  })
  it('moves keyframes together and keeps their order', () => {
    expect(reordered(['a', 'b', 'c', 'd'], ['d', 'a'], 'b', true)).toEqual(['b', 'a', 'd', 'c'])
    expect(reordered(['a', 'b', 'c', 'd'], ['c'], 'a', false)).toEqual(['c', 'a', 'b', 'd'])
    expect(reordered(['a', 'b', 'c', 'd'], ['a', 'c'], 'c', true)).toEqual(['b', 'a', 'c', 'd'])
    expect(reordered(['a', 'b'], ['a'], 'gone', true)).toEqual(['a', 'b'])
  })
})

describe('the framing', () => {
  it('is the largest inside a picture, or the smallest around it', () => {
    const tall = wholeFraming(1000, 1500, A)
    expect(tall.width).toBe(1); expect(tall.y).toBeCloseTo((1 - framingHeight(1, 1000, 1500, A)) / 2)
    const round = wholeFraming(1000, 1500, A, 'around')
    expect(framingHeight(round.width, 1000, 1500, A)).toBeCloseTo(1); expect(round.x).toBeCloseTo((1 - round.width) / 2)
    expect(pastEdge(tall, 1000, 1500, A)).toBe(false); expect(pastEdge(round, 1000, 1500, A)).toBe(true)
  })
  it('lays the picture so that the framing fills the box', () => {
    expect(framedStyle({ x: 0.25, y: 0.5, width: 0.5, bars: '#000000' }, 1600, 1800, A)).toEqual({ width: '200%', left: '-50%', height: '400%', top: '-200%' })
  })
  it('keeps the opposite corner and the format while a corner is dragged', () => {
    const f = { x: 0.2, y: 0.2, width: 0.4, bars: '#000000' }, w = 1200, h = 900
    const nw = dragFraming(f, 'nw', -0.1, 0, w, h, A)
    expect(nw.width).toBeCloseTo(0.5); expect(nw.x + nw.width).toBeCloseTo(0.6)
    expect(nw.y + framingHeight(nw.width, w, h, A)).toBeCloseTo(f.y + framingHeight(f.width, w, h, A))
    const se = dragFraming(f, 'se', 0, 0.09, w, h, A)
    expect([se.x, se.y]).toEqual([0.2, 0.2]); expect(framingHeight(se.width, w, h, A) - framingHeight(f.width, w, h, A)).toBeCloseTo(0.09)
    expect(dragFraming(f, 'se', -5, 0, w, h, A).width).toBe(0.02)
  })
})
