// proto05 (D301): the open picture's tools at its left, each a small icon with its name and key as the tooltip; none is hidden behind another.
// They stand in one column, and in as many as it takes when there is less height than that: with the band open, or in a low window.
import { CircleDashed, MousePointerClick, SquareDashed } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { command, markUsed, runCommand, titleFor } from '../frame/commands'
import { useKeymap } from '../frame/keymap'
import { TOOLS } from '../suites/edit/editCommands'
import { useEditor, type Tool } from '../suites/edit/editorStore'
import { QuickMaskIcon } from '../suites/edit/QuickMaskIcon'
import { TOOL_NAMES } from './menus'

/** What belongs together: picking · painting and writing · the picture as a whole (the quick mask stands with these). */
export const GROUPS: Tool[][] = [['move', 'marquee', 'lasso', 'wand', 'quick', 'ai'], ['brush', 'eraser', 'heal', 'fill', 'eyedropper', 'text'], ['crop', 'hand', 'zoom']]
const SIZE = 34, GAP = 2, RULE = 9, EDGE = 8
/** How many columns so many tools need in this height, in groups with a line between them; four at the most. */
export function columnsFor(height: number, groups: number[]): number {
  const tall = (n: number) => groups.reduce((h, k) => h + Math.ceil(k / n) * (SIZE + GAP), EDGE + RULE * (groups.length - 1))
  return [1, 2, 3].find((n) => tall(n) <= height) ?? 4
}
/** A tool as this version calls it, with the icon that tells it from its neighbours. */
const LOOKS: Partial<Record<Tool, typeof SquareDashed>> = { marquee: SquareDashed, quick: CircleDashed, ai: MousePointerClick }
export const toolName = (t: Tool): string => TOOL_NAMES[t] ?? TOOLS.find((x) => x[0] === t)?.[1] ?? t

function One({ t, on }: { t: Tool; on: boolean }) {
  const id = `edit.tool.${t}`, c = command(id), Icon = LOOKS[t] ?? TOOLS.find((x) => x[0] === t)![3], name = toolName(t)
  markUsed(id)
  return <button type="button" className={`tool${on ? ' active' : ''}`} aria-pressed={on} aria-label={name} data-tool={t} title={c ? titleFor(c, name) : name} onClick={() => runCommand(id)}><Icon size={17} /></button>
}
export function Tools() {
  const tool = useEditor((s) => s.tool), masking = useEditor((s) => s.quickMask), open = useEditor((s) => !!s.doc), el = useRef<HTMLElement>(null), [cols, setCols] = useState(1)
  useKeymap((k) => k.version)                                           // the tooltips follow a key that was changed
  useLayoutEffect(() => {
    const e = el.current
    if (!e) return
    const fit = () => setCols(columnsFor(e.clientHeight, GROUPS.map((g, i) => g.length + (i === GROUPS.length - 1 ? 1 : 0))))
    let soon = 0
    const ro = new ResizeObserver(() => { cancelAnimationFrame(soon); soon = requestAnimationFrame(fit) })                       // in the next frame: another width moves the canvas beside it, which measures itself too
    ro.observe(e); fit()
    return () => { cancelAnimationFrame(soon); ro.disconnect() }
  }, [])
  const mask = command('edit.sel.quickMask')
  markUsed('edit.sel.quickMask')
  return <aside ref={el} className="st-tools" role="toolbar" aria-label="tools" data-columns={cols}>
    {GROUPS.map((g, i) => <div key={g[0]} className="st-tool-group" style={{ gridTemplateColumns: `repeat(${cols}, ${SIZE}px)` }}>{g.map((t) => <One key={t} t={t} on={t === tool} />)}
      {i === GROUPS.length - 1 && <button type="button" className={`tool quick-mask${masking ? ' active' : ''}`} aria-pressed={masking} aria-label="Quick mask" disabled={!open} title={mask ? titleFor(mask, masking ? 'Leave the quick mask' : 'Quick mask: paint the selection') : undefined}
        onClick={() => runCommand('edit.sel.quickMask')}><QuickMaskIcon size={18} /></button>}</div>)}
  </aside>
}
