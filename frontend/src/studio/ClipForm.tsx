// proto05 wave 4b, 4c (03 §3, D304): the form of the open way to a clip — what it is made from, its words, its model, its size, its rate,
// its seed, every other setting folded, what it comes to, and Make. Everything shown is what the node in the shot's graph holds.
import { ArrowDown, ArrowUp, Dices, Quote, Users, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api, http, unwrap } from '../api/client'
import type { Asset, GraphNode, GraphPlanNode, I2vModelCaps, ParamCaps } from '../api/types'
import { CommandButton, MenuButton } from '../frame/CommandButton'
import type { MenuItem } from '../frame/commands'
import { showMenu } from '../frame/ContextMenu'
import { assetIds, onlyAssets, useDropTarget } from '../frame/drag'
import { Help } from '../frame/Help'
import { ModelCards } from '../frame/ModelCards'
import { Eye } from '../frame/PictureViewer'
import { say } from '../frame/say'
import { byOrder } from '../store/modelCaps'
import { onRecords } from '../store/records'
import { useSession } from '../store/session'
import { DEFAULT_CAMERA, type CameraMove, type CameraMoveSpec, type VideoLora } from '../suites/animate/animateStore'
import { useStage } from '../suites/stage/stageStore'
import { VideoLoraSlots } from '../suites/animate/VideoLoraSlots'
import { presetFor, unusedOn } from '../ui2/clay/clipModel'
import { joinGapWords } from '../ui2/clay/gapWords'
import { Prop } from '../ui2/clay/NodeProp'
import { addPictures, calls, movePicture, namePicture, putTag, readClip, removePicture, tagOf, type RefClip, type RefPicture } from '../ui2/clay/refPictures'
import { PickOne, PickSome } from './BasisPart'
import { Framed } from './Board'
import { numberOf, useBoard } from './boardStore'
import { inOrder, useCast, versionOf } from './castStore'
import { Fold } from './clayParts'
import { bringInFilm, follow, makeClip, makingOf, planOf, useClips, useShotGraph } from './clipStore'
import { drawn, drawnFor, endsOn, followsOf, following, gapAfter, lasts, MOVES, pickedIn, pickFor, presetName, readerName, seedIs, seedOf, sizesOf, wayOf, WAYS, withModel, wordsIn, type Drawn, type Follows, type Pick, type Way } from './clips'
import { goingSays } from './memberClay'
import { keyframeIn, setTime, type BoardShot } from './shotStore'
import { withStrength } from './shotTime'

const WORDS = 'st-clip-words'
interface Runs { width: number; height: number; frames: number; fps: number; seconds: number; steps?: number | null; words?: string }
/** The open way: its node, what the plan says of it, its declared settings, and its value of one (its own, else the declared one). */
interface Its { n: GraphNode; p: GraphPlanNode | undefined; b: BoardShot; way: Way; decl: ParamCaps[]; of: (key: string) => unknown; runs: Runs | null }
const edit = (id: string, patch: Record<string, unknown>) => useShotGraph.getState().setProps(id, patch)
const change = (id: string, f: (nodes: GraphNode[], n: GraphNode) => void) => useShotGraph.getState().edit((nodes) => { const n = nodes.find((x) => x.id === id); if (n) f(nodes, n) }, [])

