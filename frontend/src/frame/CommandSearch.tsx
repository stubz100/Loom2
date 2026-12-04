// K9e (D210, proto03 19 §3, 03 §12): the command search — a box in the top bar (Blender's F3 as a field the mouse reaches). A click (or
// Ctrl+K) opens its list under it; typing filters every command the open workspace reaches and the global ones; a row says the command,
// where it lives (its scope and its mouse places — D32, so the search also teaches them) and its key; one that cannot run now is greyed
// with its reason on hover (W49's `why`). The modal palette it replaces is gone; `global.palette` focuses the box.
import { Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'
import { useSession } from '../store/session'
import { commandsAt, commandsFor, isEnabled, keyLabel, markUsed, type Command, type Placement } from './commands'

interface SearchState { open: boolean; focus: number; toggle: () => void; close: () => void }
/** `focus` counts the asks to focus the box (Ctrl+K, the app menu's entry). */
export const usePalette = create<SearchState>()((set, get) => ({ open: false, focus: 0, toggle: () => set({ open: !get().open, focus: get().focus + 1 }), close: () => set({ open: false }) }))

const PLACE: Record<Placement, string> = { context: 'right-click', toolbar: 'the toolbar', strip: 'the strip', panel: 'the column', inspector: 'Properties',
  topbar: 'the top bar', rail: 'the rail', dock: 'the Dock' }
const SCOPE: Record<string, string> = { global: 'anywhere', generate: 'Make', edit: 'Edit', animate: 'Clay', stage: 'Clay', story: 'Story', models: 'Models',
  world: 'World', shots: 'Story', bin: 'Bin', clay: 'Clay' }

/** Where a command lives with the mouse: its workspace and its places ("Clay · right-click, Properties"). */
export function whereOf(c: Pick<Command, 'scope' | 'placement'>): string {
  return `${SCOPE[c.scope] ?? c.scope} · ${[...new Set(c.placement.map((p) => PLACE[p]))].join(', ')}`
}

/** The commands whose label, id or key holds every word typed, the ones that can run first, at most `max`. */
export function searchCommands(all: readonly Command[], q: string, max = 40): Command[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const seen = new Set<string>()
  const hits = all.filter((c) => {
    if (seen.has(c.id)) return false
    seen.add(c.id)
    return words.every((w) => c.label.toLowerCase().includes(w) || c.id.toLowerCase().includes(w) || (c.keys ?? '').toLowerCase().includes(w))
  })
  return [...hits.filter((c) => isEnabled(c)), ...hits.filter((c) => !isEnabled(c))].slice(0, max)
}

function whyOf(c: Command): string | null {
  if (isEnabled(c)) return null
  try { return c.why?.() ?? 'not available here now' } catch { return 'not available here now' }
}

export function CommandSearch() {
  const open = usePalette((s) => s.open)
  const focus = usePalette((s) => s.focus)
  const suite = useSession((s) => s.ui.suite)
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const all = useMemo(() => [...commandsAt(suite), ...commandsFor('global')], [suite, open])   // eslint-disable-line react-hooks/exhaustive-deps -- read again on each opening
  const list = useMemo(() => searchCommands(all, q), [all, q])
  useEffect(() => { if (focus) { input.current?.focus(); input.current?.select() } }, [focus])
  useEffect(() => {
    if (!open) return
    // JF4 (review J11): a pointerdown outside, in the capture phase — a surface whose own pointerdown calls preventDefault (Edit's canvas,
    // the cut stage) cancels the mousedown, and the list used to stay open over the page, holding every global key
    const off = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node)) usePalette.getState().close() }
    document.addEventListener('pointerdown', off, true)
    return () => document.removeEventListener('pointerdown', off, true)
  }, [open])
  const run = (c: Command) => {
    if (!isEnabled(c)) return
    usePalette.getState().close(); setQ(''); input.current?.blur()
    markUsed(c.id); c.run()
  }
  return (
    <div className="cmd-search" ref={box} data-testid="command-search"
      onBlur={(e) => { if (!box.current?.contains(e.relatedTarget as Node | null)) usePalette.getState().close() }}>{/* JF4 (J11): Tab out closes it */}
      <Search size={13} className="cmd-search-icon" aria-hidden="true" />
      <input ref={input} type="search" value={q} placeholder="Search commands…" aria-label="search commands" title="Find any command by name (Ctrl+K)"
        onFocus={() => usePalette.setState({ open: true })} onChange={(e) => { setQ(e.target.value); setAt(0); usePalette.setState({ open: true }) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setAt((i) => Math.min(list.length - 1, i + 1)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(0, i - 1)) }
          else if (e.key === 'Enter') { e.preventDefault(); const c = list[at]; if (c) run(c) }
          else if (e.key === 'Escape') { e.preventDefault(); usePalette.getState().close(); input.current?.blur() }
        }} />
      <kbd>Ctrl+K</kbd>
      {open && <div className="cmd-search-list" role="listbox" aria-label="commands">
        {list.map((c, i) => { const Icon = c.icon; const why = whyOf(c); return (
          <button key={c.id} type="button" role="option" aria-selected={i === at} aria-disabled={!!why} data-cmd={c.id}
            className={`item${i === at ? ' focus' : ''}${why ? ' disabled' : ''}`} title={why ?? c.hint ?? ''} onMouseEnter={() => setAt(i)} onClick={() => run(c)}>
            <span className="ic">{Icon ? <Icon size={14} /> : null}</span><span className="lbl">{c.label}</span>
            <span className="where">{whereOf(c)}</span>{c.keys && <kbd>{keyLabel(c.keys)}</kbd>}
          </button>) })}
        {!list.length && <div className="muted empty">No command matches.</div>}
      </div>}
    </div>
  )
}
