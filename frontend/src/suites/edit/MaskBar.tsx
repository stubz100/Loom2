// D294: the bar on the picture while a mask is in hand — whose mask it is, what the colour over the picture marks, what the next stroke does
// (in words, not black and white), the few things one does with a mask, and Done. Everything about the colour is behind one fold. It floats
// at the picture's foot: a row of its own would push the picture down as the mask is taken up.
import { useState } from 'react'
import { CommandButton } from '../../frame/CommandButton'
import { runCommand } from '../../frame/commands'
import { Help } from '../../frame/Help'
import { findNode, useEditor } from './editorStore'
import { MASK_TINT, pairFor, quickPair, strokeValue, WORDS, type MaskKind, type MaskTint } from './maskMode'
import { ValueField } from './widgets'

const ed = () => useEditor.getState()
const MARKS: Record<MaskKind, [string, string][]> = { quick: [['selected', 'what is selected'], ['unselected', 'what is not']], layer: [['hidden', 'what is hidden'], ['shown', 'what is shown']] }

export function MaskBar() {
  const quick = useEditor((s) => s.quickMask)
  const node = useEditor((s) => (s.quickMask || s.editingMask ? findNode(s.doc, s.activeId) : null))
  const open = useEditor((s) => !!s.doc && !s.transform && (s.quickMask || (s.editingMask && !!findNode(s.doc, s.activeId)?.mask)))
  const tool = useEditor((s) => s.tool), brush = useEditor((s) => s.brush)
  const tint = useEditor((s) => s.maskTint), overlay = useEditor((s) => s.overlay), alone = useEditor((s) => s.maskView === 'gray')
  useEditor((s) => !!s.selection)                                        // what the buttons' commands read
  const [fold, setFold] = useState(false)
  if (!open) return null
  const kind: MaskKind = quick ? 'quick' : 'layer', words = WORDS[kind], v = strokeValue(tool, brush)
  const marks = tint[kind], changed = (Object.keys(MASK_TINT) as (keyof MaskTint)[]).filter((k) => tint[k] !== MASK_TINT[k]).length
  const say = (white: boolean) => ed().setBrush(pairFor(tool, white))
  const set = (p: Partial<MaskTint>) => {
    ed().setView({ maskTint: { ...ed().maskTint, ...p } })
    if (quick && p.quick && !ed().selection) ed().setBrush(quickPair(ed().maskTint))   // nothing painted yet: the first stroke still lays the colour
  }
  return (
    <div className="mask-bar" data-testid="mask-bar" role="toolbar" aria-label={quick ? 'quick mask' : 'layer mask'} onPointerDown={(e) => e.stopPropagation()}>
      {fold && (
        <div className="mask-fold tool-opts" data-testid="mask-fold">
          <label>colour</label><div className="mask-row">
            <span className="sw" style={{ background: tint.colour }}><input type="color" aria-label="mask colour" value={tint.colour} onChange={(e) => set({ colour: e.target.value })} /></span>
            <label className="chk" title="also the outline of a selection (Alt+\)"><input type="checkbox" checked={overlay} onChange={() => runCommand('edit.view.overlay')} /> show it over the picture</label></div>
          <ValueField label="strength" value={tint.strength} min={0.05} max={1} scale={100} unit="%" onChange={(x) => set({ strength: x })} />
          <label>it marks</label><div className="segmented">{MARKS[kind].map(([id, label]) => <button key={id} className={marks === id ? 'active' : ''} aria-pressed={marks === id} onClick={() => set({ [kind]: id })}>{label}</button>)}</div>
          <label /><div className="mask-row"><button className="quiet" disabled={!changed} onClick={() => set(MASK_TINT)} title="the colour, its strength and what it marks, as they came">defaults</button>
            <Help text={quick ? 'A quick mask is the selection, painted. Opened with nothing selected it starts with no colour: where the colour marks what is selected you paint what you want; where it marks what is not, you paint what to leave out.' : 'The colour only shows where the mask is; the mask itself is what the layer hides. Between the two, greys hide in part — any colour in the swatches is painted as its grey.'} /></div>
        </div>)}
      <div className="mask-main">
        <b title={quick ? 'the selection, painted' : `the mask of ${node?.name ?? 'the layer'}`}>{quick ? 'Quick mask' : `Mask · ${node?.name ?? ''}`}</b>
        {overlay && !alone && <span className="mask-says"><i style={{ background: tint.colour }} />{marks === 'unselected' ? 'not selected' : marks}</span>}
        <div className="segmented" role="group" aria-label="the next stroke">
          {([quick, !quick] as const).map((white) => <button key={String(white)} className={v === (white ? 255 : 0) ? 'active' : ''} aria-pressed={v === (white ? 255 : 0)} onClick={() => say(white)}
            title={`${tool === 'eraser' ? 'the eraser' : 'the brush, the fill and the gradient\'s start'} will ${(white ? words.white : words.black).toLowerCase()} — X turns it round`}>{white ? words.white : words.black}</button>)}
        </div>
        {v > 0 && v < 255 && <span className="muted">{Math.round((v / 255) * 100)} %</span>}
        <CommandButton id="edit.mask.invert" text label="Invert" />
        {quick ? <><CommandButton id="edit.sel.clear" text label="Start again" /><CommandButton id="edit.sel.quickToLayer" text label="To a layer mask" /></>
          : <><CommandButton id="edit.mask.view" text label="Alone" active={alone} />{node?.mask && !node.mask.enabled && <CommandButton id="edit.mask.toggle" text label="Switch on" />}</>}
        <button className="quiet" aria-expanded={fold} data-testid="mask-settings" onClick={() => setFold(!fold)} title="the colour over the picture: which, how strong, what it marks">Colour {fold ? '▾' : '▴'}</button>
        <button className="primary" data-testid="mask-done" onClick={() => runCommand(quick ? 'edit.sel.quickMask' : 'edit.mask.edit')} title={quick ? 'leave the quick mask; what is selected stays selected (Q or Esc)' : 'back to the layer’s pixels'}>Done</button>
      </div>
    </div>
  )
}
