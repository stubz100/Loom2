// proto05 wave 3 (D300, 03 §2.4): a keyframe's own clay in the middle — today's 3D view with the room's tools at the left, its camera in the
// row above, and at the right the keyframe, what is picked, everything in it, and what can be added. Loaded with the first clay shown.
import { Box, Camera, Eye, EyeOff, Lock, LockOpen, MapPin, Package, PersonStanding, UserRound, Video, X } from 'lucide-react'
import { useEffect } from 'react'
import { create } from 'zustand'
import { api } from '../api/client'
import type { StageObject } from '../api/types'
import { CommandButton, CommandRow, MenuButton } from '../frame/CommandButton'
import { runCommand } from '../frame/commands'
import { showMenu } from '../frame/ContextMenu'
import { Help } from '../frame/Help'
import { PresetIcons, type PresetIcon } from '../frame/PresetIcons'
import { settleSuite } from '../frame/router'
import { askText, useSession } from '../store/session'
import { addProp } from '../suites/stage/FigureBinding'
import { AmbientControl } from '../suites/stage/LightControls'
import { NumField } from '../suites/stage/NumField'
import { holdItems, landAt, yawAt } from '../suites/stage/stageCommands'
import { kindWord, libraryItems, PosesTab, SelectionInspector, useStageLoad, Viewport, type ViewOwn } from '../suites/stage/StageParts'
import { useStage } from '../suites/stage/stageStore'
import { profilesForMentions, useStory } from '../suites/story/storyStore'
import { Beside } from './Beside'
import { CastOn } from './CastOn'
import { BoardStrip } from './Board'
import { keyframeOf, useBoard, type Keyframe } from './boardStore'
import { memberPicture } from './castActions'
import { inOrder, memberOf, useCast, versionOf } from './castStore'
import { clayNow, hasClay, look as drawAgain } from './clay'
import { ClayWays } from './ClayWays'
import { Side } from './KeyframePanel'
import { clayCameraMenu, clayFloorMenu, clayHands, clayPoses, clayThingMenu, giveReasons } from './menus'
import { framedBox, hold, letGo, useOwnClay } from './ownClay'
import { PictureHead } from './PictureHead'
import { poseItems } from './readPeople'
import { boardAspect } from './studioCommands'
import { useStudio, type ClayTab } from './studioStore'
import { useWall } from './wallStore'

const stage = () => useStage.getState()
clayHands.items = () => holdItems('nobody stands here yet')
clayPoses.items = poseItems
giveReasons()
const LENSES = [24, 35, 50, 85]

/** The keyframe's picture over what the clay's camera sees: the part its framing shows, faded, or up to a line. */
function Laid({ k }: { k: Keyframe }) {
  const both = useStudio((s) => s.both), p = useBoard((s) => s.view?.pictures[k.picture]), aspect = boardAspect()
  if (!p?.w || !p.h) return null
  const b = framedBox(k.framing, p.w, p.h, aspect), pc = (n: number) => `${n}%`
  return <div className="st-laid" data-testid="picture-over-clay" style={{ background: k.framing.bars, ...(both.how === 'fade' ? { opacity: both.at } : { clipPath: `inset(0 ${pc((1 - both.at) * 100)} 0 0)` }) }}>
    <img src={api.thumbUrl(k.picture, 1024)} alt="" draggable={false} style={{ left: pc(b.left), top: pc(b.top), width: pc(b.width), height: pc(b.height) }} /></div>
}

