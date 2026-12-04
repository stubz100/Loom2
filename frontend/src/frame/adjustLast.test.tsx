// K9f (proto03 19 §4): adjust last — a run from a run form remembers it; while that form is on screen Properties' foot is empty; once it is
// gone the foot says "Last: …", unfolds into the remembered form (counted as the foot's, not as on screen) and ✕ forgets it.
// JF4 (proto03_rev 03; review J12, J13, J14, J21, J23): the run remembers itself (`ranOn`, after it ran — a click remembers nothing), with
// what it ran on; the foot's ▶, fold and ✕ are commands, the ▶ greyed with the run's own reason; another project forgets the last run.
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useSession } from '../store/session'
import { adjustKey, ranOn, useAdjustLast, type Offer } from './adjustLast'
import { CommandButton } from './CommandButton'
import { command, isEnabled } from './commands'
import { Properties } from './Properties'
import { RunForm } from './RunForm'

let host: HTMLDivElement | null = null
const roots: { unmount: () => void }[] = []
afterEach(() => { act(() => roots.splice(0).forEach((r) => r.unmount())); host?.remove(); host = null; useAdjustLast.setState({ last: null, shown: {}, open: false }); useSession.setState({ project: null } as never) })

const project = (path: string) => ({ open: true, name: 'P', path, format: { width: 1920, height: 1080, fps: 24 }, size_cap_gb: 100, free_space_gb: 50, scene_seconds: 5 })
const KEY = adjustKey.setPaint('prf_street', 'v1')
let why: string | null = null
const runs: unknown[] = []
const Foot = () => <div data-testid="the-redo"><CommandButton id="adjust.redo" className="primary adjust-redo" text label="Fill again ▶" /></div>
const offer: Offer = { key: KEY, label: 'Fill ▶', thing: "the street's set", Form: Foot, redo: { label: 'Fill again ▶', why: () => why, run: (a) => { runs.push(a) } } }
const form = <RunForm testId="paint" models={[]} model={null} onModel={() => undefined} fields={[]} values={{}} onChange={() => undefined} adjust={offer}>
  <button type="button" className="primary">Fill ▶</button><button type="button" className="quiet">Make every owed one</button></RunForm>

function mount(body: React.ReactNode, place = 'jf4') {
  useSession.setState({ project: project('F:/p') } as never)
  host = document.createElement('div'); document.body.appendChild(host)
  const root = createRoot(host)
  roots.push(root)
  act(() => root.render(<Properties place={place} tabs={[{ id: 'entity', body }]} />))
  return root
}

describe('K9f + JF4: adjust last', () => {
  it('a click remembers nothing; the run does, with what it ran on; the foot waits while the form is on screen, then unfolds and forgets', () => {
    const root = mount(form)
    act(() => host!.querySelectorAll<HTMLButtonElement>('[data-testid="paint"] .run-foot button').forEach((b) => b.click()))
    expect(useAdjustLast.getState().last).toBeNull()                                                  // J13: a click (or a cancel) is not a run
    act(() => ranOn(KEY, ['face_1', 'face_3']))                                                       // the Fill queued faces 1 and 3
    expect(useAdjustLast.getState().last).toMatchObject({ key: KEY, args: ['face_1', 'face_3'] })     // J14: what it ran on
    expect(host!.querySelector('[data-testid="adjust-last"]')).toBeNull()                             // the form is on screen
    act(() => root.render(<Properties place="jf4" tabs={[{ id: 'entity', body: <span>another place</span> }]} />))
    const foot = host!.querySelector('[data-testid="adjust-last"]')!
    expect(foot.textContent).toContain("Last: Fill ▶ · the street's set")
    expect(host!.querySelector('[data-testid="the-redo"]')).toBeNull()                                 // folded
    act(() => foot.querySelector<HTMLButtonElement>('.adjust-head .link')!.click())                   // adjust.unfold
    expect(host!.querySelector('[data-testid="the-redo"]')).not.toBeNull()
    act(() => foot.querySelector<HTMLButtonElement>('button[aria-label="Forget the last run"]')!.click())   // adjust.forget
    expect(host!.querySelector('[data-testid="adjust-last"]')).toBeNull()
  })

  it("the foot's ▶ is adjust.redo: greyed with the run's own reason, and it runs on what the run ran on", () => {
    const root = mount(form, 'jf4b')
    act(() => ranOn(KEY, ['face_2']))
    act(() => root.render(<Properties place="jf4b" tabs={[{ id: 'entity', body: <span>elsewhere</span> }]} />))
    useAdjustLast.setState({ open: true, shown: {} })
    act(() => { why = 'the set is still being filled — wait for it'; useAdjustLast.setState({}) })
    expect(isEnabled(command('adjust.redo')!)).toBe(false)                                            // J12: the command's check, for that thing
    expect(command('adjust.redo')!.why!()).toBe('the set is still being filled — wait for it')
    why = null
    expect(isEnabled(command('adjust.redo')!)).toBe(true)
    command('adjust.redo')!.run()
    expect(runs.at(-1)).toEqual(['face_2'])                                                           // exactly the faces it filled, not every filled one
  })

  it('the remembered form inside the foot offers nothing (a run from the foot keeps the last as it is)', () => {
    const Self: Offer = { ...offer, Form: () => form }
    useSession.setState({ project: project('F:/p') } as never)
    useAdjustLast.setState({ last: { ...Self, args: ['face_9'] }, shown: {}, open: true })
    host = document.createElement('div'); document.body.appendChild(host)
    const root = createRoot(host)
    roots.push(root)
    act(() => root.render(<Properties place="jf4c" tabs={[{ id: 'entity', body: <span>elsewhere</span> }]} />))
    expect(host.querySelector('[data-testid="adjust-last"] [data-testid="paint"]')).not.toBeNull()   // unfolded, and still there
    expect(useAdjustLast.getState().shown[KEY] ?? 0).toBe(0)
    const before = useAdjustLast.getState().last
    act(() => ranOn(KEY, ['face_1']))                                                                 // the foot's copy offered nothing
    expect(useAdjustLast.getState().last).toBe(before)
  })

  it('(J21) another project forgets the last run', () => {
    const spy = vi.fn()
    useSession.setState({ project: project('F:/a') } as never)
    useAdjustLast.setState({ last: { ...offer, redo: { label: 'x', run: spy } } })
    useSession.setState({ project: project('F:/a') } as never)                                        // the same project: kept
    expect(useAdjustLast.getState().last).not.toBeNull()
    useSession.setState({ project: project('F:/b') } as never)
    expect(useAdjustLast.getState().last).toBeNull()
  })
})
