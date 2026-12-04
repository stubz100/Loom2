// JF4 (proto03_rev 03; review J15, J16): a pick shows its tab (D217) — in World › Clay too, after Entity was clicked; Episode's Output tab
// comes forward for an export that lands while Episode is open, not for one made before.
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { activeTab, showTab } from '../../frame/Properties'
import { benchPickKey } from './worldStore'

const none = { selected: null, selectedCamera: null, selectedLine: null, stageSelected: false }
let host: HTMLDivElement | null = null
afterEach(() => { host?.remove(); host = null })

describe('JF4 (J15): World › Clay picks bring Object forward', () => {
  it('nothing picked is no pick; a thing, a camera, a line or the stage is one, and another pick is another key', () => {
    expect(benchPickKey(none)).toBe('')
    const a = benchPickKey({ ...none, selected: 'obj_1' }), b = benchPickKey({ ...none, selected: 'obj_2' })
    expect(a).not.toBe('')
    expect(a).not.toBe(b)
    expect(benchPickKey({ ...none, selectedCamera: 'cam_1' })).not.toBe('')
    expect(benchPickKey({ ...none, stageSelected: true })).not.toBe('')
  })
  it('Entity chosen by hand holds for its pick; a new pick shows Object', () => {
    const ids = ['object', 'entity', 'project'] as const
    const first = { tab: 'object' as const, key: `prf_1|${benchPickKey({ ...none, selected: 'obj_1' })}` }
    const chosen = { tab: 'entity' as const, pick: first.key }                 // Entity clicked while obj_1 was picked
    expect(activeTab([...ids], first, chosen)).toBe('entity')
    const next = { tab: 'object' as const, key: `prf_1|${benchPickKey({ ...none, selected: 'obj_2' })}` }
    expect(activeTab([...ids], next, chosen)).toBe('object')                  // before JF4 the pick was always null: Entity stayed
  })
})

describe('JF4 (J16): Episode shows Output for a new export only', () => {
  it('mounted with an export made before, it keeps its tab; an export landing while open shows Output', async () => {
    const { useSequence } = await import('../../suites/story/episode/sequenceStore')
    const { EpisodeProperties } = await import('../../suites/story/StoryParts')
    useSequence.setState({ lastExport: { format: 'mp4', path: 'F:/out/a.mp4' } } as never)
    host = document.createElement('div'); document.body.appendChild(host)
    const root = createRoot(host)
    act(() => root.render(<EpisodeProperties />))
    const tab = () => host!.querySelector('[data-testid="properties"]')!.getAttribute('data-tab')
    expect(tab()).toBe('strip')                                               // not news: the strip's tab stays
    act(() => useSequence.setState({ lastExport: { format: 'mp4', path: 'F:/out/b.mp4' } } as never))
    expect(tab()).toBe('output')
    act(() => root.unmount())
    showTab('episode', 'strip')
  })
})
