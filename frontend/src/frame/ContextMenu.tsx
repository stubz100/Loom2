// Right-click menus (07 §3c): one store holds the open menu; any element opens one with `showMenu(e, items)`.
// Items are commands from the registry (label, icon, shortcut and enabled state come from there) or ad-hoc
// entries. Keyboard: ↑ ↓ move, → opens a submenu, ← closes it, Enter runs, Esc closes. Shift+F10 / the Menu key
// re-dispatch a contextmenu event at the focused element (useKeyboardMap), so every menu is reachable without a mouse.
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { create } from 'zustand'
import { command, isEnabled, keyLabel, markUsed, type IconType, type MenuItem } from './commands'
import { say } from './say'
import './menu.css'

interface MenuState { open: { x: number; y: number; items: MenuItem[]; opener?: Element | null } | null; show: (x: number, y: number, items: MenuItem[], opener?: Element | null) => void; hide: () => void }
export const useMenu = create<MenuState>()((set) => ({ open: null, show: (x, y, items, opener) => set({ open: { x, y, items, opener } }), hide: () => set({ open: null }) }))

/** D55 press menus (PhotoCraft press_menu.rs): the press on a menu button opens the menu; releasing that same press over an item
 * chooses it; releasing anywhere else leaves the menu open (so a plain click opens it and a second click chooses). 2026-10-17: a release
 * where the press was (under 4 px) is a click, never a choice — a menu too tall for either side of its button is placed over it, and a
 * click on "More ▾" chose whatever entry lay under the pointer (the layers footer's menu: Solo). */
let pressGesture = false
let pressAt: { x: number; y: number } | null = null
export function openPressMenu(e: { button: number; currentTarget: Element; preventDefault: () => void; clientX?: number; clientY?: number }, items: () => MenuItem[], fromKeyboard = false): void {
  if (e.button !== 0 && e.button !== 2) return
  e.preventDefault()
  const st = useMenu.getState()
  if (st.open?.opener === e.currentTarget) { st.hide(); return }      // a press on the open menu's button closes it
  const r = e.currentTarget.getBoundingClientRect()
  st.show(r.left, r.bottom + 2, items(), e.currentTarget)
  pressGesture = e.button === 0 && !fromKeyboard
  pressAt = e.clientX !== undefined && e.clientY !== undefined ? { x: e.clientX, y: e.clientY } : null
}
/** The release of a press-menu gesture chooses only after the pointer has moved (the e2e smoke clicks "More ▾" over a tall menu). */
const releaseChooses = (at: { x: number; y: number } | null, x: number, y: number): boolean => !at || Math.hypot(x - at.x, y - at.y) >= 4

/** Open a context menu at the pointer (or at an element for keyboard-triggered menus). */
export function showMenu(e: ReactMouseEvent | MouseEvent | { clientX: number; clientY: number }, items: MenuItem[]): void {
  if ('preventDefault' in e) { e.preventDefault(); (e as ReactMouseEvent).stopPropagation?.() }
  useMenu.getState().show(e.clientX, e.clientY, items)
}

type Resolved =
  | { kind: 'item'; label: string; icon?: IconType; keys?: string; run: () => void; disabled: boolean; danger?: boolean; checked?: boolean; why?: string }
  | { kind: 'sep' } | { kind: 'heading'; label: string } | { kind: 'sub'; label: string; icon?: IconType; items: MenuItem[] }

function resolve(it: MenuItem): Resolved | null {
  if ('sep' in it) return { kind: 'sep' }
  if ('heading' in it) return { kind: 'heading', label: it.heading }
  if ('items' in it) return { kind: 'sub', label: it.label, icon: it.icon, items: it.items }
  if ('cmd' in it) {
    const c = command(it.cmd)
    if (!c) return null
    markUsed(c.id)
    const on = it.on ?? (<T,>(f: () => T) => f())                      // D93 (A2): a per-item entry sets its item around `when` and `run`
    const disabled = !on(() => isEnabled(c))
    const why = disabled ? on(() => { try { return c.why?.() ?? undefined } catch { return undefined } }) : undefined   // K7d: a greyed item says why, as its button's tooltip does (W49)
    return { kind: 'item', label: it.label ?? say(c.label), icon: c.icon, keys: c.keys, run: () => on(c.run), disabled, danger: c.danger, checked: it.checked, why: why && say(why) }
  }
  return { kind: 'item', label: it.label, icon: it.icon, keys: it.keys, run: it.run, disabled: !!it.disabled, danger: it.danger, checked: it.checked }
}

/** `parentLeft`: a submenu's parent's left edge — when the submenu does not fit on the right it opens to the parent's left, never over it.
 *  `openerTop`: a press menu's button top — when the menu does not fit below the button it opens above it, never over it (a press released
 *  on the button would otherwise choose the item under it: the loupe's bar at the window's foot, D71). */
