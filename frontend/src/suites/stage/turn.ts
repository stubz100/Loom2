// D281: a turn read back from what is drawn. three.js gives a turn past 90° about the upright axis as half turns about the other two with the
// rest between (180, 60, 180 for 120); the same turn has a plain form, and that is the one kept and shown. Pure (pieces.test.ts).
import type { Matrix4 } from 'three'

const wrap = (d: number): number => (d > 180 ? d - 360 : d <= -180 ? d + 360 : d) + 0
/** The same turn (degrees, X · Y · Z order) in its plainer form: the one that leans less about X and Z. */
export function plainTurn([x, y, z]: number[]): [number, number, number] {
  const other: [number, number, number] = [wrap(x + 180), wrap(180 - y), wrap(z + 180)]
  return Math.abs(other[0]) + Math.abs(other[2]) < Math.abs(x) + Math.abs(z) - 1e-6 ? other : [x, y, z]
}
/** How far a drawn thing is turned about the upright axis, in radians, whatever angles it was given. */
export const yawOf = (world: Matrix4): number => Math.atan2(world.elements[8], world.elements[10])
