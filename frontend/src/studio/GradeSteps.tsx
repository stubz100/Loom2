// proto05 wave 2, step 2g (D295): the grade of a look — a stack of the picture editor's own adjustments with their own controls. It lies over
// the board, never in a picture. The first step lies on the picture, the next one over it.
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react'
import { useState } from 'react'
import { MenuButton } from '../frame/CommandButton'
import { Help } from '../frame/Help'
import { ADJUSTMENT_DEFAULTS } from '../suites/edit/editorStore'
import { typeLabel } from '../suites/edit/labels'
import { AdjustmentControls } from '../suites/edit/propsEditors'
import { gradeOf, setGrade, type GradeStep, type Look } from './looks'

const none = () => undefined
export function GradeSteps({ l }: { l: Look }) {
  const steps = gradeOf(l), [open, setOpen] = useState<number | null>(null)
  const put = (i: number, p: Partial<GradeStep>, now = false) => setGrade(l, steps.map((s, n) => (n === i ? { ...s, ...p } : s)), now)
  const move = (i: number, d: 1 | -1) => { const next = [...steps]; next.splice(i + d, 0, ...next.splice(i, 1)); setGrade(l, next, true); if (open === i) setOpen(i + d) }
  const add = Object.keys(ADJUSTMENT_DEFAULTS).map((t) => ({ label: typeLabel(t), run: () => { setGrade(l, [...steps, { type: t, params: structuredClone(ADJUSTMENT_DEFAULTS[t]), opacity: 1, on: true }], true); setOpen(steps.length) } }))
  return (
    <div className="st-grade" data-testid="grade">
      <h4>Grade <Help text="It lies over the pictures of the board, and changes none of them. The button Grade over the board switches it off and on; the board on paper has it too." /></h4>
      {steps.map((s, i) => {
        const name = typeLabel(s.type), plain = ADJUSTMENT_DEFAULTS[s.type]
        return (
          <div key={i} className={`st-grade-one${open === i ? ' open' : ''}${s.on ? '' : ' off'}`} data-type={s.type}>
            <div className="st-row">
              <input type="checkbox" checked={s.on} aria-label={`${name} on`} title={s.on ? 'Switch it off' : 'Switch it on'} onChange={(e) => put(i, { on: e.target.checked }, true)} />
              <button type="button" className="quiet st-grade-name" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>{name}</button>
              <button type="button" className="quiet" aria-label={`${name} earlier`} title="Earlier: nearer to the picture" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={12} /></button>
              <button type="button" className="quiet" aria-label={`${name} later`} title="Later: over the others" disabled={i === steps.length - 1} onClick={() => move(i, 1)}><ArrowDown size={12} /></button>
              <button type="button" className="quiet" aria-label={`take ${name} out`} title="Take it out" onClick={() => { setGrade(l, steps.filter((_, n) => n !== i), true); setOpen(null) }}><X size={12} /></button>
            </div>
            {open === i && <div className="st-grade-body">
              <AdjustmentControls key={`${i}/${s.type}`} id="" type={s.type} params={s.params} set={(params) => put(i, { params })} start={none} commit={none} />
              <div className="st-row"><label htmlFor={`st-grade-${i}`}>how much</label><input id={`st-grade-${i}`} type="range" min={0} max={1} step={0.01} value={s.opacity} onChange={(e) => put(i, { opacity: Number(e.target.value) })} /><b>{Math.round(s.opacity * 100)} %</b>
                {plain && <button type="button" className="quiet" onClick={() => put(i, { params: structuredClone(plain), opacity: 1 }, true)}>as it was at first</button>}</div>
            </div>}
          </div>
        )
      })}
      <div className="st-row"><MenuButton label="Add an adjustment" icon={Plus} text items={() => add} /></div>
    </div>
  )
}
