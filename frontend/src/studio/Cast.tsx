// proto05 wave 2 (D295, 03 §2.3): the Cast, the Storyboard room's third view — everyone in the story at the left, the one picked in the
// middle: cut out of every keyframe they are in, side by side, and below that their basis, the few pictures the models are shown. At the
// right the words about them. Nothing here starts a run by itself.
import { MapPin, Package, Plus, UserRound, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { api } from '../api/client'
import { CommandButton, MenuButton } from '../frame/CommandButton'
import { runCommand, sep, type MenuItem } from '../frame/commands'
import { showMenu } from '../frame/ContextMenu'
import { assetIds, beginDrag, onlyAssets, useDropTarget } from '../frame/drag'
import { Help } from '../frame/Help'
import { Eye } from '../frame/PictureViewer'
import { useStory, voiceLabel } from '../suites/story/storyStore'
import { openPicture, picture } from './actions'
import { Framed } from './Board'
import { numberOf, useBoard, type BoardView } from './boardStore'
import { memberPicture, toBasis, versionItems } from './castActions'
import { goingOn, newest, openForm, takeNew, useRedo } from './redo'
import { FindForm, RedoForm } from './RedoForm'
import { inOrder, memberOf, olderShort, olderWhy, plain, SHOWS, showsKey, showsWords, tileUrl, useCast, versionOf, whereIs, type Basis, type Member, type MemberVersion, type Place, type Redone, type VersionWords } from './castStore'
import { LookHead, LookList, LookPage, LookPanel } from './LookPage'
import { useLooks } from './looks'
import { InfoPanel, Tabs } from './InfoPanel'
import { clayed, partNow, PARTS, thingsOf, useMemberClay } from './memberClay'
import { basisMenu, castTileMenu, memberMenu } from './menus'
import { useSession } from '../store/session'
import { useStudio } from './studioStore'
import { useWall } from './wallStore'
import { MemberClay } from './ClayForm'

const ClayMiddle = lazy(() => import('./MemberClayView').then((m) => ({ default: m.MemberClayMiddle })))
const ClaySide = lazy(() => import('./MemberClayView').then((m) => ({ default: m.MemberClaySide })))
/** Their clay is shown instead of their pictures. */
const clayOf = (m: Member | null | undefined, on: boolean): m is Member => on && !!m && PARTS[m.cls].length > 0

const how = (e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => (e.ctrlKey || e.metaKey ? 'toggle' : e.shiftKey ? 'range' : 'one') as 'toggle' | 'range' | 'one'
const KIND: Record<Member['cls'], string> = { character: 'character', prop: 'prop', place: 'place' }
const ICON = { character: UserRound, prop: Package, place: MapPin }

// ---- the list ---------------------------------------------------------------------------------------------------------------------------
function Row({ m, n, on }: { m: Member; n: number; on: boolean }) {
  const { ref, over } = useDropTarget(onlyAssets, (p) => void toBasis(assetIds(p), m.id), () => (versionOf(m)?.final ? { ok: false, reason: 'its look is fixed' } : { ok: true, label: `Into ${m.name}’s basis` }))
  const pic = memberPicture(m), Icon = ICON[m.cls], pick = () => useCast.getState().show(m.id)
  return (
    <button ref={ref} className={`st-member${on ? ' active' : ''}${over ? ' over' : ''}`} role="option" aria-selected={on} data-id={m.id} onClick={pick} onContextMenu={(e) => { if (!on) pick(); showMenu(e, memberMenu()) }}>
      {pic ? <img src={pic} alt="" draggable={false} /> : <span className="st-member-none"><Icon size={16} /></span>}
      <b>{m.name}</b><span>{KIND[m.cls]}{n ? ` · in ${n}` : ''}</span>
    </button>
  )
}
function List({ ms, member }: { ms: Member[]; member: string | null }) {
  const view = useCast((s) => s.view)
  return (
    <aside className="st-members">
      <div role="listbox" aria-label="the cast">{ms.map((m) => <Row key={m.id} m={m} n={whereIs(m.id, view).length} on={m.id === member} />)}</div>
      <div className="st-col"><CommandButton id="studio.cast.new.character" text /><CommandButton id="studio.cast.new.prop" text /><CommandButton id="studio.cast.new.place" text /></div>
      <LookList />
    </aside>
  )
}

// ---- side by side -----------------------------------------------------------------------------------------------------------------------
const tall = (cell: number) => [180, 360, 540, 1080].find((h) => h >= cell * window.devicePixelRatio) ?? 1080
function Tile({ p, m, v, view, cell, picked, main }: { p: Place; m: Member; v: MemberVersion | null; view: BoardView | null; cell: number; picked: boolean; main: boolean }) {
  const n = numberOf(p.keyframe), older = p.who.older.length > 0, high = tall(cell), now = useSession((s) => goingOn(s.jobs, p))
  const pick = useCast.getState().pickTile
  return (
    <div className={`st-part${picked ? ' picked' : ''}${main ? ' main' : ''}${older ? ' older' : ''}`} role="option" aria-selected={picked} data-id={p.keyframe} style={{ height: cell, aspectRatio: p.who.box ? '0.8' : String(view?.aspect ?? 16 / 9) }}
      title={older ? olderWhy(p.who) : p.who.box ? undefined : `The whole picture: where ${m.name} is in it is not known yet`}
      onClick={(e) => pick(p.keyframe, how(e))} onDoubleClick={() => void openPicture(p.picture, p.keyframe)}
      onContextMenu={(e) => { if (!useCast.getState().tiles.includes(p.keyframe)) pick(p.keyframe); showMenu(e, castTileMenu()) }}>
      <img src={tileUrl(p, high)} alt={`${m.name} in keyframe ${n}`} draggable={false} />
      <span className="st-number">{n}</span>
      <span className="st-part-foot">{m.versions.length > 1 && <span>{v?.label ?? p.who.version}</span>}{older ? <em>{olderShort(m, p.who, p.asked)}</em> : p.who.left ? <span>left as it is</span> : null}</span>
      {now && <span className="st-now">{now}</span>}
      <Eye id={p.picture} among={() => whereIs(m.id, useCast.getState().view).map((x) => x.picture)} edit={(id) => void openPicture(id, id === p.picture ? p.keyframe : whereIs(m.id, useCast.getState().view).find((x) => x.picture === id)?.keyframe ?? null)} />
    </div>
  )
}
/** A new picture of them beside the old one: taken into the keyframe, or not. */
function NewTile({ p, one, m, view, cell }: { p: Place; one: Redone; m: Member; view: BoardView | null; cell: number }) {
  const [whole, setWhole] = useState(false), n = numberOf(p.keyframe), v = versionOf(m, one.version)
  return (
    <div className="st-part new" role="group" aria-label={`the new one for keyframe ${n}`} data-picture={one.picture} style={{ height: cell, aspectRatio: whole || !p.who.box ? String(view?.aspect ?? 16 / 9) : '0.8' }} onDoubleClick={() => void openPicture(one.picture)}>
      <img src={whole ? api.thumbUrl(one.picture, cell * window.devicePixelRatio > 300 ? 1024 : 512) : tileUrl({ picture: one.picture, revision: one.revision, who: { id: one.who } }, tall(cell))} alt={`${m.name} made again for keyframe ${n}`} draggable={false} />
      <span className="st-number">new</span><Eye id={one.picture} among={[p.picture, one.picture]} edit={(id) => void openPicture(id, id === one.picture ? null : p.keyframe)} />
      <span className="st-new-foot">{m.versions.length > 1 && <span>{v?.label ?? one.version}</span>}
        <span><button className="primary" title={`Keyframe ${n} shows this one`} onClick={(e) => { e.stopPropagation(); void takeNew(m.id, [{ keyframe: p.keyframe, one }]) }}>Use it</button>
          <button aria-pressed={whole} title={whole ? `Only ${m.name}` : 'The whole picture'} onClick={() => setWhole(!whole)}>{whole ? 'closer' : 'whole'}</button>
          <button title="Not this one: it stays among the sketches" aria-label={`not this one for keyframe ${n}`} onClick={() => void useCast.getState().notWanted([one])}><X size={12} /></button></span></span>
    </div>
  )
}
function SideBySide({ m, v }: { m: Member; v: MemberVersion }) {
  const view = useCast((s) => s.view), tiles = useCast((s) => s.tiles), cell = useStudio((s) => s.cell)
  const board = useBoard((s) => s.view)
  const at = whereIs(m.id, view), old = at.filter((p) => p.who.older.length).length, chosen = new Set(tiles), fresh = newest(at).length, blind = at.filter((p) => !p.who.box).length
  const rest = (board?.keyframes ?? []).filter((k) => !at.some((p) => p.keyframe === k.id))
  return (
    <section className="st-cast-part" aria-label="side by side">
      <h3>On the board · {at.length === 1 ? 'one keyframe' : `${at.length} keyframes`}{at.length > 1 ? ', side by side' : ''}</h3>
      {at.length > 0 && <div className="st-parts" role="listbox" aria-label={`${m.name} in the keyframes`} aria-multiselectable onClick={(e) => { if (e.target === e.currentTarget) useCast.getState().pickTile(null) }}>
        {at.map((p) => { const t = <Tile key={p.keyframe} p={p} m={m} v={versionOf(m, p.who.version)} view={board} cell={cell} picked={chosen.has(p.keyframe)} main={tiles.at(-1) === p.keyframe} />
          return p.redone.length ? <div key={p.keyframe} className="st-pair">{t}{p.redone.map((one) => <NewTile key={one.picture} p={p} one={one} m={m} view={board} cell={cell} />)}</div> : t })}</div>}
      {at.length > 0 && <div className="st-row st-older"><CommandButton id="studio.cast.redo" text /><CommandButton id="studio.cast.find" text />{blind > 0 && <span>Where {m.name} is, is not known yet in {blind === 1 ? 'one keyframe' : `${blind} keyframes`}.</span>}</div>}
      {fresh > 0 && <div className="st-row st-older" data-testid="new-ones"><span>{fresh === 1 ? 'One keyframe has a new picture' : `${fresh} keyframes have new pictures`} beside the old.</span><CommandButton id="studio.cast.useNew.all" text label={fresh === 1 ? 'Use it' : undefined} /></div>}
      {old > 0 && <div className="st-row st-older"><span>{old === 1 ? 'One shows' : `${old} show`} an older {m.name}, or another version than it should.</span><CommandButton id="studio.cast.pickOlder" text label={old === 1 ? 'Pick it' : 'Pick them'} /><CommandButton id="studio.cast.leave" text label={tiles.length === 1 ? 'Leave it as it is' : undefined} /></div>}
      {rest.length > 0 && <details className="st-also"><summary>Is {m.name} in another keyframe?</summary>
        <div className="st-its">{rest.map((k) => <button key={k.id} className="st-also-one" style={{ aspectRatio: String(board!.aspect) }} title={`Yes, ${m.name} is in keyframe ${numberOf(k.id)}${k.happens ? ` — ${k.happens}` : ''}`} aria-label={`${m.name} is in keyframe ${numberOf(k.id)}`}
          onClick={() => void useCast.getState().say(k.picture, m.id, v.id)}><Framed k={k} view={board!} size={256} /><span className="st-number">{numberOf(k.id)}</span></button>)}</div></details>}
    </section>
  )
}

// ---- the basis --------------------------------------------------------------------------------------------------------------------------
/** Where a basis picture came from, when it was cut out of another. */
function from(b: Basis, board: BoardView | null): string {
  if (!b.cut_from) return ''
  const k = board?.keyframes.find((x) => x.picture === b.cut_from || x.sketches.includes(b.cut_from!))
  return k ? `cut from keyframe ${numberOf(k.id)}` : 'cut from a sketch'
}
function BasisTile({ b, n, m, v, cell, picked }: { b: Basis; n: number; m: Member; v: MemberVersion; cell: number; picked: boolean }) {
  const board = useBoard((s) => s.view), cast = useCast.getState()
  const [typed, setTyped] = useState<string | null>(null)
  const { ref, over } = useDropTarget((p) => onlyAssets(p) && !v.final, (p, at) => { const r = at.el.getBoundingClientRect(); void toBasis(assetIds(p), m.id, b.asset_id, at.x > r.left + r.width / 2) },
    (p) => ({ ok: true, label: p.from === 'basis' ? 'Move here' : 'Into the basis here' }))
  const high = Math.round(cell * 0.8), wide = b.w && b.h ? Math.round((high * b.w) / b.h) : high
  const says = (words: string) => { setTyped(null); if (showsKey(words) !== b.shows) void cast.setBasis(m.id, v.id, (versionOf(memberOf(m.id), v.id) ?? v).basis.map((x) => ({ ...plain(x), ...(x.asset_id === b.asset_id ? { shows: showsKey(words).trim() } : {}) }))) }
  return (
    <figure className="st-basis-one" style={{ width: Math.max(110, wide) }}>
      <div ref={ref} className={`st-part${picked ? ' picked main' : ''}${over ? ' over' : ''}`} role="option" aria-selected={picked} data-id={b.asset_id} style={{ height: high, width: wide }}
        onClick={() => cast.pickBasis(b.asset_id)} onDoubleClick={() => { if (b.state !== 'gone') void openPicture(b.asset_id, null, { member: m.id, version: v.id }) }}
        onContextMenu={(e) => { cast.pickBasis(b.asset_id); showMenu(e, basisMenu()) }}
        onPointerDown={(e) => beginDrag(e, () => ({ items: [{ kind: 'asset', id: b.asset_id, media: 'image' }], from: 'basis', thumb: api.thumbUrl(b.asset_id, 256) }))}>
        {b.state !== 'gone' && <img src={api.thumbUrl(b.asset_id, 512)} alt={showsWords(b.shows) || `basis picture ${n}`} draggable={false} />}
        {b.state !== 'here' && <span className="st-gone">{b.state === 'gone' ? 'the picture is gone' : 'in the Trash'}</span>}
        <span className="st-number">{n}</span>{b.state !== 'gone' && <Eye id={b.asset_id} among={v.basis.map((x) => x.asset_id)} edit={(id) => void openPicture(id, null, { member: m.id, version: v.id })} />}
        {!v.final && <button className="st-keep" title="Take out of the basis" aria-label={`take basis picture ${n} out`} onClick={(e) => { e.stopPropagation(); cast.pickBasis(b.asset_id); runCommand('studio.cast.basis.remove') }}><X size={13} /></button>}
      </div>
      <figcaption>
        <input type="text" list="st-shows" value={typed ?? showsWords(b.shows)} maxLength={120} placeholder="shows …" aria-label={`what basis picture ${n} shows`} disabled={v.final} onChange={(e) => setTyped(e.target.value)}
          onBlur={() => { if (typed !== null) says(typed) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.stopPropagation(); setTyped(null) } }} />
        <small>{[from(b, board), b.copy_of_basis ? 'made from this basis' : ''].filter(Boolean).join(' · ')}{b.copy_of_basis && <Help text="Copies of copies are how a face drifts. A picture from outside, or one made from another first picture, holds better." />}</small>
      </figcaption>
    </figure>
  )
}
/** Pictures to add from, in a row: a click adds one, another takes it out. */
function Offer({ from: where, m, v }: { from: 'sketches' | 'board'; m: Member; v: MemberVersion }) {
  const wall = useWall(), board = useBoard((s) => s.view)
  const ids = where === 'board' ? (board?.keyframes ?? []).map((k) => k.picture) : wall.items.map((i) => i.asset.id)
  const inIt = new Set(v.basis.map((b) => b.asset_id))
  return (
    <div className="st-offer" aria-label={where === 'board' ? 'from the board' : 'from the sketches'}>
      <div className="st-row"><b>{where === 'board' ? 'From the board' : 'From the Sketches'}</b><span className="st-facts">a click adds one to {m.name}’s basis</span><span className="spacer" /><button className="quiet" aria-label="close" title="Close" onClick={() => useCast.setState({ offer: null })}><X size={13} /></button></div>
      <div className="st-its">{[...new Set(ids)].map((id) => <button key={id} className={inIt.has(id) ? 'active' : ''} aria-pressed={inIt.has(id)} data-id={id} title={inIt.has(id) ? 'It is in the basis' : 'Add it'} disabled={inIt.has(id)} onClick={() => void toBasis([id], m.id)}><img src={api.thumbUrl(id, 256)} alt="" loading="lazy" /></button>)}
        {where === 'sketches' && wall.cursor && <button onClick={() => void wall.more()}>more</button>}
        {!ids.length && <span className="st-facts">Nothing there yet.</span>}</div>
    </div>
  )
}
const ADD: MenuItem[] = [{ cmd: 'studio.cast.basis.sketches' }, { cmd: 'studio.cast.basis.board' }, { cmd: 'studio.cast.basis.bin' }, { cmd: 'studio.cast.basis.disk' }]
function BasisRow({ m, v }: { m: Member; v: MemberVersion }) {
  const picked = useCast((s) => s.pick), offer = useCast((s) => s.offer), cell = useStudio((s) => s.cell)
  const { ref, over } = useDropTarget((p) => onlyAssets(p) && !v.final, (p) => void toBasis(assetIds(p), m.id), () => ({ ok: true, label: 'Into the basis' }))
  const n = v.basis.length
  return (
    <section className="st-cast-part" aria-label="basis">
      <h3>Basis · {n === 1 ? 'one picture' : `${n} pictures`} <Help text={`What the models are shown of ${m.name}, the first ones first: a model that takes only a few gets those. A clear face, the front and the back go a long way; few and good beats many.`} /></h3>
      {v.final ? <p className="st-facts">The look of this version is fixed. A new version can be changed.</p> : !v.chosen && n > 0 && <p className="st-facts">Nobody has chosen a basis yet, so all of {m.name}’s pictures are used.</p>}
      <div ref={ref} className={`st-parts st-basis-row${over ? ' over' : ''}`} role="listbox" aria-label={`${m.name}’s basis`} onClick={(e) => { if (e.target === e.currentTarget) useCast.getState().pickBasis(null) }}>
        {v.basis.map((b, i) => <BasisTile key={b.asset_id} b={b} n={i + 1} m={m} v={v} cell={cell} picked={picked === b.asset_id} />)}
        {!v.final && <div className="st-add-basis" style={{ height: cell * 0.8 }}><MenuButton label="Add a picture" icon={Plus} text items={() => [...ADD]} /><span>or drop one here</span></div>}
      </div>
      <datalist id="st-shows">{SHOWS.map(([k, w]) => <option key={k} value={w} />)}</datalist>
      {offer && !v.final && <Offer from={offer} m={m} v={v} />}
    </section>
  )
}

/** Over the middle: who, in which version, and a picture with them. */
export function CastHead() {
  const { view, member, version, onLook } = useCast(), looks = useLooks((s) => s.view), l = looks?.looks.find((x) => x.id === onLook)
  const m = view?.members.find((x) => x.id === member), v = versionOf(m, version), clay = clayOf(m, useMemberClay((s) => s.on))
  if (l) return <LookHead l={l} />
  if (!m || !v) return null
  return <><b className="st-cast-name">{m.name}</b>
    <div className="segmented st-side-switch" role="group" aria-label="what of them shows">{([['studio.cast.pictures', 'Pictures', !clay], ['studio.cast.clay', 'Clay', clay]] as const).map(([id, label, on]) =>
      <button key={id} type="button" className={on ? 'active' : ''} aria-pressed={on} onClick={() => { if (!on) runCommand(id) }}>{label}</button>)}</div>
    <MenuButton label={`Version: ${v.label}`} items={() => [...versionItems(), sep, { cmd: 'studio.cast.version.mean' }]} /><CommandButton id="studio.cast.version.new" text label="New version" />
    {v.id !== m.current && <CommandButton id="studio.cast.version.mean" text label={`@${m.name} means this one`} />}<span className="spacer" /><CommandButton id="studio.cast.use" text label={`Make a picture with ${m.name}`} /></>
}

export function Cast() {
  const { view, error, member, version, onLook } = useCast(), cell = useStudio((s) => s.cell), looks = useLooks((s) => s.view), l = looks?.looks.find((x) => x.id === onLook), on = useMemberClay((s) => s.on)
  if (!view) return <div className="st-cast"><div className="st-empty">{error ?? ''}</div></div>
  const ms = inOrder(view.members), m = view.members.find((x) => x.id === member), v = versionOf(m, version)
  return (
    <div className="st-cast">
      <List ms={ms} member={l ? null : member} />
      {!l && v && clayOf(m, on) ? <Suspense fallback={<div className="st-empty">Opening their clay …</div>}><ClayMiddle m={m} v={v} /></Suspense> : <div className="st-cast-one">
        {l ? <LookPage key={l.id} l={l} /> : m && v ? <><SideBySide m={m} v={v} /><BasisRow key={`${m.id}/${v.id}`} m={m} v={v} /><MemberClay m={m} v={v} cell={cell} /></>
          : <div className="st-empty">Nobody is in the cast yet. Start with a <button className="quiet" onClick={() => runCommand('studio.cast.new.character')}>new character</button>, or right-click a picture in the <button className="quiet" onClick={() => runCommand('studio.sketches')}>Sketches</button> and add it to the cast.</div>}
      </div>}
    </div>
  )
}

/** At the Cast's right: the words about them, or the form that was opened over them. */
export function CastSide() {
  const form = useRedo((s) => s.form), onLook = useCast((s) => s.onLook), looks = useLooks((s) => s.view), l = looks?.looks.find((x) => x.id === onLook), on = useMemberClay((s) => s.on)
  const m = useCast((s) => s.view?.members.find((x) => x.id === s.member)), v = versionOf(m, useCast((s) => s.version))
  useEffect(() => () => { if (useRedo.getState().form) openForm(null) }, [])
  const info = useStudio((s) => s.column === 'info'), words = useMemberClay((s) => s.words)
  if (form && !l) return <div className="st-panel">{form === 'redo' ? <RedoForm /> : <FindForm />}</div>
  if (!l && (!m || !v)) return <MemberPanel />
  const parts = !l && clayOf(m, on), now = info ? 'info' : parts && !words ? 'parts' : 'words'
  return <>
    <Tabs tabs={[['words', 'words'], ...(parts ? [['parts', 'parts'] as ['parts', string]] : []), ['info', 'info']]} now={now} pick={(t) => { useStudio.setState({ column: t === 'info' ? 'info' : 'about' }); if (t !== 'info') useMemberClay.setState({ words: t === 'words' }) }} />
    {now === 'info' ? <CastInfo clay={parts} /> : l ? <LookPanel key={l.id} l={l} /> : now === 'parts' ? <Suspense fallback={null}><ClaySide key={`${m!.id}/${v!.id}`} m={m!} v={v!} /></Suspense> : <MemberPanel />}</>
}
/** How the picture that was clicked last was made; while their clay shows, what the open part is made of. */
function CastInfo({ clay }: { clay: boolean }) {
  useCast((s) => s.tiles); useCast((s) => s.pick); useBoard((s) => s.view); useMemberClay((s) => s.part); useStory((s) => s.profiles)
  const c = clay ? clayed() : null, part = c && partNow(c.p.cls, c.v), one = clay ? null : picture(), of = c && part ? thingsOf([part], c.v) : []      // nothing of its own: whatever was made for them
  return <InfoPanel things={of.length ? of : c ? thingsOf(PARTS[c.p.cls].map((x) => x.id), c.v) : one ? [{ id: one, label: '' }] : []} none={clay ? 'Nothing was made of clay yet.' : 'Click a picture to see how it was made.'} />
}

// ---- the words --------------------------------------------------------------------------------------------------------------------------
const LOOKS: Record<Member['cls'], string> = { character: 'the face, the hair, the build', prop: 'what it is made of, its shape, its age', place: 'what is there, the light, the weather' }
const wordsOf = (v: MemberVersion): boolean => !!(v.appearance.trim() || v.outfit.trim() || v.marks.trim() || v.colours.length)
export function MemberPanel() {
  const { view, member, version } = useCast()
  const voices = useStory((s) => s.voices), loaded = useStory((s) => s.profilesLoaded)
  useEffect(() => { if (!loaded) void useStory.getState().loadProfiles() }, [loaded])                 // the voices come with today's cast
  const m = view?.members.find((x) => x.id === member), v = versionOf(m, version)
  if (!m || !v) return <div className="st-panel st-none">{view && !view.members.length ? '' : 'Pick somebody.'}</div>
  const cast = useCast.getState(), write = (p: VersionWords) => void cast.write(m.id, {}, { id: v.id, ...p })
  const colour = (i: number, p: Partial<MemberVersion['colours'][number]>) => write({ colours: v.colours.map((c, n) => (n === i ? { ...c, ...p } : c)) })
  const off = v.final
  return (
    <div className="st-panel" data-testid="member-panel" key={`${m.id}/${v.id}`}>
      <h3>{m.name}</h3>
      {!wordsOf(v) && <p className="st-facts">Nothing is written about {m.name} yet.</p>}
      <label htmlFor="st-m-name">Name</label>
      <input type="text" id="st-m-name" value={m.name} maxLength={120} onChange={(e) => void cast.write(m.id, { name: e.target.value })} />
      <label htmlFor="st-m-kind">Kind</label>
      <select id="st-m-kind" value={m.cls} onChange={(e) => void cast.write(m.id, { cls: e.target.value as Member['cls'] }, undefined, true)}>{(['character', 'prop', 'place'] as const).map((c) => <option key={c} value={c}>{KIND[c]}</option>)}</select>
      <label htmlFor="st-m-label">This version</label>
      <input type="text" id="st-m-label" value={v.label === v.id ? '' : v.label} maxLength={40} placeholder={`${v.id} — raincoat, older, at night …`} onChange={(e) => write({ label: e.target.value })} />
      <label htmlFor="st-m-look">Looks like</label>
      <textarea id="st-m-look" rows={3} value={v.appearance} maxLength={1000} disabled={off} placeholder={LOOKS[m.cls]} onChange={(e) => write({ appearance: e.target.value })} />
      {m.cls === 'character' && <><label htmlFor="st-m-wears">Wears</label><textarea id="st-m-wears" rows={2} value={v.outfit} maxLength={400} disabled={off} onChange={(e) => write({ outfit: e.target.value })} /></>}
      <label>Colours</label>
      {v.colours.map((c, i) => <div key={i} className="st-colour"><input type="color" value={c.hex || '#888888'} disabled={off} aria-label={`colour ${i + 1}`} title={c.hex ? undefined : 'pick the colour: it is not used until then'} className={c.hex ? undefined : 'unset'} onChange={(e) => colour(i, { hex: e.target.value.toUpperCase() })} />
        <input type="text" value={c.object} maxLength={80} disabled={off} placeholder="of what" aria-label={`colour ${i + 1}: of what`} onChange={(e) => colour(i, { object: e.target.value })} />
        {!off && <button className="quiet" title="Remove the colour" aria-label={`remove colour ${i + 1}`} onClick={() => write({ colours: v.colours.filter((_, n) => n !== i) })}><X size={12} /></button>}</div>)}
      {!off && v.colours.length < 12 && <button className="quiet st-add" onClick={() => write({ colours: [...v.colours, { hex: '', object: '' }] })}><Plus size={12} /> colour</button>}
      <label htmlFor="st-m-marks">Marks <Help text="What makes it this one and no other: a scar, round glasses, a dent in the lid." /></label>
      <input type="text" id="st-m-marks" value={v.marks} maxLength={400} disabled={off} onChange={(e) => write({ marks: e.target.value })} />
      {m.cls === 'prop' && <><label htmlFor="st-m-high">Height</label><span><input id="st-m-high" type="number" min={0.01} max={100} step={0.05} value={v.height_m ?? ''} disabled={off} onChange={(e) => { const n = Number(e.target.value); if (n > 0) write({ height_m: n }) }} /> m</span></>}
      {m.cls === 'character' && <><label htmlFor="st-m-voice">Voice</label><select id="st-m-voice" value={m.voice_id ?? ''} onChange={(e) => void cast.write(m.id, { voice_id: e.target.value || null }, undefined, true)}><option value="">none</option>{voices.map((x) => <option key={x.id} value={x.id}>{voiceLabel(x)}</option>)}</select></>}
      {v.words && <details className="st-as-sent"><summary>As the models get it</summary><p className="st-words">{v.words}</p></details>}
      <label>Next, when you need it</label>
      <div className="st-col"><CommandButton id="studio.angle" text label="Another angle of the picked picture…" /><CommandButton id="studio.changeWords" text label="Change the picked picture by words" />
        <CommandButton id="studio.cast.clay" text label={m.cls === 'place' ? 'Its clay: set, all round, sky' : m.cls === 'prop' ? 'Its clay: the 3D model' : 'Their clay: 3D body, skeleton, poses'} /><CommandButton id="studio.cast.today" text label={m.cls === 'character' ? 'Voice, mouth, LoRA (in today’s loom2)' : 'All the rest (in today’s loom2)'} /></div>
    </div>
  )
}

/** An open basis picture: whose it is, what it shows, and the others to go to. */
export function BasisPanel({ id, of }: { id: string; of: { member: string; version: string } }) {
  const view = useCast((s) => s.view), board = useBoard((s) => s.view)
  const m = view?.members.find((x) => x.id === of.member), v = versionOf(m, of.version), b = v?.basis.find((x) => x.asset_id === id)
  if (!m || !v || !b) return <div className="st-panel st-none">{view ? 'It is no longer in a basis.' : ''}</div>
  return (
    <div className="st-panel" data-testid="basis-panel">
      <h3>{showsWords(b.shows) || 'A basis picture'} · {m.name}{m.versions.length > 1 ? `, ${v.label}` : ''}</h3>
      <p className="st-facts">{[b.w && b.h ? `${b.w} × ${b.h}` : '', from(b, board)].filter(Boolean).join(' · ')}</p>
      <p className="st-facts">Save puts the changed picture in its place, and the keyframes made from the old one are marked.</p>
      {v.basis.length > 1 && <><label>The others</label><div className="st-its">{v.basis.filter((x) => x.asset_id !== id && x.state === 'here').map((x) => <button key={x.asset_id} title={showsWords(x.shows) || 'Open'} onClick={() => void openPicture(x.asset_id, null, of)}><img src={api.thumbUrl(x.asset_id, 256)} alt={showsWords(x.shows)} /></button>)}</div></>}
      <div className="st-col">{['studio.changeWords', 'studio.angle', 'studio.basis'].map((c) => <CommandButton key={c} id={c} text />)}</div>
    </div>
  )
}
