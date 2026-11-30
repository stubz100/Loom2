// K1d (D210, proto03 11): a pass's name and its own strength are PassBody's declared choices (`/capabilities.params.pass`) — the store
// reads them there, a pass with no strength of its own takes the declared default.
import { afterEach, describe, expect, it } from 'vitest'
import type { Capabilities } from '../../api/types'
import { useSession } from '../../store/session'
import { passLabel, passStrength } from './compositionStore'

afterEach(() => useSession.setState({ capabilities: null } as never))

describe('K1d: the passes from their declarations', () => {
  it('names each pass and gives its own strength, else the declared default', () => {
    useSession.setState({ capabilities: { params: { pass: [
      { key: 'preset', label: 'pass', kind: 'choice', default: 'cleanup', options: [{ value: 'cleanup', label: 'Clean up', sets: { strength: 0.1 } },
        { value: 'creative', label: 'Creative', sets: { strength: 0.35 } }, { value: 'face', label: 'Face' }] },
      { key: 'strength', label: 'strength', kind: 'number', default: 0.2, min: 0.02, max: 0.9 }] } } as unknown as Capabilities })
    expect([passLabel('cleanup'), passLabel('creative'), passLabel('nope')]).toEqual(['Clean up', 'Creative', 'nope'])
    expect([passStrength('creative'), passStrength('face')]).toEqual([0.35, 0.2])
  })
})