// ---- words -------------------------------------------------------------------------------------------------------------------------------------
/** Words that are typed freely and taken when the field is left; Ctrl+Enter takes them and makes the clip. */
function Typed({ value, set, label, rows, placeholder, id }: { value: string; set: (v: string) => Promise<unknown>; label: string; rows: number; placeholder?: string; id?: string }) {
  const [typed, setTyped] = useState<string | null>(null)
  const commit = async () => { if (typed === null || typed === value) { setTyped(null); return } const mine = typed; await set(mine); setTyped((t) => (t === mine ? null : t)) }
  return <textarea id={id} rows={rows} aria-label={label} placeholder={placeholder} value={typed ?? value} onChange={(e) => setTyped(e.target.value)} onBlur={() => void commit()}
    onKeyDown={(e) => { if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); e.currentTarget.blur(); void makeClip() } }} />
}
function Words({ its, label, help, placeholder, rows = 3 }: { its: Its; label: string; help: string; placeholder: string; rows?: number }) {
  const key = wordsIn(its.n)
  return <><label htmlFor={WORDS}>{label} <Help text={help} /></label>
    <Typed id={WORDS} value={String(its.of(key) ?? '')} set={(v) => edit(its.n.id, { [key]: v.trim() || (key === 'prompt' ? '' : null) })} rows={rows} label={label.toLowerCase()} placeholder={placeholder} /></>
}
/** One line for the time after each keyframe, and how strongly the later ones are held. `only`: just the first is held, and the words go on. */
function Between({ n, b, holds, only = false }: { n: GraphNode; b: BoardShot; holds: boolean; only?: boolean }) {
  const words = (n.props as { gap_words?: string[] }).gap_words ?? [], all = Number((n.props as { key_strength?: number }).key_strength ?? 1), follows = only ? b.time.moments.map(() => true) : gapAfter(n, planOf(n.id), b.time.moments.length)
  const setLine = (i: number, v: string) => change(n.id, (_, x) => {
    const p = x.props as { gap_words?: string[] }, list = [...(p.gap_words ?? [])]
    while (list.length <= i) list.push('')
    list[i] = v.trim()
    while (list.length && !list[list.length - 1]) list.pop()
    if (list.length) p.gap_words = list; else delete p.gap_words
  })
  return <div className="st-between">{b.time.moments.map((m, i) => { const k = numberOf(m.keyframe), pic = keyframeIn(m.keyframe)?.picture, s = m.strength ?? all
    return (
      <div key={m.keyframe} data-keyframe={m.keyframe}>
        <span className="st-between-pic">{pic && <img src={api.thumbUrl(pic, 256)} alt="" draggable={false} />}<b>{k || '–'}</b></span>
        {follows[i] ? <Typed value={words[i] ?? ''} set={(v) => setLine(i, v)} rows={2} label={`after keyframe ${k || i + 1}`} placeholder="what happens from here on" /> : <span className="st-facts">The clip ends on it.</span>}
        {i > 0 && only && <span className="st-facts">not held</span>}
        {i > 0 && holds && !only && <label className="st-held" title="How strongly the clip keeps to this keyframe at its moment. Weaker leaves the model more freedom">held <input type="range" min={0.1} max={1} step={0.05} value={s} disabled={b.fixed} aria-label={`how strongly keyframe ${k || i + 1} is held`} onChange={(e) => setTime(b, withStrength(b.time, m.keyframe, Number(e.target.value)))} /> {Math.round(s * 100)} %
          {m.strength != null && <button type="button" className="quiet" title="As strongly as set for all" aria-label="as strongly as set for all" onClick={() => setTime(b, withStrength(b.time, m.keyframe, null), true)}><X size={12} /></button>}</label>}
      </div>
    ) })}</div>
}

