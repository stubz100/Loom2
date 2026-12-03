// K8d (D215, proto03 18 §4.2): a set's blocks edited — the first edit copies the blocks its kind lays (nothing else moves); a block moved,
// added (the next free id of its part, its inner side a new face) and removed (its face's record with it); laid from the kind again.
import { describe, expect, it } from 'vitest'
import { blocksOf, setFaces, type PlaceSetDoc } from './placeSet'
import { addBlock, ownBlocks, relaid, withBlock, withoutBlock } from './setBlocks'
import { bakeKey } from './setOverlay'

const room: PlaceSetDoc & { faces: { id: string }[] } = { kind: 'room', sizes: { width: 5, depth: 6, height: 2.8 }, faces: [{ id: 'floor' }, { id: 'wall_back' }] }
const cam = { pos: [0, 1.6, 2], target: [0, 1.3, -3], roll: 0, focal_mm: 24, sensor_mm: 36 }

describe("a set's blocks edited (K8d)", () => {
  it('writes its own blocks on the first edit, the others as its kind laid them', () => {
    expect(room.blocks).toBeUndefined()
    const moved = withBlock(room, 'wall_back', { pos: [0, 0, -4.1] })
    expect(moved.blocks!.map((b) => b.id)).toEqual(blocksOf(room).map((b) => b.id))
    expect(setFaces(moved).find((f) => f.id === 'wall_back')!.origin.z).toBeCloseTo(-4, 6)               // the face moved with its block
    expect(setFaces(moved).find((f) => f.id === 'floor')).toEqual(setFaces(room).find((f) => f.id === 'floor'))
    ownBlocks(moved)[0].pos[0] = 99                                                                        // a copy: the record is not touched
    expect(moved.blocks![0].pos[0]).toBe(0)
  })
  it('adds a block whose inner side is a new face, the next free id of its part; removes one with its face', () => {
    const a = addBlock(room, 'wall')
    expect(a.id).toBe('wall_2')
    expect(addBlock(a.ps, 'wall').id).toBe('wall_3')
    expect(addBlock(room, 'front').id).toBe('facade_2')
    expect(setFaces(a.ps).map((f) => f.id)).toContain('wall_2')
    const gone = withoutBlock(room, 'wall_back')
    expect(setFaces(gone).map((f) => f.id)).not.toContain('wall_back')
    expect(gone.faces.map((f) => f.id)).toEqual(['floor'])
    expect(relaid(gone).blocks).toBeNull()
    expect(setFaces(relaid(gone)).map((f) => f.id)).toContain('wall_back')
  })
  it("keeps a set's bake key unless it keeps blocks of its own; a block moved asks for a bake again", () => {
    const k = bakeKey(room, cam)
    expect(k).not.toContain('"b"')                                                                      // the key every set baked before K8d has
    const moved = withBlock(room, 'wall_back', { size: [5, 3, 0.2] })
    expect(bakeKey(moved, cam)).not.toBe(k)
    expect(bakeKey(withBlock(room, 'wall_back', {}), cam)).not.toBe(k)                                      // its own blocks, though laid the same: baked once more
  })
})
