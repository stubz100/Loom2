// D319 (proto05/24 §1): which keys a field keeps for itself and which go on to loom2 while it has the focus.
import { afterEach, describe, expect, it } from 'vitest'
import { fieldKeeps, inField, takesText } from './fieldKeys'

const put = (html: string) => { document.body.innerHTML = html; return document.body.querySelector<HTMLElement>('[data-it]')! }
const key = (target: Element, k: string, ctrlKey = false) => ({ target, key: k, ctrlKey, metaKey: false })
afterEach(() => { document.body.innerHTML = '' })

describe('the keys a field keeps', () => {
  it.each(['<input data-it>', '<input type="text" data-it>', '<input type="number" data-it>', '<input type="search" data-it>', '<textarea data-it></textarea>', '<div contenteditable="true"><b data-it></b></div>'])('every key where one writes: %s', (html) => {
    const el = put(html)
    for (const k of ['z', 'Delete', ' ', 'ArrowLeft', 'Enter', 'F2']) expect(inField(key(el, k))).toBe(true)
    expect(inField(key(el, 'z', true))).toBe(true); expect(takesText(el)).toBe(true)
  })
  it.each(['checkbox', 'button', 'color', 'file'])('of a %s only what presses it', (type) => {
    const el = put(`<input type="${type}" data-it>`)
    for (const k of [' ', 'Enter']) expect(inField(key(el, k))).toBe(true)
    for (const k of ['b', 'Delete', 'ArrowLeft', 'Home', 'Escape']) expect(inField(key(el, k))).toBe(false)
    expect(inField(key(el, 'z', true))).toBe(false); expect(takesText(el)).toBe(false)
  })
  it.each(['range', 'radio'])('of a %s what moves it too', (type) => {
    const el = put(`<input type="${type}" data-it>`)
    for (const k of [' ', 'ArrowLeft', 'ArrowUp', 'Home', 'PageDown']) expect(inField(key(el, k))).toBe(true)
    for (const k of ['b', 'Delete', '[', 'Escape']) expect(inField(key(el, k))).toBe(false)
    expect(inField(key(el, 'z', true))).toBe(false)
  })
  it('of a list everything without Ctrl, for letters choose in it', () => {
    const el = put('<select data-it><option>run</option></select>')
    for (const k of ['r', 'ArrowDown', 'Enter', 'Delete']) expect(inField(key(el, k))).toBe(true)
    expect(inField(key(el, 'z', true))).toBe(false); expect(takesText(el)).toBe(false)
  })
  it('a modal keeps every key; the field in it keeps its own', () => {
    const el = put('<div class="modal"><button data-it></button><input type="checkbox"></div>'), tick = document.querySelector('input')!
    expect(inField(key(el, 'Delete'))).toBe(true); expect(inField(key(tick, 'Delete'))).toBe(true); expect(takesText(tick)).toBe(true)
    expect(fieldKeeps(key(el, 'Delete'))).toBe(false); expect(fieldKeeps(key(tick, 'Delete'))).toBe(false); expect(fieldKeeps(key(tick, ' '))).toBe(true)
  })
  it('outside of fields, and where a key has no element, nothing is kept', () => {
    expect(inField(key(put('<button data-it></button>'), ' '))).toBe(false)
    expect(inField({ target: window, key: 'z', ctrlKey: true, metaKey: false })).toBe(false); expect(inField({ target: null, key: 'z', ctrlKey: true, metaKey: false })).toBe(false)
  })
})
