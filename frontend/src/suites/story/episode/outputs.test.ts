// K8a (D214): a strip's state is the output its clip is (else an older draft); it is offered the shot's best output when that is another
// clip at least as high — the rules of the server's strips.py, mirrored.
import { describe, expect, it } from 'vitest'
import { newerOf, stateOf, type ShotOutput } from './outputs'

const o = (state: ShotOutput['state'], clip_id: string, version = 'v1'): ShotOutput => ({ state, version, clip_id })

describe('strips (K8a)', () => {
  it('reads a strip state and its newer output as strips.py does', () => {
    const outs = [o('final', 'c_fin'), o('draft', 'c_dr', 'v2'), o('animatic', 'c_an', 'v2')]
    expect([stateOf(outs, 'c_fin'), stateOf(outs, 'c_an'), stateOf(outs, 'c_old'), stateOf(undefined, 'c')]).toEqual(['final', 'animatic', null, null])
    expect(newerOf(outs, 'c_an')?.clip_id).toBe('c_fin')
    expect(newerOf(outs, 'c_old')?.clip_id).toBe('c_fin')
    expect(newerOf(outs, 'c_fin')).toBeNull()
    expect(newerOf([o('draft', 'c_dr'), o('animatic', 'c_an2')], 'c_dr')).toBeNull()      // a draft strip is never offered an animatic
    expect(newerOf([o('animatic', 'c_an2')], 'c_an')?.clip_id).toBe('c_an2')               // an older take (re-recorded): the shot's best
    expect(newerOf(outs, null)).toBeNull()
  })
})
