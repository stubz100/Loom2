import { describe, expect, it } from 'vitest'
import { nodeForShot } from './types'

const nodes = { na: { shot_id: 'sa' }, nb: { shot_id: 'sb' }, choice: { shot_id: null } }
describe('nodeForShot (the Flow node in step with the open shot)', () => {
  it("picks the shot's own node", () => expect(nodeForShot('na', { id: 'sb', owner_node: 'nb' }, nodes)).toBe('nb'))
  it('leaves it when already picked', () => expect(nodeForShot('nb', { id: 'sb', owner_node: 'nb' }, nodes)).toBeUndefined())
  it("drops another shot's node when the shot's own is not in the Flow yet", () => expect(nodeForShot('na', { id: 'sb', owner_node: 'nx' }, nodes)).toBeNull())
  it('keeps a node with no shot picked by hand', () => expect(nodeForShot('choice', { id: 'sb', owner_node: null }, nodes)).toBeUndefined())
  it('leaves the node alone with no shot open', () => expect(nodeForShot('na', undefined, nodes)).toBeUndefined())
})
