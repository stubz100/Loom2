// S4 (D315, .docs/proto05/23 §2-4): in *Motions*: all that can be said about the motion picked on the timeline, each setting with its number; the
// same for the next one that is put on somebody; and a motion of one's own begun from the playhead.
import { X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CommandButton } from '../../../frame/CommandButton'
import { Help } from '../../../frame/Help'
import { liesOver, useBlocks, type MotionBlock } from '../blocks'
import { barToKeys, copyBar, mirrorBar, setLies, setParts } from '../barEdit'
import { bakeBlock, editBlock, saveBlockAsAnimation } from '../blockEdit'
import { barLabel, barWords, endOf, isOwn, keepsItsKeys, partsWith } from '../motionBars'
import { NumField } from '../NumField'
import { keyPartWord, type KeyPart } from '../partKeys'
import { pickedBar, st, useStage } from '../stageStore'
import { useMotion } from './motionStore'

const TITLES: Partial<Record<KeyPart, string>> = { place: 'where somebody stands and which way they face', body: 'the hips, the waist, the spine and the chest', head: 'the neck and the head', r_hand: 'the wrist and every finger', l_hand: 'the wrist and every finger', r_arm: 'the collarbone, the shoulder and the elbow', l_arm: 'the collarbone, the shoulder and the elbow' }
/** Parts as they are seen from behind them: the spot, the body and the head; the right side; the left. */
const GRID: KeyPart[] = ['place', 'body', 'head', 'r_arm', 'r_hand', 'r_leg', 'l_arm', 'l_hand', 'l_leg']

/** *everything* unticked: nothing is, and what is ticked then is what it moves. A motion that is there goes on as it was until something is. */
export function PartsPick({ parts, onParts, onNone }: { parts: MotionBlock['parts']; onParts: (p: MotionBlock['parts']) => void; /** nothing ticked is kept (the next motion) */ onNone?: () => void }) {
  const said = JSON.stringify(parts), [cleared, setCleared] = useState<string | null>(null), setNone = (on: boolean) => setCleared(on ? said : null)          // until it says something else
  const empty = cleared === said || parts?.length === 0, clear = () => { if (onNone) onNone(); else setNone(true) }
  const pick = (p: KeyPart, on: boolean) => { const next = partsWith(empty ? [] : parts, p, on); if (!on && !empty && parts?.length === 1) clear(); else { setNone(false); onParts(next) } }
  return <div className="bar-parts" role="group" aria-label="what it moves">
    <span className="all"><label><input type="checkbox" checked={!parts && !empty} onChange={(e) => { if (e.target.checked) { setNone(false); onParts(null) } else clear() }} /> everything</label>{empty && <span className="hint">tick what it is to move</span>}</span>
    {GRID.map((p) => <label key={p} title={TITLES[p] ?? keyPartWord(p)}><input type="checkbox" checked={!empty && (!parts || parts.includes(p))} onChange={(e) => pick(p, e.target.checked)} /> {keyPartWord(p)}</label>)}
  </div>
}
const Row = ({ name, help, children }: { name: string; help?: string; children: ReactNode }) => <div className="kv"><span>{name}{help && <Help text={help} />}</span><span className="bar-field">{children}</span></div>
export function Lies({ lies, strength, onLies, onStrength }: { lies: MotionBlock['lies']; strength: number; onLies: (l: MotionBlock['lies']) => void; onStrength: (v: number) => void }) {
  const top = lies === 'on_top' ? 200 : 100
  return <>
    <Row name="lies" help="In the place of it: what it moves goes where this motion has it, whatever is below. On top of it: how far it goes is added to what is below, so a breath or a nod goes on over a walk.">
      <span className="segmented" role="group" aria-label="how it lies on what is below"><button type="button" className={lies === 'instead' ? 'active' : ''} onClick={() => onLies('instead')}>in its place</button><button type="button" className={lies === 'on_top' ? 'active' : ''} onClick={() => onLies('on_top')}>on top</button></span></Row>
    <Row name="strength"><input type="range" aria-label="strength" min={0} max={top} step={5} value={Math.round(strength * 100)} onChange={(e) => onStrength(Number(e.target.value) / 100)} /><NumField label="strength in per cent" min={0} max={top} step={5} digits={0} value={Math.round(strength * 100)} onCommit={(v) => onStrength(Math.max(0, Math.min(top, v)) / 100)} /> %</Row>
  </>
}

