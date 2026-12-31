// proto05 wave 3 (D300, step 3d): a place's clay in the Cast — its set, the picture all round, its sky. In the middle the picture of the open
// part (the set drawn over it, the strip that is dragged round) or the place in 3D; at the right each part's tools, each with its settings
// beside its button. The forms are today's, with the new version's words (frame/say.ts); nothing here starts more than what its button names.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api, http, unwrap } from '../api/client'
import type { Profile } from '../api/types'
import { CommandButton } from '../frame/CommandButton'
import { showMenu } from '../frame/ContextMenu'
import { assetIds, onlyAssets, useDropTarget } from '../frame/drag'
import { Eye } from '../frame/PictureViewer'
import { onRecords } from '../store/records'
import { useSession } from '../store/session'
import { SkyForm } from '../suites/stage/GroundFields'
import { BlockRows, FaceRows, SetLayout, SetModel, SetOverlay, SetSurfaces } from '../suites/story/CastSet'
import { MeshRunForm } from '../suites/story/MeshRunForm'
import { PlacePieces } from '../suites/story/PlacePieces'
import { DepthForm, PanoForm, StandForm } from '../suites/story/PlaceRound'
import { PlaceThingsSheet, ThingRows } from '../suites/story/PlaceThingsSheet'
import { allRound, isSkyPicture, panoCaps, panoOf, roundBusy, skyOf, useRound, wrap } from '../suites/story/roundStore'
import { Strip } from '../suites/story/RoundView'
import { autoBake, fillSet, saveSet, setCamera, setStatus, unseenShare, useSetBuilder, type SetEdit } from '../suites/story/setBuilder'
import { SetFitForm, SetPaintForm, SetRack, SetWords } from '../suites/story/SetRunForms'
import { changeSky } from '../suites/story/skyPiece'
import { setBusyFor } from '../suites/story/storyStore'
import { CastList } from './CastOn'
import { useCast, type Member, type MemberVersion } from './castStore'
import { Fold, Going, In3D, PickFrom, SlotRow } from './clayParts'
import { openSlot, roundStands, SLOTS, take, useMemberClay, type Clayed, type PartId, type SlotId } from './memberClay'
import { memberFaceMenu, memberRoundMenu, memberSetMenu, memberSkyMenu } from './menus'

type PlacePart = Extract<PartId, 'set' | 'round' | 'sky'>
const START = ['room', 'corridor', 'street', 'ground'] as const
const Starters = () => <>{START.map((k) => <CommandButton key={k} id={`studio.member.set.${k}`} text />)}</>
const edit = (next: SetEdit) => void saveSet(next)
/** The place has something that stands in 3D. */
const solid = (v: Clayed) => !!v.place_set || !!v.pieces?.length

// ---- the middle ---------------------------------------------------------------------------------------------------------------------------------
/** The pictures made for this place that can stand here: all round ones, and skies. */
function useMadeHere(m: Member, v: MemberVersion, part: PlacePart): string[] {
  const [made, setMade] = useState<{ asset: Parameters<typeof allRound>[0] & Parameters<typeof isSkyPicture>[0] & { id: string } }[]>([])
  useEffect(() => {
    if (part === 'set') return
    let live = true
    const read = () => void unwrap(http.GET('/story/profiles/{pid}/versions/{vid}/bin', { params: { path: { pid: m.id, vid: v.id } } })).then((b) => { if (live) setMade(b.items as typeof made) }).catch(() => undefined)
    read()
    const off = onRecords('studio.place.made', ['asset.created', 'asset.updated', 'asset.deleted', 'group.changed', 'resync'], read)
    return () => { live = false; off() }
  }, [m.id, v.id, part])
  return made.filter((x) => allRound(x.asset) || (part === 'sky' && isSkyPicture(x.asset))).map((x) => x.asset.id)
}
/** The picture of the part, large: another one is dropped on it. */
function Dropped({ id, v, className, children }: { id: SlotId; v: Clayed; className: string; children: ReactNode }) {
  const { ref, over } = useDropTarget((p) => onlyAssets(p) && v.state === 'open', (p) => void take(id, assetIds(p)[0]), () => ({ ok: true, label: SLOTS[id].label })), pic = SLOTS[id].get(v)
  return <div ref={ref} className={`st-place-pic has-eye ${className}${over ? ' over' : ''}`} data-large={id}>{children}{pic && <Eye id={pic} edit={() => openSlot(id)} />}</div>
}
function Picture({ part, v }: { part: PlacePart; v: Clayed }) {
  const ps = v.place_set ?? null, pano = panoOf(v, useSession((s) => s.capabilities)), pic = part === 'set' ? ps?.sources[0]?.asset_id ?? SLOTS.set.get(v) : SLOTS[part].get(v)
  if (!pic) return null
  if (part === 'set') return <Dropped id="set" v={v} className="st-whole"><SetOverlay key={pic} pic={pic} ps={ps} cam={setCamera(ps)} assumed={ps?.sources[0]?.assumed ?? []} onEdit={edit} menu={memberSetMenu} /></Dropped>
  if (part === 'round') return <Dropped id="round" v={v} className="st-round"><div className="st-strip-of" onContextMenu={(e) => showMenu(e, memberRoundMenu())}>
    <Strip key={pic} asset={pic} band={{ at: pano!.seam.band_at_deg, deg: (pano!.seam.band_px / pano!.seam.width) * 360 }} /></div></Dropped>
  return <Dropped id="sky" v={v} className="st-whole"><img src={api.thumbUrl(pic, 1024)} alt="the picture of the sky" draggable={false} onContextMenu={(e) => showMenu(e, memberSkyMenu())} /></Dropped>
}
function Nothing({ part, name }: { part: PlacePart; name: string }) {
  useSession((s) => s.jobs)                                                                         // what cannot be used while something is made can be used after it
  const buttons = <div className="st-row st-begin"><CommandButton id={`studio.slot.${part}.choose`} text label="Choose a picture" />{part !== 'round' && <CommandButton id={`studio.slot.${part}.make`} text label="Make one" />}</div>
  if (part === 'set') return <div className="st-empty">The set of {name} is built from a picture of the place, empty, from eye level.{buttons}<p>Or it is laid out of blocks, without a picture:</p><div className="st-row st-begin"><Starters /></div></div>
  if (part === 'round') return <div className="st-empty">There is no picture all round {name} yet. At the right it is painted from words, or round a photograph.{buttons}</div>
  return <div className="st-empty">{name} has no sky yet. A wide picture does, or one all round.{buttons}</div>
}

