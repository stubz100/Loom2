// proto05 wave 1: how pictures are laid out — the Sketches wall in rows that fill the width, each picture in its own shape; the board like
// a comic, small, normal and large keyframes packed in the order of the story.
import type { components } from '../api/schema'

export interface WallRow { from: number; to: number; height: number }
/** Rows of about `target` px that fill `width`; the last one keeps the target height. `ratios`: each picture's width over its height. */
export function wallRows(ratios: number[], width: number, target: number, gap: number): WallRow[] {
  const rows: WallRow[] = []
  let from = 0, sum = 0
  for (let i = 0; i < ratios.length; i++) {
    sum += ratios[i]
    const height = (width - gap * (i - from)) / sum
    if (height <= target) { rows.push({ from, to: i + 1, height: Math.max(40, height) }); from = i + 1; sum = 0 }
  }
  if (from < ratios.length) rows.push({ from, to: ratios.length, height: target })
  return rows
}

export type BoardSize = components['schemas']['Board']['sizes'][string]
/** A keyframe's side in board units: three small ones are as wide as a large one, two normal ones too. */
export const UNITS: Record<BoardSize, number> = { small: 2, normal: 3, large: 6 }
export interface Cell { col: number; row: number; size: number }

/** The board's cells: a row of the page is as high as its largest keyframe; beside a larger one the smaller ones stack downwards, so the
 *  story still reads down each stack and then to the right. A larger one than the row began with starts a new row. */
export function boardCells(sizes: BoardSize[], cols: number): { cells: Cell[]; rows: number } {
  const cells: Cell[] = []
  let top = 0, height = 0, col = 0, stack = { col: 0, size: 0, used: 0 }
  for (const s of sizes) {
    const size = Math.min(UNITS[s], cols)
    if (height && size === stack.size && stack.used + size <= height) { cells.push({ col: stack.col, row: top + stack.used, size }); stack.used += size; continue }
    if (!height || size > height || col + size > cols) { top += height; height = size; col = 0 }
    cells.push({ col, row: top, size })
    stack = { col, size, used: size }
    col += size
  }
  return { cells, rows: top + height }
}

/** The order after `moved` were dropped before or after `at` (they keep their own order). */
export function reordered(order: string[], moved: string[], at: string, after: boolean): string[] {
  const set = new Set(moved)
  if (set.has(at)) {                                                          // dropped on one of themselves: around the next that stays
    const rest = order.filter((k) => !set.has(k) || k === at)
    return rest.flatMap((k) => (k === at ? order.filter((x) => set.has(x)) : [k]))
  }
  const rest = order.filter((k) => !set.has(k)), i = rest.indexOf(at)
  if (i < 0) return order
  return [...rest.slice(0, after ? i + 1 : i), ...order.filter((k) => set.has(k)), ...rest.slice(after ? i + 1 : i)]
}
