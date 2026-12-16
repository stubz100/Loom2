// D239: a group of a scene's things is drawn as one object in a final — its top decides: a 3D model or an image plane gives the group one
// layer (every thing under it in that layer's passes, lit and shadowed together), a set or a block puts the group on the plate (D226);
// what hangs on a figure stays a layer of its own (D129).
import { describe, expect, it } from 'vitest'
import type { StageDoc, StageObject } from '../../api/types'
import { groupOf, groupRoot, inFinal, planFinal } from './finalShot'

const obj = (id: string, kind: StageObject['kind'], extra: Partial<StageObject> = {}): StageObject => ({ id, kind, name: id, preset: null, asset_id: null,
  transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, parent: null, parent_joint: null, locked: false, visible: true, colour_id: 1, pose: null,
  billboard: false, profile_id: null, version: null, body: null, detail: null, path: null, shadow_proxy: null, exact: true, ...extra } as unknown as StageObject)
const doc = (objects: StageObject[]) => ({ objects, range: { start: 0, end: 24 } }) as unknown as StageDoc

describe('groups in a final (D239)', () => {
  const cart = obj('cart', 'mesh', { name: 'Cart' })
  const crate = obj('crate', 'prop', { parent: 'cart' } as Partial<StageObject>)          // a block on the cart
  const lid = obj('lid', 'prop', { parent: 'crate' } as Partial<StageObject>)             // on the block, two down
  const wall = obj('wall', 'prop', { name: 'Wall' })                                       // a block: scenery
  const lamp = obj('lamp', 'mesh', { parent: 'wall' } as Partial<StageObject>)            // a 3D model hung on the wall
  const nora = obj('nora', 'mannequin', { name: 'Nora' })
  const bag = obj('bag', 'prop', { parent: 'nora' } as Partial<StageObject>)              // on the figure, not in a hand
  const cup = obj('cup', 'mesh', { parent: 'nora', parent_joint: 'r_hand' } as Partial<StageObject>)
  const d = doc([obj('set', 'set'), obj('light', 'light'), cart, crate, lid, wall, lamp, nora, bag, cup])

  it("finds a thing's group by its top, stopping at a figure", () => {
    expect(groupRoot(d, lid).id).toBe('cart')
    expect(groupRoot(d, lamp).id).toBe('wall')
    expect(groupRoot(d, bag).id).toBe('bag')
    expect(groupOf(d, cart).sort()).toEqual(['cart', 'crate', 'lid'])
  })
  it('a 3D model with things under it is one layer of them all; a block with a model on it is scenery; what hangs on a figure is its own layer', () => {
    const p = planFinal(d, 24)
    expect(p.layers.map((l) => l.id)).toEqual(['plate', 'cart', 'nora', 'bag', 'cup', 'shadows'])
    expect(p.layers.find((l) => l.id === 'cart')!.objects!.sort()).toEqual(['cart', 'crate', 'lid'])
    expect(p.layers.find((l) => l.id === 'bag')!.objects).toBeUndefined()            // alone: drawn as before
  })
  it('says in the inspector how each is drawn', () => {
    expect(inFinal(d, cart).how).toBe('layer')
    expect(inFinal(d, lid)).toMatchObject({ how: 'group', root: { id: 'cart' } })
    expect(inFinal(d, lamp)).toMatchObject({ how: 'plate', root: { id: 'wall' } })
    expect(inFinal(d, wall).how).toBe('plate')
    expect(inFinal(d, bag).how).toBe('layer')
  })
  it('a hidden thing of a group is left out of its layer', () => {
    const p = planFinal(doc([cart, { ...crate, visible: false }, lid]), 24)
    expect(p.layers.find((l) => l.id === 'cart')!.objects!.sort()).toEqual(['cart', 'lid'])
  })
})