let turned: string | null = null                                                                    // whose picture all round the strip was dragged for
export function PlaceMiddle({ m, v, c, part }: { m: Member; v: MemberVersion; c: Clayed; part: PlacePart }) {
  useEffect(() => { const now = `${m.id}/${v.id}`; if (turned && turned !== now) useRound.setState({ view: 'picture', heading: 0 }); turned = now }, [m.id, v.id])
  const view = useRound((s) => s.view), asking = useMemberClay((s) => s.asking), here = useMadeHere(m, v, part), stands = solid(c)
  const pic = !!((part === 'set' && c.place_set?.sources[0]?.asset_id) || SLOTS[part].get(c)), in3d = stands && (view === 'look' || (part === 'set' && !pic))
  const at = (['set', 'round', 'photo', 'sky'] as const).map((id) => SLOTS[id].get(c) ?? '').join(), had = useRef(at)
  useEffect(() => { if (had.current !== at) { had.current = at; useMemberClay.setState({ asking: null }) } }, [at])    // the one that was asked for is there, chosen or made
  const views = (pic || in3d) && <div className="segmented" role="group" aria-label="the picture, or the place in 3D">
    <button type="button" className={in3d ? '' : 'active'} aria-pressed={!in3d} disabled={!pic && part === 'set'} title={pic || part !== 'set' ? undefined : 'The set has no picture'} onClick={() => useRound.setState({ view: 'picture' })}>Picture</button>
    <button type="button" className={in3d ? 'active' : ''} aria-pressed={in3d} disabled={!stands} title={stands ? undefined : part === 'sky' ? 'Put it on the place first' : part === 'round' ? 'Its depth is read and it is stood in the place first' : 'Build the set first'} onClick={() => useRound.setState({ view: 'look' })}>3D</button></div>
  const round = c.pieces?.find((x) => x.id === panoOf(c, useSession.getState().capabilities)?.piece_id)
  return <>
    {in3d ? <In3D m={m} v={v} clay={JSON.stringify([!!c.place_set, setCamera(c.place_set), round?.transform])} lead={views} from={part === 'round' ? 'round' : 'set'} />
      : <>{views && <div className="st-options st-clay-row">{views}</div>}{pic ? <Picture part={part} v={c} /> : <Nothing part={part} name={m.name} />}</>}
    {asking && (asking === part || (asking === 'photo' && part === 'round')) && <PickFrom v={v} mine={c} here={here} />}
  </>
}

// ---- its parts, at the right -----------------------------------------------------------------------------------------------------------------------
type Of = { p: Profile; v: Clayed }
const Open = ({ v, children }: { v: Clayed; children: ReactNode }) => <fieldset className="st-plain round-form" disabled={v.state !== 'open'}>{children}</fieldset>

