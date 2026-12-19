// K9e (D210, proto03 19 §3, 03 §12): the command search — a box in the top bar (Blender's F3 as a field the mouse reaches). A click (or
// Ctrl+K) opens its list under it; typing filters every command the open workspace reaches and the global ones; a row says the command,
// where it lives (its scope and its mouse places — D32, so the search also teaches them) and its key; one that cannot run now is greyed
// with its reason on hover (W49's `why`). The modal palette it replaces is gone; `global.palette` focuses the box.
// proto04_UI WF15 (WD4): what the place does not reach comes second, *in other places* — the commands of another place's that can run now
// (none only a right-click: those act on a thing picked there); a pick opens that place and runs it there.
import { Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'
import { useSession } from '../store/session'
import { useLayer } from '../ui2/layers'
import { allCommands, commandsAt, commandsFor, isEnabled, keyLabel, markUsed, type Command, type Placement } from './commands'
import type { Layer } from './router'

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

/** WF15: every place's commands registered — a place's module loads with the place (D69, lazy), so a search from World would not know Clay's
 *  until Clay had been opened. Loaded once, at the first opening of the list. */
const COMMAND_MODULES = import.meta.glob(['../suites/**/*Commands.ts', '../ui2/**/*Commands.ts'])
let allLoaded: Promise<unknown> | null = null
const loadAllCommands = (): Promise<unknown> => (allLoaded ??= Promise.all(Object.values(COMMAND_MODULES).map((load) => load().catch(() => null))))

/** WF15: the tab each place's commands live on (Models' are the ☰ menu's — no tab). */
const SCOPE_LAYER: Partial<Record<string, Layer>> = { generate: 'world', world: 'world', edit: 'edit', animate: 'clay', stage: 'clay', clay: 'clay',
  story: 'shots', shots: 'shots', bin: 'bin', frames: 'frames' }
const LAYER_NAME: Record<Layer, string> = { world: 'World', clay: 'Clay', post: 'Post', frames: 'Frames', shots: 'Story', episode: 'Episode', bin: 'Bin', edit: 'Edit' }

/** WF15 (WD4): the commands of other places that hold every word typed and can run now, not only a right-click's, at most `max` (none for
 *  an empty query — the list opens on this place's). */
export function searchElsewhere(all: readonly Command[], here: readonly Command[], q: string, max = 12): Command[] {
  if (!q.trim()) return []
  const mine = new Set(here.map((c) => c.id))
  const others = all.filter((c) => !mine.has(c.id) && !!SCOPE_LAYER[c.scope] && c.placement.some((p) => p !== 'context'))
  const labels = new Set([...here.map((c) => c.label.replace(/…$/, ''))])   // one row per verb: *New shot* is offered by four places
  return searchCommands(others, q, max * 4).filter((c) => {
    if (!isEnabled(c)) return false
    const l = c.label.replace(/…$/, '')
    if (labels.has(l)) return false
    labels.add(l)
    return true
  }).slice(0, max)
}

/** The tab a command of another place opens on. */
export const layerOfCommand = (c: Pick<Command, 'scope'>): Layer | null => SCOPE_LAYER[c.scope] ?? null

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
  const [loadedAll, setLoadedAll] = useState(false)
  useEffect(() => { if (open && !loadedAll) void loadAllCommands().then(() => setLoadedAll(true)) }, [open, loadedAll])
  const far = useMemo(() => searchElsewhere(open ? allCommands() : [], all, q), [all, q, open, loadedAll])
  const rows = [...list, ...far]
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
  /** WF15: a command of another place — its tab first, then the command there (it may navigate further itself). */
  const go = (c: Command) => {
    const layer = layerOfCommand(c)
    usePalette.getState().close(); setQ(''); input.current?.blur()
    if (layer) useLayer.getState().setLayer(layer)
    window.setTimeout(() => { if (isEnabled(c)) { markUsed(c.id); c.run() } }, 0)
  }
  return (
    <div className="cmd-search" ref={box} data-testid="command-search"
      onBlur={(e) => { if (!box.current?.contains(e.relatedTarget as Node | null)) usePalette.getState().close() }}>{/* JF4 (J11): Tab out closes it */}
      <Search size={13} className="cmd-search-icon" aria-hidden="true" />
      <input ref={input} type="search" value={q} placeholder="Search commands…" aria-label="search commands" title="Find any command by name (Ctrl+K)"
        onFocus={() => usePalette.setState({ open: true })} onChange={(e) => { setQ(e.target.value); setAt(0); usePalette.setState({ open: true }) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setAt((i) => Math.min(rows.length - 1, i + 1)) }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => Math.max(0, i - 1)) }
          else if (e.key === 'Enter') { e.preventDefault(); const c = rows[at]; if (c) { if (at < list.length) run(c); else go(c) } }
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
        {far.length > 0 && <div className="cmd-search-group" data-testid="search-elsewhere">in other places</div>}
        {far.map((c, k) => { const i = list.length + k; const Icon = c.icon; const layer = layerOfCommand(c); return (
          <button key={`far:${c.id}`} type="button" role="option" aria-selected={i === at} data-cmd={c.id} data-elsewhere={layer ?? undefined}
            className={`item${i === at ? ' focus' : ''}`} title={`${c.hint ? `${c.hint} — ` : ''}opens ${layer ? LAYER_NAME[layer] : 'its place'} and runs it there`}
            onMouseEnter={() => setAt(i)} onClick={() => go(c)}>
            <span className="ic">{Icon ? <Icon size={14} /> : null}</span><span className="lbl">{c.label}</span>
            <span className="where">{layer ? `→ ${LAYER_NAME[layer]}` : whereOf(c)}</span>{c.keys && <kbd>{keyLabel(c.keys)}</kbd>}
          </button>) })}
        {!rows.length && <div className="muted empty">No command matches.</div>}
      </div>}
    </div>
  )
}
