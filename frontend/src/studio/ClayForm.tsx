// proto05 wave 2, step 2f (D295, D293): the form of *Clay behind it…* — which clay, from where, how the model is given it and what it is told —
// and one member's clay beside their basis in the Cast. Only *Make* in the bar starts anything (clay.ts).
import { X } from 'lucide-react'
import { lazy, Suspense, useEffect } from 'react'
import { api } from '../api/client'
import type { ParamCaps } from '../api/types'
import { CommandButton } from '../frame/CommandButton'
import { Help } from '../frame/Help'
import { paramOf } from '../frame/params'
import { useSession } from '../store/session'
import { useGenerate } from '../suites/generate/generateStore'
import type { ClayWho } from '../suites/stage/clayPicture'
import { useStage } from '../suites/stage/stageStore'
import { itsWords } from './actions'
import { useBoard } from './boardStore'
import { inOrder, showsWords, useCast, type Basis, type Member, type MemberVersion } from './castStore'
import { startWith } from './castActions'
import { aroundFrom, behind, cameraIntoBasis, cannot, claySettings, clayNow, drawAgain, drawingOf, givenAs, hasClay, linesIn, look, noClay, notNamed, ofArrangement, onlyTheir, openClay, placesThere, readArrangements, saysPictures, sentenceOf, setClay, showOf, sideIntoBasis, standThere, takeFrom, seenFrom, useClay, type Clay, type Turned } from './clay'
import { Head } from './RedoForm'
import { seenWords } from './sides'
import { show } from './studioStore'

const ClayAround = lazy(() => import('./ClayAround'))
const TURNED: Record<string, string> = { side: ', from the side', behind: ', from behind' }
/** Its buttons turn this clay, not another one in view. */
const touched = (hand: 'form' | 'cast') => ({ onPointerDownCapture: () => useClay.setState({ hand }), onFocusCapture: () => useClay.setState({ hand }) })
const list = (who: ClayWho[]) => who.map((w) => `${w.name}${TURNED[w.turned ?? ''] ?? ''}`).join(' · ')
const TURN = ['studio.clay.front', 'studio.clay.side', 'studio.clay.behind', 'studio.clay.above', 'studio.clay.closer', 'studio.clay.farther']

/** The clay is drawn as soon as something about it changes, whether its part of the band is unfolded or not. */
export function useClayDrawn(): void {
  const p = useGenerate((g) => g.panel), pic = useClay((s) => s.picture), c = clayNow(p), of = drawingOf(p)
  const wants = !!c?.taken && !c.asset_id && pic?.of !== of
  useEffect(() => { void look() }, [])                                                             // the arrangement may have been changed meanwhile
  useEffect(() => { if (!wants) return; const h = setTimeout(() => void look(), 250); return () => clearTimeout(h) }, [wants, of])
}
/** The clay behind the next picture, small, in its part of the band. */
export function ClayTile() {
  const p = useGenerate((g) => g.panel), pic = useClay((s) => s.picture), error = useClay((s) => s.error), c = clayNow(p), of = drawingOf(p)
  if (!c) return null
  const url = c.asset_id ? api.thumbUrl(c.asset_id, 256) : pic?.of === of ? pic.url : null
  return <span className={`st-ref clay${error ? ' off' : ''}`} title={error ?? `the clay, ${givenAs(c)}`}>
    <button type="button" className="st-clay-open" aria-label="the clay behind the picture" onClick={() => openClay()}>{url ? <img src={url} alt="" /> : <i>clay</i>}</button>
    <button aria-label="take the clay away" title="Make it without the clay" onClick={noClay}><X size={11} /></button></span>
}

