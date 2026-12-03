// K8d (D215, proto03 18 §4.2): a set's blocks edited — pure, so the set builder's rows, its commands and the tests agree. The first edit
// writes the set's own blocks (copied from the ones its kind lays); a block moved, sized or turned; one added (a wall, a slab, a row of
// fronts — its inner side a new face, baked and filled as any) or removed (its face's record with it); *Lay from the kind again* drops the
// set's own, so its kind, sizes and parts lay it once more.
import { blocksOf, type PlaceSetDoc, type SetBlock } from './placeSet'

export type BlockPart = 'wall' | 'slab' | 'front'
type WithFaces = PlaceSetDoc & { faces?: { id: string }[] }

/** The set's own blocks, or a copy of the ones its kind lays (the first edit's start). */
export const ownBlocks = (ps: PlaceSetDoc): SetBlock[] => (ps.blocks ?? blocksOf(ps)).map((b) => ({ ...b, pos: [...b.pos], size: [...b.size] }))

/** A block changed — moved, sized or turned. */
export function withBlock<T extends PlaceSetDoc>(ps: T, id: string, patch: Partial<Pick<SetBlock, 'pos' | 'size' | 'yaw'>>): T {
  return { ...ps, blocks: ownBlocks(ps).map((b) => (b.id === id ? { ...b, ...patch } : b)) }
}

/** A block taken out, and its face's record with it (what it baked and filled stays in the Bin). */
export function withoutBlock<T extends WithFaces>(ps: T, id: string): T {
  return { ...ps, blocks: ownBlocks(ps).filter((b) => b.id !== id), ...(ps.faces ? { faces: ps.faces.filter((f) => f.id !== id) } : {}) }
}

const SHAPES: Record<BlockPart, { prefix: string; size: number[]; inner: SetBlock['inner']; y: number }> = {
  wall: { prefix: 'wall', size: [3, 2.6, 0.2], inner: 'pz', y: 0 },          // its inner side a wall's (filled plain in a room, E38)
  slab: { prefix: 'floor', size: [3, 0.2, 3], inner: 'py', y: -0.2 },         // its top a floor's
  front: { prefix: 'facade', size: [1, 6, 6], inner: 'px', y: 0 },          // a row of fronts (filled as an elevation, D170)
}

/** A new block in the set's middle, its id the next free of its part (`wall_2`) — the face its inner side is. */
export function addBlock<T extends PlaceSetDoc>(ps: T, part: BlockPart): { ps: T; id: string } {
  const have = ownBlocks(ps)
  const s = SHAPES[part]
  let n = 2
  while (have.some((b) => b.id === `${s.prefix}_${n}`)) n++
  const id = `${s.prefix}_${n}`
  return { ps: { ...ps, blocks: [...have, { id, part: part === 'front' ? 'facade' : part === 'slab' ? 'floor' : 'wall', pos: [0, s.y, 0], size: [...s.size], inner: s.inner }] }, id }
}

/** The set laid from its kind again: its own blocks dropped (the faces they added keep their records until they are baked again). */
export const relaid = <T extends PlaceSetDoc>(ps: T): T => ({ ...ps, blocks: null })
