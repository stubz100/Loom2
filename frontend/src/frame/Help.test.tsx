// JF6 (proto03_rev 03; review J35, RQ5): the ? is reached by Tab too — focusable, its words in `data-tip` for the focus-only tooltip, the
// side it opens to chosen on focus (leftwards in the window's right half); its accessible name stays the words (D116).
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { Help } from './Help'

let host: HTMLDivElement | null = null
afterEach(() => { host?.remove(); host = null })

describe('JF6 (J35): the ? by the keyboard', () => {
  it('is focusable, carries its words for the tooltip and opens to the side with room', () => {
    host = document.createElement('div'); document.body.appendChild(host)
    const root = createRoot(host)
    act(() => root.render(<Help text="What the sheet carries." />))
    const q = host.querySelector<HTMLElement>('.help')!
    expect([q.tabIndex, q.dataset.tip, q.getAttribute('aria-label')]).toEqual([0, 'What the sheet carries.', 'What the sheet carries.'])
    q.getBoundingClientRect = () => ({ left: window.innerWidth - 20 }) as DOMRect
    act(() => q.focus())
    expect(q.dataset.tipSide).toBe('end')
    q.blur()
    q.getBoundingClientRect = () => ({ left: 10 }) as DOMRect
    act(() => q.focus())
    expect(q.dataset.tipSide).toBe('start')
    act(() => root.unmount())
  })
})