// ---- one keyframe, and the picture it ends on ---------------------------------------------------------------------------------------------------
export function Keyframes({ b, now, off, label, onPick, children }: { b: BoardShot; now: string | null; off?: string | null; label: string; onPick: (keyframe: string) => void; children?: ReactNode }) {
  const list = b.time.moments.map((m) => m.keyframe), all = now && !list.includes(now) ? [...list, now] : list
  return <div className="st-picks" role="group" aria-label={label}>{children}{all.filter((k) => k !== off).map((k) => { const pic = keyframeIn(k)?.picture, no = numberOf(k)
    return <button key={k} type="button" className={k === now ? 'active' : ''} aria-pressed={k === now} data-keyframe={k} aria-label={`keyframe ${no || '–'}`} title={`Keyframe ${no || '–'}`} onClick={() => { if (k !== now) onPick(k) }}>
      {pic ? <img src={api.thumbUrl(pic, 256)} alt="" draggable={false} /> : <span />}<b>{no || '–'}</b></button> })}</div>
}
function OnePart({ its, m }: { its: Its; m: I2vModelCaps | undefined }) {
  const { n, b } = its, graph = useShotGraph((s) => s.graph), [other, setOther] = useState(false)
  const start = pickedIn(n, graph, 'start'), end = pickedIn(n, graph, 'end'), from = start && 'keyframe' in start ? start.keyframe : null, to = end && 'keyframe' in end ? end.keyframe : null, pic = end && 'picture' in end ? end.picture : null
  const put = (input: 'start' | 'end', what: Pick | null) => void change(n.id, (nodes) => pickFor(nodes, n.id, input, what))
  const { ref, over } = useDropTarget(onlyAssets, (d) => put('end', { picture: assetIds(d)[0] }), () => ({ ok: true, label: 'The clip ends on it' }))
  const moves = m?.recipes.camera ? (its.of('camera') as CameraMoveSpec | null) ?? DEFAULT_CAMERA : null
  return <>
    <label>It begins with</label>
    <Keyframes b={b} now={from} label="the keyframe it begins with" onPick={(k) => put('start', { keyframe: k })} />
    <Words its={its} label="What happens" help="Who moves and how, and what the camera does. It begins as what happens in the keyframe on the board; the board's own words stay as they are." placeholder="what moves, and how" />
    {(endsOn(m) || end) && <>
      <label>It ends on <Help text="The clip arrives at this picture on its last image. Without one the model goes wherever your words lead." /></label>
      <div ref={ref} className={over ? 'st-ends over' : 'st-ends'} data-testid="clip-end">
        <Keyframes b={b} now={to} off={from} label="what it ends on" onPick={(k) => { setOther(false); put('end', { keyframe: k }) }}>
          <button type="button" className={end ? '' : 'active'} aria-pressed={!end} onClick={() => { setOther(false); if (end) put('end', null) }}>open</button>
          {pic && <span className="st-pick-pic active" data-id={pic}><img src={api.thumbUrl(pic, 256)} alt="the picture it ends on" draggable={false} /><Eye id={pic} /></span>}
        </Keyframes>
        <button type="button" className={other ? 'active' : ''} aria-expanded={other} title="Any picture of the project; one can be dropped here too" onClick={() => setOther(!other)}>Another picture</button>
        {other && <PickOne now={pic} says="The clip ends on it" onPick={(id) => put('end', id ? { picture: id } : null)} />}
      </div></>}
    {moves && <>
      <label htmlFor="st-clip-move">The camera <Help text="A move the model was taught, measured from the picture it begins with. 1 is its usual speed." /></label>
      <div className="st-row"><select id="st-clip-move" value={moves.move} onChange={(e) => void edit(n.id, { camera: { ...moves, move: e.target.value as CameraMove } })}>{MOVES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <Num id="st-clip-speed" label="how fast the camera moves" value={moves.speed} min={0.1} max={3} step={0.1} digits={2} set={(v) => void edit(n.id, { camera: { ...moves, speed: v } })} /> × its speed</div></>}
  </>
}

// ---- the clay's movement -----------------------------------------------------------------------------------------------------------------------
const FOLLOWS: [Follows, string, string][] = [['depth', 'its depth', 'How far away everything is, the place included: the camera, everybody and the room move as they do in the clay'],
  ['pose', 'its poses', 'Only how the people stand and move, as openpose: the place and the camera are left to the pictures and your words']]
/** From 0 to 1, taken when it is let go. */
function Slide({ value, set, label }: { value: number; set: (v: number) => void; label: string }) {
  const [at, setAt] = useState<number | null>(null), take = () => { if (at !== null && at !== value) set(at); setAt(null) }
  return <><input type="range" min={0} max={1} step={0.05} value={at ?? value} aria-label={label} onChange={(e) => setAt(Number(e.target.value))} onPointerUp={take} onKeyUp={take} onBlur={take} /> {(at ?? value).toFixed(2)}</>
}
const OWED = { never: 'not drawn yet', changed: 'drawn before the clay changed', length: 'drawn for another length', size: 'drawn at another size' }
/** S3b: the first keyframe with the clay's openpose over it, as the model gets both: whether the two stand alike is seen before a clip is made. */
function Begins({ b, d }: { b: BoardShot; d: Drawn | null }) {
  const view = useBoard((s) => s.view), k = keyframeIn(b.time.moments[0]?.keyframe)
  if (!view || !k || d?.kind !== 'pose') return null
  return <><label>How it begins <Help text="The first keyframe with the clay’s poses over it. A model keeps to the picture it begins with: where somebody stands otherwise than in the clay, or somebody is missing, the clip follows the picture and not the clay." /></label>
    {d.asset ? <div className="st-begins" data-testid="clip-begins" style={{ aspectRatio: String(view.aspect) }}><Framed k={k} view={view} size={512} /><video key={d.asset} src={api.fileUrl(`/assets/${d.asset}/file`)} muted playsInline preload="auto" aria-label="the poses it begins with" /></div>
      : <p className="st-facts">It shows once the clay is drawn for it.</p>}
    <div className="st-row"><CommandButton id="studio.clip.moveClay" text /><CommandButton id="studio.clip.inThisPose" text /></div></>
}
function ClayPart({ its, m }: { its: Its; m: I2vModelCaps | undefined }) {
  const { n, p, of, b } = its, graph = useShotGraph((s) => s.graph), follows = followsOf(n, graph), d = drawnFor(p), later = !m || !!m.recipes.beats, hold = later ? String(of('hold') ?? 'all') : 'first'
  return <>
    <label>It follows <Help text="Of the shot’s clay: its depth, or only the poses of the people in it. The words and the keyframes say what it all looks like." /></label>
    <div className="st-row"><span className="segmented" role="group" aria-label="what of the clay it follows">{FOLLOWS.map(([k, l, why]) => <button key={k} type="button" className={follows === k ? 'active' : ''} aria-pressed={follows === k} title={why}
      onClick={() => void follow(n.id, k)}>{l}</button>)}</span></div>
    {(!m || !!m.recipes.guide_lora) && <label className="st-held" title="At 1 it keeps to the clay throughout. Less leaves the model more freedom">how closely <Slide value={Number(of('strength') ?? 1)} label="how closely it follows the clay" set={(v) => void edit(n.id, { strength: v === 1 ? null : v })} /></label>}
    <Fold label="What the model follows" note={d ? (d.owed ? OWED[d.owed] : null) : null} id="clip-drawn">
      {d?.asset && <video key={d.asset} className={`st-film-its${d.owed ? ' older' : ''}`} src={api.fileUrl(`/assets/${d.asset}/file`)} controls muted loop preload="metadata" aria-label="the clay as the model gets it" />}
      <div className="st-row"><CommandButton id="studio.clip.drawClay" text />{d && !d.owed && <span className="st-facts">As the clay moves now.</span>}</div></Fold>
    <Begins b={b} d={d} />
    <label>The keyframes <Help text="Held at their moments, the clip arrives at each picture. With only the first held, what the later ones show has to come out of the clay and your words." /></label>
    <div className="st-row"><span className="segmented" role="group" aria-label="which keyframes are held">{(['all', 'first'] as const).map((k) => <button key={k} type="button" className={hold === k ? 'active' : ''} aria-pressed={hold === k} disabled={k === 'all' && !later} title={k === 'all' && !later ? `${m?.short} knows no picture but the one it begins with` : undefined} onClick={() => void edit(n.id, { hold: k === 'all' ? null : k })}>
      {k === 'all' ? 'each at its moment' : 'only the first'}</button>)}</span></div>
  </>
}
/** How far the clay is drawn. */
function Drawing() {
  const r = useStage((s) => s.rendered)
  return r?.total ? <div className="st-row st-going"><progress max={r.total} value={r.done} /><span className="st-facts">drawing the clay, {r.done} of {r.total}</span></div> : <p className="st-facts">on its way to the queue</p>
}

// ---- pictures of the cast -----------------------------------------------------------------------------------------------------------------------
/** Where the words were left: read before a button takes the focus from them. */
let caret: number | null = null
const readCaret = () => { const el = document.activeElement; caret = el instanceof HTMLTextAreaElement && el.id === WORDS ? el.selectionStart : null }
function CastPart({ its }: { its: Its }) {
  const { n } = its, max = useSession((s) => s.capabilities?.i2v?.references?.max) ?? 9, members = useCast((s) => s.view?.members), clip = readClip(n.props as Record<string, unknown>), have = clip.pictures.map((p) => p.asset_id)
  const [names, setNames] = useState<Record<string, string>>({})
  const put = (f: (c: RefClip) => RefClip) => change(n.id, (_, x) => { const p = x.props as Record<string, unknown>, next = f(readClip(p)); p.pictures = next.pictures; if (next.prompt_text) p.prompt_text = next.prompt_text; else delete p.prompt_text })
  const add = (more: RefPicture[]) => void put((c) => addPictures(c, more, max)), full = have.length >= max
  const { ref, over } = useDropTarget(onlyAssets, (d) => add(assetIds(d).map((asset_id) => ({ asset_id, name: '' }))), () => (full ? { ok: false, reason: `It takes ${max} pictures at most` } : { ok: true, label: 'Make the clip from it too' }))
  const fromCast = (): MenuItem[] => {
    const all = inOrder(members ?? []).flatMap((m) => { const pic = versionOf(m)?.basis.find((x) => x.state === 'here')?.asset_id; return pic ? [{ m, pic }] : [] })
    if (!all.length) return [{ label: 'Nobody in the cast has a picture yet', disabled: true, run: () => undefined }]
    return all.map(({ m, pic }) => ({ label: m.name, disabled: full || have.includes(pic), run: () => add([{ asset_id: pic, name: m.cls === 'place' ? 'the place where it happens' : m.name }]) }))
  }
  const name = (p: RefPicture) => { const v = names[p.asset_id]; if (v === undefined) return
    void (v.trim() === p.name ? Promise.resolve(true) : put((c) => namePicture(c, c.pictures.findIndex((x) => x.asset_id === p.asset_id), v))).then(() => setNames((x) => { const y = { ...x }; if (y[p.asset_id] === v) delete y[p.asset_id]; return y })) }
  const verbs = (i: number) => [
    { label: `Call it in the words: ${tagOf(i + 1)}`, icon: Quote, disabled: false, run: () => { const at = caret; void put((c) => ({ ...c, prompt_text: putTag(c.prompt_text, i + 1, at) })) } },
    { label: 'Earlier', icon: ArrowUp, disabled: i === 0, run: () => void put((c) => movePicture(c, i, -1)) },
    { label: 'Later', icon: ArrowDown, disabled: i === have.length - 1, run: () => void put((c) => movePicture(c, i, 1)) },
    { label: 'Take it out', icon: X, disabled: false, run: () => void put((c) => removePicture(c, i)) },
  ]
  return <>
    <label>Its pictures <small>{have.length} of {max}</small> <Help text="Who, what and where, each picture with a word for what it shows. The model looks at them all the time, so it needs no keyframe. A picture can also be called in the words, by its number." /></label>
    <div ref={ref} className={`st-from${over ? ' over' : ''}`} data-testid="clip-pictures">
      {clip.pictures.map((p, i) => <div key={p.asset_id} data-n={i + 1} onContextMenu={(e) => { caret = null; showMenu(e, verbs(i)) }}>
        <span className="st-ref"><img src={api.thumbUrl(p.asset_id, 256)} alt={`picture ${i + 1}`} draggable={false} /><Eye id={p.asset_id} among={have} /></span>
        <span className="st-from-what"><span className="st-row"><b>{i + 1}</b>{verbs(i).map((v) => <button key={v.label} type="button" className={`quiet${v.icon === Quote && calls(clip.prompt_text, i + 1) ? ' active' : ''}`} title={v.label} aria-label={`${v.label}, picture ${i + 1}`} disabled={v.disabled} onPointerDown={readCaret} onClick={v.run}><v.icon size={13} /></button>)}</span>
          <input type="text" aria-label={`what picture ${i + 1} shows`} placeholder="who or what it shows" maxLength={160} value={names[p.asset_id] ?? p.name} onChange={(e) => setNames((x) => ({ ...x, [p.asset_id]: e.target.value }))} onBlur={() => name(p)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /></span>
      </div>)}
    </div>
    <div className="st-row"><MenuButton label="From the cast" icon={Users} items={fromCast} text /></div>
    <Fold id="clip-bin" label="From the Bin"><PickSome ids={have} max={max} says="Make the clip from it too" add={(ids) => add(ids.map((asset_id) => ({ asset_id, name: '' })))} out={(id) => void put((c) => removePicture(c, c.pictures.findIndex((x) => x.asset_id === id)))} /></Fold>
    <Words its={its} label="What happens" help="Who does what, where, and how the camera sees it. Each picture is told with what it shows before your words, unless they call it by its number." placeholder="who does what, and where" rows={4} />
  </>
}

// ---- a film ------------------------------------------------------------------------------------------------------------------------------------
const FILMS = 24
/** The project's films, the newest first. */
function useFilms(): { list: Asset[]; more: (() => void) | null } {
  const [got, setGot] = useState<{ list: Asset[]; next: string | null }>({ list: [], next: null })
  useEffect(() => {
    let live = true
    const read = () => void unwrap(http.GET('/assets', { params: { query: { kind: 'video', limit: FILMS } } })).then((r) => { if (live) setGot({ list: r.items, next: r.next_cursor ?? null }) }).catch(() => undefined)
    const off = onRecords('studio.films', ['asset.created', 'asset.updated', 'resync'], (f) => { if (f.type === 'resync' || (f.data as { kind?: string })?.kind === 'video') read() })
    read()
    return () => { live = false; off() }
  }, [])
  const more = got.next ? () => void unwrap(http.GET('/assets', { params: { query: { kind: 'video', limit: FILMS, cursor: got.next } } })).then((r) => setGot((s) => ({ list: [...s.list, ...r.items], next: r.next_cursor ?? null }))).catch(() => undefined) : null
  return { list: got.list, more }
}
export function FilmList({ now, onPick }: { now: string; onPick: (id: string) => void }) {
  const films = useFilms()
  return <div className="st-films" role="group" aria-label="the project’s films">{films.list.map((f) => <button key={f.id} type="button" className={f.id === now ? 'active' : ''} aria-pressed={f.id === now} data-id={f.id} title={f.prompt_text ?? ''} onClick={() => onPick(f.id)}>
      <img src={api.thumbUrl(f.id, 256)} alt="" draggable={false} loading="lazy" />{f.duration_s ? <small>{f.duration_s.toFixed(1)} s</small> : null}</button>)}
      {films.more && <button type="button" className="quiet" onClick={films.more}>more</button>}{!films.list.length && <span className="st-facts">No film in the project yet.</span>}</div>
}
function FilmPart({ its }: { its: Its }) {
  const { n, of, decl } = its, id = String(of('asset_id') ?? ''), [choose, setChoose] = useState(false), at = useRef<HTMLVideoElement | null>(null)
  const size = String(of('size')), sizes = (decl.find((d) => d.key === 'size')?.options ?? []) as { value: string; label: string; hint?: string }[], open = choose || !id
  const { ref, over } = useDropTarget((p) => p.items.some((i) => i.kind === 'asset' && i.media === 'video'), (p) => void edit(n.id, { asset_id: p.items.find((i) => i.kind === 'asset' && i.media === 'video')!.id }), () => ({ ok: true, label: 'This film' }))
  const start = Number(of('start_s')), begin = () => { const t = Math.round((at.current?.currentTime ?? 0) * 100) / 100; void edit(n.id, { start_s: t || null }) }
  return <div ref={ref} className={`st-film-part${over ? ' over' : ''}`}>
    <label>The film</label>
    {id && <video key={id} ref={at} className="st-film-its" src={api.fileUrl(`/assets/${id}/file`)} controls muted preload="metadata" aria-label="the film" onLoadedMetadata={(e) => { e.currentTarget.currentTime = start }} />}
    <div className="st-row">{id && <button type="button" className={choose ? 'active' : ''} aria-expanded={choose} onClick={() => setChoose(!choose)}>Another film</button>}<button type="button" onClick={() => void bringInFilm().then((x) => { if (x) { setChoose(false); void edit(n.id, { asset_id: x, start_s: null }) } })}>Bring one in…</button></div>
    {open && <FilmList now={id} onPick={(x) => { setChoose(false); if (x !== id) void edit(n.id, { asset_id: x, start_s: null }) }} />}
    <label htmlFor="st-film-start">It begins at</label>
    <div className="st-row"><Num id="st-film-start" label="where in the film the clip begins, in seconds" value={start} min={0} max={36000} step={0.1} digits={2} set={(v) => { void edit(n.id, { start_s: v || null }); if (at.current) at.current.currentTime = v }} /> s {id && <button type="button" title="The clip begins where the film above stands" onClick={begin}>Where it stands</button>}</div>
    <label className="chk"><input type="checkbox" checked={!!of('whole')} onChange={(e) => void edit(n.id, { whole: e.target.checked || null })} /> to its end, however long <Help text="Else as much of it as the shot is long." /></label>
    <label className="chk"><input type="checkbox" checked={!!of('sound')} onChange={(e) => void edit(n.id, { sound: e.target.checked ? null : false })} /> with its sound</label>
    <label htmlFor="st-film-size">Its frame</label>
    <div className="st-row"><select id="st-film-size" value={size} title={sizes.find((x) => x.value === size)?.hint} onChange={(e) => void edit(n.id, { size: e.target.value === 'own' ? null : e.target.value })}>{sizes.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}</select>
      {size !== 'own' && <>{(['w', 'h'] as const).map((k) => <Num key={k} label={k === 'w' ? 'width' : 'height'} value={Number(of(k))} min={64} max={4096} step={2} set={(v) => void edit(n.id, { [k]: v })} />)}</>}</div>
  </div>
}

// ---- what every way with a model has ---------------------------------------------------------------------------------------------------------------
/** A number that is taken when its field is left. */
function Num({ value, set, label, min, max, step = 1, digits = 0, id }: { value: number; set: (v: number) => void; label: string; min: number; max: number; step?: number; digits?: number; id?: string }) {
  return <input id={id} key={value} type="number" min={min} max={max} step={step} aria-label={label} defaultValue={value} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
    onBlur={(e) => { if (e.target.value.trim() === '') { e.target.value = String(value); return } const v = Math.min(max, Math.max(min, Number(Number(e.target.value).toFixed(digits)))); if (Number.isFinite(v) && v !== value) set(v); else e.target.value = String(value) }} />
}
function SizePart({ its, sizes, mult }: { its: Its; sizes: ReturnType<typeof sizesOf>; mult: number }) {
  const { n, of } = its, [own, setOwn] = useState(false), w = Number(of('width')), h = Number(of('height'))
  const size = own ? 'own' : sizes?.small[0] === w && sizes.small[1] === h ? 'small' : sizes?.large[0] === w && sizes.large[1] === h ? 'large' : 'own'
  return <><label>Size</label>
    <div className="st-row"><span className="segmented" role="group" aria-label="the size of the clip">{sizes && (['small', 'large'] as const).filter((s) => s === 'small' || sizes.large.join() !== sizes.small.join()).map((s) => <button key={s} type="button" className={size === s ? 'active' : ''} aria-pressed={size === s} title={sizes[s].join(' × ')}
      onClick={() => { setOwn(false); void edit(n.id, { width: sizes[s][0], height: sizes[s][1] }) }}>{s}</button>)}
      <button type="button" className={size === 'own' ? 'active' : ''} aria-pressed={size === 'own'} onClick={() => setOwn(true)}>own</button></span>
      {size === 'own' && (['width', 'height'] as const).map((k) => <Num key={k} label={k} value={Number(of(k))} min={128} max={1920} step={mult} set={(v) => void edit(n.id, { [k]: v })} />)}</div></>
}
/** How many images a second: as usual (the shot's, or the rate a model was made for) until a number is set. */
function RatePart({ its, help }: { its: Its; help: string }) {
  const { n, runs } = its, set = (n.props as { fps?: number }).fps, usual = set == null ? runs?.fps : undefined
  return <><label htmlFor="st-clip-rate">Images a second <Help text={help} /></label>
    <div className="st-row"><input id="st-clip-rate" key={set ?? 'usual'} type="number" min={its.way === 'film' ? 1 : 8} max={its.way === 'film' ? 60 : 48} defaultValue={set ?? ''} placeholder={usual ? `${usual}, as usual` : 'as usual'} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
      onBlur={(e) => { const v = e.target.value.trim() === '' ? null : Math.min(Number(e.target.max), Math.max(Number(e.target.min), Math.round(Number(e.target.value)))); if (v !== (set ?? null)) void edit(n.id, { fps: v }) }} />
      {set != null && <button type="button" className="quiet" title="As usual" aria-label="the usual rate" onClick={() => void edit(n.id, { fps: null })}><X size={12} /></button>}</div></>
}
function SeedPart({ its }: { its: Its }) {
  const { n } = its, seed = seedOf(n)
  if (seed == null) return null
  return <><label htmlFor="st-clip-seed">Seed <Help text="The same seed with the same settings gives the same clip. Pressed again with nothing changed, Make takes another one." /></label>
    <div className="st-row"><Num id="st-clip-seed" label="seed" value={seed} min={0} max={2 ** 53 - 1} set={(v) => void edit(n.id, seedIs(n, v))} /><button type="button" className="quiet" title="Another seed" aria-label="another seed" onClick={() => void edit(n.id, seedIs(n, drawn()))}><Dices size={14} /></button></div></>
}
const NOT_IN_FOLD = new Set(['prompt_text', 'prompt', 'hold', 'strength', 'gap_words', 'pictures', 'model_id', 'width', 'height', 'seeds', 'seed', 'frames', 'fps', 'preset', 'camera'])
/** Every setting that has no place of its own above. */
function Rest({ its, unused }: { its: Its; unused: Set<string> }) {
  const { n, decl, way } = its, props = n.props as Record<string, unknown>, rest = decl.filter((d) => !NOT_IN_FOLD.has(d.key) && !unused.has(d.key) && !(way === 'one' && d.key === 'key_strength')), set = rest.filter((d) => props[d.key] != null).length
  return <Fold label="Every other setting" note={set ? `${set} set` : null} id="clip-settings"><div className="d-props">{rest.map((d) => (d.key === 'loras'
    ? <div key={d.key} className="st-clip-loras"><VideoLoraSlots modelId={String(its.of('model_id'))} loras={(props.loras as VideoLora[] | undefined) ?? []} set={(x) => void edit(n.id, { loras: x.length ? x : null })} /></div>
    : <Prop key={`${n.id}:${d.key}`} d={d} value={props[d.key]} onSet={(v) => void edit(n.id, { [d.key]: v })} />))}</div></Fold>
}
const RATE = 'LTX makes the movement for whatever rate it is told, and is told the shot’s. The others were made for one rate: more images a second there only hurry what moves.'
function ModelPart({ its, m, models }: { its: Its; m: I2vModelCaps | undefined; models: [string, I2vModelCaps][] }) {
  const { n, of } = its, mid = String(of('model_id') ?? ''), caps = Object.fromEntries(models), preset = String(of('preset') ?? ''), presets = Object.keys(m?.presets ?? {})
  const cards = models.map(([x, c]) => ({ id: x, label: c.short, hint: c.hint, license: c.license, health: c.health, seconds: (its.way === 'clay' && (presetFor(c, preset) ?? 'draft') === 'draft' ? c.recipes.guide_seconds : null) ?? c.preset_params[presetFor(c, preset) ?? 'draft']?.seconds ?? null }))
  return <>
    <label>Model</label>
    <ModelCards items={cards} value={mid} time label="the model that makes the clip" onPick={(x) => { if (x !== mid) void edit(n.id, { model_id: x, preset: presetFor(caps?.[x], n.props.preset), ...withModel(m, caps?.[x], Number(of('width')), Number(of('height'))) }) }} />
    {presets.length > 1 && <><label htmlFor="st-clip-preset">How thoroughly</label><select id="st-clip-preset" value={preset} onChange={(e) => void edit(n.id, { preset: e.target.value })}>{presets.map((x) => <option key={x} value={x}>{presetName(m, x)}</option>)}</select></>}
    <SizePart its={its} sizes={sizesOf(m)} mult={m?.size_mult ?? 16} />
    {!m?.geometry.fps_fixed && <RatePart its={its} help={RATE} />}
  </>
}

/** The pictures of a clip and its words, for a step of the graph that is no way (ShotGraph.tsx). */
export function StepPictures({ b, n }: { b: BoardShot; n: GraphNode }) {
  const p = useShotGraph((s) => s.plan?.nodes.find((x) => x.id === n.id)), decl = useShotGraph((s) => s.kinds).find((k) => k.name === n.kind)?.props ?? []
  return <CastPart its={{ n, p, b, way: 'cast', decl, of: (key) => (n.props as Record<string, unknown>)[key] ?? decl.find((d) => d.key === key)?.default, runs: null }} />
}

// ---- the form ----------------------------------------------------------------------------------------------------------------------------------
export function ClipForm({ b }: { b: BoardShot }) {
  const { graph, plan, kinds, error } = useShotGraph(), id = useClips((s) => s.node), asking = useClips((s) => s.asking), jobs = useSession((s) => s.jobs), i2v = useSession((s) => s.capabilities?.i2v), caps = i2v?.models
  const n = graph?.nodes.find((x) => x.id === id) as GraphNode | undefined, p = plan?.nodes.find((x) => x.id === id), way = n ? wayOf(n, graph) : null
  if (!n || !way) return <div className="st-panel st-none">{error ?? (b.fixed ? 'It is finished in today’s loom2.' : 'Pick a way to a clip at the left.')}</div>
  const props = n.props as Record<string, unknown>, decl = kinds.find((k) => k.name === n.kind)?.props ?? [], of = (key: string) => props[key] ?? decl.find((d) => d.key === key)?.default, runs = (p?.runs ?? null) as Runs | null
  const its: Its = { n, p, b, way, decl, of, runs }, m = (way === 'clay' ? i2v?.along : caps)?.[String(of('model_id') ?? '')], reads = i2v?.references, first = way === 'clay' && (of('hold') === 'first' || (!!m && !m.recipes.beats))
  const secs = Number((p?.cost as { seconds?: number } | null | undefined)?.seconds ?? n.takes.at(-1)?.seconds ?? 0), making = makingOf(jobs, graph?.id)
  const sent = way === 'cast' ? runs?.words ?? '' : way === 'film' ? null : joinGapWords(String(props[wordsIn(n)] ?? ''), (props.gap_words as string[] | undefined) ?? [])
  const strong = Number(of('key_strength') ?? 1) !== 1 || b.time.moments.some((x) => (x.strength ?? 1) !== 1)                          // only then it matters that a model takes none
  const waits = way === 'cast' && reads ? (!reads.confirmed ? `${readerName(reads)}’s licence has to be ticked in the Settings first.` : reads.missing.length ? `${readerName(reads)} is not on this machine yet: the Models page fetches it.` : null) : way === 'clay' && m?.missing?.length ? `${m.short} is not on this machine yet: the Models page fetches it.` : null
  return (
    <div key={n.id} className="st-panel st-clip-form" data-testid="clip-form" data-node={n.id} data-way={way}>
      <div className="st-row"><h3>{WAYS.find((x) => x.way === way)?.label}</h3><span className="spacer" /><CommandButton id="studio.clip.another" /><CommandButton id="studio.clip.remove" /></div>
      <fieldset disabled={b.fixed}>
        {way === 'keyframes' && <>
          <Words its={its} label="In the whole clip" help="What holds from its beginning to its end: how the camera moves, the mood, the light. What happens after each keyframe has its own line below." placeholder="the camera, the mood" />
          <label>From one keyframe to the next <Help text="Each line begins as what happens in its keyframe on the board. Without words between them a model jumps from one picture to the next." /></label>
          <Between n={n} b={b} holds={m?.recipes.beat_strength !== false} />
          <ModelPart its={its} m={m} models={byOrder(caps).filter(([, x]) => x.recipes.beats && x.recipes.i2v)} /></>}
        {way === 'clay' && <>
          <ClayPart its={its} m={m} />
          <Words its={its} label="In the whole clip" help="What holds from its beginning to its end: the mood, the light, how things look. The camera and who goes where come from the clay." placeholder="the mood, the light" />
          <label>From one keyframe to the next <Help text="Each line begins as what happens in its keyframe on the board. The clay says where everybody goes; words say what they do there." /></label>
          <Between n={n} b={b} holds={m?.recipes.beat_strength !== false} only={first} />
          <ModelPart its={its} m={m} models={following(i2v?.along, followsOf(n, graph))} />{waits && <p className="st-facts st-note" role="alert">{waits}</p>}</>}
        {way === 'one' && <><OnePart its={its} m={m} /><ModelPart its={its} m={m} models={byOrder(caps).filter(([, x]) => x.recipes.i2v)} /></>}
        {way === 'cast' && <><CastPart its={its} />
          <label>Model</label><p className="st-facts" title={[reads?.hint, reads?.license].filter(Boolean).join(' · ')}>{reads ? `${readerName(reads)}, the one that reads pictures of who is in it` : 'None in this build reads pictures of who is in it.'}</p>{waits && <p className="st-facts st-note" role="alert">{waits}</p>}
          <SizePart its={its} sizes={sizesOf(reads)} mult={reads?.size_mult ?? 32} /></>}
        {way === 'film' && <><FilmPart its={its} /><RatePart its={its} help="As usual is the shot’s. The film’s speed stays: at another rate images are left out or shown twice." /></>}
        <SeedPart its={its} />
        {way !== 'film' && <Rest its={its} unused={way === 'cast' ? new Set() : new Set([...unusedOn(m), ...(first ? ['key_strength'] : []), ...(way === 'clay' && m?.recipes.guide_lora ? ['negative'] : [])])} />}
        {sent != null && <Fold label="As the model gets it" id="clip-sent"><p className="st-words">{sent || '(no words)'}</p></Fold>}
      </fieldset>
      {runs && <p className="st-facts" data-testid="clip-runs">{way === 'film' ? 'The clip' : 'As long as the shot'}: {runs.seconds.toFixed(1)} s, {runs.frames} images at {runs.fps} a second, {runs.width} × {runs.height}{runs.steps ? `, ${runs.steps} steps` : ''}.</p>}
      {(p?.notes ?? []).filter((x) => strong || !x.endsWith('strengths are not used')).map((x) => <p key={x} className="st-facts st-note">{say(x)}</p>)}
      {p?.why && !runs && <p className="st-facts st-note" role="alert">{say(p.why)}</p>}
      <div className="st-row st-clip-do"><CommandButton id="studio.clip.make" text className="primary" />{secs > 0 && <span className="st-facts">{lasts(secs)}</span>}</div>
      {drawnFor(p)?.owed && !asking && <p className="st-facts">The clay is drawn first, as it moves now.</p>}
      {asking && !making.length && <Drawing />}
      <Making graph={graph?.id} />
    </div>
  )
}
/** What is being made for this shot. */
export function Making({ graph }: { graph: string | undefined }) {
  const jobs = useSession((s) => s.jobs)
  return <>{makingOf(jobs, graph).map((j) => <div key={j.id} className="st-row st-going"><progress max={1} value={j.status === 'running' ? j.progress ?? 0 : 0} /><span className="st-facts">{goingSays(j)}</span><button type="button" className="quiet" onClick={() => void useSession.getState().cancelJob(j.id)}>Stop</button></div>)}</>
}