function Which({ c }: { c: Clay | null }) {
  const all = useClay((s) => s.arrangements), members = useCast((s) => s.view?.members)
  const own = inOrder(members ?? []).filter((m) => m.versions.some((v) => hasClay(m, v)))
  const now = c?.taken?.stage_id ? `a:${c.taken.stage_id}` : c?.taken?.member ? `m:${c.taken.member}` : ''
  const pick = (v: string) => {
    const a = v.startsWith('a:') ? all?.find((x) => x.id === v.slice(2)) : null, m = v.startsWith('m:') ? own.find((x) => x.id === v.slice(2)) : null
    if (a) behind(ofArrangement(a))
    else if (m) behind({ member: m.id, version: (hasClay(m, m.versions.find((x) => x.id === m.current)) ? m.current : m.versions.find((x) => hasClay(m, x))!.id), view: { ...aroundFrom(null) } })
    else noClay()
  }
  return <><label htmlFor="st-clay-which">Which clay</label>
    <select id="st-clay-which" value={now} onChange={(e) => pick(e.target.value)}>
      <option value="">none</option>
      {!!all?.some((a) => a.keyframe) && <optgroup label="A keyframe’s own">{all.filter((a) => a.keyframe).map((a) => <option key={a.id} value={`a:${a.id}`}>{a.name}</option>)}</optgroup>}
      {!!all?.some((a) => a.shot) && <optgroup label="A shot’s">{all.filter((a) => a.shot).map((a) => <option key={a.id} value={`a:${a.id}`} disabled={!a.cameras.length}>{a.name}</option>)}</optgroup>}
      {!!all?.some((a) => !a.keyframe && !a.shot) && <optgroup label="From today’s Clay">{all.filter((a) => !a.keyframe && !a.shot).map((a) => <option key={a.id} value={`a:${a.id}`} disabled={!a.cameras.length}>{a.name}{a.cameras.length ? '' : ' (no camera)'}</option>)}</optgroup>}
      {own.length > 0 && <optgroup label="One of the cast alone">{own.map((m) => <option key={m.id} value={`m:${m.id}`}>{m.name}</option>)}</optgroup>}
      {now.startsWith('a:') && all && !all.some((a) => `a:${a.id}` === now) && <option value={now}>an arrangement that is gone</option>}
    </select>
    {all && !all.length && !own.length && <p className="st-facts">There is no clay yet. Open a keyframe and show its clay to arrange one.</p>}</>
}

