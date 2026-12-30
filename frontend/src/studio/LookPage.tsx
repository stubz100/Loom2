// proto05 wave 2, step 2g (D295): the looks in the Cast — their list under everyone in the story; one of them in the middle, with the whole
// board in it side by side and below that its pictures; at the right its words, what the models are told, its LoRA files and its grade.
import { Plus, Star, X } from 'lucide-react'
import { useState } from 'react'
import { api } from '../api/client'
import { CommandButton, MenuButton } from '../frame/CommandButton'
import { runCommand, type MenuItem } from '../frame/commands'
import { showMenu } from '../frame/ContextMenu'
import { assetIds, beginDrag, onlyAssets, useDropTarget } from '../frame/drag'
import { Help } from '../frame/Help'
import { Eye } from '../frame/PictureViewer'
import { useSession } from '../store/session'
import { LoraSlotsView, useLoraOptions } from '../suites/generate/LoraSlots'
import { panelModelOf, useGenerate } from '../suites/generate/generateStore'
import { openPicture } from './actions'
import { editKey, editNew, Framed } from './Board'
import { numberOf, useBoard, type BoardView, type Keyframe } from './boardStore'
import { useCast } from './castStore'
import { GradeSteps } from './GradeSteps'
import { boardPicture, gradedUrl, intoLook, lookOf, madeWith, notIn, ownWords, showLook, useLooks, type Look, type LoraPick } from './looks'
import { madeAgain, newestOf, passOver, takeRedone, type NewOne } from './lookRedo'
import { lookMenu, lookPictureMenu, lookTileMenu } from './menus'
import { useStudio } from './studioStore'
import { useWall } from './wallStore'

