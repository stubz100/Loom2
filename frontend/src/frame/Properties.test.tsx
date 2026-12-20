// K9a (D217, proto03 19 §2): Properties — the tab rule (a pick shows its tab; a tab picked by hand stays until the next pick; nothing picked:
// the first), the Project tab ending the row while a project is open, and an inspector's frame: a pane inside Properties, its own column
// outside, its classes and test id kept either way.
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { useSession } from '../store/session'
import { activeTab, Pane, Properties } from './Properties'

let host: HTMLDivElement | null = null
afterEach(() => { host?.remove(); host = null; useSession.setState({ project: null } as never) })
const mount = (el: React.ReactElement) => {
  host = document.createElement('div'); document.body.appendChild(host)
  const root = createRoot(host)
  act(() => root.render(el))
  return root
}

describe('K9a: the tab shown (D217)', () => {
  const ids = ['object', 'shot', 'project'] as const
  it('shows the pick\'s tab, else the first', () => {
    expect(activeTab([...ids], null, undefined)).toBe('object')
    expect(activeTab([...ids], { tab: 'shot', key: 'a' }, undefined)).toBe('shot')
    expect(activeTab([], null, undefined)).toBeNull()
  })
  it('keeps a tab picked by hand until the next pick', () => {
    expect(activeTab([...ids], { tab: 'object', key: 'cube' }, { tab: 'project', pick: 'cube' })).toBe('project')
    expect(activeTab([...ids], { tab: 'object', key: 'cam' }, { tab: 'project', pick: 'cube' })).toBe('object')      // another pick: its tab
    expect(activeTab([...ids], null, { tab: 'shot', pick: '' })).toBe('shot')                                       // nothing picked, kept
    expect(activeTab(['object', 'project'], null, { tab: 'shot', pick: '' })).toBe('object')                         // a tab not offered here
  })
})

describe('K9a: Properties', () => {
  it('draws the tabs with the Bin tab last (D268: the Project tab\'s facts are Settings\'), the active one\'s body, and switches on a click and on a new pick', () => {
    useSession.setState({ project: { open: true, name: 'Followed', path: 'F:/p', format: { width: 1920, height: 1080, fps: 24, default_tier: 'draft' }, size_cap_gb: 100, free_space_gb: 50, scene_seconds: 5 } } as never)
    const tabs = [{ id: 'object' as const, body: <Pane testId="clay-inspector">the cube</Pane> }]
    const root = mount(<Properties place="t1" tabs={tabs} pick={{ tab: 'object', key: 'cube' }} />)
    const buttons = () => [...host!.querySelectorAll<HTMLButtonElement>('.props-tabs button')]
    expect(buttons().map((b) => b.dataset.tab)).toEqual(['object', 'bin'])
    expect(host!.querySelector('[data-testid="clay-inspector"]')!.textContent).toBe('the cube')
    expect(host!.querySelector('[data-testid="clay-inspector"]')!.tagName).toBe('DIV')                       // a pane inside Properties
    act(() => buttons()[1].click())
    expect(host!.querySelector('[data-testid="properties"]')!.getAttribute('data-tab')).toBe('bin')
    act(() => root.render(<Properties place="t1" tabs={tabs} pick={{ tab: 'object', key: 'cube' }} />))
    expect(host!.querySelector('[data-testid="properties"]')!.getAttribute('data-tab')).toBe('bin')            // the same pick: kept
    act(() => root.render(<Properties place="t1" tabs={tabs} pick={{ tab: 'object', key: 'camera' }} />))
    expect(host!.querySelector('[data-testid="properties"]')!.getAttribute('data-tab')).toBe('object')         // a new pick: its tab
  })
  it('an inspector outside Properties is its own column; with no project, no Bin tab and no tab row for one tab', () => {
    mount(<><Pane className="d-insp" testId="draft-inspector">x</Pane><Properties place="t2" tabs={[{ id: 'node', body: <Pane testId="n">n</Pane> }]} /></>)
    const alone = host!.querySelector('[data-testid="draft-inspector"]')!
    expect(alone.tagName).toBe('ASIDE')
    expect(alone.className).toBe('w-insp d-insp')
    expect(host!.querySelector('.props-tabs')).toBeNull()
    expect(host!.querySelector('[data-testid="n"]')!.className).toBe('props-pane')
  })
})

describe('Properties with nothing of its own (the author, 2026-12-18)', () => {
  it('says nothing is selected — the Bin only on its tab, picked by hand (D268)', () => {
    useSession.setState({ project: { open: true, name: 'Followed', path: 'F:/p', format: { width: 1920, height: 1080, fps: 24, default_tier: 'draft' }, size_cap_gb: 100, free_space_gb: 50, scene_seconds: 5 } } as never)
    mount(<Properties place="t-bare" tabs={[]} />)
    expect(host!.querySelector('[data-testid="props-nothing"]')?.textContent).toBe('Nothing selected.')
    const tab = host!.querySelector<HTMLButtonElement>('.props-tabs button[data-tab="bin"]')!
    expect(tab.getAttribute('aria-selected')).toBe('false')
    expect(host!.querySelector('.props-tabs button[data-tab="project"]')).toBeNull()                       // the project's facts are Settings'
    act(() => tab.click())
    expect(host!.querySelector('[data-testid="properties"]')!.getAttribute('data-tab')).toBe('bin')
  })
})