function From({ c }: { c: Clay }) {
  const p = useGenerate((g) => g.panel), pic = useClay((s) => s.picture), { drawing, error } = useClay(), all = useClay((s) => s.arrangements), members = useCast((s) => s.view?.members)
  const a = all?.find((x) => x.id === c.taken?.stage_id), m = members?.find((x) => x.id === c.taken?.member), of = drawingOf(p), aspect = p.width / p.height
  const kept = useBoard((s) => s.view?.keyframes.find((k) => !!a && k.arrangement === a.id)?.picture)
  if (c.asset_id) return <><img className="st-clay-pic" src={api.thumbUrl(c.asset_id, 512)} alt="the clay as it was" /><div className="st-row"><span className="st-facts">The very picture the earlier one was made with.</span>{c.taken && <button type="button" onClick={drawAgain}>Draw it again</button>}</div></>
  return <>
    {a && a.keyframe > 0 && kept && <div className="st-row"><button type="button" title="What its picture was made with comes into the bar again; this clay stays behind it" onClick={() => void itsWords(kept)}>Keyframe {a.keyframe}’s words and model again</button></div>}
    {a && a.cameras.length > 1 && <><label htmlFor="st-clay-camera">Camera</label>
      <select id="st-clay-camera" value={c.taken?.camera_id ?? ''} onChange={(e) => takeFrom({ camera_id: e.target.value })}>{a.cameras.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></>}
    {a && a.last > a.first && <><label htmlFor="st-clay-frame">Frame</label><div className="st-row"><input id="st-clay-frame" type="range" min={a.first} max={a.last} value={c.taken?.frame ?? a.first} onChange={(e) => takeFrom({ frame: Number(e.target.value) })} />
      <input type="number" aria-label="frame number" min={a.first} max={a.last} value={c.taken?.frame ?? a.first} onChange={(e) => { const n = Number(e.target.value); if (n >= a.first && n <= a.last) takeFrom({ frame: Math.round(n) }) }} /></div></>}
    {m && m.versions.filter((v) => hasClay(m, v)).length > 1 && <><label htmlFor="st-clay-version">Version</label>
      <select id="st-clay-version" value={c.taken?.version ?? m.current} onChange={(e) => takeFrom({ version: e.target.value })}>{m.versions.filter((v) => hasClay(m, v)).map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</select></>}
    {m ? <div className="st-clay-turn" {...touched('form')}><Suspense fallback={<div className="st-facts">reading …</div>}><ClayAround member={m.id} version={c.taken?.version ?? null} view={aroundFrom(c.taken?.view)} onView={(v) => takeFrom({ view: { ...v } })} ground={c.ground ?? '#b8b8b8'} aspect={aspect} width={Math.min(352, 400 * aspect)} name={m.name} /></Suspense>
      <div className="st-row">{TURN.map((id) => <CommandButton key={id} id={id} />)}</div></div>
      : pic ? <img className={`st-clay-pic${pic.of === of ? '' : ' old'}`} src={pic.url} alt="the clay as the model is shown it" style={{ aspectRatio: String(aspect) }} /> : <div className="st-clay-pic none" style={{ aspectRatio: String(aspect) }}>{drawing ? 'drawing …' : ''}</div>}
    {error && <div className="st-row"><span className="st-facts" role="alert">{error}</span><button type="button" onClick={() => void look()}>Draw it again</button></div>}
  </>
}

const shown = (bs: Basis[]) => bs.map((b) => showsWords(b.shows)).join(', ')
/** Somebody in it: which of their basis pictures show another side, and whether one shows this one. One sentence, one row of buttons. */
function Away({ x }: { x: Turned }) {
  const n = x.m.name, k = x.go.length, clay = hasClay(x.m, x.v) && !x.v.final
  if (!k && !x.lacks && !x.out.length) return null
  const others = k === 1 ? 'one basis picture shows another side' : `${k} basis pictures show another side`
  return <div className="st-away" data-member={n}>
    {k || x.lacks ? <p>{n} is seen {seenWords[x.side]}: {k ? `${others}${x.lacks ? ', none shows this one' : ''}` : 'no basis picture shows that'}.</p> : <p className="st-facts">Left out of {n}’s: {shown(x.out)}</p>}
    <div className="st-row">
      {k > 0 && <button type="button" title={shown(x.go)} aria-label={`leave ${n}’s other sides out`} onClick={() => onlyTheir(x)}>Leave {k === 1 ? 'it' : 'them'} out</button>}
      {!k && x.out.length > 0 && <button type="button" title={shown(x.out)} aria-label={`take ${n}’s other sides along`} onClick={() => onlyTheir(x, true)}>Take {x.out.length === 1 ? 'it' : 'them'} along</button>}
      {x.lacks && (clay ? <button type="button" title={`${n}’s clay as this camera sees it goes into the basis`} aria-label={`take one from ${n}’s clay`} onClick={() => void sideIntoBasis(x)}>Take one from the clay</button>
        : <button type="button" title={x.v.final ? 'the look of this version is fixed: its basis stays as it is' : 'there is no clay to take it from; add a picture there'} onClick={() => { useCast.getState().show(x.m.id, x.v.id); show('cast') }}>Show in the Cast</button>)}</div>
  </div>
}
/** Who is in it, and what the words do not say about them yet: said, with a click that puts it right. */
function InIt({ c }: { c: Clay }) {
  const p = useGenerate((g) => g.panel), all = useCast((s) => s.view?.members) ?? []
  const missing = notNamed(p, all), away = seenFrom(p, all), there = standThere(p, all, useClay((s) => s.arrangements)), bare = useClay((s) => (s.picture?.of === drawingOf(p) ? s.picture.bare : null)) ?? 0
  return <>
    <label>In it, from left to right</label>
    <p className="st-words" data-testid="clay-who">{c.who?.length ? list(c.who) : 'nobody'}</p>
    {missing.map((m) => <div key={m.id} className="st-row st-older"><span>The words do not name {m.name}.</span><button type="button" onClick={() => startWith(m, c.taken?.member === m.id ? c.taken.version ?? null : null)}>Name {m.name}</button></div>)}
    {away.map((x) => <Away key={x.m.id} x={x} />)}
    {there.map(({ m, v }) => <div key={m.id} className="st-away" data-member={m.name}><p className="st-facts">{m.name}: {v.basis.length === 1 ? 'one basis picture' : `${v.basis.length || 'no'} basis pictures`}{m.cls === 'place' && <> <Help text="A model takes over the camera of a place’s picture, whatever the clay shows. Take one from this camera and leave the others out of this picture, over the basis pictures: then it is the same place, seen from here." /></>}</p>
      <div className="st-row"><button type="button" disabled={v.final} title={v.final ? 'the look of this version is fixed: its basis stays as it is' : `${m.name} alone, ${m.cls === 'place' ? 'from where this camera stands in it' : 'whole, from the side this camera sees'}, goes into the basis`} aria-label={`take one of ${m.name} from this camera`} onClick={() => void cameraIntoBasis(m.id, v.id, c.taken!)}>Take one from this camera</button></div></div>)}
    {bare >= 0.01 && <p className="st-older" data-testid="clay-bare">About {Math.round(bare * 100)} % of it is plain grey: no picture lies there yet. <Help text="A model can paint that grey just as it is. Open the place as this camera sees it with its grey picked, paint it with Change it…, save it, and cast that picture on the place. Every keyframe has it from then on." /></p>}
    {bare >= 0.01 && placesThere(p, all).map(({ m, v }) => <div key={m.id} className="st-row"><button type="button" disabled={v.final} title={v.final ? 'the look of this version is fixed: its basis stays as it is' : `${m.name} alone, from where this camera stands in it, goes into the basis and opens with all that is plain grey picked`} onClick={() => void cameraIntoBasis(m.id, v.id, c.taken!, true)}>Open {m.name} with its grey picked</button></div>)}
  </>
}

const label = (params: ParamCaps[] | undefined, k: string) => { const q = paramOf(params, k); return <>{q?.label} <Help text={q?.help ?? ''} /></> }
/** How far it goes: one setting on a slider, with its number. */
function How({ k, value, min, max, step, params, percent }: { k: 'strength' | 'hold' | 'hold_until'; value: number; min: number; max: number; step: number; params: ParamCaps[]; percent?: boolean }) {
  return <><label htmlFor={`st-clay-${k}`}>{label(params, k)}</label><div className="st-row"><input id={`st-clay-${k}`} type="range" min={min} max={max} step={step} value={value} onChange={(e) => setClay({ [k]: Number(e.target.value) })} /><b>{percent ? `${Math.round(value * 100)} %` : value.toFixed(2)}</b></div></>
}
export function ClayForm({ close }: { close: () => void }) {
  const p = useGenerate((g) => g.panel), told = useGenerate((g) => g.preview?.clay?.told), caps = useSession((s) => s.capabilities), params = caps?.params?.clay
  useClay((s) => s.mine); useCast((s) => s.view)
  useClay((s) => s.arrangements); useStage(() => linesIn(clayNow()))                                // a line drawn over the clay in view shows here at once
  useEffect(() => { void readArrangements() }, [])
  const c = clayNow(p), now = { ...claySettings(), ...c }, sentence = caps?.clay_sentences?.[sentenceOf(now, p)] ?? ''
  type Option = { value: string; label: string; hint?: string }
  const ways = paramOf(params, 'way')?.options as Option[] | undefined, no = cannot(now.way, p), drawn = linesIn(c), held = now.way === 'held', shows = now.shows ?? (held ? 'depth' : 'clay')
  if (!params) return null
  return (
    <div className="st-redo" data-testid="clay-form">
      <Head title="Clay behind the picture" close={close} />
      <Which c={c} />
      {c && <From c={c} />}
      <label>{label(params, 'way')}</label>
      <div className="segmented" role="group" aria-label="how the clay is given">{(['guide', 'over', 'held'] as const).map((w) => { const why = cannot(w, p), q = ways?.find((x) => x.value === w)
        return <button key={w} type="button" className={now.way === w ? 'active' : ''} aria-pressed={now.way === w} disabled={!!why && now.way !== w} title={why ?? q?.hint} onClick={() => setClay({ way: w, sentence: null, say_pictures: null })}>{q?.label ?? w}</button> })}</div>
      {no && <p className="st-facts" role="alert">{no}. Pick another model in the bar.</p>}
      {c && !c.asset_id && (held || drawn || shows !== 'clay') && <><label>{label(params, 'shows')}</label>
        <div className="segmented" role="group" aria-label="what of the clay goes behind it">{(held ? ['depth', 'pose', 'lines'] : ['clay', 'both', 'lines']).flatMap((v) => (paramOf(params, 'shows')?.options as Option[] | undefined)?.find((q) => q.value === v) ?? []).map((q) => { const none = !drawn && (q.value === 'both' || q.value === 'lines')
          return <button key={q.value} type="button" className={shows === q.value ? 'active' : ''} aria-pressed={shows === q.value} disabled={none} title={none ? 'nothing is drawn over it by hand at this moment' : q.hint} onClick={() => showOf(q.value as Clay['shows'])}>{q.label}</button> })}</div></>}
      {now.way === 'over' && <How k="strength" min={0.05} max={1} step={0.01} value={now.strength ?? 0.85} params={params} />}
      {held && <><How k="hold" min={0} max={2} step={0.05} value={now.hold ?? 0.8} params={params} /><How k="hold_until" min={0} max={1} step={0.01} value={now.hold_until ?? 1} params={params} percent /></>}
      {c && (shows === 'lines' ? <p className="st-facts" data-testid="clay-who">A sketch by hand: who is in it is what the words say.</p> : <InIt c={c} />)}
      <label htmlFor="st-clay-sentence">{label(params, 'sentence')}</label>
      <textarea id="st-clay-sentence" rows={now.way === 'guide' ? 7 : 3} key={`${sentenceOf(now, p)}/${now.sentence}`} defaultValue={now.sentence ?? sentence} maxLength={2000} onBlur={(e) => { const v = e.target.value; if (v !== (now.sentence ?? sentence)) setClay({ sentence: v === sentence ? null : v }) }} />
      {now.sentence != null && <button type="button" className="quiet st-add" title={sentence} onClick={() => setClay({ sentence: null })}>back to the default</button>}
      {c && told !== undefined && <details className="st-as-sent" open><summary>As the model gets it</summary><p className="st-words">{told || '(nothing about the clay)'}</p></details>}
      <label className="chk"><input type="checkbox" checked={saysPictures(now)} onChange={(e) => setClay({ say_pictures: e.target.checked === saysPictures({ way: now.way }) ? null : e.target.checked })} /> {label(params, 'say_pictures')}</label>
      {!held && <details><summary>What stands behind it</summary>
        <div className="kv"><span>{label(params, 'ground')}</span><input type="color" aria-label="the ground's colour" value={now.ground ?? '#b8b8b8'} onChange={(e) => setClay({ ground: e.target.value })} /></div>
        <label className="chk"><input type="checkbox" checked={!!now.behind} onChange={(e) => setClay({ behind: e.target.checked })} /> {label(params, 'behind')}</label></details>}
      {c && <div className="st-row"><button type="button" onClick={noClay}>Make it without the clay</button></div>}
    </div>
  )
}

/** In the Cast, under the basis: their clay, turned to a side, into the basis or behind a picture. */
export function MemberClay({ m, v, cell }: { m: Member; v: MemberVersion; cell: number }) {
  const open = useClay((s) => s.open), view = useClay((s) => s.turned[`${m.id}/${v.id}`]), ground = useClay((s) => s.mine.ground)
  if (!hasClay(m, v)) return null
  const h = Math.max(200, cell * 0.9)
  return (
    <section className="st-cast-part" aria-label="clay">
      <h3>A picture from the clay <Help text={`${m.name} in the clay, in their own colours. Turned to a side, it can be a picture of the basis, or stand behind a new picture so the model draws ${m.name} from there.`} /> <CommandButton id="studio.cast.clay.show" text label={open ? 'Hide' : 'Show'} /></h3>
      {open && <div className="st-clay-own" {...touched('cast')}><Suspense fallback={<div className="st-facts">reading …</div>}>
        <ClayAround key={`${m.id}/${v.id}`} member={m.id} version={v.id} view={aroundFrom(view as never)} onView={(x) => useClay.setState({ turned: { ...useClay.getState().turned, [`${m.id}/${v.id}`]: x } })} ground={ground ?? claySettings().ground ?? '#b8b8b8'} aspect={832 / 1024} width={h * 832 / 1024} name={m.name} /></Suspense>
        <div className="st-col"><div className="st-row">{TURN.map((id) => <CommandButton key={id} id={id} />)}</div><CommandButton id="studio.cast.clay.basis" text /><CommandButton id="studio.cast.clay.use" text /></div></div>}
    </section>
  )
}