function SetSide({ p, v }: Of) {
  const jobs = useSession((s) => s.jobs), baking = useSetBuilder((s) => s.baking), ps = v.place_set ?? null, cam = setCamera(ps), status = setStatus(v, jobs, p.id, baking), missing = ps ? Math.round(100 * unseenShare(ps)) : 0
  const paint = (f: string) => (v.state === 'open' && !setBusyFor(p.id, v.id) && !baking && ps?.faces.some((x) => x.id === f && x.baked_asset_id && (x.bad ?? 0) >= 0.002) ? () => void fillSet([f]) : null)
  const from = !!ps?.sources.length, build = <SetFitForm p={p} v={v}><CommandButton id="studio.member.set.build" className="primary" text label={ps ? 'Build it again' : 'Build it'} /></SetFitForm>
  const pieces = <PlacePieces p={p} v={v} onOpen={(id) => useCast.getState().show(id)} />
  return <>
    <SlotRow id="set" v={v} />
    <p className={`st-facts${status.warn ? ' st-note' : ''}`} data-status>{status.text}</p><Going part="set" p={p} v={v} />
    <Open v={v}>
      {!ps ? build : SLOTS.set.get(v) && <Fold id="build" label={from ? 'Build it from its picture again' : 'Build it from this picture'} help="How the depth of the picture is read. Built again, the set takes the place of the one that stands.">{build}</Fold>}
      {!ps && <div className="st-row"><span className="st-facts">or without a picture:</span><Starters /></div>}
      {ps && cam && <Fold id="kind" label="Kind and sizes" open><div className="place-set place-set-side"><SetLayout ps={ps} cam={cam} onEdit={edit} /></div></Fold>}
      {ps && <Fold id="paint" label={from ? 'What the picture does not show' : 'Paint its faces'} note={from && missing ? `${missing} %` : null} open={!from} help={`${from ? 'Behind things, and beside the edges of the picture. It' : 'Every face'} is painted by itself, as what is written beside it.`}>
        <SetModel ps={ps} onEdit={edit} /><SetPaintForm p={p} v={v}><CommandButton id="studio.member.set.paint" className="primary" text label="Paint it" /></SetPaintForm>
        {ps.faces.some((f) => f.baked_asset_id) && <FaceRows ps={ps} onEdit={edit} paint={paint} menu={(f) => memberFaceMenu(paint(f))} />}<SetWords p={p} v={v} /></Fold>}
      {(ps || !!v.pieces?.length) && <CastList p={p} v={v} />}
      {ps && <SetSurfaces ps={ps} onEdit={edit} name={p.name} />}
      {ps ? <Fold id="more" label="Blocks, pieces, things that move" open={!!ps.blocks}><BlockRows ps={ps} onEdit={edit} />{pieces}<ThingRows pid={p.id} vid={v.id} ps={ps} />
        {ps.things.length > 0 && <Fold id="models" label="How their 3D models are made"><MeshRunForm p={p} v={v} kept testId="things-mesh-form" /></Fold>}</Fold> : pieces}
      <SetRack p={p} v={v} />
      {ps && <div className="st-row">{from && <CommandButton id="studio.member.set.cast" text label="Cast its picture again" />}<CommandButton id="studio.member.set.clear" text /></div>}
    </Open>
    <PlaceThingsSheet /></>
}
function RoundSide({ p, v }: Of) {
  const caps = useSession((s) => s.capabilities), jobs = useSession((s) => s.jobs), heading = useRound((s) => s.heading), pano = panoOf(v, caps)
  if (!pano || !panoCaps(caps)) return <><SlotRow id="round" v={v} /><p className="st-facts">No model here makes a picture all round.</p></>
  const pic = pano.picture_asset_id, old = !!pano.relief_asset_id && pano.relief_from !== pic, stands = roundStands(v), busy = roundBusy(jobs, p.id, v.id), read = !!pano.relief_asset_id && !old, one = { p, v, pano }
  return <>
    <SlotRow id="round" v={v} /><Going part="round" p={p} v={v} />
    <Open v={v}>
      <Fold id="words" label="Make it from words" open={!pic} help="The whole circle, painted from words. What comes out is a new picture beside the others."><PanoForm {...one} step="words"><CommandButton id="studio.member.round.words" className="primary" text label="Make it" /></PanoForm></Fold>
      <Fold id="around" label="Paint round a photograph" note={pano.photo_asset_id ? null : 'none chosen'} help="The photograph is laid into the circle as its camera saw it, and the rest is painted round it. How wide its lens saw says how much of the circle it takes: too wide, and the place comes out warped at the edges.">
        <SlotRow id="photo" v={v} /><div className="st-row"><CommandButton id="studio.member.round.lens" text label={busy.includes('lens') ? 'Reading its lens …' : undefined} /></div>
        <PanoForm {...one} step="around"><CommandButton id="studio.member.round.around" className="primary" text /></PanoForm></Fold>
      {pic && <Fold id="seam" label="Paint a band again" help="A band of the picture, painted again from what stands on either side of it: where its two ends do not meet (180°), or anywhere else. Drag the picture until the fault is on the line, take the middle, and write what runs through it.">
        <div className="st-row"><CommandButton id="studio.member.round.band" text label={`Take the middle (${heading}°)`} /></div><PanoForm {...one} step="seam"><CommandButton id="studio.member.round.seam" className="primary" text /></PanoForm></Fold>}
      {pic && <Fold id="turn" label="Turn it, or work on it" help="What is dragged to the line becomes the middle of a new picture; nothing is painted. Opened, it has every tool of a picture; saved, it stands here again.">
        <div className="st-row"><label htmlFor="st-round-mid">Its middle</label><input id="st-round-mid" type="number" key={heading} defaultValue={heading} min={-180} max={180} step={1} onBlur={(e) => { const x = Number(e.target.value); if (Number.isFinite(x)) useRound.setState({ heading: wrap(x) }) }}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /> °</div>
        <div className="st-row"><CommandButton id="studio.member.round.turn" text /><CommandButton id="studio.slot.round.open" text label="Open the picture" /></div></Fold>}
      {pic && <Fold id="depth" label="Read its depth" note={busy.includes('depth') ? null : old ? 'read from another picture' : read ? 'read' : null} open={!read} help="How far everything stands from the middle, made into a surface with the picture on it. It is one picture’s depth: good to look about in and to take a step or two; behind what stands there it stretches.">
        <DepthForm {...one}><CommandButton id="studio.member.round.depth" className="primary" text /></DepthForm></Fold>}
      {pano.relief_asset_id && <Fold id="stand" label="Stand it in the place" note={old ? 'its picture has changed' : stands ? 'standing' : null} open={read && !stands} help="The surface becomes one of the pieces of the place, sized by the eye height. Stood again, the same piece is moved.">
        <StandForm {...one}><CommandButton id="studio.member.round.stand" className="primary" text label={stands ? 'Stand it again' : undefined} /></StandForm></Fold>}
    </Open></>
}
function SkySide({ p, v }: Of) {
  useSession((s) => s.jobs)
  const caps = useSession((s) => s.capabilities), pano = panoOf(v, caps), sky = skyOf(v), worn = sky?.sky && sky.sky.asset_id === pano?.sky_asset_id ? sky.sky.kind : null
  return <>
    <SlotRow id="sky" v={v} /><Going part="sky" p={p} v={v} />
    <Open v={v}>
      {pano && panoCaps(caps) ? <Fold id="sky" label="Make one all round" open={!pano.sky_asset_id} help="A sky painted from words as a picture all round. Where its two ends meet can show; the band there can be painted again.">
        <PanoForm p={p} v={v} pano={pano} step="sky"><CommandButton id="studio.member.sky.make" className="primary" text label="Make it" /></PanoForm></Fold> : <p className="st-facts">No model here makes a picture all round. A wide one does as well.</p>}
      {pano?.sky_asset_id && <div className="st-row"><CommandButton id="studio.member.sky.dome" text active={worn === 'dome'} /><CommandButton id="studio.member.sky.band" text active={worn === 'band'} /><CommandButton id="studio.member.sky.ends" text /></div>}
      {sky?.sky && <><SkyForm sky={sky.sky} turn={sky.transform.rot[1]} onSky={(x) => void changeSky(p.id, v.id, (o) => ({ ...o, sky: { ...o.sky!, ...x } }))}
        onTurn={(deg) => void changeSky(p.id, v.id, (o) => ({ ...o, transform: { ...o.transform, rot: [0, deg, 0] } }))} pickLabel={`${p.name}: the sky`} /><div className="st-row"><CommandButton id="studio.member.sky.off" text /></div></>}
    </Open></>
}
export const PlaceInside = ({ part, p, v }: Of & { part: PlacePart }) => (part === 'set' ? <SetSide p={p} v={v} /> : part === 'round' ? <RoundSide p={p} v={v} /> : <SkySide p={p} v={v} />)
/** A set whose picture is not on its faces yet gets it there, whichever part is open; nothing is painted. */
export function useCastOn(p: Profile | undefined, v: Clayed | undefined): void {
  const ps = p?.cls === 'place' ? v?.place_set : null
  useEffect(() => { if (ps) autoBake(p!.id, v!.id, ps) }, [ps, p, v])
}
