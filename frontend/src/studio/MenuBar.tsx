// proto05 wave 1: the menu bar. A press opens a menu; with one open, the pointer over another name opens that one.
import { useEffect } from 'react'
import { useMenu } from '../frame/ContextMenu'
import { MENUS, giveReasons } from './menus'

export function MenuBar() {
  const opener = useMenu((s) => s.open?.opener ?? null)
  useEffect(() => giveReasons(), [])
  const open = (el: HTMLElement, items: ReturnType<(typeof MENUS)[number]['items']>) => { giveReasons(); const r = el.getBoundingClientRect(); useMenu.getState().show(r.left, r.bottom + 2, items, el) }
  const mine = opener instanceof HTMLElement && opener.dataset.menu ? opener.dataset.menu : null
  return (
    <nav className="st-menus" aria-label="menus">
      {MENUS.map((m) => (
        <button key={m.id} data-menu={m.id} className={mine === m.id ? 'open' : ''} aria-haspopup="menu" aria-expanded={mine === m.id}
          onPointerDown={(e) => { if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); if (mine === m.id) useMenu.getState().hide(); else open(e.currentTarget, m.items()) }}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); open(e.currentTarget, m.items()) } }}
          onPointerEnter={(e) => { if (mine && mine !== m.id) open(e.currentTarget, m.items()) }}>{m.label}</button>
      ))}
    </nav>
  )
}
