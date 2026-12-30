// proto05 wave 1 (D288): the board on paper — a PDF or its pages as pictures, laid out as set here.
import { useEffect, useRef, useState } from 'react'
import { fetchRead } from '../api/client'
import type { components } from '../api/schema'
import { useSession } from '../store/session'
import { useBoard } from './boardStore'
import { someGrade, useLooks } from './looks'
import { useStudio } from './studioStore'

type How = Omit<components['schemas']['PrintBody'], 'ids' | 'as_pages'>
const FIRST = { paper: 'A4', standing: false, columns: 3, margin_mm: 10, gap_mm: 6, dpi: 150, text_mm: 3.2, whole_picture: false, show_happens: true, show_lines: true, show_seconds: true, show_notes: false, grade: true } as Required<How>

export function PrintSheet() {
  const open = useStudio((s) => s.printing), picked = useBoard((s) => s.picked), graded = useLooks((s) => someGrade(s.view))
  const [h, setH] = useState(FIRST), [only, setOnly] = useState(false), [pages, setPages] = useState(false), [busy, setBusy] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (open) box.current?.focus() }, [open])                    // its keys reach it: Escape closes it
  if (!open) return null
  const close = () => useStudio.setState({ printing: false })
  const num = (label: string, k: 'columns' | 'margin_mm' | 'gap_mm' | 'dpi' | 'text_mm', min: number, max: number, step: number, unit = '') => <><label>{label}</label><span><input type="number" min={min} max={max} step={step} value={h[k]} aria-label={label} onChange={(e) => setH({ ...h, [k]: Math.min(max, Math.max(min, Number(e.target.value) || min)) })} /> {unit}</span></>
  const tick = (label: string, k: 'show_happens' | 'show_lines' | 'show_seconds' | 'show_notes' | 'whole_picture' | 'grade') => <label className="chk"><input type="checkbox" checked={h[k]} onChange={(e) => setH({ ...h, [k]: e.target.checked })} /> {label}</label>
  const make = async () => {
    setBusy(true)
    try {
      await useBoard.getState().flush()
      const b = useSession.getState().backend!
      const r = await fetchRead(`http://${b.host}:${b.port}/board/print`, { method: 'POST', headers: { 'X-Loom-Token': b.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...h, as_pages: pages, ids: only && picked.length ? picked : null }) })
      if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { detail?: string } | null)?.detail ?? String(r.status))
      const url = URL.createObjectURL(await r.blob()), a = document.createElement('a')
      a.href = url; a.download = `${useSession.getState().project?.name ?? 'Board'} – board.${pages ? 'zip' : 'pdf'}`; a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      close()
    } catch (e) { useSession.getState().toast(`Not made: ${(e as Error).message}`, 'error') } finally { setBusy(false) }
  }
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <div ref={box} tabIndex={-1} className="modal st-print" role="dialog" aria-label="Board on paper" onKeyDown={(e) => { if (e.key === 'Escape') close() }}>
        <div className="head">Board on paper<span className="spacer" /><button className="quiet" onClick={close} aria-label="close">✕</button></div>
        <div className="body"><div className="st-form">
          <label>paper</label><span><select value={h.paper} aria-label="paper" onChange={(e) => setH({ ...h, paper: e.target.value as 'A4' })}><option>A4</option><option>A3</option><option>Letter</option></select> <label className="chk"><input type="checkbox" checked={h.standing} onChange={(e) => setH({ ...h, standing: e.target.checked })} /> upright</label></span>
          {num('across', 'columns', 1, 6, 1)}{num('margin', 'margin_mm', 0, 40, 1, 'mm')}{num('between', 'gap_mm', 0, 30, 1, 'mm')}{num('letters', 'text_mm', 1.5, 8, 0.1, 'mm')}{num('sharpness', 'dpi', 72, 300, 1, 'dpi')}
          <label>with</label><span className="st-ticks">{tick('what happens', 'show_happens')}{tick('lines', 'show_lines')}{tick('time', 'show_seconds')}{tick('notes', 'show_notes')}{tick('the whole picture, not its framing', 'whole_picture')}{graded && tick('the grade of its look', 'grade')}</span>
          <label>which</label><span className="st-ticks"><label className="chk"><input type="checkbox" checked={only && picked.length > 0} disabled={!picked.length} onChange={(e) => setOnly(e.target.checked)} /> only the picked ones ({picked.length})</label></span>
          <label>as</label><div className="segmented"><button className={pages ? '' : 'active'} onClick={() => setPages(false)}>one PDF</button><button className={pages ? 'active' : ''} onClick={() => setPages(true)}>pictures</button></div>
        </div></div>
        <div className="foot"><button onClick={close}>Cancel</button><button className="primary" disabled={busy} onClick={() => void make()}>{busy ? 'Making…' : 'Make it'}</button></div>
      </div>
    </div>
  )
}
