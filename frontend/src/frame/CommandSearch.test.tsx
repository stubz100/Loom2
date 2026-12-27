// K9e (D210, proto03 19 §3): the command search — every word typed must be in a command's label, id or key; the ones that can run come
// first; a row says where the command lives with the mouse; one that cannot run is greyed with its reason and does nothing on a click.
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerCommands, type Command } from './commands'
import { CommandSearch, layerOfCommand, searchCommands, searchElsewhere, usePalette, whereOf } from './CommandSearch'
import { useSession } from '../store/session'
import { onGlobalKeydown } from './useKeyboardMap'                                // here, not in the test: loading it is not on the test's clock (D280 F4)

const run = vi.fn()
const cmds: Command[] = [
  { id: 'clay.k9e.fill', scope: 'clay', label: 'Fill the face ▶', placement: ['context', 'inspector'], run },
  { id: 'clay.k9e.bake', scope: 'clay', label: 'Bake again', placement: ['toolbar'], when: () => false, why: () => 'no set picture yet', run },
  { id: 'global.k9e.help', scope: 'global', label: 'Keyboard help', keys: 'F1', placement: ['topbar'], run },
]

let host: HTMLDivElement | null = null
afterEach(() => { host?.remove(); host = null; run.mockClear(); usePalette.setState({ open: false }) })

describe('K9e: searching commands', () => {
  it('matches every word in the label, the id or the key; the ones that run first', () => {
    expect(searchCommands(cmds, 'fill face').map((c) => c.id)).toEqual(['clay.k9e.fill'])
    expect(searchCommands(cmds, 'f1').map((c) => c.id)).toEqual(['global.k9e.help'])
    expect(searchCommands(cmds, 'k9e').map((c) => c.id)).toEqual(['clay.k9e.fill', 'global.k9e.help', 'clay.k9e.bake'])   // Bake cannot run: last
    expect(searchCommands(cmds, 'nothing like it')).toEqual([])
  })
  it('WF15 (WD4): finds what other places do — runnable now, not only a right-click, none for an empty query — and names their tab', () => {
    const others: Command[] = [
      { id: 'story.wf15.newshot', scope: 'story', label: 'New shot', placement: ['panel'], run },
      { id: 'world.wf15.newentity', scope: 'world', label: 'New entity', placement: ['rail', 'context'], run },
      { id: 'bin.wf15.pick', scope: 'bin', label: 'New page from the picked', placement: ['context'], run },          // a right-click's only
      { id: 'world.wf15.later', scope: 'world', label: 'New look', placement: ['panel'], when: () => false, run },  // cannot run now
      { id: 'models.wf15.fetch', scope: 'models', label: 'New download', placement: ['panel'], run },               // no tab of its own
      { id: 'clay.wf15.newshot', scope: 'clay', label: 'New shot…', placement: ['panel'], run },                    // the same verb in another place: once
    ]
    const here = [cmds[0], cmds[2]]
    expect(searchElsewhere([...cmds, ...others], here, 'new').map((c) => c.id)).toEqual(['story.wf15.newshot', 'world.wf15.newentity'])
    expect(searchElsewhere([...cmds, ...others], here, 'fill')).toEqual([])                                       // this place's, not repeated
    expect(searchElsewhere([...cmds, ...others], here, '  ')).toEqual([])
    expect([layerOfCommand(others[0]), layerOfCommand({ scope: 'animate' }), layerOfCommand({ scope: 'models' })]).toEqual(['shots', 'clay', null])
  })
  it('says where a command lives with the mouse', () => {
    expect(whereOf(cmds[0])).toBe('Clay · right-click, Properties')
    expect(whereOf(cmds[2])).toBe('anywhere · the top bar')
  })
})

describe('K9e: the box in the top bar', () => {
  it('lists what is typed, greys one that cannot run with its reason, and runs a click', () => {
    registerCommands([cmds[2], { id: 'global.k9e.locked', scope: 'global', label: 'Locked thing', placement: ['dock'], when: () => false, why: () => 'nothing to lock yet', run }])
    host = document.createElement('div'); document.body.appendChild(host)
    const root = createRoot(host)
    act(() => root.render(<CommandSearch />))
    const input = host.querySelector<HTMLInputElement>('input[aria-label="search commands"]')!
    act(() => { input.focus() })
    act(() => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      set.call(input, 'k9e'); input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const rows = () => [...host!.querySelectorAll<HTMLButtonElement>('.cmd-search-list .item')]
    expect(rows().map((r) => r.dataset.cmd)).toEqual(['global.k9e.help', 'global.k9e.locked'])
    const locked = rows()[1]
    expect(locked.classList.contains('disabled')).toBe(true)
    expect(locked.title).toBe('nothing to lock yet')
    expect(locked.querySelector('.where')!.textContent).toBe('anywhere · the Dock')
    act(() => locked.click())
    expect(run).not.toHaveBeenCalled()
    act(() => rows()[0].click())
    expect(run).toHaveBeenCalledTimes(1)
    expect(usePalette.getState().open).toBe(false)                                                // the list closes after a run
  })
})

describe('JF4 (review J11): the list never holds the keys once the focus left it', () => {
  it('Tab out, or a press on a surface that cancels its mousedown, closes it; then the global keys answer again', () => {
    host = document.createElement('div'); document.body.appendChild(host)
    const canvas = document.createElement('div')                                  // a surface whose pointerdown calls preventDefault (Edit's canvas)
    canvas.addEventListener('pointerdown', (e) => e.preventDefault())
    canvas.tabIndex = 0
    document.body.appendChild(canvas)
    const root = createRoot(host)
    act(() => root.render(<CommandSearch />))
    const input = host.querySelector<HTMLInputElement>('input[type="search"]')!
    act(() => input.focus())
    expect(usePalette.getState().open).toBe(true)
    act(() => canvas.focus())                                                    // Tab out: the focus left the box
    expect(usePalette.getState().open).toBe(false)
    act(() => input.focus())
    expect(usePalette.getState().open).toBe(true)
    act(() => { canvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })) })
    expect(usePalette.getState().open).toBe(false)                               // closed by the capture-phase listener
    usePalette.setState({ open: true })                                          // even drawn open, a key from outside the box is the app's
    useSession.setState({ helpOpen: true } as never)
    const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    Object.defineProperty(ev, 'target', { value: canvas })
    onGlobalKeydown(ev)
    expect(useSession.getState().helpOpen).toBe(false)                           // Escape closed the help: the search did not swallow it
    act(() => root.unmount()); canvas.remove()
  })
})