/** The motion that is picked. */
export function BarPanel() {
  const b = useStage((s) => pickedBar(s)), bars = useStage((s) => s.current?.tracks?.[s.selected ?? '']), oid = useStage((s) => s.selected), o = useStage((s) => s.current?.objects.find((x) => x.id === s.selected)), frame = useStage((s) => s.frame), error = useBlocks((s) => (b ? s.errors[b.id] : undefined)), box = useRef<HTMLDivElement>(null), bid = b?.id
  useEffect(() => { if (bid) box.current?.scrollIntoView({ block: 'nearest' }) }, [bid])                  // the list below may be scrolled far down
  if (!b || !oid || !o) return null
  const own = isOwn(b), over = liesOver(b), keeps = own ? keepsItsKeys(bars ?? [], b) : null, set = (patch: Partial<MotionBlock>) => void editBlock(oid, b.id, patch), path = !!o.path && o.path.length >= 2
  const tick = (key: 'mirror' | 'in_place' | 'foot_lock' | 'ground' | 'follow_ground' | 'hands' | 'path', label: string, title?: string, no = false) => <label className="hint check" title={title}><input type="checkbox" checked={!!b[key]} disabled={no} onChange={(e) => set({ [key]: e.target.checked } as Partial<MotionBlock>)} /> {label}</label>
  const here = frame >= b.start && frame <= endOf(b), stays = b.parts && !b.parts.includes('place')
  return (
    <div ref={box} className="stage-panel bar-panel" data-testid="bar-panel" data-bar={b.id}>
      <div className="head"><b>{barLabel(b)}</b><span className="hint">{o.name}</span>
        <button type="button" className="icon" aria-label="Done with this motion" title="Done with this motion: its settings go, the motion stays" onClick={() => st().pickBar(oid, null)}><X size={13} /></button></div>
      {error && <span className="hint error">{error}</span>}
      <Row name="from frame"><NumField label="its first frame" min={0} step={1} digits={0} value={b.start} onCommit={(v) => set({ start: Math.max(0, Math.round(v)) })} />
        {own ? <>long <NumField label="how many frames it is long" min={1} step={1} digits={0} value={b.length} onCommit={(v) => set({ length: Math.max(1, ...b.keys.map((k) => (k as unknown as { frame: number }).frame + 1), Math.round(v)) })} /></> : <span className="hint">to {endOf(b)}</span>}</Row>
      <span className="bar-head">It moves</span>
      <PartsPick key={b.id} parts={b.parts} onParts={(parts) => setParts(oid, b.id, parts)} />
      <Lies lies={b.lies} strength={b.strength} onLies={(l) => setLies(oid, b.id, l)} onStrength={(v) => set({ strength: v })} />
      <Row name="comes in"><NumField label="frames it comes in over" min={0} max={48} step={1} digits={0} value={b.blend_in} onCommit={(v) => set({ blend_in: Math.max(0, Math.min(48, Math.round(v))) })} /> frames</Row>
      <Row name="goes out" help={over || b.row ? undefined : 'A motion of everything on the lowest row goes over into what comes after it: the next motion’s way in, or the next key.'}><NumField label="frames it goes out over" min={0} max={48} step={1} digits={0} value={b.blend_out} onCommit={(v) => set({ blend_out: Math.max(0, Math.min(48, Math.round(v))) })} /> frames</Row>
      <Row name="row" help="Where two motions move the same joint, the upper one has it."><CommandButton id="stage.bar.up" size={13} label="A row up" />
        <CommandButton id="stage.bar.down" size={13} label="A row down" /></Row>
      {own ? <>
        <span className="hint">{b.keys.length} key{b.keys.length === 1 ? '' : 's'} of its own{here ? '' : ', the playhead is not on it'} <Help text="Turn what it moves while the playhead is on it, and it gets a key there. Its keys stand on its row of the timeline, and in the curves while it is picked." /></span>
        <div className="verbs"><CommandButton id="stage.anim.keyObject" text label="Key all it moves" /><button type="button" onClick={() => mirrorBar(oid, b.id)}>Right for left</button><button type="button" disabled={!!keeps} title={keeps ?? 'Its keys become keys of the figure, and the bar goes'} onClick={() => barToKeys(oid, b.id)}>Into {o.name}’s own keys</button></div>
      </> : <>
        <Row name="part of it"><NumField label="from this second of it" min={0} step={0.1} value={b.trim_in} onCommit={(v) => set({ trim_in: Math.max(0, v) })} /> to <input type="number" aria-label="to this second of it" min={0} step={0.1} placeholder="end" key={`${b.id}:${b.trim_out}`} defaultValue={b.trim_out ?? ''} onBlur={(e) => { const v = e.target.value === '' ? null : Number(e.target.value); if (v !== (b.trim_out ?? null)) set({ trim_out: v }) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /> s</Row>
        <Row name="speed"><input type="range" aria-label="speed of the motion" min={0.25} max={4} step={0.05} defaultValue={b.speed} key={`${b.id}:${b.speed}`} onPointerUp={(e) => set({ speed: Number(e.currentTarget.value) })} onKeyUp={(e) => set({ speed: Number(e.currentTarget.value) })} /><NumField label="speed" min={0.25} max={4} step={0.05} value={b.speed} onCommit={(v) => set({ speed: Math.max(0.25, Math.min(4, v)) })} /></Row>
        <Row name="times"><NumField label="how many times" min={path ? 0 : 1} max={30} step={1} digits={0} value={b.loops} onCommit={(v) => set({ loops: Math.max(path ? 0 : 1, Math.min(30, Math.round(v))) })} />{path && <span className="hint">0: as far as the way goes</span>}</Row>
        {tick('hands', 'with its fingers', 'Recorded motions have the wrists and the fingers too. Off: the hands stay as they are')}
        {tick('mirror', 'right for left')}
        {path ? tick('path', `along ${o.name}'s way`, undefined, !!stays) : null}{tick('in_place', 'on the spot', stays ? 'It does not move the spot as it is' : undefined, !!stays || (path && b.path))}
        {tick('foot_lock', 'the planted foot stays put')}{tick('ground', 'feet on the floor')}{tick('follow_ground', "follows the ground's shape", undefined, !!stays)}
        <div className="verbs"><CommandButton id="stage.bar.keys" text label="Into keys of its own" />{!over && <button type="button" title="Its frames become keys of the figure, and the bar goes" onClick={() => void bakeBlock(oid, b.id)}>Into {o.name}’s own keys</button>}</div>
      </>}
      <div className="verbs"><button type="button" onClick={() => copyBar(oid, b.id)}>Once more behind it</button><button type="button" onClick={() => void saveBlockAsAnimation(oid, b.id)}>Save as a motion…</button><button type="button" className="danger" onClick={() => st().removeBlock(oid, b.id)}>Remove</button></div>
    </div>)
}

/** What the next motion moves and how it lies on what is there; folded while it says nothing but everything, in its place, at full strength. */
export function NextLies() {
  const m = useMotion(), says = !!m.parts || m.lies === 'on_top' || m.strength !== 1, [open, setOpen] = useState(says)                  // it folds only by hand
  return <details className="bar-next" data-testid="next-lies" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
    <summary>{m.parts?.length === 0 ? 'Moves nothing yet: tick what it is to move' : says ? `Moves ${barWords({ parts: m.parts as MotionBlock['parts'] })}${m.lies === 'on_top' ? ', on top' : ''}${m.strength !== 1 ? `, ${Math.round(m.strength * 100)} %` : ''}` : 'What it moves, and how it lies on what is there'}</summary>
    <PartsPick parts={m.parts as MotionBlock['parts']} onParts={(parts) => m.set({ parts: parts as KeyPart[] | null })} onNone={() => m.set({ parts: [] })} />
    <Lies lies={m.lies} strength={m.strength} onLies={(lies) => m.set({ lies, strength: lies === 'instead' ? Math.min(1, m.strength) : m.strength })} onStrength={(strength) => m.set({ strength })} />
    {!m.parts && <label className="hint check"><input type="checkbox" checked={m.fingers} onChange={(e) => m.set({ fingers: e.target.checked })} /> with its fingers</label>}
    {says && <Row name="goes out"><NumField label="frames the next motion goes out over" min={0} max={48} step={1} digits={0} value={m.out} onCommit={(v) => m.set({ out: Math.max(0, Math.min(48, Math.round(v))) })} /> frames</Row>}
  </details>
}

/** A motion of one's own: what it moves and how it lies are said above it, in the same fields. */
export function OwnMotion({ who }: { who: string | null }) {
  const m = useMotion()
  return <div className="motion-picked own-motion" data-testid="own-motion">
    <div className="kv"><span>your own <Help text="A motion without a file: it begins with what it moves as it stands at the playhead. Turn that at other moments and it gets keys of its own, which go with the bar wherever it is pulled." /></span>
      <span className="bar-field"><NumField label="how many frames a motion of one's own begins with" min={1} max={2000} step={1} digits={0} value={m.own} onCommit={(v) => m.set({ own: Math.max(1, Math.round(v)) })} /> frames long</span></div>
    <div className="verbs"><CommandButton id="stage.bar.own" text label={who ? `Begin one for ${who} here` : 'Begin one (pick somebody first)'} /></div>
  </div>
}