function MenuList({ items, x, y, depth, onClose, parentLeft, openerTop }: { items: MenuItem[]; x: number; y: number; depth: number; onClose: () => void; parentLeft?: number; openerTop?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x, y })
  const [focus, setFocus] = useState(-1)
  const [sub, setSub] = useState<number | null>(null)
  const rows = items.map(resolve).filter(Boolean) as Resolved[]
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const fits = x + r.width <= window.innerWidth - 6
    const nx = fits ? x : parentLeft !== undefined && parentLeft - r.width + 4 >= 4 ? parentLeft - r.width + 4 : Math.min(x, window.innerWidth - r.width - 6)
    const below = y + r.height <= window.innerHeight - 6
    const ny = below ? y : openerTop !== undefined && openerTop - r.height - 2 >= 4 ? openerTop - r.height - 2 : Math.min(y, window.innerHeight - r.height - 6)
    setPos({ x: Math.max(4, nx), y: Math.max(4, ny) })
  }, [x, y, items, parentLeft, openerTop])
  useEffect(() => {
    if (depth !== 0) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); return }                 // K7d: also a menu whose items are all greyed
      const sel = rows.map((r, i) => (r.kind === 'item' && !r.disabled) || r.kind === 'sub' ? i : -1).filter((i) => i >= 0)
      if (!sel.length) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const at = sel.indexOf(focus)
        const next = e.key === 'ArrowDown' ? sel[(at + 1) % sel.length] : sel[(at - 1 + sel.length) % sel.length]
        setFocus(next); setSub(null)
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        const r = rows[focus]
        if (r?.kind === 'item') { r.run(); onClose() } else if (r?.kind === 'sub') setSub(focus)
      } else if (e.key === 'ArrowRight') { const r = rows[focus]; if (r?.kind === 'sub') { e.preventDefault(); setSub(focus) } }
      else if (e.key === 'ArrowLeft') { if (sub !== null) { e.preventDefault(); setSub(null) } }
    }
    window.addEventListener('keydown', onKey, { capture: true })
    return () => window.removeEventListener('keydown', onKey, { capture: true })
  }, [rows, focus, sub, depth, onClose])
  return (
    <div className="ctx-menu" ref={ref} style={{ left: pos.x, top: pos.y }} role="menu" onContextMenu={(e) => e.preventDefault()}>
      {rows.map((r, i) => {
        if (r.kind === 'sep') return <div key={i} className="sep" />
        if (r.kind === 'heading') return <div key={i} className="heading">{r.label}</div>
        const Icon = r.icon
        if (r.kind === 'sub') return (
          <div key={i} className={`item sub${focus === i ? ' focus' : ''}`} role="menuitem" onMouseEnter={() => { setFocus(i); setSub(i) }} onClick={(e) => { e.stopPropagation(); setSub(i) }}>
            <span className="ic">{Icon ? <Icon size={14} /> : null}</span><span className="lbl">{r.label}</span><span className="arrow">▸</span>
            {sub === i && ref.current && <MenuList items={r.items} x={pos.x + ref.current.offsetWidth - 4} y={pos.y + (ref.current.children[i] as HTMLElement).offsetTop - 4} depth={depth + 1} onClose={onClose} parentLeft={pos.x} />}
          </div>
        )
        return (
          <button key={i} type="button" className={`item${r.disabled ? ' disabled' : ''}${r.danger ? ' danger' : ''}${focus === i ? ' focus' : ''}`} role="menuitem" disabled={r.disabled} title={r.why}
            onMouseEnter={() => { setFocus(i); setSub(null) }} onClick={(e) => { e.stopPropagation(); if (r.disabled) return; r.run(); onClose() }}>
            <span className="ic">{r.checked ? '✓' : Icon ? <Icon size={14} /> : null}</span><span className="lbl">{r.label}</span>{r.keys && <kbd>{keyLabel(r.keys)}</kbd>}
          </button>
        )
      })}
    </div>
  )
}

export function ContextMenuHost() {
  const open = useMenu((s) => s.open)
  const hide = useMenu((s) => s.hide)
  useEffect(() => {
    if (!open) return
    const close = () => hide()
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement
      if (t?.closest('.ctx-menu') || (open.opener && open.opener.contains(t))) return     // the opener toggles itself (press menus)
      hide()
    }
    const onUp = (e: PointerEvent) => {
      if (!pressGesture) return
      pressGesture = false
      if (!releaseChooses(pressAt, e.clientX, e.clientY)) return          // a click: the menu stays open for the next click
      const item = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest('.ctx-menu button.item:not(.disabled)') as HTMLButtonElement | null
      item?.click()                                                       // press–drag–release chooses; elsewhere the menu stays open
    }
    window.addEventListener('pointerdown', onDown, { capture: true })
    window.addEventListener('pointerup', onUp, { capture: true })
    window.addEventListener('wheel', close, { passive: true })
    return () => { window.removeEventListener('pointerdown', onDown, { capture: true }); window.removeEventListener('pointerup', onUp, { capture: true }); window.removeEventListener('wheel', close) }
  }, [open, hide])
  if (!open) return null
  return <MenuList key={`${open.x}:${open.y}`} items={open.items} x={open.x} y={open.y} depth={0} onClose={hide} openerTop={open.opener?.getBoundingClientRect().top} />
}
