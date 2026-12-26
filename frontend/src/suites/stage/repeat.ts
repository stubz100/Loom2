// proto04_world PW1 (D272, D269): Repeat — live copies of one set, prop, mesh or plane in a row or a grid. The copies are the thing itself
// again (its model, its look, its view layer), locked, with ids `‹id›~r‹n›` so a pick on one picks the thing (scatter.ts' instance rule);
// `expanded` (scatter.ts) adds them wherever the scene is read, so the viewport, the passes and a final see them as any other thing. Pure and
// seeded: the same document gives the same copies everywhere; none is stored. Every setting is the author's (Properties' Repeat fold).
import type { StageObject } from '../../api/types'

export type RepeatSpec = NonNullable<StageObject['repeat']>

/** What a new Repeat starts at — every value then changed in Properties. */
export const REPEAT_START: RepeatSpec = { count: 3, step: [1, 0, 0], rows: 1, row_step: [0, 0, 1], turn: 0, jitter: 0, jitter_turn: 0, seed: 1 }

/** A step on the thing's own axes (x across, y up, z depth) turned with it about y — world metres. */
export function turned(step: readonly number[], yawDeg: number): number[] {
  const a = (yawDeg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a)
  return [step[0] * c + step[2] * s, step[1], -step[0] * s + step[2] * c]
}

function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const r3 = (v: number) => +v.toFixed(4)

/** The copies a repeated thing stands for (the thing itself is the first and is not among them). */
export function copiesOf(o: StageObject): StageObject[] {
  const spec = o.repeat
  if (!spec || o.kind === 'mannequin' || o.kind === 'light' || o.kind === 'scatter') return []
  const yaw = o.transform.rot[1] ?? 0
  const step = turned(spec.step, yaw), row = turned(spec.row_step, yaw)
  const r = rng(spec.seed * 2654435761)
  const out: StageObject[] = []
  for (let j = 0; j < spec.rows; j++) {
    for (let i = 0; i < spec.count; i++) {
      if (i === 0 && j === 0) continue
      const jx = spec.jitter ? (r() - 0.5) * 2 * spec.jitter : 0, jz = spec.jitter ? (r() - 0.5) * 2 * spec.jitter : 0
      const jt = spec.jitter_turn ? (r() - 0.5) * 2 * spec.jitter_turn : 0
      const p = o.transform.pos
      const pos = [r3(p[0] + step[0] * i + row[0] * j + jx), r3(p[1] + step[1] * i + row[1] * j), r3(p[2] + step[2] * i + row[2] * j + jz)]
      const rot = [o.transform.rot[0], r3(yaw + spec.turn * i + jt), o.transform.rot[2]]
      const n = j * spec.count + i
      out.push({ ...o, id: `${o.id}~r${n}`, name: `${o.name} ${n + 1}`, locked: true, repeat: null, transform: { ...o.transform, pos, rot } })
    }
  }
  return out
}

/** How many things a repeat makes, the thing itself counted. */
export const repeatTotal = (spec: RepeatSpec): number => spec.count * spec.rows
