// proto05 wave 3 (D300): the ways to begin a keyframe's clay, side by side. Each only makes the first arrangement, to be changed by hand;
// one that is not possible now says what is missing.
import { useEffect, useState, type ReactNode } from 'react'
import { runCommand } from '../frame/commands'
import { Help } from '../frame/Help'
import { Framed } from './Board'
import { numberOf, useBoard, type Keyframe } from './boardStore'
import { inOrder, useCast, whoIn } from './castStore'
import { hasClay, readArrangements, useClay } from './clay'
import { begin, sceneAt, useOwnClay } from './ownClay'
import { ReadWay } from './ReadWay'
import { show, useStudio } from './studioStore'

/** One way: what it does, its settings, and its button, or what is missing for it. Without `make` it has buttons of its own. */
export function Way({ id, title, help, children, make, no, quiet = !!no, wide, label = 'Begin like this' }: { id: string; title: string; help: string; children?: ReactNode; make?: () => void; no?: string | null; quiet?: boolean; wide?: boolean; label?: string }) {
  const busy = useOwnClay((s) => s.busy)
  return <section className={`st-begin-way${wide ? ' wide' : quiet ? ' quiet' : ''}`} data-way={id}><h3>{title} <Help text={help} /></h3>{children}
    {no ? <p className="st-facts">{no}</p> : make && <button type="button" className="primary" disabled={busy} onClick={make}>{label}</button>}</section>
}
/** A number that is read from the picture unless one is typed. */
export function Read({ id, label, unit, value, read, min, max, step, onChange }: { id: string; label: string; unit: string; value: string; read?: string; min: number; max: number; step: number; onChange: (v: string) => void }) {
  return <div className="kv"><label htmlFor={id}>{label}</label><span><input id={id} type="number" min={min} max={max} step={step} value={value} placeholder={read ?? 'as read'} onChange={(e) => onChange(e.target.value)} /> {unit}</span></div>
}
export const within = (v: string, min: number, max: number): number | null => { const n = Number(v); return v.trim() && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null }

