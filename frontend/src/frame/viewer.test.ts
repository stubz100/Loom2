// D299: the large picture goes through the ones it stood among, and stops at either end.
import { beforeEach, describe, expect, it } from 'vitest'
import { beside, look, lookNoMore, step, useViewer } from './viewer'

const now = () => useViewer.getState().id
beforeEach(lookNoMore)
describe('the large picture', () => {
  it('goes to the next and the one before, no further than the ends', () => {
    look('b', ['a', 'b', 'b', 'c']); expect([beside(-1), now(), beside(1)]).toEqual(['a', 'b', 'c'])
    step(1); step(1); expect([now(), beside(1)]).toEqual(['c', null])
    step(-1); step(-1); step(-1); expect([now(), beside(-1)]).toEqual(['a', null])
  })
  it('stands alone when it is not one of them, and is gone when closed', () => {
    look('x', ['a', 'b']); expect(useViewer.getState().among).toEqual(['x']); expect([beside(-1), beside(1)]).toEqual([null, null])
    lookNoMore(); expect(now()).toBeNull(); step(1); expect(now()).toBeNull()
  })
})
