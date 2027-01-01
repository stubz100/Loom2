// The in-app question (2027-01-01): what stands in the field is there, and marked, when the cursor arrives: typing replaces it.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { askText, useSession } from '../store/session'
import { AskDialog } from './AskDialog'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let box: HTMLElement, root: Root
beforeEach(() => { box = document.createElement('div'); document.body.append(box); root = createRoot(box); act(() => root.render(<AskDialog />)) })
afterEach(() => { act(() => { root.unmount(); useSession.setState({ ask: null }) }); box.remove() })
const field = () => box.querySelector('input')!
const marked = () => field().value.slice(field().selectionStart!, field().selectionEnd!)

describe('the in-app question', () => {
  it('opens with its value marked, so that typing replaces it', () => {
    act(() => { void askText({ title: 'Pan', initial: '0' }) })
    expect([field().value, marked(), document.activeElement === field()]).toEqual(['0', '0', true])
  })
  it('a second question brings its own value, not the last one typed', () => {
    act(() => { void askText({ title: 'Pan', initial: '0' }) })
    act(() => useSession.getState().resolveAsk(null))
    act(() => { void askText({ title: 'Name', initial: 'Effects' }) })
    expect([field().value, marked()]).toEqual(['Effects', 'Effects'])
  })
  it('a question in place of an open one has its own value too', () => {
    act(() => { void askText({ title: 'Pan', initial: '0' }) })
    act(() => { void askText({ title: 'Name', initial: 'Effects' }) })
    expect([field().value, marked()]).toEqual(['Effects', 'Effects'])
  })
})