function People({ k }: { k: Keyframe }) {
  const view = useCast((s) => s.view)
  useCast((s) => s.open)
  const [lens, setLens] = useState('35'), [tilt, setTilt] = useState(''), [high, setHigh] = useState('')
  const who = view ? whoIn(k.picture, k.id).map((w) => ({ w, m: view.members.find((x) => x.id === w.member) })).filter((x) => x.m && x.m.cls !== 'place') : []
  const seen = who.filter((x) => x.w.box), missing = who.filter((x) => !x.w.box)
  const find = () => { useCast.getState().show(missing[0].m!.id); useCast.setState({ tiles: [k.id] }); show('cast'); requestAnimationFrame(() => runCommand('studio.cast.find')) }
  return (
    <Way id="people" title="Who is in the picture" help="Everybody whose outline is known stands on the floor where the outline is. Their own height says how far away they are. How high the camera is and how far it looks down is read from the picture, unless you type it."
      make={() => void begin({ kind: 'people', lens_mm: within(lens, 8, 400) ?? 35, tilt_deg: within(tilt, -45, 80), height_m: within(high, 0.05, 50) })} no={seen.length ? null : who.length ? 'They stand where their outlines are, so those have to be found first.' : 'nobody of the cast is in it yet'} quiet={!who.length}>
      {seen.length > 0 && <p className="st-words">{seen.map((x) => x.m!.name).join(' · ')}</p>}
      {missing.length > 0 && <div className="st-row st-older"><span>No outline yet: {missing.map((x) => x.m!.name).join(', ')}.</span><button type="button" onClick={find}>Find them…</button></div>}
      {seen.length > 0 && <div className="st-begin-set">
        <div className="kv"><label htmlFor="st-way-lens">Lens</label><span><input id="st-way-lens" type="number" min={8} max={400} step={1} value={lens} onChange={(e) => setLens(e.target.value)} /> mm</span></div>
        <Read id="st-way-tilt" label="Looks down by" unit="°" value={tilt} min={-45} max={80} step={1} onChange={setTilt} /><Read id="st-way-high" label="Camera’s height" unit="m" value={high} min={0.05} max={50} step={0.1} onChange={setHigh} /></div>}
    </Way>)
}
function Like({ k }: { k: Keyframe }) {
  const view = useBoard((s) => s.view)!, [of, setOf] = useState<string | null>(null)
  const others = view.keyframes.filter((x) => x.id !== k.id && x.arrangement), one = others.find((x) => x.id === of)?.id ?? others[0]?.id
  return <Way id="keyframe" title="Like another keyframe" help="A copy of its clay. Changing one leaves the other as it is." no={one ? null : 'no other keyframe has clay yet'} label={one ? `Copy keyframe ${numberOf(one)}` : ''} make={() => void begin({ kind: 'keyframe', keyframe: one! })}>
    {others.length > 0 && <div className="st-begin-tiles">{others.map((x) => <button type="button" key={x.id} className={`st-tile${x.id === one ? ' picked' : ''}`} style={{ aspectRatio: String(view.aspect) }} aria-pressed={x.id === one} aria-label={`keyframe ${numberOf(x.id)}`} onClick={() => setOf(x.id)}>
      <Framed k={x} view={view} /><i className="st-no">{numberOf(x.id)}</i></button>)}</div>}</Way>
}
function InPlace() {
  const all = useCast((s) => s.view?.members), [of, setOf] = useState<string | null>(null), [v, setV] = useState<string | null>(null)
  const places = inOrder(all ?? []).filter((m) => m.cls === 'place' && m.versions.some((x) => hasClay(m, x))), m = places.find((x) => x.id === of) ?? places[0]
  const vs = m?.versions.filter((x) => hasClay(m, x)) ?? [], ver = vs.find((x) => x.id === v) ?? vs.find((x) => x.id === m?.current) ?? vs[0]
  return <Way id="place" title="A place" help="The place’s set as it was built, seen by the camera its picture was taken with." no={m && ver ? null : 'no place of the cast has a set yet'} make={() => void begin({ kind: 'place', member: m!.id, version: ver!.id })}>
    {m && <div className="st-row"><select aria-label="which place" value={m.id} onChange={(e) => { setOf(e.target.value); setV(null) }}>{places.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
      {vs.length > 1 && <select aria-label="its version" value={ver?.id} onChange={(e) => setV(e.target.value)}>{vs.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>}</div>}</Way>
}
/** One moment of a shot's clay (D304), or of a scene of today's Clay. */
function FromMoment({ shot }: { shot: boolean }) {
  const all = useClay((s) => s.arrangements), [of, setOf] = useState<string | null>(null), [at, setAt] = useState<number | null>(null)
  useEffect(() => { void readArrangements() }, [])
  const can = (all ?? []).filter((x) => !x.keyframe && !!x.shot === shot && x.cameras.length), a = can.find((x) => x.id === of) ?? can[0], n = Math.min(a?.last ?? 0, Math.max(a?.first ?? 0, at ?? a?.first ?? 0))
  return <Way id={shot ? 'shot' : 'scene'} title={shot ? 'A moment of a shot' : 'From today’s Clay'} help={shot ? 'Where everybody stands, and the camera, at one moment of a shot’s clay. The movement is not copied.' : 'One moment of an arrangement made there: everybody stands where they are then. The movement is not copied.'} no={a ? null : !all ? 'reading …' : shot ? 'no shot has clay yet' : 'nothing is arranged there yet'} make={() => void begin(() => sceneAt(a!.id, n))}>
    {a && <select aria-label={shot ? 'which shot' : 'which arrangement'} value={a.id} onChange={(e) => { setOf(e.target.value); setAt(null) }}>{can.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
    {a && a.last > a.first && <div className="kv"><label htmlFor={shot ? 'st-way-at-shot' : 'st-way-at'}>Moment</label><span className="st-row"><input id={shot ? 'st-way-at-shot' : 'st-way-at'} type="range" min={a.first} max={a.last} value={n} onChange={(e) => setAt(Number(e.target.value))} /><b>{n}</b></span></div>}</Way>
}

export function ClayWays({ k }: { k: Keyframe }) {
  return (
    <div className="st-begin" data-testid="clay-ways">
      <div className="st-row"><h2>{k.arrangement ? 'Another clay for this keyframe' : 'This keyframe has no clay yet'}</h2>{k.arrangement && <button type="button" onClick={() => useStudio.getState().set({ beginning: false })}>Keep the one there is</button>}</div>
      <div className="st-begin-all"><ReadWay k={k} /><People k={k} /><Like k={k} /><InPlace /><FromMoment shot /><FromMoment shot={false} />
        <Way id="empty" title="Empty" help="A floor and a camera. Everything else comes from Add, at the right." make={() => void begin({ kind: 'empty' })} /></div>
    </div>)
}