/** The row over the clay: how the picture lies over it, its camera, and what can be made from it. */
function Row({ ready }: { ready: boolean }) {
  const side = useStudio((s) => s.side), both = useStudio((s) => s.both), steer = useOwnClay((s) => s.steer), view = useStage((s) => s.view), doc = useStage((s) => s.current), guides = useStage((s) => s.guides)
  const cam = doc?.cameras.find((c) => c.id === doc.active_camera) ?? doc?.cameras[0], through = view === 'camera'
  if (!ready || !cam) return <div className="st-options st-clay-row" />
  return (
    <div className="st-options st-clay-row">
      {side === 'both' && <><div className="segmented" role="group" aria-label="how the picture lies over it">{([['fade', 'Faded'], ['split', 'Split']] as const).map(([h, l]) => <button key={h} type="button" className={both.how === h ? 'active' : ''} aria-pressed={both.how === h} onClick={() => useStudio.setState({ both: { ...both, how: h } })}>{l}</button>)}</div>
        <input type="range" min={0} max={1} step={0.01} value={both.at} aria-label={both.how === 'fade' ? 'how much of the picture shows' : 'up to where the picture shows'} onChange={(e) => useStudio.setState({ both: { ...both, at: Number(e.target.value) } })} /></>}
      <div className="segmented" role="group" aria-label="looked at"><button type="button" className={through ? 'active' : ''} aria-pressed={through} title="As the picture sees it (0)" onClick={() => { if (!through) runCommand('stage.view.camera') }}>Through the camera</button>
        <button type="button" className={through ? '' : 'active'} aria-pressed={!through} title="From anywhere; the camera stays where it is (0)" onClick={() => { if (through) runCommand('stage.view.free') }}>Freely</button></div>
      {doc!.cameras.length > 1 && <select aria-label="camera" value={cam.id} onChange={(e) => stage().selectCamera(e.target.value)}>{doc!.cameras.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
      <span className="st-lens">lens {LENSES.map((f) => <button key={f} type="button" className={`quiet${cam.focal_mm === f ? ' active' : ''}`} onClick={() => stage().updateCamera(cam.id, { focal_mm: f })}>{f}</button>)}
        <NumField label="lens in mm" min={8} max={400} step={1} digits={1} value={cam.focal_mm} onCommit={(v) => stage().updateCamera(cam.id, { focal_mm: Math.max(8, Math.min(400, v)) })} /> mm</span>
      <CommandButton id="studio.ownClay.steer" active={steer} text label="Move the camera" />{!through && <CommandButton id="stage.camera.setFromView" label="The camera goes where you look from" />}<CommandButton id="stage.guides" active={guides} label="Thirds and middle" />
      <span className="spacer" />
      <CommandButton id="studio.ownClay.draw" text /><CommandButton id="studio.ownClay.begin" /><CommandButton id="studio.ownClay.remove" />
    </div>)
}

/** What was guessed or left out when the clay was begun, until it is closed. */
function Note({ k }: { k: Keyframe }) {
  const n = useOwnClay((s) => s.note)
  if (!n || n.keyframe !== k.id) return null
  const of = (why: string) => n.left_out.filter((x) => x.why === why).map((x) => x.name).join(', ')
  const parts = [n.guessed.length && `${n.guessed.join(', ')}: the picture’s edge cuts them off, so how far away they stand is a guess by their width.`, of('outline') && `Not placed, they have no outline yet: ${of('outline')}.`,
    of('model') && `Not placed, there is no 3D model yet: ${of('model')}.`, of('height') && `Not placed, their height is not known yet: ${of('height')}.`].filter(Boolean)
  return <div className="st-clay-note" role="status" data-testid="clay-note"><div>{parts.map((x) => <p key={x as string}>{x}</p>)}</div><button className="quiet" aria-label="close" onClick={() => useOwnClay.setState({ note: null })}><X size={12} /></button></div>
}

const TOOLS: [string, string, string][] = [['select', 'stage.tool.select', 'Pick'], ['move', 'stage.tool.move', 'Move'], ['rotate', 'stage.tool.rotate', 'Turn'], ['scale', 'stage.tool.scale', 'Size']]
const PENS: [string, string, string][] = [['draw', 'stage.tool.draw', 'Draw over it by hand'], ['erase', 'stage.tool.erase', 'Rub out what was drawn']]
function Tools() {
  const tool = useStage((s) => s.tool), snap = useStage((s) => s.snap), posing = useStage((s) => s.posing)
  const row = ([t, id, label]: [string, string, string]) => <CommandButton key={id} id={id} label={label} active={tool === t && !posing} />
  useStage((s) => s.selected)
  return <div className="st-clay-tools">{TOOLS.map(row)}<CommandButton id="stage.snap" label="In steps" active={snap} /><i /><CommandButton id="stage.pose.mode" label="Pose somebody" active={posing} /><i />{PENS.map(row)}<i /><CommandButton id="stage.undo" /><CommandButton id="stage.redo" /></div>
}

/** What is picked: everything about it, and of somebody their pose. */
function Picked() {
  const o = useStage((s) => s.object(s.selected)), cam = useStage((s) => s.selectedCamera)
  if (!o && !cam) return <div className="st-panel st-none">Pick somebody or something in the clay.</div>
  const place = o?.kind === 'set' && memberOf(o.profile_id)?.cls === 'place'
  return <div className="st-clay-props">{place && <CastOn key={o.id} o={o} />}<SelectionInspector />{o?.kind === 'mannequin' && <><div className="st-col"><MenuButton label="Pose from the picture" icon={PersonStanding} text items={poseItems} /></div><PosesTab /></>}{o?.profile_id && <div className="st-col"><CommandButton id="studio.ownClay.member" text /></div>}</div>
}
function Thing({ o, on, also }: { o: StageObject; on: boolean; also: boolean }) {
  const rename = () => void askText({ title: 'Rename', initial: o.name, okLabel: 'Rename' }).then((n) => { if (n?.trim()) stage().updateObject(o.id, { name: n.trim() }) })
  return <div className={`st-in-row${on ? ' active' : ''}${also ? ' also' : ''}${o.visible ? '' : ' off'}`} data-id={o.id} onClick={(e) => { if (e.ctrlKey || e.shiftKey) stage().pickAlso(o.id); else stage().select(o.id) }} onDoubleClick={rename}
    onContextMenu={(e) => { e.preventDefault(); stage().select(o.id); showMenu(e, clayThingMenu()) }}><span className="name">{o.name}</span><small>{kindWord(o)}</small>
    <button className="quiet" title={o.visible ? 'Hide it' : 'Show it'} aria-label={`${o.visible ? 'hide' : 'show'} ${o.name}`} onClick={(e) => { e.stopPropagation(); stage().updateObject(o.id, { visible: !o.visible }) }}>{o.visible ? <Eye size={13} /> : <EyeOff size={13} />}</button>
    <button className="quiet" title={o.locked ? 'Let it be moved' : 'Hold it where it is'} aria-label={`${o.locked ? 'unlock' : 'lock'} ${o.name}`} onClick={(e) => { e.stopPropagation(); stage().updateObject(o.id, { locked: !o.locked }) }}>{o.locked ? <Lock size={13} /> : <LockOpen size={13} />}</button></div>
}
function InIt() {
  const doc = useStage((s) => s.current), sel = useStage((s) => s.selected), also = useStage((s) => s.also), cam = useStage((s) => s.selectedCamera)
  if (!doc) return null
  return <div className="st-panel" data-testid="clay-in-it">
    {!doc.objects.length && <p className="st-facts">Nobody and nothing yet: Add, beside this.</p>}
    {doc.objects.map((o) => <Thing key={o.id} o={o} on={o.id === sel} also={also.includes(o.id)} />)}
    <label>Cameras</label>
    {doc.cameras.map((c) => <div key={c.id} className={`st-in-row${cam === c.id ? ' active' : ''}`} data-id={c.id} onClick={() => stage().selectCamera(c.id)} onContextMenu={(e) => { e.preventDefault(); stage().selectCamera(c.id); showMenu(e, clayCameraMenu()) }}><Camera size={13} /><span className="name">{c.name}</span>
      <small>{c.focal_mm} mm{doc.cameras.length > 1 && doc.active_camera === c.id ? ' · the picture’s' : ''}</small><button className="quiet" title="Look through it" aria-label={`look through ${c.name}`} onClick={(e) => { e.stopPropagation(); stage().selectCamera(c.id); stage().setView('camera') }}><Video size={13} /></button></div>)}
    <label>Light</label><AmbientControl label={<>everywhere <Help text="What lies on everything alike, besides the lights that stand in it." /></>} />
  </div>
}

type Source = 'cast' | 'blocks' | 'land' | 'pictures' | 'models' | 'lights'
const SOURCES: [Source, string][] = [['cast', 'Cast'], ['blocks', 'Blocks'], ['land', 'Ground · sky'], ['pictures', 'Pictures'], ['models', '3D models'], ['lights', 'Lights · cameras']]
const useSource = create<{ src: Source }>()(() => ({ src: 'cast' }))
/** What can stand in it: a click puts it on the floor before the camera, a drag where the pointer lets go. */
function Add() {
  const src = useSource((s) => s.src), doc = useStage((s) => s.current), meshes = useStage((s) => s.meshes), templates = useStage((s) => s.templates), profiles = useStory((s) => s.profiles), all = useCast((s) => s.view?.members), board = useBoard((s) => s.view), wall = useWall((s) => s.items)
  if (!doc) return null
  const put = (label: string, group: string, items: PresetIcon[], pick: (id: string) => void) => <PresetIcons label={label} items={items} showText size={58} onPick={pick} drag={group ? (id) => ({ items: [{ kind: 'preset', id: `${group}:${id}` }], label: 'Let go where it should stand' }) : undefined} />
  const cast = inOrder(all ?? []), there = new Set(doc.objects.map((o) => o.profile_id).filter(Boolean))
  const tile = (m: (typeof cast)[number], id: string, icon: React.ReactNode, no: string | null): PresetIcon => ({ id, label: m.name, icon, img: memberPicture(m), disabled: !!no, hint: no ?? (there.has(m.id) && m.cls !== 'prop' ? 'in it already: a click picks them' : 'a click puts them before the camera; or drag') })
  const who = cast.filter((m) => m.cls === 'character').map((m) => tile(m, `char:${m.id}`, <UserRound size={18} />, null))
  const things = cast.filter((m) => m.cls === 'prop').map((m) => tile(m, m.id, <Package size={18} />, profiles.find((p) => p.id === m.id)?.versions.find((v) => v.id === m.current)?.model_asset_id ? null : 'no 3D model yet'))
  const places = cast.filter((m) => m.cls === 'place').map((m) => tile(m, `place:${m.id}`, <MapPin size={18} />, hasClay(m, versionOf(m)) ? null : 'no set yet'))
  const here = landAt, models = libraryItems(doc, profiles, meshes, templates).meshItems.map((x) => ({ ...x, icon: <Box size={18} />, hint: 'a click puts it before the camera; or drag' }))
  const pics: PresetIcon[] = [...new Set([...(board?.keyframes.map((k) => k.picture) ?? []), ...wall.map((i) => i.asset.id)])].slice(0, 60).map((id, i) => ({ id, label: board?.keyframes[i]?.picture === id ? `Keyframe ${i + 1}` : 'Sketch', icon: <Box size={18} />, img: api.thumbUrl(id, 256), hint: 'it stands up and faces the camera' }))
  return <div className="st-panel st-clay-add" data-testid="clay-add">
    <div className="st-sources" role="group" aria-label="what to add">{SOURCES.map(([k, l]) => <button key={k} type="button" className={src === k ? 'active' : ''} aria-pressed={src === k} data-source={k} onClick={() => useSource.setState({ src: k })}>{l}</button>)}</div>
    {src === 'cast' && <>{!cast.length && <p className="st-facts">Nobody is in the cast yet.</p>}
      {who.length > 0 && <><label>Characters</label>{put('characters', 'figures', who, (id) => { const p = here(); stage().placeCharacter(id.slice(5), p, yawAt(p)) })}</>}
      {things.length > 0 && <><label>Props</label>{put('props', 'props', things, (id) => addProp(id, here()))}</>}
      {places.length > 0 && <><label>Places</label>{put('places', 'places', places, (id) => void stage().placePlace(id.slice(6)))}</>}</>}
    {src === 'blocks' && put('blocks', 'blocks', [{ id: 'block', label: 'Block', icon: <Box size={18} />, hint: 'a grey box, a metre each way; its sizes are in picked' }], () => runCommand('stage.add.prop.block'))}
    {src === 'land' && <div className="st-col"><CommandButton id="stage.add.ground" text label="Ground" /><CommandButton id="stage.add.sky" text label="Sky" /><CommandButton id="stage.add.scatter" text label="Many of one thing" /></div>}
    {src === 'pictures' && <>{put('pictures', '', pics, (id) => stage().addObject('plane', null, here(), id))}<div className="st-col"><CommandButton id="studio.drawer" text label="From the Bin" /></div><p className="st-facts">Drag one from the Bin into the clay.</p></>}
    {src === 'models' && (models.length ? put('3D models', 'meshes', models, (id) => stage().addObject('mesh', null, here(), id)) : <p className="st-facts">There are no 3D models yet.</p>)}
    {src === 'lights' && <div className="st-col"><CommandButton id="stage.add.light" text label="Light" /><CommandButton id="stage.camera.add" text label="Another camera" /></div>}
    <label>What is picked</label><CommandRow ids={['stage.object.toSurface', 'stage.object.duplicate', 'stage.object.repeat', 'gap', 'stage.arrange.align', 'stage.arrange.distribute', 'gap', 'stage.object.delete']} />
  </div>
}

const TABS: [ClayTab, string][] = [['about', 'keyframe'], ['picked', 'picked'], ['in', 'in it'], ['add', 'add']]
export default function ClayView() {
  const kid = useStudio((s) => s.opened?.keyframe), side = useStudio((s) => s.side), tab = useStudio((s) => s.clayTab), beside = useStudio((s) => s.beside), beginning = useStudio((s) => s.beginning), steer = useOwnClay((s) => s.steer), suite = useSession((s) => s.ui.suite)
  useBoard((s) => s.view)
  const k = keyframeOf(kid), id = k?.arrangement ?? null, current = useStage((s) => s.current), view = useStage((s) => s.view), picked = useStage((s) => s.selected ?? s.selectedCamera), rev = useStage((s) => s.current?.revision)
  const ready = !!id && current?.id === id, ways = !!k && (!id || beginning)
  useStageLoad()
  useEffect(() => { profilesForMentions(); return () => void letGo() }, [])
  useEffect(() => { void hold(id) }, [id])
  useEffect(() => { if (suite === 'edit') settleSuite({ suite: 'stage' }) }, [suite])                                                  // a picture that opens behind it takes the keys: the clay's tools have them
  useEffect(() => { if (ready && side === 'both') { if (stage().view === 'free') stage().setView('camera') } }, [ready, side])
  useEffect(() => { if (ready && view === 'free' && useStudio.getState().side === 'both') useStudio.setState({ side: 'clay' }) }, [view]) // eslint-disable-line react-hooks/exhaustive-deps -- only when the view changes
  useEffect(() => { if (picked && useStudio.getState().clayTab === 'about') useStudio.setState({ clayTab: 'picked' }) }, [picked])                       // something picked: what it is, beside it
  useEffect(() => { if (ready && clayNow()?.taken?.stage_id === id) { const h = setTimeout(() => void drawAgain(), 400); return () => clearTimeout(h) } }, [rev, ready, id])   // it stands behind the next picture: drawn as it is now
  const own: ViewOwn = { over: side === 'both' && k ? <Laid k={k} /> : undefined, steer, menu: (on) => (on === 'thing' ? clayThingMenu() : on === 'camera' ? clayCameraMenu() : clayFloorMenu()) }
  return <>
    <aside className="st-tools" aria-label="tools">{ready && !ways && <Tools />}</aside>
    <section className="st-canvas">
      <PictureHead><span className="spacer" /></PictureHead>
      {!ways && <Row ready={ready} />}
      {k && <Note k={k} />}
      <div className="st-stage st-clay" data-testid="own-clay">{!k ? <div className="st-empty">This picture is not on the board.</div> : ways ? <ClayWays k={k} /> : ready ? <Viewport own={own} /> : <div className="st-empty">Opening the clay …</div>}</div>
      <BoardStrip />
    </section>
    <aside className={`st-side${beside || tab !== 'about' ? ' wide' : ''}`}>{beside ? <Beside /> : <>
      <div className="tabs2">{TABS.map(([t, l]) => <button key={t} className={tab === t ? 'active' : ''} disabled={t !== 'about' && (!ready || ways)} onClick={() => useStudio.setState({ clayTab: t })}>{l}</button>)}</div>
      {tab === 'about' || !ready || ways ? <Side /> : tab === 'picked' ? <Picked /> : tab === 'in' ? <InIt /> : <Add />}</>}</aside>
  </>
}