const how = (e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => (e.ctrlKey || e.metaKey ? 'toggle' : e.shiftKey ? 'range' : 'one') as 'toggle' | 'range' | 'one'
const firstOf = (l: Look): string | null => l.pictures.find((p) => p.state === 'here')?.asset_id ?? null

// ---- the list ---------------------------------------------------------------------------------------------------------------------------
function Row({ l, board, on }: { l: Look; board: boolean; on: boolean }) {
  const { ref, over } = useDropTarget(onlyAssets, (p) => void intoLook(assetIds(p), l.id), () => ({ ok: true, label: `Into ${l.name}` })), pic = firstOf(l)
  return (
    <button ref={ref} className={`st-member${on ? ' active' : ''}${over ? ' over' : ''}`} role="option" aria-selected={on} data-look={l.id} onClick={() => showLook(l.id)} onContextMenu={(e) => { if (!on) showLook(l.id); showMenu(e, lookMenu()) }}>
      {pic ? <img src={api.thumbUrl(pic, 256)} alt="" draggable={false} /> : <span className="st-member-none" />}
      <b>{l.name}</b><span title={board ? 'the board’s look' : undefined}>{board ? <Star size={12} aria-label="the board’s look" /> : ''}</span>
    </button>
  )
}
export function LookList() {
  const view = useLooks((s) => s.view), on = useCast((s) => s.onLook)
  return (
    <div className="st-looks">
      <h4>Looks <Help text="One light, one palette, one texture for every picture: words, pictures of what it looks like, LoRA files, and a grade over the board. The one with the star is the board’s. loom2 comes with none: a look is what you put into it." /></h4>
      {!!view?.looks.length && <div role="listbox" aria-label="the looks">{view.looks.map((l) => <Row key={l.id} l={l} board={l.id === view.board} on={l.id === on} />)}</div>}
      <div className="st-col"><CommandButton id="studio.look.new" text /></div>
    </div>
  )
}

// ---- the board in it --------------------------------------------------------------------------------------------------------------------
function Tile({ k, n, l, view, high, picked, main }: { k: Keyframe; n: number; l: Look; view: BoardView; high: number; picked: boolean; main: boolean }) {
  const at = useLooks((s) => s.view?.keyframes.find((x) => x.keyframe === k.id) ?? null), now = useSession((s) => madeAgain(s.jobs, k.id))
  const has = lookOf(at?.look), other = at && at.look !== l.id, says = other ? (has ? `has the look ${has.name}` : 'has no look') : madeWith(at, l)
  const pick = useCast.getState().pickTile
  return (
    <div className={`st-part${picked ? ' picked' : ''}${main ? ' main' : ''}${says && !other ? ' older' : ''}`} role="option" aria-selected={picked} data-id={k.id} data-made={at?.made} style={{ height: high, aspectRatio: String(view.aspect) }} title={k.happens || undefined}
      onClick={(e) => pick(k.id, how(e))} onDoubleClick={() => void openPicture(k.picture, k.id)} onContextMenu={(e) => { if (!useCast.getState().tiles.includes(k.id)) pick(k.id); showMenu(e, lookTileMenu()) }}>
      <Framed k={k} view={view} size={high * view.aspect * window.devicePixelRatio > 520 ? 1024 : 512} look={l} />
      <span className="st-number">{n}</span><Eye id={k.picture} among={() => useBoard.getState().view?.keyframes.map((x) => x.picture) ?? []} edit={editKey(k)} />
      <span className="st-part-foot">{says ? other ? <span>{says}</span> : <em>{says}</em> : null}</span>
      {now && <span className="st-now">{now}</span>}
    </div>
  )
}
/** A new picture of a keyframe beside the old one: taken, or not. */
export function NewOneTile({ k, n, one, l, view, high }: { k: Keyframe; n: number; one: NewOne; l: Look | null; view: BoardView; high: number }) {
  const looks = useLooks((s) => s.view), grade = useStudio((s) => s.grade), its = lookOf(one.look) ?? l
  return (
    <div className="st-part new" role="group" aria-label={`the new one for keyframe ${n}`} data-picture={one.picture} style={{ height: high, aspectRatio: String(view.aspect) }} onDoubleClick={() => void openPicture(one.picture)}>
      <img src={boardPicture({ ...k, picture: one.picture }, 512, looks, grade, its ?? undefined)} alt={`keyframe ${n} made again`} draggable={false} />
      <span className="st-number">new</span><Eye id={one.picture} among={[k.picture, one.picture]} edit={editNew(one.picture, k)} />
      <span className="st-new-foot">{its && its.id !== l?.id && <span>{its.name}</span>}
        <span><button className="primary" title={`Keyframe ${n} shows this one`} onClick={(e) => { e.stopPropagation(); void takeRedone([{ keyframe: k.id, one }]) }}>Use it</button>
          <button title="Not this one: it stays among the sketches" aria-label={`not this one for keyframe ${n}`} onClick={() => void passOver(k.id, one)}><X size={12} /></button></span></span>
    </div>
  )
}
function OnBoard({ l }: { l: Look }) {
  const board = useBoard((s) => s.view), view = useLooks((s) => s.view), tiles = useCast((s) => s.tiles), cell = useStudio((s) => s.cell)
  if (!board || !view) return null
  const high = Math.round(cell * 0.62), chosen = new Set(tiles), ks = board.keyframes, fresh = newestOf(ks.map((k) => k.id)).length, out = notIn(l, view).length
  return (
    <section className="st-cast-part" aria-label="the board in it">
      <h3>The board in {l.name} <Help text="Every keyframe with this look’s grade over it, and what its picture was made with. A picture that was made without the look, or with an older one, stays as it is until you make it again." /></h3>
      {!ks.length && <p className="st-facts">Nothing is on the board yet.</p>}
      {ks.length > 0 && <div className="st-parts" role="listbox" aria-label={`the board in ${l.name}`} aria-multiselectable onClick={(e) => { if (e.target === e.currentTarget) useCast.getState().pickTile(null) }}>
        {ks.map((k) => { const n = numberOf(k.id), t = <Tile key={k.id} k={k} n={n} l={l} view={board} high={high} picked={chosen.has(k.id)} main={tiles.at(-1) === k.id} />, news = view.keyframes.find((x) => x.keyframe === k.id)?.redone ?? []
          return news.length ? <div key={k.id} className="st-pair">{t}{news.map((one) => <NewOneTile key={one.picture} k={k} n={n} one={one} l={l} view={board} high={high} />)}</div> : t })}</div>}
      {ks.length > 0 && <div className="st-row st-older"><CommandButton id="studio.look.redo" text /><CommandButton id="studio.look.pickOthers" text /><span>{out ? `${out === 1 ? 'One was' : `${out} were`} not made with ${l.name} as it is now.` : ''}</span></div>}
      {fresh > 0 && <div className="st-row st-older" data-testid="new-ones"><span>{fresh === 1 ? 'One keyframe has a new picture' : `${fresh} keyframes have new pictures`} beside the old.</span><CommandButton id="studio.look.useNew.all" text label={fresh === 1 ? 'Use it' : undefined} /></div>}
    </section>
  )
}

// ---- its pictures -----------------------------------------------------------------------------------------------------------------------
function Picture({ l, i, high, picked }: { l: Look; i: number; high: number; picked: boolean }) {
  const p = l.pictures[i], cast = useCast.getState(), w = p.w && p.h ? Math.round((high * p.w) / p.h) : high
  const { ref, over } = useDropTarget(onlyAssets, (d, at) => { const r = at.el.getBoundingClientRect(); void intoLook(assetIds(d), l.id, p.asset_id, at.x > r.left + r.width / 2) }, (d) => ({ ok: true, label: d.from === 'look' ? 'Move here' : 'Into the look here' }))
  return (
    <div ref={ref} className={`st-part${picked ? ' picked main' : ''}${over ? ' over' : ''}`} role="option" aria-selected={picked} data-id={p.asset_id} style={{ height: high, width: w }}
      onClick={() => cast.pickBasis(p.asset_id)} onDoubleClick={() => { if (p.state !== 'gone') void openPicture(p.asset_id) }} onContextMenu={(e) => { cast.pickBasis(p.asset_id); showMenu(e, lookPictureMenu()) }}
      onPointerDown={(e) => beginDrag(e, () => ({ items: [{ kind: 'asset', id: p.asset_id, media: 'image' }], from: 'look', thumb: api.thumbUrl(p.asset_id, 256) }))}>
      {p.state !== 'gone' && <img src={api.thumbUrl(p.asset_id, 512)} alt={`picture ${i + 1} of the look`} draggable={false} />}
      {p.state !== 'here' && <span className="st-gone">{p.state === 'gone' ? 'the picture is gone' : 'in the Trash'}</span>}
      <span className="st-number">{i + 1}</span>{p.state !== 'gone' && <Eye id={p.asset_id} among={l.pictures.map((x) => x.asset_id)} edit={(id) => void openPicture(id)} />}
      <button className="st-keep" title="Take out of the look" aria-label={`take picture ${i + 1} out of the look`} onClick={(e) => { e.stopPropagation(); cast.pickBasis(p.asset_id); runCommand('studio.look.pictures.remove') }}><X size={13} /></button>
    </div>
  )
}
function Offer({ from: where, l }: { from: 'sketches' | 'board'; l: Look }) {
  const wall = useWall(), board = useBoard((s) => s.view), inIt = new Set(l.pictures.map((p) => p.asset_id))
  const ids = where === 'board' ? (board?.keyframes ?? []).map((k) => k.picture) : wall.items.map((i) => i.asset.id)
  return (
    <div className="st-offer" aria-label={where === 'board' ? 'from the board' : 'from the sketches'}>
      <div className="st-row"><b>{where === 'board' ? 'From the board' : 'From the Sketches'}</b><span className="st-facts">a click adds one to {l.name}</span><span className="spacer" /><button className="quiet" aria-label="close" title="Close" onClick={() => useCast.setState({ offer: null })}><X size={13} /></button></div>
      <div className="st-its">{[...new Set(ids)].map((id) => <button key={id} className={inIt.has(id) ? 'active' : ''} aria-pressed={inIt.has(id)} data-id={id} title={inIt.has(id) ? 'It is in the look' : 'Add it'} disabled={inIt.has(id)} onClick={() => void intoLook([id], l.id)}><img src={api.thumbUrl(id, 256)} alt="" loading="lazy" /></button>)}
        {where === 'sketches' && wall.cursor && <button onClick={() => void wall.more()}>more</button>}
        {!ids.length && <span className="st-facts">Nothing there yet.</span>}</div>
    </div>
  )
}
const ADD: MenuItem[] = [{ cmd: 'studio.look.pictures.sketches' }, { cmd: 'studio.look.pictures.board' }, { cmd: 'studio.look.pictures.bin' }, { cmd: 'studio.look.pictures.disk' }]
function Pictures({ l }: { l: Look }) {
  const picked = useCast((s) => s.pick), offer = useCast((s) => s.offer), cell = useStudio((s) => s.cell), high = Math.round(cell * 0.62), n = l.pictures.length
  const { ref, over } = useDropTarget(onlyAssets, (p) => void intoLook(assetIds(p), l.id), () => ({ ok: true, label: 'Into the look' }))
  return (
    <section className="st-cast-part" aria-label="pictures of the look">
      <h3>Its pictures · {n === 1 ? 'one' : n || 'none yet'}{n > 0 && <small>{l.shown ? 'the models are shown them' : 'not shown to the models'}</small>} <Help text="What the look is like, for you: its words are what a new picture gets. The tick at the right shows them to the models too, after the basis pictures; a model that takes no pictures gets the words only." /></h3>
      <div ref={ref} className={`st-parts st-basis-row${over ? ' over' : ''}`} role="listbox" aria-label={`the pictures of ${l.name}`} onClick={(e) => { if (e.target === e.currentTarget) useCast.getState().pickBasis(null) }}>
        {l.pictures.map((p, i) => <Picture key={p.asset_id} l={l} i={i} high={high} picked={picked === p.asset_id} />)}
        <div className="st-add-basis" style={{ height: high }}><MenuButton label="Add a picture" icon={Plus} text items={() => [...ADD]} /><span>or drop one here</span></div>
      </div>
      {offer && <Offer from={offer} l={l} />}
    </section>
  )
}

/** Over the middle: which look, whether it is the board's, and a picture in it. */
export function LookHead({ l }: { l: Look }) {
  const board = useLooks((s) => s.view?.board === l.id), grade = useStudio((s) => s.grade)
  return <><b className="st-cast-name">{l.name}</b><CommandButton id="studio.look.board" text active={board} label={board ? 'The board’s look' : 'Make it the board’s look'} /><span className="spacer" />
    <CommandButton id="studio.grade" active={grade} /><CommandButton id="studio.look.use" text /></>
}
export const LookPage = ({ l }: { l: Look }) => <><OnBoard l={l} /><Pictures l={l} /></>

// ---- its words, files and grade --------------------------------------------------------------------------------------------------------
/** Every LoRA file there is can be in a look: which ones the picked model takes is told, and the others wait for theirs. */
const anyModel = (opts: ReturnType<typeof useLoraOptions>) => opts.map((o) => (o.fits ? o : { ...o, fits: true, label: `${o.label} — ${o.why ?? 'for another model'}` }))
export function LookPanel({ l }: { l: Look }) {
  const caps = useSession((s) => s.capabilities), mid = useGenerate((g) => panelModelOf(g.panel, caps))
  const opts = anyModel(useLoraOptions(mid)), write = useLooks.getState().write, [sent, setSent] = useState(false), first = firstOf(l)
  return (
    <div className="st-panel" data-testid="look-panel">
      <h3>{l.name}</h3>
      <label htmlFor="st-l-name">Name</label>
      <input type="text" id="st-l-name" value={l.name} maxLength={120} onChange={(e) => void write(l.id, { name: e.target.value })} />
      <label htmlFor="st-l-words">Words <Help text="They follow the words of every picture made in this look: what light, which colours, what it is drawn or filmed with." /></label>
      <textarea id="st-l-words" rows={4} value={l.words} maxLength={4000} placeholder="cold rain light, sodium lamps, 35 mm grain …" onChange={(e) => void write(l.id, { words: e.target.value })} />
      <label className="chk"><input type="checkbox" checked={l.shown} onChange={(e) => void write(l.id, { shown: e.target.checked }, true)} /> show its pictures to the models <Help text="Off, a new picture gets the look from its words. On, the models see the pictures whole, and often take the place in them along with the light: in the test a harbour took the place of the bookshop in four of six." /></label>
      {l.shown && <><label htmlFor="st-l-sentence">What the models are told about its pictures <Help text="Said after the words, when pictures of the look go along. {pictures} stands for which ones they are, for example “images 3 and 4”." /></label>
      <textarea id="st-l-sentence" rows={3} value={l.sentence} maxLength={2000} onChange={(e) => void write(l.id, { sentence: e.target.value })} />
      {l.own_sentence && <button type="button" className="quiet st-add" onClick={() => void ownWords(l)}>back to the default</button>}</>}
      <LoraSlotsView opts={opts} loras={l.loras.map((x) => ({ model_id: x.model_id, strength: x.strength ?? 1 }))} onChange={(x) => void write(l.id, { loras: x as LoraPick[] }, true)} title="LoRA files"
        help="They go into the free slots of every picture made in this look. A file that does not fit the model of a picture is left out there, and the making bar says so." />
      <GradeSteps l={l} />
      {l.grade_key && first && <><button type="button" className="quiet st-add" aria-expanded={sent} onClick={() => setSent(!sent)}>{sent ? '▾' : '▸'} its first picture with the grade</button>{sent && <img className="st-graded" src={gradedUrl(l, first, 512)} alt="the first picture of the look with the grade over it" />}</>}
      <label>Next, when you need it</label>
      <div className="st-col"><CommandButton id="studio.look.copy" text /><CommandButton id="studio.look.remove" text /></div>
    </div>
  )
}
