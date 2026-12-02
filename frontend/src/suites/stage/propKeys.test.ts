// K7c (proto03 17 §2.3): keys on declared properties — the values between keys (straight, eased, held; a colour blended, a yes/no held),
// the edits (one key per frame, moved, refused onto another, eased, removed at a frame), and the scene read with them.
import { describe, expect, it } from 'vitest'
import type { StageDoc } from '../../api/types'
import { keyframesOf, sampleDoc } from './anim'
import { KEYABLE, propKeysOf, sampleProps, valueAt, withoutPropKey, withoutPropKeysAt, withPropEase, withPropKey, withPropKeyMoved, type PropKey } from './propKeys'

const k = (frame: number, value: PropKey['value'], ease: PropKey['ease'] = 'linear'): PropKey => ({ frame, value, ease })
const light = { id: 'sun', kind: 'light', name: 'Sun', visible: true, light: { intensity: 2, colour: '#000000', softness: 0.3, shadows: true, target: [0, 1, 0] } }
const doc = (keyframes: unknown = { camera: {}, objects: {} }) => ({ id: 'stg_1', objects: [light], cameras: [], keyframes, tracks: {}, range: { start: 0, end: 48 } }) as unknown as StageDoc

describe('keys on declared properties (K7c)', () => {
  it('reads a value between keys: straight, eased, held; a colour blended; a yes/no held', () => {
    expect(valueAt([k(0, 1), k(48, 5)], 24, 'number')).toBe(3)
    expect(valueAt([k(0, 1), k(48, 5, 'ease')], 12, 'number')).toBeCloseTo(1 + 4 * 0.15625)             // smoothstep(0.25)
    expect(valueAt([k(0, 1), k(48, 5, 'hold')], 47, 'number')).toBe(1)                                   // held until the later key
    expect(valueAt([k(10, 1), k(20, 5)], 0, 'number')).toBe(1)                                           // before the first: the first
    expect(valueAt([k(10, 1), k(20, 5)], 30, 'number')).toBe(5)
    expect(valueAt([k(0, '#000000'), k(10, '#ff8000')], 5, 'colour')).toBe('#804000')
    expect(valueAt([k(0, true), k(10, false)], 9, 'bool')).toBe(true)
    expect(valueAt([], 3, 'number')).toBeUndefined()
    expect(KEYABLE.map((x) => x.path)).toEqual(['light.intensity', 'light.colour', 'light.softness', 'visible'])
  })

  it('edits keys — one per frame, moved (not onto another), eased, removed — and the scene is read with them', () => {
    let d = withPropKey(doc(), 'sun', 'light.intensity', 0, 1)
    d = withPropKey(d, 'sun', 'light.intensity', 48, 6)
    d = withPropKey(d, 'sun', 'light.intensity', 48, 5)                                                   // the same frame: replaced
    expect(propKeysOf(d).sun['light.intensity'].map((x) => [x.frame, x.value, x.ease])).toEqual([[0, 1, 'ease'], [48, 5, 'ease']])
    expect(keyframesOf(d).props).toEqual(propKeysOf(d))                                                   // carried by every edit that spreads the keyframes
    expect(sampleDoc(d, 24).objects[0].light!.intensity).toBeCloseTo(3)                                    // eased, at the half: smoothstep(0.5) = 0.5
    expect(sampleProps(light as never, propKeysOf(d).sun, 48).light!.intensity).toBe(5)
    d = withPropEase(d, 'sun', 'light.intensity', 48, 'hold')
    expect(sampleDoc(d, 40).objects[0].light!.intensity).toBe(1)
    expect(propKeysOf(withPropKeyMoved(d, 'sun', 'light.intensity', 48, 0)).sun['light.intensity'].map((x) => x.frame)).toEqual([0, 48])   // refused
    const moved = withPropKeyMoved(d, 'sun', 'light.intensity', 48, 60, 7)
    expect(propKeysOf(moved).sun['light.intensity'].map((x) => [x.frame, x.value])).toEqual([[0, 1], [60, 7]])
    d = withPropKey(d, 'sun', 'visible', 24, false)
    expect(sampleDoc(d, 30).objects[0].visible).toBe(false)
    expect(Object.keys(propKeysOf(withoutPropKeysAt(d, 24)).sun)).toEqual(['light.intensity'])            // a lane with no key left goes
    expect(propKeysOf(withoutPropKey(withoutPropKey(d, 'sun', 'light.intensity', 0), 'sun', 'light.intensity', 48)).sun['light.intensity']).toBeUndefined()
  })
})
