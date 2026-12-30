// proto05 (D298, before it 03 §1.5): making, in a band at the foot of the room. Folded it is one selector: a picture, a place, a character, a
// prop. Open it has three columns of one height, each scrolling by itself — the prompt; the model, its sampling, the size and how many; and
// everything else, in parts that fold. *Make*, and what it will take, stand in the selector's row. Nothing runs before it is pressed.
import { ChevronDown, RotateCcw } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { CommandButton } from '../frame/CommandButton'
import { runCommand } from '../frame/commands'
import { useSession } from '../store/session'
import { ModelSection, SizeSection } from '../suites/generate/GenerateColumn'
import { DEFAULT_PANEL, submitBlock, useGenerate, type Panel } from '../suites/generate/generateStore'
import { secs as said } from '../suites/story/runStale'
import { BasisPart } from './BasisPart'
import { ClayTile, useClayDrawn } from './ClayForm'
import { CountSection } from './CountForm'
import { enterKind, KINDS, pickKind } from './kinds'
import { LookParts, useLookAsked, useNext } from './LookForm'
import { useLooks } from './looks'
import { PromptColumn } from './PromptColumn'
import { bandOpen, setBand, useStudio, type Part } from './studioStore'
import { useFollowed } from './WordsBar'

const SHAPES: [string, number, number][] = [['16:9', 16, 9], ['3:2', 3, 2], ['4:3', 4, 3], ['1:1', 1, 1], ['3:4', 3, 4], ['2:3', 2, 3], ['9:16', 9, 16], ['21:9', 21, 9]]
const SAMPLING: (keyof Panel)[] = ['steps', 'guidance', 'cfg', 'sampler', 'scheduler', 'seed_mode', 'turbo', 'turbo_strength', 'loras', 'base_shift', 'max_shift', 'weight_dtype', 'te_id', 'te_device', 'tiled_vae', 'tile_size', 'ref_max_px', 'negative']
const changed = (p: Panel): number => SAMPLING.filter((k) => JSON.stringify(p[k] ?? null) !== JSON.stringify(DEFAULT_PANEL[k] ?? null)).length
/** The settings as the model has them; words, basis pictures, model, shape and how many stay. */
const asAtFirst = () => useGenerate.getState().set(Object.fromEntries(SAMPLING.map((k) => [k, structuredClone(DEFAULT_PANEL[k])])))

export function Fold({ part, name, says, children }: { part: Part; name: string; says?: string; children: ReactNode }) {
  const open = useStudio((s) => s.parts[part])
  return <section className="st-part-fold" id={`st-part-${part}`} data-open={open}>
    <button type="button" className="st-part-head" aria-expanded={open} onClick={() => useStudio.setState((s) => ({ parts: { ...s.parts, [part]: !open } }))}><ChevronDown size={13} /><b>{name}</b>{says ? <small>{says}</small> : null}</button>
    {open && <div className="st-part-body">{children}</div>}</section>
}
/** Everything that is neither the prompt nor the model: each part says on its head what it holds. */
function Rest() {
  const p = useGenerate((g) => g.panel), pv = useGenerate((g) => g.preview), { l } = useNext(), looks = useLooks((s) => s.view?.looks.length ?? 0), n = pv?.refs ?? p.refs.length
  return <section className="st-col-part" aria-label="everything else">
    <Fold part="basis" name="Basis pictures" says={n ? String(n) : undefined}><BasisPart /></Fold>
    <Fold part="look" name="Look" says={l ? l.name : looks ? 'none' : 'none yet'}><div className="st-redo"><LookParts /></div></Fold>
    <Fold part="clay" name="Clay behind it" says={p.clay ? (p.clay.way === 'over' ? 'painted over' : 'as a guide') : 'none'}><div className="st-row"><ClayTile /><CommandButton id="studio.clay" text label={p.clay ? 'Which, and how…' : 'Put clay behind it…'} /></div></Fold>
    <Fold part="count" name="Counting the people" says={p.count_after ? 'in every new picture' : 'off'}><CountSection /></Fold>
  </section>
}

/** What stands beside the selector while the band is open: what it will take, and the one button that starts it. */
function Go() {
  const g = useGenerate(), p = g.panel, project = useSession((s) => !!s.project?.open), why = submitBlock(g, project), e = g.preview?.estimate, n = changed(p), heavy = e?.refs_fit === 'spill', fits = e?.refs_fit_px
  return <>
    {n > 0 && <button type="button" className="quiet" title="The settings as they were at first; the words, the pictures, the model and the shape stay" onClick={asAtFirst}><RotateCcw size={12} /> {n === 1 ? 'one setting' : `${n} settings`} changed</button>}
    <span className="spacer" />
    {heavy && <span className="st-heavy" title="The basis pictures do not fit on the graphics card beside the model, so each step waits for the computer's memory.">too many for the card{fits ? <button type="button" title="Smaller copies are shown to the model" onClick={() => g.set({ ref_max_px: fits })}>read them at {fits} px</button> : ' — leave some out'}</span>}
    <span className="st-time" title={e?.refs_seconds ? `about ${said(Math.max(1, e.refs_seconds))} of each picture is for its ${g.preview!.refs} basis picture${g.preview!.refs === 1 ? '' : 's'}` : undefined}>{e?.seconds ? `about ${said(e.seconds * p.count)}` : ''}</span>
    <button type="button" className="primary" disabled={!!why} title={why ?? 'Make (Ctrl+Enter)'} onClick={() => runCommand('studio.make')}>Make{p.count > 1 ? ` ${p.count}` : ''}</button>
  </>
}

export function MakeBar() {
  const open = useStudio(bandOpen), kind = useStudio((s) => s.kind)
  useEffect(() => { enterKind() }, [])
  useFollowed(); useLookAsked(); useClayDrawn()
  return (
    <footer className={`st-make${open ? ' open' : ''}`} aria-label="making">
      <div className="st-make-row">
        <div className="segmented st-kinds" role="group" aria-label="what to make">{KINDS.map((k) => <button key={k.id} type="button" data-kind={k.id} className={open && k.id === kind ? 'active' : ''} aria-pressed={open && k.id === kind} aria-expanded={open && k.id === kind} title={open && k.id === kind ? 'Fold it' : k.hint} onClick={() => pickKind(k.id, open)}><k.icon size={14} /> {k.label}</button>)}</div>
        {open && <><Go /><button type="button" className="quiet" title="Fold it" aria-label="fold the making" onClick={() => setBand(false)}><ChevronDown size={15} /></button></>}
      </div>
      {open && <div className="st-columns" data-testid="making-settings">
        <PromptColumn />
        <section className="st-col-part st-model" aria-label="the model and the size"><h4>Model and sampling</h4><ModelSection /><h4>Size and how many</h4><SizeSection most={16} aspects={SHAPES} /></section>
        <Rest />
      </div>}
    </footer>
  )
}
