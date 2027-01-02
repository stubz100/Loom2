// D90 (01 §11.1 B1, B8): suite key handlers ignore keys typed into fields — a letter or Delete belongs to the text, not to a tool — but a
// suite's primary action (Ctrl+Enter, Ctrl+Shift+Enter) still answers from its prompt box, where the button's tooltip promises it.
// D319 (proto05/24 §1): a field keeps only the keys it has a use for. A tick, a slider or a list keeps the focus after a click, and every
// key of loom2 was dead until one clicked elsewhere, for they were all taken for something one types into.
import { command, isEnabled, matchesCommand } from './commands'

const PRESSED = new Set(['checkbox', 'button', 'submit', 'reset', 'color', 'file', 'image']), MOVED = new Set(['radio', 'range'])
const PRESS = new Set([' ', 'Enter']), MOVE = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'])
const near = (t: EventTarget | null, what: string) => (t as HTMLElement | null)?.closest?.(what) as HTMLElement | null | undefined
const typeOf = (el: HTMLElement) => (el.tagName === 'INPUT' ? (el as HTMLInputElement).type : '')

const writes = (el: HTMLElement) => !PRESSED.has(typeOf(el)) && !MOVED.has(typeOf(el))
/** Somebody writes here: a text, a number, editable text (and whatever is in a modal is the modal's). */
export function takesText(t: EventTarget | null): boolean {
  const el = near(t, 'input, textarea, [contenteditable]')
  return !!near(t, '.modal') || (!!el && writes(el))
}

type Key = Pick<KeyboardEvent, 'target' | 'key' | 'ctrlKey' | 'metaKey'>
/** The key belongs to the field that has the focus: every key where one writes; of a tick, a button or a colour Space and Enter; of a slider
 *  or a choice the arrows too; of a list all without Ctrl. */
export function fieldKeeps(e: Key): boolean {
  const el = near(e.target, 'input, textarea, select, [contenteditable]')
  if (!el) return false
  if (el.tagName === 'SELECT') return !(e.ctrlKey || e.metaKey)
  if (writes(el)) return true
  return PRESS.has(e.key) || (MOVED.has(typeOf(el)) && MOVE.has(e.key))
}
/** … and every key pressed in a modal is the modal's own. */
export const inField = (e: Key): boolean => !!near(e.target, '.modal') || fieldKeeps(e)

/** In a field (not a modal), run the first of `ids` whose key matches and that is enabled; true when one ran. */
export function primaryInField(e: KeyboardEvent, ids: string[]): boolean {
  if ((e.target as HTMLElement | null)?.closest?.('.modal')) return false
  for (const id of ids) {
    const c = command(id)
    if (!c || !matchesCommand(e, c) || !isEnabled(c)) continue
    e.preventDefault(); c.run()
    return true
  }
  return false
}
