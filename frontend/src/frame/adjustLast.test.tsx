// K9f (proto03 19 §4): adjust last — a run from a run form remembers it; while that form is on screen Properties' foot is empty; once it is
// gone the foot says "Last: …", unfolds into the remembered form (counted as the foot's, not as on screen) and ✕ forgets it.
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { useSession } from '../store/session'
import { useAdjustLast, type LastRun } from './adjustLast'
import { Properties } from './Properties'
import { RunForm } from './RunForm'

let host: HTMLDivElement | null = null
afterEach(() => { host?.remove(); host = null; useAdjustLast.setState({ last: null, shown: {} }); useSession.setState({ project: null } as never) })

const Foot = () => <div data-testid="the-redo">the redo</div>
const run: LastRun = { key: 'fill:street', label: 'Fill ▶', thing: "the street's set", Form: Foot }
const form = <RunForm testId="paint" models={[]} model={null} onModel={() => undefined} fields={[]} values={{}} onChange={() => undefined} adjust={run}>
  <button type="button" className="primary">Fill ▶</button></RunForm>

describe('K9f: adjust last', () => {
  it('a run remembers its form; the foot waits while the form is on screen, then offers it folded, unfolds and forgets', () => {
    useSession.setState({ project: { open: true, name: 'P', path: 'F:/p', format: { width: 1920, height: 1080, fps: 24 }, size_cap_gb: 100, free_space_gb: 50, scene_seconds: 5 } } as never)
    host = document.createElement('div'); document.body.appendChild(host)
    const root = createRoot(host)
    act(() => root.render(<Properties place="k9f" tabs={[{ id: 'entity', body: form }]} />))
    expect(useAdjustLast.getState().last).toBeNull()
    act(() => host!.querySelector<HTMLButtonElement>('[data-testid="paint"] .run-foot button')!.click())
    expect(useAdjustLast.getState().last?.key).toBe('fill:street')
    expect(host.querySelector('[data-testid="adjust-last"]')).toBeNull()                             // the form is on screen
    act(() => root.render(<Properties place="k9f" tabs={[{ id: 'entity', body: <span>another place</span> }]} />))
    const foot = host.querySelector('[data-testid="adjust-last"]')!
    expect(foot.textContent).toContain("Last: Fill ▶ · the street's set")
    expect(host.querySelector('[data-testid="the-redo"]')).toBeNull()                                 // folded
    act(() => foot.querySelector<HTMLButtonElement>('.adjust-head .link')!.click())
    expect(host.querySelector('[data-testid="the-redo"]')).not.toBeNull()
    act(() => foot.querySelector<HTMLButtonElement>('button[aria-label="forget the last run"]')!.click())
    expect(host.querySelector('[data-testid="adjust-last"]')).toBeNull()
  })
  it('the remembered form inside the foot does not count as on screen (it would hide its own foot)', () => {
    const Self: LastRun = { ...run, Form: () => form }
    useSession.setState({ project: { open: true, name: 'P', path: 'F:/p', format: { width: 1920, height: 1080, fps: 24 }, size_cap_gb: 100, free_space_gb: 50, scene_seconds: 5 } } as never)
    useAdjustLast.setState({ last: Self, shown: {} })
    host = document.createElement('div'); document.body.appendChild(host)
    const root = createRoot(host)
    act(() => root.render(<Properties place="k9f2" tabs={[{ id: 'entity', body: <span>elsewhere</span> }]} />))
    act(() => host!.querySelector<HTMLButtonElement>('[data-testid="adjust-last"] .adjust-head .link')!.click())
    expect(host.querySelector('[data-testid="adjust-last"] [data-testid="paint"]')).not.toBeNull()   // unfolded, and still there
    expect(useAdjustLast.getState().shown['fill:street'] ?? 0).toBe(0)
    act(() => host!.querySelector<HTMLButtonElement>('[data-testid="adjust-last"] [data-testid="paint"] .run-foot button')!.click())
    expect(useAdjustLast.getState().last).toBe(Self)                                                // a run from the foot is the last already (a new
  })                                                                                                 // one would remount the foot under the click)
})
