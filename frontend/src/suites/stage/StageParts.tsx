// P13 / ST1 (D81): the Stage suite's parts (16; StageSuite.ts registers them) — Panel (Library · Outliner · Cameras), Strip (view, guides, frame), the viewport Stage with
// its floating gizmo bar and the framing rectangle, the Inspector (object · camera · stage). Mouse-first (D32): every verb is a
// button or a menu entry; keys are accelerators. Keep-alive (D69): the engine pauses while the suite is hidden and keeps its view. D93 (C8):
// a figure is bound to a Cast character (the Inspector's tiles, "Bind to a character ▸"); the Outliner shows who; the Render tab's deck shows
// which images are a figure's (the preview's `ref_list`) and how each figure is said in the prompt.
// D121 (proto01_animate 26 §5.2): the Clay level is a mode of its own — its column (Shot · Scene · Motion · Camera), its foot (Render passes ▶),
// the viewport with the pose pill; the stage's frame form (`ShotTab`) is Image › From a stage's, the stage clip (`StageClipCard`) Performance's.
import { askPicture } from './surfacePick'
import { thingOf } from './stageStore'
import { GroundFields, SkyFields } from './GroundFields'
import { pieceKind } from './pieces'
import { apartOf, middleOfPlace } from './placePieces'
import { repeatTotal, type RepeatSpec } from './repeat'
import { BlockSurfaces, ModelSurface } from './SurfaceFields'
import { takesCast, useProjection, type Reach } from './project'
import { PaintFold } from './PaintFold'
import { PointRows } from './PointRows'
import { canInsert, pointsOf, toOwn } from './points'
import { FACE_NAME, pictureSurface, type BlockFace } from './surface'
import { saveSetOf } from '../story/setBuilder'
import { ALIGN_NAME, AXIS_NAME, onStep, useArrange, useSnapSteps, type AlignTo, type Axis } from './arrange'
import { strengthItems } from './keyStrength'
import { Pane, Properties, type PropTab } from '../../frame/Properties'
import { DeclLabel } from '../../frame/DeclLabel'
import { Help } from '../../frame/Help'
import { plainly } from '../../frame/say'
import { create } from 'zustand'
import { PresetIcons, type PresetIcon } from '../../frame/PresetIcons'
import { Aperture, ArrowDownToLine, ArrowUpToLine, DiamondPlus, Rows3, Spline, Bookmark, Box, Camera, Clapperboard, Eye, EyeOff, Frame, Layers3, LayoutTemplate, Lock, LockOpen, MapPin, PersonStanding, User, UserRound, Video } from 'lucide-react'
import { PresetPanel } from '../../frame/PresetPanel'
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { loadShellRig } from './shellRig'
import { CommandButton, CommandRow, MenuButton } from '../../frame/CommandButton'
import { useMakeFor } from '../../store/origin'
import { useStory } from '../story/storyStore'
import { handleKeyFor, handleKeysAt, markUsed, runCommand, sep, type MenuItem } from '../../frame/commands'
import { inField, primaryInField } from '../../frame/fieldKeys'
import { showMenu } from '../../frame/ContextMenu'
import { navigate } from '../../frame/router'
import { ModelCards } from '../../frame/ModelCards'
import { onlyAssets, useDropTarget } from '../../frame/drag'
import { shotRefDrop } from '../../frame/dropRules'
import { api } from '../../api/client'
import { DEV_HOOKS } from '../../devHooks'
import { addProp, BoundTag, FigureCharacter, MeshProp, propTiles } from './FigureBinding'
import { AmbientControl, LightControls } from './LightControls'
import { MotionLibrary } from './motion/MotionLibrary'
import { FINGER_LABEL, HAND_PRESETS, type HandPreset } from './detailed'
import { useStageActive } from '../../frame/stageKeep'
import { steered, type Steer } from './steer'
import { askConfirm, askText, useSession } from '../../store/session'
import { scatterEntity, sketchOf } from './stageStore'
import { hasStrokes, keyAt, SKETCH_COLOUR } from './sketch'
import { BenchChip } from './ShotStepper'
import { presetDrop } from './placement'
import { useMotion } from './motion/motionStore'
import { clipDrop, correctionWords } from './corrections'
import type { DragPayload } from '../../frame/drag'
import { AnimColumn, Sec } from '../animate/column'
import type { StageCamera, StageDoc, StageObject } from '../../api/types'
import { groupOf, inFinal } from './finalShot'
import { barFrames, barLabel, barOf, barRow, barWords, isOwn, partsMoved, rowBar } from './motionBars'
import { barMenu, keysToBar, ownHere, shiftRow } from './barEdit'
import { keyedFrames as keyedFramesOf, keyframesOf, objectSampler, sampleCamera, sampleDoc, type ObjectKey } from './anim'
import { NumField } from './NumField'
import { applyTemplate, useTemplates, blockMenu, dragBlock, saveRangeAsAnimation } from './blockEdit'
import { blocksReady, liesOver, useBlocks, type MotionBlock } from './blocks'
import { awayStretches, lineSpans } from './tracks'
import { Timeline as TimelineView, TransportBar, type BarDrag, type TLBar, type TLRow } from '../animate/Timeline'
import { keyRuns, stageSpan } from '../animate/timelineMath'
import { openInWorld, useClay } from '../../ui2/clay/clayStore'
import { animaticPlan } from './animatic'
import { sceneLength } from './sceneLength'
import { JOINTS, MANNEQUIN_PRESETS, POSE_NAMES, type TreeJoint } from './builders'
import { PLACE, type Held } from './jointKeys'
import { calmOf, calmWords, isCalm, turnOf } from './calm'
import { BODY_PARTS, isJoint, jointOfOld, jointsOf, jointWord, partOf, partWord, type SkeletonJoint } from './jointNames'
import { heldWords, KEY_PARTS, keyPartWord, partsOf } from './partKeys'
import { ThingsSheet } from './ThingsSheet'
import { useThings } from './thingsStore'
import { StageEngine } from './engine'
import { CHAINS } from './ik'
import { keyRow, trailItems, TRAIL_ENDS, WAYS, landAt, yawAt, viewport, viewportMenu, cameraMenu, shotForCamera, viewLayerMenu, shotPlace } from './stageCommands'
import { layerOf, objectsOf, shownInViewport, viewLayerPatched, viewLayersOf, withObjectIn } from './viewLayers'
import { KEYABLE, keyable, propKeysOf } from './propKeys'
import { KEY_STATE_WORDS, keyPicture, keyState, shotOfStage, versionOf } from './shotKeys'
import { laneRows, lanesOf, withAdded, withCollapsed, withHidden, withoutLane, type Lane, type LaneGroup } from './lanes'
import { KeyProp, propMenu } from './KeyProp'
import { CurvesView } from './CurvesView'
import { canHold, descendsFrom, HAND_LABEL, holders } from './held'
import { meshLabel, propMeshes } from './meshes'
import { castPoses, endOfJoint, keysAround, effectiveJoints, named, pickedJoint, st, TEMPLATE_KINDS, useStage, type ShotState, imageSetBudget } from './stageStore'
import { ENDS, type End } from './motion/contact'
import { contactChoices, SELF, type Contact, type Contacts } from './motion/contacts'
import './stage.css'
import { registerKeyHost } from '../../frame/keyHosts'

const FOCALS = [24, 35, 50, 85]

/** Dev hook (`window.__loom2Stage`, DEV_HOOKS only): the smoke test and scripts/st_acceptance.py drive the suite through the store — present as
 *  soon as the suite's code loads; the viewport adds `screenOf` when it mounts. */
function devHook(): Record<string, unknown> {
  const w = window as unknown as { __loom2Stage?: Record<string, unknown> }
  w.__loom2Stage ??= { open: (id: string) => st().open(id), setShot: (p: Partial<ShotState>) => st().setShot(p), renderPasses: () => st().renderPasses(),
    takeShotKey: () => st().takeShotKey(), drawShotKeys: (ids: string[] | null) => st().drawShotKeys(ids),   // KY2's rig
    generateShot: () => st().generateShot(), state: () => ({ current: st().current, shot: st().shot, passes: st().passesEntry(), guide: st().guideEntry(), frame: st().frame, selected: st().selected }), screenOf: () => null,
    // ST4: the clip path
    setFrame: (f: number) => st().setFrame(f), keyCamera: () => st().keyCamera(),
    sampleAt: async (f: number) => { const d = st().current; if (!d) return null; await blocksReady(d); return sampleDoc(d, f) },   /* U5: the document at a frame, its clip blocks evaluated */
    setRange: (a: number, b: number) => st().setRange(a, b), setLength: (n: number) => st().setLength(n), setGuideKind: (k: 'depth' | 'pose') => st().setGuideKind(k),   // C3 (Q4): the scene's length
    renderGuide: () => st().renderGuide(), setShotStart: (id: string | null) => st().setShotStart(id), animateShot: () => st().animateShot(),
    updateCamera: (id: string, patch: Partial<StageCamera>) => st().updateCamera(id, patch), setTransform: (id: string, t: { pos: number[]; rot: number[]; scale: number[] }) => st().setTransform(id, t),
    frameAll: () => st().frameView(null), drawn: () => viewport.drawn?.() ?? [],
    bindFigure: (id: string, pid: string | null, v?: string | null) => st().bindFigure(id, pid, v ?? null), select: (id: string | null) => st().select(id),   // D93 (C8)
    selectCamera: (id: string | null) => st().selectCamera(id),   // D119 (SC1)
    apply: (f: (d: StageDoc) => StageDoc, label: string) => st().apply(f, label),   // D283: a scene laid out as a scenario needs it, and its beauty frame
    renderers: async () => { (await import('./headless')).ensureHeadless(); const { passRenderer, sequenceRenderer, depthRanger } = useStage.getState(); return { passRenderer, sequenceRenderer, depthRanger } },   // D284
    beauty: async (w: number, h: number, kind: 'beauty' | 'colour' = 'beauty') => { (await import('./headless')).ensureHeadless(); const d = st().current, cam = st().activeCamera(), r = useStage.getState().sequenceRenderer; return d && cam && r ? (await r([{ cam, doc: d }], w, h, kind, d)).blobs[0] : null },
    applyPose: (id: string, preset: string) => st().applyPose(id, preset), keyObject: (id: string) => st().keyObject(id),   // E85: keys posed by the spike's driver
    nameJoints: (id: string) => { const d = named(useStage.getState, id), was = st().current; if (d && d !== was) st().apply(() => d, 'names'); return !!d && d !== was } }   // S2's rig: a figure's old turns under their joints' names
  return w.__loom2Stage
}
if (DEV_HOOKS) devHook()

/** PW1 (D272): what can be added to the stage, as tiles — World's characters (the animation bench: mannequins), places with a set, the block
 *  shapes, the Bin's meshes, the author's templates; shared by the Assemble library and the Scene groups' counts. */
export function libraryItems(current: StageDoc, profiles: ReturnType<typeof useStory.getState>['profiles'], meshes: ReturnType<typeof useStage.getState>['meshes'], templates: ReturnType<typeof useStage.getState>['templates']) {
  // CW3 (02 §9): Cast's characters first — a click adds the character's figure (its body and shell follow Cast), then the presets
  const castFigures = profiles.filter((p) => p.cls === 'character').map((p) => { const v = p.versions.find((x) => x.id === p.current)
    return { id: `char:${p.id}`, label: p.name, icon: <UserRound size={18} />, img: v?.hero_asset_id ? api.thumbUrl(v.hero_asset_id, 256) : null,
      hint: current.objects.some((o) => o.kind === 'mannequin' && o.profile_id === p.id) ? 'on the stage — a click selects it' : `${p.name}'s figure, bound: its body${v?.shell_asset_id ? ' and shell' : ''} follow World` } })
  const dummies = Object.entries(MANNEQUIN_PRESETS).map(([p, m]) => ({ id: p, label: m.label, icon: <User size={18} />, hint: "a mannequin, free — the animation bench's, for an animation that is nobody's" }))
  const figures = current.purpose === 'animation' ? dummies : castFigures           // D183 (C2c): a scene holds characters, as their shells; the dummy is the animation bench's
  // CW7 (02 §9): Cast's places with a set first — a click adds the place's set, bound (it follows Cast), then the presets
  const castSets = profiles.filter((p) => p.cls === 'place').flatMap((p) => { const v = p.versions.find((x) => x.id === p.current); const ps = v?.place_set, n = v?.pieces?.length ?? 0
    if (!ps && !n) return []
    const pic = ps?.sources[0]?.asset_id ?? v?.hero_asset_id
    return [{ id: `place:${p.id}`, label: p.name, icon: <MapPin size={18} />, img: pic ? api.thumbUrl(pic, 256) : null,
      hint: current.objects.some((o) => o.kind === 'set' && o.profile_id === p.id) ? 'on the stage — a click selects it' : `${p.name}${ps ? `'s set (a ${ps.kind})` : ''}${n ? `${ps ? ' and its' : ','} ${n} piece${n === 1 ? '' : 's'}` : ''}, bound: it follows World` }] })
  const sets = castSets                                                                // RS8 (G1, Q22): the preset sets retired — a set is a World place's
  const blockTiles = [{ id: 'block', label: 'block', icon: <Box size={18} />, hint: 'a grey box, 1 m — its sizes in the Inspector' }]
  const names = new Map(current.objects.filter((o) => o.kind === 'mesh' && o.asset_id).reverse().map((o) => [o.asset_id!, o.name]))   // a thing keeps its name on its stage (the first object that shows it)
  const meshItems = propMeshes(meshes).slice(0, 48).map((m) => { const l = meshLabel(m, profiles, names); return { id: m.id, label: l.label, icon: <Box size={18} />, img: api.thumbUrl(m.id, 256), hint: l.hint } })   // proto01_UIcast CF9: named by source
  const tmpl = templates.map((t) => ({ id: t.name, label: t.name, icon: <LayoutTemplate size={18} />, hint: `${t.objects.length} object${t.objects.length === 1 ? '' : 's'}`, img: t.thumb_asset_id ? api.thumbUrl(t.thumb_asset_id, 256) : null }))
  const holds = current.objects.filter((o) => TEMPLATE_KINDS.has(o.kind)).length
  return { figures, sets, blockTiles, meshItems, tmpl, holds }
}

// ------------------------------------------------------------------ Assemble (PW1, D272)
type LibSource = 'characters' | 'props' | 'places' | 'land' | 'blocks' | 'meshes' | 'pictures' | 'lights'
const LIB_SOURCES: [LibSource, string][] = [['characters', 'Characters'], ['props', 'Props'], ['places', 'Places'], ['land', 'Ground · sky'], ['blocks', 'Blocks'], ['meshes', 'Meshes'],
  ['pictures', 'Pictures'], ['lights', 'Lights · cameras']]
const useLibSource = create<{ src: LibSource; set: (s: LibSource) => void }>()((set) => ({ src: 'characters', set: (src) => set({ src }) }))

/** proto04_world PW1 (D272): Clay's tools on the left — the library of what can be added (World's characters, props and places, the block
 *  shapes, the Bin's meshes and pictures, lights and cameras) as tiles in sight: a click puts the thing on the floor in the camera's frame, a
 *  drag where the mouse points (onto the surface under it); then the arranging tools. Their settings are Properties'. */
export function AssembleTab() {
  useStage((s) => s.selected); useStage((s) => s.also)                      // the Arrange row's buttons follow the pick
  const current = useStage((s) => s.current)
  const meshes = useStage((s) => s.meshes)
  const templates = useStage((s) => s.templates)
  const profiles = useStory((s) => s.profiles)
  const src = useLibSource((s) => s.src)
  if (!current) return <span className="hint">Open or make a stage in the Shot section.</span>
  const { figures, sets, blockTiles, meshItems } = libraryItems(current, profiles, meshes, templates)
  const centre = () => landAt()
  const drag = (group: string) => (id: string) => ({ items: [{ kind: 'preset' as const, id: `${group}:${id}` }], label: 'Place it where the mouse points' })
  const grid = (label: string, items: PresetIcon[], group: string, pick: (id: string) => void, empty: string) =>
    items.length ? <PresetIcons label={label} items={items} showText size={44} onPick={(id) => pick(id)} drag={drag(group)} /> : <span className="hint">{empty}</span>
  return (
    <div className="stage-panel assemble" data-testid="assemble">
      <div className="lib-sources segmented" role="group" aria-label="what to add">
        {LIB_SOURCES.map(([k, l]) => <button key={k} type="button" className={src === k ? 'active' : ''} aria-pressed={src === k} data-source={k} onClick={() => useLibSource.getState().set(k)}>{l}</button>)}
      </div>
      <div className="lib-shelf" data-shelf={src}>
        {src === 'characters' && grid('characters', figures, 'figures', (id) => (id.startsWith('char:') ? st().placeCharacter(id.slice(5), centre(), yawAt(centre())) : runCommand(`stage.add.mannequin.${id}`)), 'None yet — make one in World.')}
        {src === 'props' && grid("World's props", propTiles(profiles), 'props', (id) => addProp(id, centre()), 'None yet — make one in World: its pictures, then its 3D model.')}
        {src === 'places' && <>{grid('places', sets, 'places', (id) => void st().placePlace(id.slice(6)), "None yet — a World place's Build the set ▶ lands here.")}
          <div className="verbs"><CommandButton id="stage.add.set.image" text label="Set from an image…" /></div></>}
        {src === 'blocks' && grid('blocks', blockTiles, 'blocks', () => runCommand('stage.add.prop.block'), '')}
        {src === 'meshes' && grid('meshes', meshItems, 'meshes', (id) => st().addObject('mesh', null, centre(), id), "None yet — a picture's Make a 3D prop… or an imported GLB lands here.")}
        {src === 'land' && <div className="verbs"><CommandButton id="stage.add.ground" text /><CommandButton id="stage.add.sky" text /><CommandButton id="stage.add.scatter" text label="Add scatter" /></div>}{/* PW4 (D276) */}
        {src === 'pictures' && <div className="verbs"><CommandButton id="stage.add.plane" text label="Add image plane…" /><span className="hint">or drag a picture from the Bin onto the view</span></div>}
        {src === 'lights' && <div className="verbs"><CommandButton id="stage.add.light" text /><CommandButton id="stage.camera.add" text /><CommandButton id="stage.add.scatter" text label="Add scatter" /></div>}
      </div>
      <div className="arrange" data-testid="arrange"><span className="lib-label">Arrange <Help text="On the thing picked: dropped onto the surface below it, snapped, duplicated, locked, hidden, framed, deleted. Ctrl- or Shift-click more things (in the viewport or the scene list) to align or spread them. Their settings are in Properties." /></span>
        <CommandRow ids={['stage.object.toSurface', 'stage.snap', 'gap', 'stage.arrange.align', 'stage.arrange.distribute', 'gap', 'stage.scatter.things', 'stage.place.make', 'stage.place.add', 'gap', 'stage.object.duplicate', 'stage.object.lock', 'stage.object.hide', 'gap', 'stage.frameSel', 'stage.object.delete']} />
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ Panel
/** D95 (AN1): what can be put on the stage — Animate's Scene section (with the Outliner). D119 (SC2): the preset groups (figures, sets,
 *  stand-ins) and the author's templates sit behind a + each, as Image's fields; Cast props and meshes keep their picture cards. */
/** One Scene (the author, 2026-10-22: "merge Scene and Outliner — they are essentially the same"): every kind of thing is a group —
 *  its words, the count, its + (the SC2 panel of presets) or its add button, then the rows of what is on the stage of that kind; the
 *  stage's own row first, the cameras last with Add camera, the templates at the end. A row opens its editor under it (UX9 U1); a camera
 *  row selects the camera as an object and makes it the active one. */
export function SceneTab() {
  const current = useStage((s) => s.current)
  const selected = useStage((s) => s.selected)
  const selectedCamera = useStage((s) => s.selectedCamera)
  const stageSelected = useStage((s) => s.stageSelected)
  const saving = useStage((s) => s.saving)
  const meshes = useStage((s) => s.meshes)
  const templates = useStage((s) => s.templates)
  const profiles = useStory((s) => s.profiles)
  useClay((s) => s.from)                                                      // RS4b: the shot's camera follows a link
  useStory((s) => s.shots)
  const forShot = shotForCamera()
  const shotV = forShot ? useStory.getState().shots.find((x) => x.id === forShot.shot_id)?.versions.find((v) => v.id === forShot.version) : undefined
  const shotCam = shotV && current && shotV.stage_id === current.id ? shotV.camera_id : null
  const shotName = forShot?.name ?? 'the shot'
  if (!current) return <span className="hint">Open or make a stage in the Shot section.</span>
  const { tmpl, holds } = libraryItems(current, profiles, meshes, templates)          // PW1 (D272): the library itself is Assemble's
  const renameCam = (cam: StageCamera) => void askText({ title: 'Rename camera', initial: cam.name }).then((n) => { if (n?.trim()) st().updateCamera(cam.id, { name: n.trim() }) })
  const groups: { key: string; label: string; of: (o: StageObject) => boolean; help?: string }[] = [
    { key: 'figures', label: 'Figures', of: (o) => o.kind === 'mannequin' },
    { key: 'sets', label: 'Sets', of: (o) => o.kind === 'set' && !o.sky },                                       /* SC3 (D120) */
    { key: 'props', label: 'Props', of: (o) => o.kind === 'mesh' && !!o.profile_id },      /* D110 (PS3): Story · Props, each its 3D model bound to the prop */
    { key: 'land', label: 'Ground · sky', of: (o) => !!o.ground || !!o.sky },                                        /* PW4 (D276) */
    { key: 'blocks', label: 'Blocks', of: (o) => o.kind === 'prop' && !o.ground, help: "The scene's simple geometry: a grey box whose width, height and depth are fields in the Inspector. Walls, floors, steps, a table's bulk — anything with a real look is a World prop or a place's set." },
    { key: 'meshes', label: 'Meshes', of: (o) => o.kind === 'mesh' && !o.profile_id, help: `3D models not bound to a World prop, named by where they came from: a picture's "Make a 3D prop…", a picture set's thing, an imported GLB. A mesh's editor makes it a World prop.` },
    { key: 'lights', label: 'Lights', of: (o) => o.kind === 'light' },           /* D110 (PS4) */
    { key: 'scatters', label: 'Scatters', of: (o) => o.kind === 'scatter',   /* K7b (proto03 17) */
      help: "Figures of World's characters placed over a patch of floor or along a path, by count and seed, each walking a clip at its own offset and speed. They are ordinary figures, drawn again from the seed whenever the scene is read; put the scatter on a view layer to render them apart." },
    { key: 'planes', label: 'Image planes', of: (o) => o.kind === 'plane', help: "A picture from the Bin standing in the scene, facing the camera. Also from the Bin: drag an image onto the viewport (it lands where the pointer is), or double-click it there (the viewport's centre)." },
  ]
  return (
    <div className="stage-panel outliner scene" aria-label="the scene">
      <div className="head"><span className="hint">{current.objects.length} object{current.objects.length === 1 ? '' : 's'} · {current.cameras.length} camera{current.cameras.length === 1 ? '' : 's'}</span>
        <Help text="Everything on the stage, one row each under its kind — the stage, the figures, the sets, the props, the lights, the cameras. Things are added from Assemble's library above (a tile clicked lands in the camera's frame; dragged onto the viewport, where the mouse points); click a row to select the thing — its editor is in the Inspector. A camera's row selects its body in the viewport and makes it the active camera; its ◉ (or a double-click) looks through it." /></div>
      <div className={`outl-row${stageSelected ? ' active' : ''}`} data-row="stage" onClick={() => (stageSelected ? st().select(null) : st().selectStage())}
        onDoubleClick={() => st().frameView(null)}>
        <Frame size={13} /><span className="name">{current.name}</span><span className="meta">{current.size.w}×{current.size.h} @ {current.size.fps}{saving ? ' · saving…' : ''}</span>
      </div>
      {groups.map((g) => {
        const rows = current.objects.filter(g.of)
        return (
          <div key={g.key} className="outl-group" data-group-rows={g.key}>
            <div className="lib-row" data-group={g.key}><span className="lib-label">{g.label}{rows.length ? <span className="meta"> · {rows.length}</span> : null}{g.help && <Help text={g.help} />}</span></div>{/* PW1 (D272): what to add is the Assemble library's */}
            {rows.map((o) => <ObjectRow key={o.id} o={o} selected={selected === o.id} />)}
          </div>
        )
      })}
      <div className="outl-group" data-group-rows="cameras">
        <div className="lib-row" data-group="cameras"><span className="lib-label">Cameras{current.cameras.length ? <span className="meta"> · {current.cameras.length}</span> : null}</span><CommandButton id="stage.camera.add" text /></div>
        {current.cameras.map((cam) => (
          <div key={cam.id} className={`outl-row${selectedCamera === cam.id ? ' active' : ''}${current.active_camera === cam.id ? ' cam-active' : ''}`} data-row="camera"
            onClick={() => st().selectCamera(selectedCamera === cam.id ? null : cam.id)} onDoubleClick={() => { st().selectCamera(cam.id); st().setView('camera') }}
            onContextMenu={(e) => { e.preventDefault(); st().selectCamera(cam.id); showMenu(e, cameraMenu()) }}>
            <Camera size={13} /><span className="kind">camera</span>
            <span className="name" onDoubleClick={(e) => { e.stopPropagation(); renameCam(cam) }}>{cam.name}</span>
            {current.active_camera === cam.id && <span className="meta" title="The active camera: the one the viewport and Record look through">★</span>}
            {shotCam === cam.id && <span className="meta shot-cam" data-shot-camera title={`${shotName}'s camera — its animatic, stills and clips look through it (right-click another: Use this camera for the shot)`}><Clapperboard size={11} aria-hidden /> the shot's</span>}
            <span className="meta">{cam.focal_mm} mm</span>
            <button className="quiet" title={`Look through ${cam.name}`} aria-label={`look through ${cam.name}`} onClick={(e) => { e.stopPropagation(); st().selectCamera(cam.id); st().setView('camera') }}><Video size={13} /></button>{/* C1: ArtCraft's look-through on the row */}
          </div>
        ))}
      </div>
      <ViewLayersGroup />{/* K7a */}
      <div className="lib-row" data-group="templates"><span className="lib-label">Templates <Help text="An arrangement of this level — the set with its props, meshes, planes and lights, not the figures or the cameras — saved under a name from the stage as it is; a click adds it to this stage." /></span>
        <PresetPanel label="stage templates" items={tmpl} showText onPick={(id) => st().applyTemplate(id)} empty="No templates yet — arrange a set with its props and lights, then save it here."
          title="Your templates: an arrangement saved under a name; a click adds it to this stage" saveLabel="Save this arrangement as a template…" canSave={holds > 0} saveWhy="the stage has no set, prop, plane or light to save yet"
          onSave={(name) => st().saveTemplate(name || `Template ${templates.length + 1}`)}
          verbs={(f) => (f ? <button type="button" className="quiet danger" onClick={() => void askConfirm({ title: `Delete the template "${f}"?`, okLabel: 'Delete', danger: true }).then((ok) => { if (ok) void st().deleteTemplate(f) })}>Delete</button>
            : <span className="hint">Click a template: it is added to the stage; it can be deleted here.</span>)} /></div>
    </div>
  )
}
export const OutlinerTab = SceneTab                                   // the name the tests and the old Stage suite know

/** K7b (proto03 17 §2.2): a scatter's settings — the characters it draws from, where (an area or a path, drawn on the floor with Path), how
 *  many and which arrangement (the seed), the clips they walk (the Motion library's picked clip added), their heading, spread, offset and
 *  speed. Every change is one undo step; the figures follow at once (scatter.ts). */
function ScatterFields({ o }: { o: StageObject }) {
  const spec = o.scatter
  const profiles = useStory((s) => s.profiles)
  const picked = useMotion((s) => s.picked)
  if (!spec) return null
  const set = (patch: Partial<typeof spec>) => st().setScatter(o.id, patch)
  const chars = profiles.filter((p) => p.cls === 'character')
  const has = (pid: string) => spec.entities.some((e) => e.profile_id === pid)
  const need = spec.where === 'area' ? 3 : 2
  return (
    <div className="scatter-fields" data-testid="scatter-fields">
      <div className="kv"><span>what <Help text="Figures walk (World's characters, each its clip). Things stand: blocks, 3D models, image planes — trees, rocks, cars, lamp posts — on the ground's shape; they are scenery, on a final's plate." /></span>
        <span className="segmented">{(['figures', 'things'] as const).map((w) => <button key={w} type="button" className={spec.what === w ? 'active' : ''} aria-pressed={spec.what === w}
          onClick={() => set({ what: w, ...(w === 'figures' ? { count: Math.min(200, spec.count) } : {}) })}>{w}</button>)}</span></div>
      {spec.what === 'things' && <ScatterThings o={o} />}
      {spec.what === 'figures' && <div className="kv"><span>characters <Help text="World's characters the figures are drawn from, each figure one of them by the seed (their shell and body as a bound figure has them). None: plain mannequins." /></span>
        <span className="w-chips" data-scatter-chars>{chars.map((p) => <button key={p.id} type="button" className={has(p.id) ? 'active' : ''} aria-pressed={has(p.id)}
          onClick={() => set({ entities: has(p.id) ? spec.entities.filter((e) => e.profile_id !== p.id) : [...spec.entities, scatterEntity(p.id)] })}>{p.name}</button>)}
          {!chars.length && <span className="hint">no characters in World yet</span>}</span></div>}
      <div className="kv"><span>where</span><span className="segmented">{(['area', 'path'] as const).map((w) => <button key={w} type="button" className={spec.where === w ? 'active' : ''}
        onClick={() => set({ where: w, ...(w === 'area' && spec.heading === 'path' ? { heading: 'towards' as const } : {}) })}>{w}</button>)}</span></div>
      <div className="kv"><span>its place <Help text="Pick the Path tool and click the floor: each click adds a point (an area's corners, a path's bends). A point is dragged in the view; a right-click on one adds another after it or removes it. Clear the path to draw it again." /></span>
        <span>{spec.points.length < need ? `${spec.points.length} point${spec.points.length === 1 ? '' : 's'} — click the floor with Path` : `${spec.points.length} points`}
          <CommandButton id="stage.tool.path" /><CommandButton id="stage.path.clear" /></span></div>
      {spec.points.length > 0 && <details className="arrange-fold points-fold" data-testid="points-fold"><summary>Points · {spec.points.length}</summary><PointRows o={o} /></details>}
      <div className="kv"><span>count</span><input type="number" aria-label="count" min={1} max={spec.what === 'things' ? 500 : 200} value={spec.count} onChange={(e) => { const n = Math.round(Number(e.target.value)); if (n >= 1 && n <= (spec.what === 'things' ? 500 : 200)) set({ count: n }) }} /></div>
      <div className="kv"><span>seed <Help text="Which arrangement: the same seed gives the same figures, places, clips and walks." /></span>
        <span><input type="number" aria-label="seed" min={0} value={spec.seed} onChange={(e) => { const n = Math.round(Number(e.target.value)); if (n >= 0) set({ seed: n }) }} />
          <button type="button" className="quiet" title="Another arrangement (the next seed)" onClick={() => set({ seed: spec.seed + 1 })}>↻</button></span></div>
      {spec.what === 'figures' && <div className="kv"><span>clips <Help text="The clips the figures walk, one each by the seed, looped along their heading. Pick a clip in the Motion section, then add it here. None: they stand." /></span>
        <span className="w-chips" data-scatter-clips>{spec.actions.map((a, i) => <button key={`${a.id}:${a.clip}`} type="button" title="Remove this clip" onClick={() => set({ actions: spec.actions.filter((_, k) => k !== i) })}>{a.clip || a.id} ×</button>)}
          <button type="button" className="quiet" disabled={!picked} title={picked ? `Add ${picked.name}` : 'Pick a clip in the Motion section first'}
            onClick={() => { if (picked) set({ actions: [...spec.actions, { kind: 'library', id: picked.file.id, clip: picked.name }] }) }}>＋ the picked clip</button></span></div>}
      <div className="kv"><span>heading</span><select aria-label="heading" value={spec.heading} onChange={(e) => set({ heading: e.target.value as typeof spec.heading })}>
        <option value="towards">towards the camera</option><option value="away">away from the camera</option><option value="across">across the view</option>
        {spec.where === 'path' && <option value="path">along the path</option>}</select></div>
      <div className="kv"><span>spread</span><span><input type="number" aria-label="spread" min={0} max={180} value={spec.spread} onChange={(e) => { const n = Number(e.target.value); if (n >= 0 && n <= 180) set({ spread: n }) }} /><small> °</small></span></div>
      {spec.what === 'figures' && <>
      <div className="kv"><span>offset <Help text="Each figure starts its clip within this many frames of the scene's start, so they do not step together." /></span>
        <span><input type="number" aria-label="offset" min={0} max={240} value={spec.offset} onChange={(e) => { const n = Math.round(Number(e.target.value)); if (n >= 0 && n <= 240) set({ offset: n }) }} /><small> frames</small></span></div>
      <div className="kv"><span>speed</span><span><input type="number" aria-label="slowest" step={0.05} min={0.25} max={4} value={spec.speed[0]} onChange={(e) => { const n = Number(e.target.value); if (n >= 0.25 && n <= spec.speed[1]) set({ speed: [n, spec.speed[1]] }) }} />
        <small> – </small><input type="number" aria-label="fastest" step={0.05} min={0.25} max={4} value={spec.speed[1]} onChange={(e) => { const n = Number(e.target.value); if (n <= 4 && n >= spec.speed[0]) set({ speed: [spec.speed[0], n] }) }} /></span></div>
      <div className="kv"><span>plant the feet <Help text="Each figure's feet stay where they step, as a clip on a figure's track does. Off for a clip whose figure glides without stepping." /></span>
        <input type="checkbox" aria-label="plant the feet" checked={spec.foot_lock ?? true} onChange={(e) => set({ foot_lock: e.target.checked })} /></div>
      <div className="kv"><span>follow the ground <Help text="On a shaped ground each figure's feet go up and down with it, the legs bent to it. Off: each walks level, at the height of the ground where it starts." /></span>
        <input type="checkbox" aria-label="follow the ground" checked={spec.follow_ground ?? true} onChange={(e) => set({ follow_ground: e.target.checked })} /></div>
      </>}
      <div className="verbs"><CommandButton id="stage.scatter.makeFigures" text /></div>
    </div>
  )
}

/** PW4 (D276): what a scatter of things lays, and how each stands. */
function ScatterThings({ o }: { o: StageObject }) {
  const spec = o.scatter!
  const profiles = useStory((s) => s.profiles)
  const set = (patch: Partial<typeof spec>) => st().setScatter(o.id, patch)
  const add = (t: StageObject) => set({ things: [...(st().object(o.id)?.scatter?.things ?? []), t] })
  const models = profiles.filter((p) => p.cls === 'prop').flatMap((p) => { const v = p.versions.find((x) => x.id === p.current); return v?.model_asset_id ? [{ p, v }] : [] })
  const num = (k: 'spacing' | 'sink' | 'tilt' | 'jitter' | 'across', label: string, min: number, max: number, step: number, help: string) => <label className="kv"><span>{label} <Help text={help} /></span>
    <input type="number" data-scatter={k} aria-label={label} min={min} max={max} step={step} value={spec[k]} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n) && n >= min && n <= max) set({ [k]: n }) }} /></label>
  return (<>
    <div className="kv"><span>things <Help text="Each one laid is one of these, by the seed. Or pick things in the scene and Scatter them." /></span>
      <span className="w-chips" data-scatter-things>{spec.things.map((t, i) => <button key={`${t.id}:${i}`} type="button" title="Take it out" onClick={() => set({ things: spec.things.filter((_, k) => k !== i) })}>{t.name} ✕</button>)}
        {spec.things.length < 16 && <MenuButton label="Add" text items={() => [
          { label: 'A 3D model from the Bin…', run: () => askPicture(`${o.name}: a thing`, (id) => add(thingOf('mesh', { asset_id: id, name: `Model ${spec.things.length + 1}` })), 'the scatter lays it', 'mesh') },
          { label: 'A picture as a card…', run: () => askPicture(`${o.name}: a card`, (id) => add(thingOf('plane', { asset_id: id, name: `Card ${spec.things.length + 1}`, billboard: true })), 'the scatter lays it, facing the camera') },
          { label: 'A block', run: () => add(thingOf('prop', { preset: 'block', name: `Block ${spec.things.length + 1}` })) },
          ...(models.length ? [{ label: "A World prop's model", items: models.map(({ p, v }) => ({ label: p.name, run: () => add(thingOf('mesh', { asset_id: v.model_asset_id, name: p.name, profile_id: p.id, version: null, height_m: v.height_m ?? null })) })) }] : [])]} />}</span></div>
    <div className="kv"><span>size × <Help text="Each one's size is its own times a number in this range." /></span><span className="range-row"><input type="number" data-scatter="size0" aria-label="smallest" step={0.05} min={0.01} max={spec.size[1]} value={spec.size[0]} onChange={(e) => { const n = Number(e.target.value); if (n >= 0.01 && n <= spec.size[1]) set({ size: [n, spec.size[1]] }) }} />
      <input type="number" data-scatter="size1" aria-label="largest" step={0.05} min={spec.size[0]} max={100} value={spec.size[1]} onChange={(e) => { const n = Number(e.target.value); if (n >= spec.size[0] && n <= 100) set({ size: [spec.size[0], n] }) }} /></span></div>
    {num('spacing', 'apart m', 0, 50, 0.1, 'Kept this far from each other, as far as the place allows.')}
    {num('sink', 'sunk m', -10, 10, 0.05, 'Into the ground (a rock, a trunk’s foot); below 0 stands above it.')}
    {num('tilt', 'to the slope', 0, 1, 0.1, '0 upright (a tree, a lamp post), 1 square to the slope (a rock, a car).')}
    {spec.where === 'path' && num('jitter', 'uneven', 0, 1, 0.05, '0: evenly spaced from the path’s start to its end (lamp posts, a fence); 1: as they fall.')}
    {spec.where === 'path' && num('across', 'to the sides m', 0, 50, 0.1, 'As far as this to either side of the path; 0 on its line.')}
  </>)
}

/** K7a (proto03 17): the scene's view layers — each its name, its objects' count, the viewport's eye and its right-click; Main is every object not in one. */
function ViewLayersGroup() {
  const current = useStage((s) => s.current)
  if (!current) return null
  const layers = viewLayersOf(current)
  return (
    <div className="outl-group" data-group-rows="view-layers">
      <div className="lib-row" data-group="view-layers"><span className="lib-label">View layers{layers.length ? <span className="meta"> · {layers.length}</span> : null}
        <Help text="Parts of the scene rendered apart. Each view layer's objects become one layer of the final, rendered alone on grey (clay, depth, pose), and Main leaves them out. An object's view layer is picked in its Inspector; the eye hides a layer in the viewport only." /></span>
        <CommandButton id="stage.viewLayer.new" text label="New…" /></div>
      {layers.map((l) => {
        const n = objectsOf(current, l.id).length
        return (
          <div key={l.id} className={`outl-row${l.shown ? '' : ' hidden'}`} data-row="view-layer" data-id={l.id} onContextMenu={(e) => { e.preventDefault(); showMenu(e, viewLayerMenu(l.id)) }}>
            <Layers3 size={13} /><span className="name">{l.name}</span><span className="meta">{n} object{n === 1 ? '' : 's'}</span>
            <button className="quiet" title={l.shown ? 'Hide in the viewport (it still renders)' : 'Show in the viewport'} onClick={() => st().apply((d) => viewLayerPatched(d, l.id, { shown: !l.shown }), 'view layer shown')}>{l.shown ? <Eye size={13} /> : <EyeOff size={13} />}</button>
          </div>
        )
      })}
    </div>
  )
}

/** An object's row: the swatch, the kind, the name (double-click renames), who it is bound to, hide and lock (C1: its editor is the Inspector's).
 *  RS4b (D197, 01 §5.4; D183): a figure bound to a character with no shell yet stands in the scene as a ghost — said on its row, with its
 *  way to the character's 3D in World. */
function ObjectRow({ o, selected }: { o: StageObject; selected: boolean }) {
  const also = useStage((s) => s.also.includes(o.id))                                     // PW1: picked with the main one
  const ghost = o.kind === 'mannequin' && !!o.profile_id && !o.shadow_proxy
  const vl = useStage((s) => (s.current ? viewLayersOf(s.current).find((x) => x.id === layerOf(o)) : undefined))
  const rename = () => void askText({ title: 'Rename', initial: o.name, placeholder: 'name' }).then((n) => { if (n?.trim()) st().updateObject(o.id, { name: n.trim() }) })
  return (
    <div className={`outl-row${selected ? ' active' : ''}${also ? ' also' : ''}${o.visible ? '' : ' hidden'}`} data-row="object" data-kind={o.kind} data-id={o.id} data-also={also || undefined}
      onClick={(e) => { if (e.ctrlKey || e.shiftKey) st().pickAlso(o.id); else st().select(selected && !st().also.length ? null : o.id) }}   // several picked: a plain click keeps this one alone
      onDoubleClick={() => st().frameView([o.id])} onContextMenu={(e) => { e.preventDefault(); st().select(o.id); showMenu(e, viewportMenu(true)) }}>
      <span className="swatch" style={{ background: `hsl(${(o.colour_id * 137) % 360} 55% 50%)` }} />
      <span className="kind">{o.ground ? 'ground' : o.sky ? 'sky' : o.kind}</span>
      <span className="name" onDoubleClick={(e) => { e.stopPropagation(); rename() }}>{o.name}</span>
      {(o.kind === 'mannequin' || o.kind === 'mesh' || o.kind === 'set') && o.profile_id && <BoundTag o={o} />}
      {vl && <span className="meta vl-tag" data-view-layer={vl.id} title={`in the view layer ${vl.name} — rendered apart`}>{vl.name}</span>}{/* K7a */}
      {ghost && <button className="link ghost-tag" data-ghost title="No shell yet — a ghost in the scene until it has one: open the character's 3D in World (World › Clay)"
        onClick={(e) => { e.stopPropagation(); openInWorld(o.profile_id!, o.version ?? null, 'build') }}>ghost · World ▸</button>}
      <button className="quiet" title={o.visible ? 'Hide' : 'Show'} onClick={(e) => { e.stopPropagation(); st().updateObject(o.id, { visible: !o.visible }) }}>{o.visible ? <Eye size={13} /> : <EyeOff size={13} />}</button>
      <button className="quiet" title={o.locked ? 'Unlock' : 'Lock'} onClick={(e) => { e.stopPropagation(); st().updateObject(o.id, { locked: !o.locked }) }}>{o.locked ? <Lock size={13} /> : <LockOpen size={13} />}</button>
    </div>
  )
}

// ------------------------------------------------------------------ D121 → C1 (D181): Clay's column, Inspector and foot
const CLAY_SECTIONS = ['assemble', 'scene', 'motion', 'camera'] as const      // K9b (D217): the Still's form is Properties' Render tab

/** D121 (26 §5.2) → C1: Clay's column — what stands on the scene, its motion, its camera, and (D186) its still: the stage still's form with
 *  its model card; a bench or the line-up says so at the top (the scene and its shot are the layer's header; D121's Shot section and stepper
 *  are superseded by D181's ledger, C4). */
export function ClayColumn({ tab }: { tab: string }) {
  const project = useSession((s) => s.project)
  const bench = useStage((s) => !!s.current && s.current.purpose !== 'stage')
  useStageLoad()
  if (!project?.open) return <span className="hint">Open or create a project to begin.</span>
  return (
    <AnimColumn suite="stage" sections={CLAY_SECTIONS} tab={tab}>
      <ThingsSheet />{/* D123 (SC3c-2): over everything while it is open */}
      {bench && <BenchChip />}
      <Sec id="assemble" title="Assemble"><AssembleTab /></Sec>{/* PW1 (D272): the tools, on the left */}
      <Sec id="scene" title="Scene"><SceneTab /></Sec>
      <Sec id="motion" title="Motion"><PosesTab /></Sec>
      <Sec id="camera" title="Camera"><CamerasTab /></Sec>
    </AnimColumn>
  )
}

/** C1 (D181, 26 §2 rule 3): one selected thing, one editor — the Inspector beside the viewport: the stage, a camera or an object; nothing
 *  selected: the scene's facts; in Record: what is being looked at. */
const LineEditor = lazy(() => import('../story/StoryParts').then((m) => ({ default: m.LineEditor })))   // RS4b: the line's editor (the Story parts load with it)

/** RS4b (D197 Q19): the line picked on the Lines track — the open shot's node, its editor. */
function LineInspector({ index }: { index: number }) {
  const current = useStage((s) => s.current)!
  const cam = useStage((s) => s.activeCamera())
  const shot = useLineShot(current.id, cam?.id ?? null)
  const node = useStory((s) => (shot?.owner_node ? s.flowNodes[shot.owner_node] : undefined))
  if (!node) return <span className="hint">No shot's lines here.</span>
  return <div className="stage-panel" data-testid="clay-selection-line"><Suspense fallback={null}><LineEditor n={node} i={index} onRemoved={() => st().selectLine(null)} /></Suspense></div>
}

export function SelectionInspector() {
  const current = useStage((s) => s.current)
  const selectedLine = useStage((s) => s.selectedLine)
  const selected = useStage((s) => s.selected)
  const selectedCamera = useStage((s) => s.selectedCamera)
  const stageSelected = useStage((s) => s.stageSelected)
  const mode = useStage((s) => s.mode)
  const cam = useStage((s) => s.activeCamera())
  const also = useStage((s) => s.also)
  if (!current) return <span className="hint">No scene open.</span>
  if (mode === 'record') return <div className="stage-panel sel-facts" data-testid="clay-selection-record"><h4>Record</h4>
    <span className="hint">{cam ? `${cam.name} · ${cam.focal_mm} mm` : 'no camera'} · frames {current.range.start}–{current.range.end}</span>
    <span className="hint">The scene as the shot sees it, nothing else on screen. Build to change it.</span></div>
  if (stageSelected) return <StageEditor />
  if (selectedLine != null) return <LineInspector index={selectedLine} />
  const c = selectedCamera ? current.cameras.find((x) => x.id === selectedCamera) : undefined
  if (c) return <CameraEditor c={c} />
  const o = selected ? current.objects.find((x) => x.id === selected) : undefined
  if (o) return <>{also.length > 0 && <ArrangeFold count={also.length + 1} />}<SnapFold /><ObjectEditor o={o} /></>
  if (current.purpose === 'keyframe' || plainly()) return <SnapFold />                        // D300: nothing to say about it that its list does not show
  return (<>
    <SnapFold />
    <div className="stage-panel sel-facts" data-testid="clay-selection-none">
      <h4>{current.name}</h4>
      <div className="kv"><span>objects</span><span>{current.objects.length}</span></div>
      <div className="kv"><span>cameras</span><span>{current.cameras.length}{cam ? ` · ★ ${cam.name}` : ''}</span></div>
      <div className="kv"><span>range</span><span>{current.range.start}–{current.range.end} · {current.size.fps} fps</span></div>
      <span className="hint">Click a thing in the viewport or the outliner: its editor shows here.</span>
    </div>
  </>)
}

/** PW1 (D272, D269): several things picked — Align's and Distribute's settings, every one here: the axis, what they align to, the gap
 *  (or evenly between the first and the last). The picked thing's own editor stays below. */
function ArrangeFold({ count }: { count: number }) {
  const a = useArrange()
  return (
    <details className="arrange-fold" open data-testid="arrange-fold">
      <summary>Arrange · {count} picked <Help text="Ctrl- or Shift-click things in the viewport or the scene list to pick more; Ctrl-click a picked one to let it go. Align moves them all to one value on the axis; Distribute spreads them along it in their order." /></summary>
      <label className="kv"><span>axis</span><select data-arr="axis" value={a.axis} onChange={(e) => a.set({ axis: +e.target.value as Axis })}>
        {([0, 1, 2] as Axis[]).map((x) => <option key={x} value={x}>{AXIS_NAME[x]}</option>)}</select></label>
      <label className="kv"><span>align to</span><select data-arr="to" value={a.to} onChange={(e) => a.set({ to: e.target.value as AlignTo })}>
        {(Object.keys(ALIGN_NAME) as AlignTo[]).map((x) => <option key={x} value={x}>{ALIGN_NAME[x]}</option>)}</select></label>
      <label className="kv"><span>spread</span><select data-arr="spread" value={a.gap === null ? 'even' : 'gap'} onChange={(e) => a.set({ gap: e.target.value === 'even' ? null : (a.gap ?? 1) })}>
        <option value="even">evenly, first to last</option><option value="gap">at a gap</option></select></label>
      {a.gap !== null && <label className="kv"><span>gap (m)</span><input type="number" data-arr="gap" step={0.05} value={a.gap} onChange={(e) => a.set({ gap: Math.max(0, +e.target.value || 0) })} /></label>}
      <CommandRow ids={['stage.arrange.align', 'stage.arrange.distribute']} />
    </details>
  )
}

/** PW2b (D273, D269), D283: casting a picture onto the picked blocks, grounds and 3D models — every setting. */
function ProjectFold({ o }: { o: StageObject }) {
  const pr = useProjection()
  const cams = useStage((s) => s.current?.cameras ?? [])
  const active = useStage((s) => s.current?.active_camera ?? null)
  const n = useStage((s) => (s.selected ? 1 : 0) + s.also.length)
  return (
    <details className="arrange-fold project-fold" data-testid="project-fold">
      <summary>Project <span className="hint">· {n > 1 ? `${n} picked` : o.ground ? 'onto this ground' : o.kind === 'mesh' ? 'onto this 3D model' : 'onto this block'}</span> <Help text="A Bin picture cast from a camera onto what is picked — blocks, grounds, 3D models — and baked in along its shape: stand things where the picture shows them, look through the camera that matches the picture, and cast. A cut-out's clear parts take nothing, so a label or a figure without its backdrop lands alone. Cast again from another camera for the sides the first did not reach. The bakes are Bin pictures; a thing's Surface shows what was cast." /></summary>
      <label className="kv"><span>camera</span><select data-proj="camera" value={pr.camera ?? ''} onChange={(e) => pr.set({ camera: e.target.value || null })}>
        <option value="">the active one{active ? ` (${cams.find((c) => c.id === active)?.name ?? ''})` : ''}</option>
        {cams.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label className="kv"><span>reaches <Help text="What the camera sees: the parts towards it that nothing picked stands in front of — a hill hides what is behind it, a chair's seat its back legs. The parts towards it: hidden ones too. Everything: the picture goes through to the far side." /></span><select data-proj="reach" value={pr.reach} onChange={(e) => pr.set({ reach: e.target.value as Reach })}>
        <option value="seen">what the camera sees</option><option value="facing">the parts towards the camera</option><option value="all">everything</option></select></label>
      {pr.reach !== 'all' && <label className="kv"><span>steepest (°) <Help text="A part turned further than this from the camera takes nothing: seen that flat, the picture would lie on it stretched. 90: every part towards it." /></span><input type="number" data-proj="angle" min={10} max={90} step={1} value={pr.angle}
        onChange={(e) => pr.set({ angle: Math.min(90, Math.max(10, +e.target.value || 85)) })} /></label>}
      <label className="kv"><span>elsewhere <Help text="Where the picture does not reach. What it shows now: its colour, its picture, an earlier cast, a model's own texture stay." /></span><select data-proj="under" value={pr.under} onChange={(e) => pr.set({ under: e.target.value as 'keep' | 'colour' })}>
        <option value="keep">what it shows now</option><option value="colour">a colour</option></select></label>
      {pr.under === 'colour' && <label className="kv"><span>colour</span><input type="color" data-proj="colour" value={pr.colour} onChange={(e) => pr.set({ colour: e.target.value })} /></label>}
      <label className="kv"><span>texel (m)</span><input type="number" data-proj="texel" min={0.0005} max={0.2} step={0.001} value={pr.texel}
        onChange={(e) => pr.set({ texel: Math.min(0.2, Math.max(0.0005, +e.target.value || 0.01)) })} /></label>
      <label className="kv"><span>largest side <Help text="A bake's longer side at most, in pixels: a wide ground's texels grow to fit it (its Surface says how large they came out)." /></span><select data-proj="max" value={pr.max} onChange={(e) => pr.set({ max: +e.target.value })}>
        {[1024, 2048, 4096].map((x) => <option key={x} value={x}>{x} px</option>)}</select></label>
      {(o.kind === 'mesh' || n > 1) && <label className="kv"><span>on a model <Help text="How the bake lies on a 3D model. Its own layout: as its texture does, sharpest. A patch a triangle: for a model with no texture, or whose parts share one place on it (both sides of a chair). By the model: its own where it can be used." /></span><select data-proj="layout" value={pr.layout} onChange={(e) => pr.set({ layout: e.target.value as 'auto' | 'own' | 'triangles' })}>
        <option value="auto">by the model</option><option value="own">its own layout</option><option value="triangles">a patch a triangle</option></select></label>}
      <label className="kv"><span>lit</span><input type="checkbox" data-proj="lit" checked={pr.lit} onChange={(e) => pr.set({ lit: e.target.checked })} /></label>
      <div className="verbs"><CommandButton id="stage.surface.project" text /></div>
    </details>
  )
}

/** PW3 (D275): what a place in this scene is made of, and the way in and out of it. */
function PiecesFold({ o }: { o: StageObject }) {
  const doc = useStage((s) => s.current)
  const list = o.pieces_out && doc ? apartOf(doc, o) : o.pieces ?? []
  return (
    <details className="arrange-fold pieces-fold" open data-testid="pieces-fold">
      <summary>Pieces · {list.length}{o.pieces_out ? ' apart here' : ''} <Help text="The place is several pieces shown as one background: a click on any picks the place. Take them apart to move, paint or copy them here with every tool, then put them back — they are the place's, in every scene that shows it. World's Set lists them too." /></summary>
      <ul className="pieces-list">{list.map((p) => <li key={p.id}>{p.name} <span className="hint">· {pieceKind(p)}{p.repeat ? ` ×${repeatTotal(p.repeat)}` : ''}</span></li>)}</ul>
      <div className="verbs">{o.pieces_out ? <CommandButton id="stage.place.back" text className="primary" /> : <CommandButton id="stage.place.apart" text />}</div>
    </details>
  )
}

/** PW2a (D273): a picture dropped on a face — tiled on that face, on all a block's faces, or (as before) an image plane where it fell. A
 *  set's face is its World place's (the place's set, and every scene that shows it, follow). */
function faceDropMenu(face: { id: string; kind: 'block' | 'set'; face: string }, assetId: string, at: number[]): MenuItem[] {
  const o = st().object(face.id)
  if (!o) return []
  const plane: MenuItem = { label: 'An image plane here', run: () => void st().addObject('plane', null, at, assetId) }
  if (face.kind === 'block') {
    const put = (f: string) => st().updateObject(o.id, { surfaces: { ...(o.surfaces ?? {}), [f]: pictureSurface(assetId, o.surfaces?.[f]) } })
    return [{ heading: o.name }, { label: `Tile it on its ${FACE_NAME[face.face as BlockFace] ?? face.face}`, run: () => put(face.face) },
      { label: 'Tile it on all its faces', run: () => put('all') }, sep, plane]
  }
  const p = o.profile_id ? useStory.getState().profiles.find((x) => x.id === o.profile_id) : undefined
  const vid = o.version ?? p?.current
  if (!p || !vid) return [plane]
  const putSet = () => void saveSetOf(p.id, vid, (cur) => ({ ...cur, surfaces: { ...(cur.surfaces ?? {}), [face.face]: pictureSurface(assetId, cur.surfaces?.[face.face]) } }))
  return [{ heading: `${p.name} · ${face.face.replace(/_/g, ' ')}` }, { label: 'Tile it on this face (the place, in World)', run: putSet }, sep, plane]
}

/** PW1 (D272, D269): a repeated thing's settings — every one of them; the copies follow as they change. */
function RepeatFold({ o }: { o: StageObject }) {
  const r = o.repeat!
  const set = (p: Partial<RepeatSpec>) => st().updateObject(o.id, { repeat: { ...r, ...p } })
  const int = (k: 'count' | 'rows' | 'seed', label: string, lo: number, hi: number) => (
    <label className="kv"><span>{label}</span><input type="number" data-rep={k} min={lo} max={hi} step={1} value={r[k]} onChange={(e) => set({ [k]: Math.min(hi, Math.max(lo, Math.round(+e.target.value || lo))) })} /></label>)
  const num = (k: 'turn' | 'jitter' | 'jitter_turn', label: string, lo: number, hi: number, step: number) => (
    <label className="kv"><span>{label}</span><input type="number" data-rep={k} min={lo} max={hi} step={step} value={r[k]} onChange={(e) => set({ [k]: Math.min(hi, Math.max(lo, +e.target.value || 0)) })} /></label>)
  return (
    <details className="arrange-fold repeat-fold" open data-testid="repeat-fold">
      <summary>Repeat · {repeatTotal(r)} in all <Help text="Live copies of this thing: the count along the step, rows of them a row step apart. Steps are metres on its own axes (x across, y up, z depth) and turn with it. Turn adds degrees per copy; jitter moves and turns each copy a little, by the seed. The copies are locked: change this one and they follow. Repeat again (or its button) folds them back." /></summary>
      {int('count', 'count', 1, 100)}
      <Vec label="step (m)" v={r.step} onChange={(step) => set({ step })} step={0.05} />
      {int('rows', 'rows', 1, 50)}
      {r.rows > 1 && <Vec label="row step (m)" v={r.row_step} onChange={(row_step) => set({ row_step })} step={0.05} />}
      {num('turn', 'turn (°/copy)', -360, 360, 1)}
      {num('jitter', 'jitter (m)', 0, 10, 0.01)}
      {num('jitter_turn', 'jitter turn (°)', 0, 180, 1)}
      {(r.jitter > 0 || r.jitter_turn > 0) && int('seed', 'seed', 0, 2147483647)}
    </details>
  )
}

/** PW1 (D269): Snap's steps — moving, turning, sizing; folded, its summary says them. 0 leaves that one free. */
function SnapFold() {
  const s = useSnapSteps()
  const on = useStage((x) => x.snap)
  const num = (k: 'move' | 'turn' | 'scale', label: string, step: number) => (
    <label className="kv"><span>{label}</span><input type="number" data-snap={k} min={0} step={step} value={s[k]} onChange={(e) => s.set({ [k]: Math.max(0, +e.target.value || 0) })} /></label>)
  return (
    <details className="arrange-fold snap-fold" data-testid="snap-fold">
      <summary>Snap {on ? 'on' : 'off'} · {s.move} m · {s.turn}° · ×{s.scale} <Help text="The steps the gizmo moves, turns and sizes by while Snap is on (Q, or the magnet in the toolbar and the Assemble tools). 0 leaves that one free." /></summary>
      {num('move', 'move (m)', 0.05)}{num('turn', 'turn (°)', 1)}{num('scale', 'size', 0.05)}
      <CommandRow ids={['stage.snap']} active={on ? 'stage.snap' : undefined} />
    </details>
  )
}

/** K9a (proto03 19 §2): Clay's Properties — the picked object's tab first (D217: a pick shows it; nothing picked, the scene's facts), then
 *  the workspace's others. `testId` is the Object tab's pane (the e2e's `clay-inspector`). */
export function SceneProperties({ place, tabs = [], testId = 'clay-inspector', label }: { place: string; tabs?: PropTab[]; testId?: string; label?: string }) {
  const selected = useStage((s) => s.selected)
  const selectedCamera = useStage((s) => s.selectedCamera)
  const selectedLine = useStage((s) => s.selectedLine)
  const stageSelected = useStage((s) => s.stageSelected)
  const key = [selected ?? '', selectedCamera ?? '', selectedLine ?? '', stageSelected ? 'stage' : ''].join('|')
  return <Properties place={place} pick={key === '|||' ? null : { tab: 'object', key }} tabs={[{ id: 'object', label, body: <Pane testId={testId}><SelectionInspector /></Pane> }, ...tabs]} />
}

/** K9b (D217, proto03 19 §2): Clay's Render tab — the passes (Render passes ▶ and their state, from the left foot) and, for a shot's scene,
 *  the Still (D186: the stage still's form with its model card; no still of a bench). */
export function SceneRender() {
  const bench = useStage((s) => !!s.current && s.current.purpose !== 'stage')
  return <>
    <div className="render-passes" data-testid="render-passes"><h4>Passes</h4><ClayFoot /></div>
    {!bench && <section className="render-still" id="render-still" data-testid="render-still"><h4>Still</h4><ShotTab /></section>}
  </>
}

/** C3 (D181, 04 §4.3): Record ▶ with the seconds it will make — the open shot's range on the scene (Clay opened from the shot), else the
 *  scene's; the command says whose the animatic is when no shot opened the scene. */
function RecordButton() {
  const current = useStage((s) => s.current)
  const rendering = useStage((s) => s.rendering)
  const from = useClay((s) => s.from)
  useStory((s) => s.shots)                                                                 // the shot's range follows its record
  if (!current) return null
  const plan = animaticPlan(current, from ? { shot: from.shot, version: from.version } : null)
  return <CommandButton id="stage.record.animatic" text label={rendering ? 'Recording…' : `Record ▶ · ≈ ${plan.seconds} s`} className="primary" />
}


/** D121: the Clay level's foot — Render passes ▶ (Ctrl+Enter) for the active camera, with their state at a glance (D95 UX0 #16's row);
 *  New stage… while none is open. The frame and the clip are made from these passes at the other levels (Image · From a stage, Performance). */
export function ClayFoot() {
  const current = useStage((s) => s.current)
  const cam = useStage((s) => s.activeCamera())
  const entry = useStage((s) => s.passesEntry())
  const stale = useStage((s) => s.passesStale())
  const rendering = useStage((s) => s.rendering)
  markUsed('stage.new'); markUsed('stage.shot.passes')
  if (!current) return <div><button className="primary" onClick={() => runCommand('stage.new')}>New shot…</button></div>
  const reason = !cam ? 'no camera' : rendering ? 'rendering…' : null
  return (
    <div>
      <button className="primary" disabled={!!reason} onClick={() => runCommand('stage.shot.passes')} title="The active camera's passes — clay, depth, normals, pose, masks — rendered as the stage's assets (Ctrl+Enter)">
        {rendering ? 'Rendering…' : entry && !stale ? 'Render the passes again ▶' : 'Render passes ▶'}</button>
      <div className="estimate" data-passes-state>{reason ?? (entry ? `${cam!.name} · ${Object.keys(entry.assets).length} passes at ${entry.size.w}×${entry.size.h} · ${stale ? `revision ${entry.revision}, the scene moved on` : 'current'}` : `No passes yet for ${cam!.name}`)}</div>
    </div>
  )
}

/** D119 (SC1) → C1: the stage's own editor, in the Inspector — the frame, the contents, the ambient (D110), rename / delete. */
function StageEditor() {
  const current = useStage((s) => s.current)
  if (!current) return null
  return (
    <div className="sel-editor stage-insp" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <h4>{current.name} <span className="hint">· revision {current.revision}</span></h4>
      <div className="kv"><span>frame</span><span>{current.size.w}×{current.size.h} @ {current.size.fps} fps (the project format)</span></div>
      <div className="kv"><span>contents</span><span>{current.objects.length} objects · {current.cameras.length} cameras</span></div>
      <AmbientControl />{/* D110 (PS4): the sky under the lights */}
      <div className="verbs"><CommandRow ids={['stage.frameAll', 'stage.rename', 'stage.delete']} /></div>
    </div>
  )
}

/** SC3 (D120): an image set's own fields — the lens MoGe read from the picture (E30: it wobbles, so it is shown), the picture's camera, and
 *  whether the active camera is still within the budget E30 measured. */
function ImageSetFields({ o }: { o: StageObject }) {
  const current = useStage((s) => s.current)
  const pending = useStage((s) => s.pendingSet)
  const [lens, setLens] = useState(o.lens_deg != null ? String(o.lens_deg) : '')     // keyed by the lens (ObjectEditor): a rebuild resets it
  if (!current) return null
  const cam = current.cameras.find((c) => c.id === o.plate_camera_id)
  const b = imageSetBudget(current, o)
  const v = Number(lens)
  const ok = lens.trim() !== '' && Number.isFinite(v) && v >= 20 && v <= 150
  return (
    <>
      <div className="kv"><span>lens</span><span className="lens-field">
        <input type="number" min={20} max={150} step={0.5} value={lens} aria-label="the picture's lens" onChange={(e) => setLens(e.target.value)} />° wide · {cam?.name ?? 'no picture camera'}
        <Help text="The horizontal field of view the relief is built with: MoGe reads it from the picture, and the reading wobbles by a few degrees (E30: 75° from a PNG, 69° from its JPEG). When you know the lens, type it and Rebuild — seconds; the set and its camera take the new relief, the old one stays in the Bin." /></span></div>
      <div className="kv"><span>level</span><span data-level={o.level ? 'laid' : 'as-it-came'}>{o.level ? `laid level · the camera ${Math.abs(o.level.pitch_deg) < 0.05 ? 'level' : `${Math.abs(o.level.pitch_deg).toFixed(1)}° ${o.level.pitch_deg < 0 ? 'down' : 'up'}`}${Math.abs(o.level.roll_deg ?? 0) >= 0.1 ? `, ${Math.abs(o.level.roll_deg).toFixed(1)}° askew` : ''}` : 'as it came'}
        <Help text="SC3d / SC3f: the floor fitted to the picture's lowest rows (the walls and the things standing there left out) tells how the photograph's camera was held — tilted up or down, and askew. The set is turned so that floor is the stage floor, where the figures stand, and the picture's camera is tilted and rolled to match, so the picture still lines up through it. The things made on it follow when the set is rebuilt (unless you moved them). 'As it came' when the picture shows too little floor, or a slope steeper than 25°." /></span></div>
      <div className="kv"><span>budget</span><span className={b.within ? 'ok' : 'warn'} data-budget={b.within ? 'within' : 'beyond'}>{b.text} <Help text="E30 (D120): a relief holds for small moves. Within ±0.25 m and ±5° of the picture's camera, or an orbit of ±10° about the picture's depth, nothing tears inside the picture and its edge stays under a tenth of the frame. Beyond, the edge comes into the frame (the plate shows it) and what was hidden behind things opens up." /></span></div>
      <div className="verbs">
        <button type="button" disabled={!ok || v === o.lens_deg || !!pending} onClick={() => void st().rebuildImageSet(o.id, Math.round(v * 2) / 2)} title="Rebuild the relief with this lens (a job of seconds)">{pending ? 'Rebuilding…' : 'Rebuild with this lens'}</button>
        <button type="button" disabled={!cam} onClick={() => { if (cam) { st().selectCamera(cam.id); st().setView('camera') } }}>Look through the picture's camera</button>
      </div>
      <SetThings o={o} />
    </>
  )
}

/** D123 (SC3c): the things the author picked on the picture — each a row (renamed, removed), *Things in the picture…* to pick more, and
 *  *Make the things ▶*: the plate cleaned under them, the relief rebuilt from it, each a Pixal3D model standing where it stood. */
function SetThings({ o }: { o: StageObject }) {
  const making = useThings((s) => s.making)
  const mesh = useSession((s) => s.capabilities?.mesh?.model_id)
  const things = o.things ?? []
  const todo = things.filter((t) => !t.mesh_asset_id).length
  const why = !mesh ? "the 3D models need Pixal3D, which this variant does not carry" : !todo ? (things.length ? 'every thing is made' : 'pick a thing first') : making.length ? 'making…' : ''
  return (
    <div className="set-things" aria-label="the set's things">
      <div className="kv"><span>things</span><span>{things.length ? `${things.length} · ${things.length - todo} made` : 'none picked'}
        <Help text="The things standing in the place (D123): pick each on the picture, then Make the things — the plate is cleaned under them (a Fill), the relief rebuilt from the clean plate at the set's lens, and each becomes a 3D model (Pixal3D, ≈ 5 min a thing) standing where it stood. Nothing is cut that you did not pick." /></span></div>
      {things.map((t) => (
        <div key={t.id} className="thing-row" data-thing={t.id}>
          <span className="name">{t.name}</span>
          <span className="hint">{t.object_id ? 'made' : 'to make'}</span>
          <span className="spacer" />
          <button type="button" className="quiet" title="Rename" aria-label={`Rename ${t.name}`} onClick={() => void useThings.getState().rename(o.id, t.id)}>✎</button>
          <button type="button" className="quiet" title="Remove from the list (its prop, if made, stays)" aria-label={`Remove ${t.name}`} onClick={() => void useThings.getState().remove(o.id, t.id)}>✕</button>
        </div>
      ))}
      <div className="verbs">
        <button type="button" onClick={() => void useThings.getState().open(o.id)}>Things in the picture…</button>
        <button type="button" className="primary" disabled={!!why} title={why || `≈ ${todo * 5 + 1} min: the clean plate, then a model of each`} onClick={() => void useThings.getState().make(o.id)}>
          {making.length ? 'Making…' : `Make the things ▶`}</button>
      </div>
    </div>
  )
}

/** D119 (SC1) → C1: an object's editor, in the Inspector — the transform, the kind's own fields, the parent, the object verbs. */
function ObjectEditor({ o }: { o: StageObject }) {
  const current = useStage((s) => s.current)
  const frame = useStage((s) => s.frame)
  const blocks = useBlocks((s) => s.version)
  // review K59 (T8): the object as the viewport shows it at the playhead — a keyed one's fields showed its unkeyed base, and a y typed at frame 60
  // wrote a key with the start's x and z: the figure snapped back
  const shown = useMemo(() => (current ? objectSampler(current, o.id)?.(frame) ?? o : o), [current, o, frame, blocks]) // eslint-disable-line react-hooks/exhaustive-deps
  const t = shown.transform
  if (!current) return null
  const still = current.purpose === 'keyframe', plain = still || plainly()        // D300: a keyframe's arrangement: nothing moves, nothing is rendered apart; D304: `plain`, a shot's in the new version: it moves
  return (
    <div className="sel-editor stage-insp" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <h4>{o.name} <span className="hint">· {plain ? kindWord(o) : <>{o.ground ? 'ground' : o.sky ? 'sky' : o.kind}{o.preset && !o.ground && !o.sky ? ` · ${o.preset}` : ''}</>}</span></h4>
      {o.parent_joint && <div className="kv held" data-held><span>held</span><span>in {current.objects.find((x) => x.id === o.parent)?.name ?? 'a figure'}'s {HAND_LABEL[o.parent_joint]} <Help text="It moves with the hand; its position and rotation below are its place on the hand (the wrist)." /> <CommandButton id="stage.object.letGo" text /></span></div>}
      {o.kind !== 'scatter' && !o.sky && <>
      <Vec label="position" v={t.pos} onChange={(pos) => st().setTransform(o.id, { ...t, pos })} />
      <Vec label="rotation" v={t.rot} onChange={(rot) => st().setTransform(o.id, { ...t, rot })} step={1} />
      <Vec label={o.kind === 'prop' ? 'size (m)' : 'scale'} v={t.scale} onChange={(scale) => st().setTransform(o.id, { ...t, scale })} step={0.05} /></>}{/* RS8 (Q22): a block's scale is its size */}
      {o.kind === 'scatter' && <ScatterFields o={o} />}{/* K7b */}
      {o.ground && <GroundFields o={o} />}{o.sky && <SkyFields o={o} />}{/* PW4 (D276) */}
      {o.repeat && <RepeatFold o={o} />}{/* PW1 (D272) */}
      {o.kind === 'prop' && <BlockSurfaces surfaces={o.surfaces ?? {}} name={o.name} ground={!!o.ground} onChange={(surfaces) => st().updateObject(o.id, { surfaces })} />}{/* PW2a (D273) */}
      {(!!o.pieces?.length || o.pieces_out) && <PiecesFold o={o} />}{/* PW3 (D275) */}
      {o.kind === 'mesh' && <ModelSurface o={o} onChange={(surfaces) => st().updateObject(o.id, { surfaces })} />}{/* D283 */}
      {takesCast(o) && !plain && <ProjectFold o={o} />}{/* PW2b (D273), D283 */}
      {o.kind === 'prop' && <PaintFold o={o} onChange={(p) => st().updateObject(o.id, p)} />}{/* PW2c (D273) */}
      {o.kind === 'mannequin' && <FigureCharacter o={o} />}
      {o.kind === 'mesh' && <MeshProp o={o} />}
      {o.kind === 'light' && <LightControls o={shown} />}{/* K7c: the light as the playhead shows it (its keyed values) */}
      {o.kind !== 'scatter' && <div className="kv"><span onContextMenu={still ? undefined : (e) => { e.preventDefault(); showMenu(e, propMenu(o.id, 'visible')) }}>visible</span>
        <span className="range-row"><input type="checkbox" aria-label="visible" checked={shown.visible} onChange={(e) => st().setProp(o.id, 'visible', e.target.checked)} /><KeyProp o={o} path="visible" /></span></div>}{/* K7c */}
      {o.kind === 'set' && !!o.place_set && plain && <div className="kv"><span>walls from behind <Help text="Left out, a camera outside the room looks into it, as when a wall is taken out of a film set." /></span>
        <span className="segmented" role="group" aria-label="walls seen from behind">{([[false, 'there'], [true, 'left out']] as const).map(([open, label]) => <button key={label} type="button" className={!!o.walls_open === open ? 'active' : ''} aria-pressed={!!o.walls_open === open} onClick={() => st().updateObject(o.id, { walls_open: open })}>{label}</button>)}</span></div>}{/* D304 (4d) */}
      {o.kind === 'set' && o.preset === 'image' && <ImageSetFields key={`${o.id}:${o.lens_deg}`} o={o} />}
      {o.kind === 'set' && !!o.profile_id && !!o.place_set?.things?.length && <div className="verbs"><CommandButton id="stage.set.things" text /></div>}{/* D180 */}
      {o.kind === 'mannequin' && <div className="kv"><span>pose</span><span><select value={shown.pose?.preset ?? 'stand'} onChange={(e) => st().applyPose(o.id, e.target.value)}>{POSE_NAMES.map((p) => <option key={p} value={p}>{p}</option>)}</select>{!plain && <span className="hint"> (Pose, over the viewport, poses the joints)</span>}</span></div>}
      {o.kind === 'mannequin' && !still && <PathFields o={o} />}{/* C2 (P9): the path as an object */}
      {o.kind === 'plane' && <div className="kv"><span>faces camera</span><input type="checkbox" checked={o.billboard} onChange={(e) => st().updateObject(o.id, { billboard: e.target.checked })} /></div>}
      {!o.parent_joint && <div className="kv"><span>parent <Help text="It moves with its parent and stays where it stands when you pick one; its transform below is then its place on the parent." /></span><select value={o.parent ?? ''} onChange={(e) => { const [k, fid, hand] = e.target.value.split(':'); if (k === 'hand') st().hold(o.id, fid, hand as 'r_hand' | 'l_hand'); else st().setParent(o.id, e.target.value || null) }}>
        <option value="">— none —</option>
        {canHold(o) && holders(current.objects).flatMap((f) => (['r_hand', 'l_hand'] as const).map((h) => <option key={`${f.id}:${h}`} value={`hand:${f.id}:${h}`}>{`${f.name} · ${HAND_LABEL[h]}`}</option>))}{/* W37: a hand, not only the figure */}
        {current.objects.filter((x) => x.id !== o.id && !descendsFrom(current.objects, x.id, o.id)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>}
      {o.kind !== 'light' && o.kind !== 'mannequin' && !plain && <GroupInFinal o={o} doc={current} />}{/* D239 */}
      {o.kind !== 'light' && !plain && <div className="kv"><span>view layer <Help text="A part of the scene rendered apart: its objects alone (clay, depth, pose on grey) become one layer of the final, and Main's passes leave them out. Main is the scene as it renders today." /></span>
        <select data-testid="object-view-layer" value={layerOf(o) ?? ''} onChange={(e) => { if (e.target.value === '+') runCommand('stage.viewLayer.new'); else st().apply((d) => withObjectIn(d, o.id, e.target.value || null), 'into view layer') }}>
          <option value="">Main</option>
          {viewLayersOf(current).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          <option value="+">New view layer…</option></select></div>}{/* K7a */}
      <div className="verbs"><CommandRow ids={['stage.object.repeat', 'stage.object.duplicate', 'stage.object.lock', 'stage.object.hide', 'stage.frameSel', 'stage.object.reset', 'stage.object.delete']} active={o.repeat ? 'stage.object.repeat' : undefined} /></div>
    </div>
  )
}

/** D119 (SC1) → C1: a camera's editor, in the Inspector — the lens, the roll, where it stands and what it looks at, and its verbs (Look
 *  through, Set from view, To shot, Key camera, rename, delete). In the viewport the camera's body takes the gizmo while its row is selected. */
function CameraEditor({ c: raw }: { c: StageCamera }) {
  const current = useStage((s) => s.current)
  const view = useStage((s) => s.view)
  const frame = useStage((s) => s.frame)
  const c = useMemo(() => (current ? sampleCamera(raw, keyframesOf(current).camera[raw.id], frame) : raw), [current, raw, frame])   // review K59 (T8): as keyed at the playhead
  if (!current) return null
  markUsed('stage.camera.setFromView'); markUsed('stage.camera.delete'); markUsed('stage.view.camera'); markUsed('stage.camera.rename'); markUsed('stage.anim.keyCamera')
  return (
    <div className="sel-editor stage-insp" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <h4>{c.name} <span className="hint">· camera{current.active_camera === c.id ? ' · active' : ''}</span></h4>
      <Vec label="position" v={c.pos} onChange={(pos) => st().updateCamera(c.id, { pos })} />
      <Vec label="target" v={c.target} onChange={(target) => st().updateCamera(c.id, { target })} />
      <div className="kv"><span>focal</span>
        <span className="focals">{FOCALS.map((f) => <button key={f} className={c.focal_mm === f ? 'active' : ''} onClick={() => st().updateCamera(c.id, { focal_mm: f })}>{f}</button>)}
          <NumField label="focal length (mm)" min={8} max={400} step={1} digits={1} value={c.focal_mm} onCommit={(v) => st().updateCamera(c.id, { focal_mm: Math.max(8, Math.min(400, v)) })} /> mm</span></div>
      <div className="kv"><span>sensor</span><span>{c.sensor_mm} mm · frame {current.size.w}×{current.size.h}</span></div>
      <div className="kv"><span>roll</span><NumField label="roll (°)" step={1} value={c.roll} onCommit={(v) => st().updateCamera(c.id, { roll: v })} /></div>
      <div className="verbs">
        <CommandButton id="stage.view.camera" text label={view === 'camera' ? 'Back to the free view' : 'Look through'} active={view === 'camera'} />
        <CommandButton id="stage.camera.setFromView" text label="Set from view" />
        {middleOfPlace(current, null) && <CommandButton id="stage.camera.middle" text label="In the place's middle" />}
        {current.purpose !== 'keyframe' && <><CommandButton id="stage.anim.keyCamera" text />{!plainly() && <CameraShotVerb />}</>}
        <CommandButton id="stage.camera.rename" />
        <CommandButton id="stage.camera.delete" />
      </div>
      <Help text={current.purpose === 'keyframe' || plainly() ? "Position and target are metres; drag the camera's body in the free view to move both together. Set from view puts the camera where you look from now. Look through shows what it sees." : "Position and target are metres on the stage; drag the camera's body in the free view to move both together. Set from view puts the camera where the free view is. Look through shows the frame it renders; Key camera keeps this placement at the playhead (ST4)."} />
    </div>
  )
}

/** D119 (SC1): the Camera section is the shot's camera — the active one at a glance and the verbs that act on it; each camera's own
 *  fields are under its row in the Scene's outliner (CameraEditor). */
export function CamerasTab() {
  const current = useStage((s) => s.current)
  const guides = useStage((s) => s.guides)
  const cam = useStage((s) => s.activeCamera())
  if (!current) return <span className="hint">Open or make a stage in the Shot section.</span>
  markUsed('stage.camera.add')
  return (
    <div className="stage-panel">
      <div className="head"><b>Cameras</b><span className="hint">{current.cameras.length}</span><CommandButton id="stage.camera.add" /></div>
      {cam && <>
        <div className="kv"><span>active</span><span>★ {cam.name}</span></div>
        <div className="kv"><span>lens</span><span className="focals">{FOCALS.map((f) => <button key={f} type="button" className={cam.focal_mm === f ? 'active' : ''} onClick={() => st().updateCamera(cam.id, { focal_mm: f })} title={`${f} mm on ${cam.name}`}>{f}</button>)} mm</span></div>
        <div className="verbs">
          <CommandButton id="stage.camera.setFromView" text label="Set from view" />
          {middleOfPlace(current, null) && <CommandButton id="stage.camera.middle" text label="In the place's middle" />}
          <CommandButton id="stage.anim.keyCamera" text label="Key camera" />
          <CommandButton id="stage.guides" text label="Guides" active={guides} />
        </div>
        <div className="verbs"><CameraShotVerb /></div>
        <Help text="The shot renders through the active camera (★). The pill over the viewport looks through it and picks another; drag its body in the free view to move it, or type where it stands under its row in Scene; Set from view puts it where the free view is. D121 (AW4)." />
      </>}
    </div>
  )
}

// ST2 (16 §3d): presets (built-in + the project's saved ones), the pose verbs, the selected joint's angles. While this tab is open the
// viewport shows the joint pickers: click a joint for the rotate gizmo, click a hand / foot handle and drag it (two-bone IK).
/** CA1 (01 §9a): the figure's level — Simple blocks, Detailed refines (the starter set's mannequin follows the same joints: keys, clips and
 *  the pose pass are unchanged) — and, at the Detailed level, the hands' presets as turns of its finger bones (keyed with the pose). */
/** D300: somebody with a 3D body of their own whose hands are the model's own (D296): neither the figure's kind nor its fingers show on them. */
function useOwnHands(o: StageObject | null, asked: boolean): boolean {
  const [own, setOwn] = useState(true), on = asked && !!o?.shadow_proxy
  const pid = o?.profile_id, vid = o?.version ?? useStory.getState().profiles.find((p) => p.id === pid)?.current
  useEffect(() => {
    let live = true
    if (on && pid && vid) void loadShellRig(pid, vid).then((r) => { if (live) setOwn(r?.own_hands ?? true) })
    return () => { live = false }
  }, [on, pid, vid])
  return on && own
}
function DetailLevel({ o, hands = false }: { o: StageObject; hands?: boolean }) {
  const detail = o.detail ?? null
  const hand = (side: 'r' | 'l', preset: HandPreset) => {
    const extra = viewport.handPreset?.(o.id, side, preset)
    if (!extra) { useSession.getState().toast('The Detailed mannequin is not on screen yet (it loads from the starter set)', 'info'); return }
    st().setBones(o.id, extra, `${side === 'r' ? 'right' : 'left'} hand · ${preset}`)
  }
  return (
    <div className="detail-level">
      {!hands && <div className="kv"><span>figure</span>
        <span className="segmented" role="group" aria-label="figure">
          {([['female', '♀'], ['male', '♂']] as const).map(([k, label]) => (
            <button key={k} type="button" className={detail === k ? 'active' : ''} aria-pressed={detail === k} title={`the starter set's skinned mannequin, ${k} (fingers, feet, a spine of three) — it follows this figure's joints${o.profile_id ? '; a bound character\'s is set in World' : ''}`}
              onClick={() => st().setDetail(o.id, k)}>{label}</button>))}
        </span>
      </div>}
      {(detail || hands) && (['r', 'l'] as const).map((side) => (
        <div key={side} className="kv"><span>{side === 'r' ? 'right hand' : 'left hand'}</span>
          <span className="lib-grid hands">{HAND_PRESETS.map((p) => <button key={p} type="button" onClick={() => hand(side, p)} title={`${p} — the ${side === 'r' ? 'right' : 'left'} hand's fingers`}>{p}</button>)}</span>
        </div>
      ))}
    </div>
  )
}

export function PosesTab() {
  const current = useStage((s) => s.current)
  const o = useStage((s) => s.object(s.selected))
  const joint = useStage((s) => s.selectedJoint)
  const bone = useStage((s) => s.selectedFinger)
  const posing = useStage((s) => s.posing)
  const userPoses = useStage((s) => s.userPoses)
  const frame = useStage((s) => s.frame)
  const profiles = useStory((s) => s.profiles)
  const shown = useMemo(() => (o && current ? sampleDoc(current, frame).objects.find((x) => x.id === o.id) ?? o : null), [current, frame, o])   // AP1b: the pins at the playhead
  const read = !!(o?.body as { skeleton?: unknown } | null | undefined)?.skeleton                      // S3 (D316): joints of its model's own, the fingers too
  const modelHands = useOwnHands(o ?? null, current?.purpose === 'keyframe' || plainly()) && !read, fingers = read || (!!o?.detail && !modelHands)
  if (!current) return <span className="hint">Open or make a stage in the Shot section.</span>
  markUsed('stage.pose.mirror'); markUsed('stage.pose.reset'); markUsed('stage.pose.save'); markUsed('stage.pose.unpin'); markUsed('stage.pose.saveForCharacter')
  const still = current.purpose === 'keyframe' || (plainly() && current.purpose !== 'stage')   // D300: no clips, no trail; D304: a shot's clay has them, its motions in a tab of their own
  if (!o || o.kind !== 'mannequin') return still || plainly() ? null : <><MotionLibrary /><div className="stage-panel"><div className="head"><b>Poses</b></div><span className="hint">No figure selected. <Help text="Select a figure, then Pose (over the viewport, or its right-click): click a joint for the rotate gizmo, or drag a hand / foot handle." /></span></div></>
  const joints = effectiveJoints(shown ?? o)                                      // C2 (P8): from the figure as it is at the playhead, so a second joint keeps the first
  const all = plainly()                                                           // S2 (D315): every joint of the skeleton; today's form keeps the twelve
  const at = joint ?? (all && bone ? jointOfOld(bone) : null), pose = (shown ?? o).pose
  const v = at ? joints[at] ?? st().namedOf?.(o.id)?.(pose?.extra)[at as SkeletonJoint] ?? [0, 0, 0] : null
  const setJoint = (nv: number[]) => { if (at) st().setJoints(o.id, { ...joints, [at]: nv }) }
  const pick = (j: string) => { const b = viewport.boneOf?.(o.id, j); if (b) st().selectFinger(b); else st().selectJoint(j || null) }
  return (
    <>
    {!still && !plainly() && <MotionLibrary />}{/* CA1: clips from the library first; presets and keys by hand below */}
    <div className="stage-panel">
      <div className="head"><b>{o.name}</b><span className="hint">pose · {o.pose?.preset ?? 'stand'}{Object.keys(o.pose?.joints ?? {}).length ? ' (edited)' : ''}</span></div>
      {modelHands ? <div className="kv"><span>hands</span><span className="hint">the model’s own <Help text="They stay as they were made. To bend the fingers, switch the fitted hands on in the character’s 3D body." /></span></div> : <DetailLevel o={o} hands={read && plainly()} />}
      {(() => {                                                          // D119 (SC2): the poses behind a + — the built-in ones and the project's saved ones
        const edited = Object.keys(o.pose?.joints ?? {}).length > 0
        // AP1b (D141): a bound figure's character's own poses too; a starter pose it has its own version of takes that
        const own = castPoses(o), who = profiles.find((p) => p.id === o.profile_id)?.name ?? 'the character'
        const built = POSE_NAMES.map((p) => ({ id: `preset:${p}`, label: p, icon: <PersonStanding size={18} />, hint: own[p] ? `built in · ${who}'s own version` : 'built in' }))
        const mine = Object.keys(own).filter((n) => !POSE_NAMES.includes(n)).map((n) => ({ id: `own:${n}`, label: n, icon: <UserRound size={18} />, hint: `${who}'s own · fitted to the body` }))
        const saved = Object.entries(userPoses).map(([name, def]) => ({ id: `saved:${name}`, label: name, icon: <Bookmark size={18} />, hint: `saved in this project · from ${def.preset ?? 'stand'}` }))
        const items = [...built, ...mine, ...saved]
        const cur = o.pose?.preset && !edited ? `preset:${o.pose.preset}` : null
        return (
          <div className="lib-row" data-group="poses"><span className="lib-label">Poses</span>
            <PresetPanel label="pose presets" items={items} showText selected={cur} chosen={items.filter((i) => i.id === cur)}
              title="The poses: the built-in ones and the ones saved in this project; a click poses the figure" saveLabel="Save this pose…"
              onSave={(name) => void st().savePose(name || `Pose ${saved.length + 1}`, o.id)}
              onPick={(id) => { const k = id.slice(0, id.indexOf(':')), n = id.slice(id.indexOf(':') + 1); if (k === 'preset') st().applyPose(o.id, n); else if (k === 'own') st().applyCharacterPose(o.id, n); else { const d = userPoses[n]; if (d) st().applyPose(o.id, d.preset ?? 'stand', d.joints) } }}
              verbs={(f) => {
                const n0 = f?.slice(f.indexOf(':') + 1) ?? ''
                if ((f?.startsWith('own:') || (f?.startsWith('preset:') && own[n0])) && o.profile_id) {
                  const p = profiles.find((x) => x.id === o.profile_id)
                  return <button type="button" className="quiet danger" onClick={() => void askConfirm({ title: `Delete ${who}'s "${n0}"?`, okLabel: 'Delete', danger: true }).then((ok) => { if (ok && p) void useStory.getState().deleteCharacterPose(p.id, o.version ?? p.current, n0) })}>Delete {who}'s “{n0}”</button>
                }
                if (!f?.startsWith('saved:')) return <span className="hint">Click a pose: the figure takes it; one saved here can be deleted.</span>
                const n = f.slice(6)
                return <button type="button" className="quiet danger" onClick={() => void askConfirm({ title: `Delete the pose "${n}"?`, okLabel: 'Delete', danger: true }).then((ok) => { if (ok) void st().deletePose(n) })}>Delete “{n}”</button>
              }} />
            {edited && <span className="hint">edited</span>}
          </div>)
      })()}
      <div className="verbs"><CommandButton id="stage.pose.mirror" text /><CommandButton id="stage.pose.reset" text label="Reset" /><CommandButton id="stage.pose.save" text />
        {o.profile_id && <CommandButton id="stage.pose.saveForCharacter" text label={`Save for ${profiles.find((p) => p.id === o.profile_id)?.name ?? 'the character'}…`} />}</div>
      <Pins id={o.id} pose={shown?.pose ?? null} doc={current} />
      <h4>Joint <CommandButton id="stage.pose.mode" text label={posing ? 'Done posing' : 'Pose'} active={posing} /></h4>
      <div className="kv"><span>joint</span><select data-testid="pose-joint" value={at ?? ''} onChange={(e) => (all ? pick(e.target.value) : st().selectJoint(e.target.value || null))}><option value="">{all ? '— click one in the view —' : '— click one in the viewport —'}</option>
        {all ? BODY_PARTS.filter((p) => fingers || !/_hand$/.test(p)).map((p) => <optgroup key={p} label={partWord(p)}>{jointsOf(p).map((j) => <option key={j} value={j}>{jointWord(j)}</option>)}</optgroup>)
          : JOINTS.map((j) => <option key={j} value={j}>{j}</option>)}</select></div>
      {v && (at && isJoint(at) && (isCalm(o) || (all && current.purpose === 'keyframe')) ? calmWords(at).map((word, i) => { const three = calmOf(at, v)   // S3c (D318): the same three its curves show
          return <div className="kv" key={word} data-calm={i}><span>{word}</span><NumField step={5} label={`${jointWord(at)}, ${word}, degrees`} value={Math.round(three[i] * 10) / 10 || 0} onCommit={(n) => { three[i] = n; setJoint(turnOf(at, three, v).map((x) => Math.round(x * 1e4) / 1e4 || 0)) }} /></div> })
        : <Vec label="x · y · z °" v={v} onChange={setJoint} step={5} />)}
      {fingers && <FingerRow o={o} />}
      {!still && <TrailRow o={o} />}
      <p className="hint">Gizmos <Help text="Pose shows them on the figure: orange spheres are joints (rotate), blue cubes are hands and feet (drag; elbow and shoulder follow), the small light-blue dots are finger joints (rotate; a hand preset is where they start). The figure's own transform stays on the Move / Rotate tools." /></p>
    </div>
    </>
  )
}

/** D239: how a thing is drawn in a final — its own layer, its group's layer (lit and shadowed as one object), or on the plate with the scenery. */
function GroupInFinal({ o, doc }: { o: StageObject; doc: StageDoc }) {
  const g = inFinal(doc, o)
  const n = groupOf(doc, g.root).length
  const text = g.how === 'layer' ? (n > 1 ? `its own layer, with the ${n - 1} thing${n === 2 ? '' : 's'} under it` : 'its own layer')
    : g.how === 'group' ? `in ${g.root.name}'s layer` : g.root.id === o.id ? (n > 1 ? `on the plate, with the ${n - 1} thing${n === 2 ? '' : 's'} under it` : 'on the plate (scenery)') : `on the plate, with ${g.root.name}`
  return <div className="kv" data-testid="object-in-final" data-how={g.how}><span>in a final <Help text="A thing parented to another moves with it, and the group is drawn as one object: the same layer, lit and shadowed together. The group's top decides — a 3D model or an image plane gives the group its own layer; a set or a block puts it on the plate with the scenery. Something hanging on a figure stays a layer of its own." /></span><span className="hint">{text}</span></div>
}

/** CV2 (D243): the figure's motion trail — which end it follows, how far from the playhead it stays bright, a tick every n frames. */
function TrailRow({ o }: { o: StageObject }) {
  const trail = useStage((s) => s.trail), span = useStage((s) => s.trailSpan), every = useStage((s) => s.trailEvery)
  const mine = trail?.kind === 'figure' && trail.id === o.id ? trail : null
  return (<>
    <div className="kv" data-testid="pose-trail" data-end={mine?.end ?? ''}><span>trail <Help text="The path an end of the figure takes over the clip's range, drawn in the viewport: a dot at each key (drag it: the key re-posed, the arm or leg following by the pose editor's reach; click it: go to that frame), a tick every few frames — close ticks are a slow move, far ones a fast one. Never in a render." /></span>
      <MenuButton label="Show a motion trail" icon={Spline} text items={trailItems} />
      <span className="hint">{mine ? TRAIL_ENDS.find((x) => x.end === mine.end)?.label : 'none'}</span>
    </div>
    {mine && <div className="kv"><span>bright</span>
      <select aria-label="how far from the playhead the trail stays bright" value={span} onChange={(e) => st().setTrailLook({ span: Number(e.target.value) })}>
        <option value={0}>the whole range</option><option value={12}>½ s each side</option><option value={24}>1 s each side</option><option value={48}>2 s each side</option></select>
    </div>}
    {mine && <div className="kv"><span>ticks</span>
      <select aria-label="a tick every n frames" value={every} onChange={(e) => st().setTrailLook({ every: Number(e.target.value) })}>
        <option value={1}>every frame</option><option value={2}>every 2 frames</option><option value={4}>every 4 frames</option></select>
    </div>}
  </>)
}

/** D240: the finger joint the rings are on — its name, its turn, straighten it; a hand preset (Detailed level) is where the fingers start. */
function FingerRow({ o }: { o: StageObject }) {
  const bone = useStage((s) => s.selectedFinger)
  const turn = bone ? o.pose?.joints?.[jointOfOld(bone) ?? ''] ?? o.pose?.extra?.[bone] : undefined
  return (<>
    <div className="kv" data-testid="pose-finger" data-bone={bone ?? ''}><span>finger</span>
      {bone ? <span>{fingerLabelOf(bone)}{turn ? ` · ${turn.map((x) => Math.round(x)).join(' · ')}°` : ''}</span>
        : <span className="hint">click a light-blue dot on a finger</span>}
    </div>
    {bone && <div className="verbs"><CommandButton id="stage.pose.finger.straighten" text label="Straighten" /></div>}
  </>)
}
const fingerLabelOf = (bone: string): string => {
  const j = viewport.fingerJoint?.(bone)
  return j ? FINGER_LABEL(j) : bone
}

const END_LABEL: Record<End, string> = { r_hand: 'right hand', l_hand: 'left hand', r_foot: 'right foot', l_foot: 'left foot' }
const JOINT_LABEL: Record<string, string> = { head: 'head', spine: 'chest', root: 'hips', r_shoulder: 'right shoulder', l_shoulder: 'left shoulder', r_elbow: 'right hand', l_elbow: 'left hand',
  r_hip: 'right hip', l_hip: 'left hip', r_knee: 'right knee', l_knee: 'left knee' }
const short = (s: string) => s.replace('right ', 'R ').replace('left ', 'L ')
/** AP1b (D141): the figure's pins — a toggle per hand and foot (pinned where it is now), the commands for both feet / both hands / none;
 *  the rest: each pinned end held to a thing or a joint (a select per pin — the frame the pin is read in), and what the figure looks at. */
function Pins({ id, pose, doc }: { id: string; pose: StageObject['pose'] | null; doc: StageDoc | null }) {
  const pins = (pose?.pins ?? {}) as Partial<Record<End, number[]>>, contacts = (pose?.contacts ?? {}) as Contacts, gaze = pose?.gaze ?? null
  const n = ENDS.filter((e) => pins[e]).length
  const choices = useMemo(() => (doc ? contactChoices(doc, id) : []), [doc, id])
  const key = (c: { object_id?: string | null; joint?: string | null } | null | undefined) => (c?.object_id ? `${c.object_id}:${c.joint ?? ''}` : '')
  const parse = (v: string): Contact | null => { if (!v) return null; const at = v.indexOf(':'); return { object_id: v.slice(0, at), joint: (v.slice(at + 1) || null) as Contact['joint'] } }
  const held = choices.flatMap((c) => (c.joints.length ? c.joints.map((j) => <option key={`${c.object_id}:${j}`} value={`${c.object_id}:${j}`}>{c.name} · {JOINT_LABEL[j] ?? j}</option>)
    : [<option key={c.object_id} value={`${c.object_id}:`}>{c.name}</option>]))
  const looked = choices.filter((c) => c.object_id !== SELF).map((c) => <option key={c.object_id} value={c.joints.length ? `${c.object_id}:head` : `${c.object_id}:`}>{c.name}</option>)
  return (
    <>
    <div className="lib-row" data-group="pins"><span className="lib-label">Pins</span>
      <span className="segmented" role="group" aria-label="pins">{ENDS.map((e) => (
        <button key={e} type="button" className={pins[e] ? 'active' : ''} aria-pressed={!!pins[e]} data-end={e}
          title={pins[e] ? `Unpin the ${END_LABEL[e]}` : `Pin the ${END_LABEL[e]} where it is`}
          onClick={() => (pins[e] ? st().unpinEnds(id, [e]) : st().pinEnds(id, [e]))}>{short(END_LABEL[e])}</button>))}</span>
      <CommandButton id="stage.pose.unpin" />
      <span className="hint">{n ? `${n} pinned` : 'none'}</span>
      <Help text="A pinned hand or foot stays where it is while the hips, the spine or the other limbs turn: its arm or leg bends to keep it there (red rings in Pose). Turn or drag that limb itself and the pin goes with it." />
    </div>
    {n > 0 && <div className="lib-row" data-group="contacts"><span className="lib-label">Held to</span>
      {ENDS.filter((e) => pins[e]).map((e) => (
        <span key={e} className="kv"><span>{short(END_LABEL[e])}</span>
          <select value={key(contacts[e])} data-end={e} aria-label={`the ${END_LABEL[e]} held to`} onChange={(ev) => st().setContact(id, e, parse(ev.target.value))}>
            <option value="">the figure's own space</option>{held}</select></span>))}
      <Help text="A pinned hand or foot held to a thing goes with it (a hand on a prop that is then moved); held to another figure's joint it follows that limb (a hand on a shoulder); held to one of the figure's own joints it stays on it (a hand on the hip through a walk). It is read in that frame from now on — through keys and clips too. A pose saved for a character keeps the holds to its own joints; the others become plain pins." />
    </div>}
    <div className="lib-row" data-group="gaze"><span className="lib-label">Looks at</span>
      <select value={gaze?.camera ? 'camera' : key(gaze)} aria-label="looks at" onChange={(ev) => { const v = ev.target.value; st().setGaze(id, v === 'camera' ? { camera: true, object_id: null, joint: null } : v ? { ...parse(v)!, camera: false } : null) }}>
        <option value="">— the pose's own head —</option><option value="camera">the camera</option>{looked}</select>
      <CommandButton id="stage.pose.lookAtCamera" /><CommandButton id="stage.pose.lookAway" />
      <Help text="The head turns to what the figure looks at — the active camera, a thing, or another figure's face — a third of the turn on the neck, as far as a neck goes, and keeps looking through keys and clips. A preset keeps it; Stop looking gives the head back to the pose. A pose saved for a character keeps only a look at the camera." />
    </div>
    </>
  )
}

// ST3 (16 §3e / §7): the generation form for the blocking — the method (D78: clay reference by default, exact pose as the switch), D186's
// model card (the method's models, the measured default first), image 1 locked to the pass the method takes, the reference deck (D73), the
// prompt, the size tier and the candidates; the passes render on Generate when stale (or by the button), the results land below with
// lineage to the passes. D186: the form is Clay's *Still* section (D121 had it in Image › From a stage); the clip is Performance's Stage clip
// card, the final shot its Final shot card. A still clicked here is the stage clip's start there.
/** D116: one step of the shot as a tree node — folded by its summary; the step's state and verb on the summary line (the verb's click
 *  does not fold it). */
function Step({ id, title, state, verb, children }: { id: string; title: string; state?: React.ReactNode; verb?: React.ReactNode; children: React.ReactNode }) {
  return (
    <details className="step" data-step={id} open>
      <summary><span className="tw" aria-hidden="true">▸</span><b>{title}</b>{state != null && <span className="state hint">{state}</span>}
        {verb != null && <span className="verb" onClick={(e) => e.preventDefault()}>{verb}</span>}</summary>
      <div className="step-body">{children}</div>
    </details>
  )
}

/** RS6j (D197 G2, D31): the Still's encoder — the model's alternates where it has one (Klein 9B: the Qwen3-8B GGUF by default, the fp8 the
 *  alternate); none: the model's preset's. Cleared when the method or the model changes. */
function StillEncoder() {
  const sh = useStage((s) => s.shot)
  const model = st().stillModel()
  const opts = useSession((s) => (model ? s.capabilities?.models[model]?.te_options : undefined))
  if (!opts || opts.length < 2) return null
  return <div className="kv"><span>encoder <Help text="Which weights read the words (D31). The preset's is the measured one; an alternate loads instead the first time a still runs on it." /></span>
    <select aria-label="the Still's encoder" data-testid="still-encoder" value={sh.te_id ?? ''} onChange={(e) => st().setShot({ te_id: e.target.value || null })}>
      {opts.map((o) => <option key={o.id} value={o.default ? '' : o.id}>{o.default ? `preset · ${o.label}` : o.label}{o.health === 'missing' ? ' (not fetched)' : ''}</option>)}
    </select></div>
}

export function ShotTab() {
  const current = useStage((s) => s.current)
  const cam = useStage((s) => s.activeCamera())
  const sh = useStage((s) => s.shot)
  const pv = useStage((s) => s.shotPreview)
  const err = useStage((s) => s.shotPreviewError)
  const rendering = useStage((s) => s.rendering)
  const shots = useStage((s) => s.shots)
  const shotStart = useStage((s) => s.shotStart)
  const stills = shots.filter((a) => a.kind !== 'video')
  const entry = useStage((s) => s.passesEntry())
  const stale = useStage((s) => s.passesStale())
  const caps = useSession((s) => s.capabilities?.stage)
  const [w, h] = st().shotSize()                                   // derived from `shot.tier` and `current`, both subscribed above (a selector must not return a fresh tuple)
  const method = caps?.methods[sh.method]
  const maxRefs = (pv?.params?.max_refs as number | undefined) ?? method?.models?.find((m) => m.id === (sh.model_id ?? method?.model_id))?.max_refs ?? method?.max_refs ?? 3   // D186: the picked model's room (dev: 9)
  const room = Math.max(0, maxRefs - sh.refs.length)
  const figs = (pv?.params?.figures ?? []) as { figure: number; name?: string | null; refs: number[]; span?: string | null; skipped: number }[]   // D93 (C8): the server's resolution
  const refList = (pv?.params?.ref_list ?? []) as { image: number; asset_id?: string | null; figure?: number | null; mention?: string | null }[]
  const figSlots = refList.filter((x) => x.figure).map((x) => ({ ...x, figure: x.figure!, name: figs.find((f) => f.figure === x.figure)?.name ?? 'a character' }))
  const placeSlots = refList.filter((x) => !x.figure && x.mention?.startsWith('place:') && !sh.refs.some((r) => r.asset_id === x.asset_id))   // D186 follow-up: the scene's place, added by the server
  const figLines = figs.map((f) => `figure ${f.figure} · ${f.name ?? 'a character'} → ${f.span ? f.span.replace('reference ', '') : 'no images (the sheet only)'}${f.skipped ? ` · ${f.skipped} of its set left out` : ''}`)
  const { ref: dropRef, over } = useDropTarget((d) => onlyAssets(d) && shotRefDrop(d, room).ok,
    (d) => { d.items.filter((i) => i.kind === 'asset' && i.media !== 'video').slice(0, room).forEach((i) => st().addShotRef(i.id)) }, (d) => shotRefDrop(d, room))
  // D186 follow-up: the preview follows the scene (a set bound, a figure added) — the place slot, the figures' images
  useEffect(() => { if (current) void st().refreshShotPreview() }, [current?.id, current?.revision]) // eslint-disable-line react-hooks/exhaustive-deps
  markUsed('stage.shot.generate'); markUsed('stage.shot.passes')
  if (!current) return <span className="hint">Open or make a stage in the Shot section.</span>
  const image1 = method?.image1 ?? 'clay'
  const passId = entry?.assets[image1]
  return (
    <div className="stage-panel shot-tab tree">
      <div className="head"><b>Render</b><span className="hint">{cam ? `${cam.name} · ${cam.focal_mm} mm` : 'no camera'}</span><CameraShotVerb text={false} />
        <Help text="A still of the scene through its active camera at the playhead: the method reads the scene from the pass (image 1), the model card says what draws it, the references and the figures' characters give the look. Render frame ▶ in the foot renders the passes first when they are stale. A still lands as the frame of every shot pointing at this camera; the stage's clip and its final shot are Clay › Process's (D121, D186)." /></div>
      <Step id="frame" title="Frame" state={stills.length ? `${stills.length} rendered` : entry ? 'passes ready' : 'no passes'}
        verb={<CommandButton id="stage.shot.passes" text label={rendering ? 'Rendering…' : 'Render passes'} />}>
        <div className="kv tall"><DeclLabel as="span" kind="stage_shot" k="method" />{/* K1f: StageShot's declarations */}
          <div className="method-list">
            {caps && Object.entries(caps.methods).map(([id, m]) => (
              <button key={id} className={`method${sh.method === id ? ' active' : ''}`} onClick={() => st().setShot({ method: id, model_id: null })} title={m.hint ?? m.label}>
                <b>{id === 'clay' ? 'Clay reference' : id === 'refcontrol' ? 'Exact pose' : m.label}</b>
                <span>{m.short} · {m.seconds != null ? `≈ ${Math.round(m.seconds)} s` : 'unmeasured'}{m.health === 'missing' ? ' · weights missing' : ''}</span>
              </button>
            ))}
            {!caps && <span className="hint">No Stage method in this build.</span>}
          </div></div>
        <div className="kv tall"><DeclLabel as="span" kind="stage_shot" k="model_id" />
          <ModelCards label="still model" testId="still-models" time
            items={(method?.models ?? []).map((m) => ({ id: m.id, label: m.label, hint: m.hint, license: m.license, health: m.health, seconds: m.seconds, measured: m.measured }))}
            value={sh.model_id ?? method?.model_id} onPick={(id) => st().setShot({ model_id: id === method?.model_id ? null : id })} /></div>{/* D186: the one card */}
        <StillEncoder />
        <div className="kv tall"><span>image 1 <Help text={`The ${image1} pass of this camera is the shot's first image: the method reads the scene from it.`} /></span>
          <div className="pass-row">
            <div className="ref-slot source locked" title={passId ? `the ${image1} pass, rendered at revision ${entry?.revision}` : 'render the passes first'}>
              {passId ? <img src={api.thumbUrl(passId, 256)} alt="" /> : <span className="empty">{image1}</span>}
              <span className="n">1</span>
            </div>
            <div className="pass-side">
              {entry ? <span className="hint">{Object.keys(entry.assets).length} passes · {entry.size.w}×{entry.size.h}{stale ? ` · from revision ${entry.revision}, the scene moved on — re-rendered on Generate` : ' · current'}</span>
                : <span className="hint">No passes yet. <Help text="Render frame renders them first; Render passes renders them alone." /></span>}
              {entry && stale && <label className="hint check"><input type="checkbox" checked={sh.use_as_is} onChange={(e) => st().setShot({ use_as_is: e.target.checked })} /> use as is</label>}
            </div>
          </div></div>
        <div className="kv tall"><span>references{method ? <span className="hint"> · {maxRefs}</span> : null}{sh.refs.length > 0 && <CommandButton id="stage.shot.clearRefs" size={13} />}</span>
          <div>
            <div ref={dropRef} className={`ref-slots shot-refs${over ? ' over' : ''}`}>
              {placeSlots.map((x) => (
                <div key={`place-${x.image}`} className="ref-slot figure-slot place-slot" data-testid="still-place-slot" title={`image ${x.image}: the scene's place — its set picture, so the still keeps the background (added for the scene's set; put your own picture of it in the deck to use that instead)`}>
                  {x.asset_id ? <img src={api.thumbUrl(x.asset_id, 256)} alt="" /> : null}<span className="n">{x.image}</span><span className="fig-badge">place · {x.mention!.slice(6)}</span>
                </div>
              ))}
              {sh.refs.map((r, i) => (
                <div key={r.asset_id} className="ref-slot" title={`reference image ${i + 2 + placeSlots.length}`}>
                  <img src={api.thumbUrl(r.asset_id, 256)} alt="" /><span className="n">{i + 2 + placeSlots.length}</span>
                  <button className="quiet x" title="Remove" onClick={() => st().removeShotRef(r.asset_id)}>✕</button>
                </div>
              ))}
              {figSlots.map((x) => (
                <div key={x.image} className="ref-slot figure-slot" title={`image ${x.image}: ${x.name}'s reference — bound to figure ${x.figure} (World's set, not the deck's)`}>
                  {x.asset_id ? <img src={api.thumbUrl(x.asset_id, 256)} alt="" /> : null}<span className="n">{x.image}</span><span className="fig-badge">fig {x.figure} · {x.name}</span>
                </div>
              ))}
              {room - figSlots.length - placeSlots.length > 0 && <div className="ref-slot" title="drop a picture from the Bin here"><span className="empty">{sh.refs.length + figSlots.length + placeSlots.length + 2}</span></div>}
            </div>
            {figLines.length > 0 && <ul className="figure-lines" aria-label="the figures and their reference images">{figLines.map((t) => <li key={t}>{t}</li>)}
              {pv?.params?.bind_refs === false && <li className="muted">this method reads the figures' images by their notes — not bound in its prompt</li>}
              {/* journal 2026-10-17 18:03: exact pose (one reference slot) drew both figures as figure 1's character; clay carried each one's images */}
              {figs.length > 1 && figs.some((f) => !f.refs?.length) && <li className="warn">this model has room for {maxRefs} reference image{maxRefs === 1 ? '' : 's'}: {figs.filter((f) => !f.refs?.length).map((f) => `figure ${f.figure}`).join(', ')} only get{figs.filter((f) => !f.refs?.length).length === 1 ? 's' : ''} words — for several characters use a method or a model with more room (Clay reference; FLUX.2 dev takes 9)</li>}</ul>}
            {!figLines.length && current.objects.some((o) => o.kind === 'mannequin') && <p className="hint">Figures not bound <Help text="Bind a figure to a World character (Inspector › character, or right-click ▸ Bind to a character): its reference images and sheet go into the frame, figure by figure, left to right." /></p>}
            {sh.method === 'refcontrol' && !sh.refs.length && <p className="disabled-why">Exact pose needs one reference image (image 2): drop a picture from the Bin on the deck.</p>}
          </div></div>
        {sh.refs.map((r, i) => <div key={r.asset_id} className="kv"><span>image {i + 2}</span><input value={r.note ?? ''} placeholder="shows … (one phrase)" onChange={(e) => st().setShot({ refs: sh.refs.map((x) => (x.asset_id === r.asset_id ? { ...x, note: e.target.value } : x)) })} /></div>)}
        <div className="kv tall"><DeclLabel as="span" kind="stage_shot" k="prompt_text" /><textarea className="shot-prompt" rows={3} value={sh.prompt_text} placeholder="what the scene is — after the method's own sentence about image 1" onChange={(e) => st().setShot({ prompt_text: e.target.value })} /></div>
        <div className="kv"><span>size</span><span className="segmented"><button className={sh.tier === 'draft' ? 'active' : ''} onClick={() => st().setShot({ tier: 'draft' })}>Draft</button><button className={sh.tier === 'full' ? 'active' : ''} onClick={() => st().setShot({ tier: 'full' })}>Full</button><span className="hint"> {w}×{h}</span></span></div>
        <div className="kv"><span>count</span><span className="angle-count"><button onClick={() => st().setShot({ count: Math.max(1, sh.count - 1) })} disabled={sh.count <= 1}>−</button><span>{sh.count}</span><button onClick={() => st().setShot({ count: Math.min(4, sh.count + 1) })} disabled={sh.count >= 4}>+</button></span></div>
        {pv?.params?.prompt ? <div className="kv tall"><span>reads <Help text="The prompt as the method sends it: its own sentence about image 1, then yours." /></span><p className="hint prompt-preview">{String(pv.params.prompt)}</p></div> : null}
        {err && <p className="disabled-why">{err}</p>}
        {pv && pv.missing.length > 0 && <p className="disabled-why">Weights missing for this method: {pv.missing.map((m) => m.model_id).join(', ')} — Models › Fetch.</p>}
        <div className="kv tall"><span>results{stills.length ? <span className="hint"> · {stills.length}</span> : null}</span>
          <div>
            {!stills.length && <span className="hint">None yet. <Help text="The frames of this stage land here and in the Bin (lineage: the pass and the references). Click one: it is the start of the stage's clip (Animate › Performance › Stage clip)." /></span>}
            <div className="shot-results">{stills.slice(0, 12).map((a) => <img key={a.id} className={`shot-thumb${shotStart === a.id ? ' start' : ''}`} src={api.thumbUrl(a.id, 256)} alt="" title={`${a.model_id ?? ''} · seed ${a.seed ?? ''} — click: the stage clip starts from this frame`} onClick={() => st().setShotStart(shotStart === a.id ? null : a.id)} />)}</div>
          </div></div>
        <div className="still-foot" data-testid="still-foot"><StageFoot /></div>{/* D186: the still's own verb and estimate, in its section (Clay's foot stays the passes') */}
      </Step>
    </div>
  )
}

/** proto04_UI WF19 (WD2): the empty stage of a shot whose Flow node is set *where: ‹a World place›* offers that place first (`stage.shot.place`). */
function ShotPlaceCard({ stageId }: { stageId: string }) {
  useStory((s) => s.profiles); useStory((s) => s.flowNodes)                 // re-render as the place or the node changes
  const p = shotPlace()
  if (!p || stageId !== st().current?.id) return null
  return <CommandButton id="stage.shot.place" text label={p.built ? `Lay ${p.name}'s set` : `Build ${p.name}'s set in World ▸`} />
}

/** The project's stages, poses and meshes, loaded when a project opens (Animate's column mounts it, D95 AN1). */
export function useStageLoad(): void {
  const project = useSession((s) => s.project)
  useEffect(() => { if (project?.open) { void st().load(); void st().loadPoses(); void st().loadMeshes(); void st().loadTemplates() } }, [project?.path]) // eslint-disable-line react-hooks/exhaustive-deps
}

/** Clay's foot while the Still section is in view (D186; D95 AN1's Image › From a stage foot before it): New stage, else Render frame ×n
 *  with its estimate and the model that runs. */
export function StageFoot() {
  const current = useStage((s) => s.current)
  const rendering = useStage((s) => s.rendering)
  const pv = useStage((s) => s.shotPreview)
  const err = useStage((s) => s.shotPreviewError)
  const count = useStage((s) => s.shot.count)
  const cam = useStage((s) => s.activeCamera())
  const shots = useStory((s) => s.shots), openShot = useStory((s) => s.shotId)
  const keyShot = current ? shotOfStage(shots, openShot, current.id, cam?.id ?? null) : null
  const clayKeys = (versionOf(keyShot)?.keys ?? []).filter((k) => !k.picture).length               // D246 (KY2): the keys still clay
  const keyCount = versionOf(keyShot)?.keys.length ?? 0, keySeed = versionOf(keyShot)?.key_seed ?? null   // D248: the keys' one seed
  markUsed('stage.new'); markUsed('stage.shotKey.draw'); markUsed('stage.shotKey.newSeed')
  if (!current) return <div><button className="primary" onClick={() => runCommand('stage.new')}>New shot…</button></div>
  const missing = pv?.missing ?? []                                                                            // ST3: the verb and its estimate
  const reason = !cam ? 'no camera' : rendering ? 'rendering the passes…' : err ? err : !pv ? 'preparing…' : missing.length ? `weights missing: ${missing.map((m) => m.model_id).join(', ')}` : pv.estimate.vram_fit === 'over' ? 'VRAM estimate exceeds the budget' : null
  return (
    <div>
      <button className="primary" disabled={!!reason} onClick={() => runCommand('stage.shot.generate')} title="Render the passes if they are stale, then queue the frame (Ctrl+Enter)">Render frame{count > 1 ? ` ×${count}` : ''} ▶</button>
      <div className="estimate">{reason ? <span style={{ color: 'var(--fg3)' }}>{reason}</span> : <><span className={`dot ${pv?.estimate.vram_fit ?? 'ok'}`} />≈ {Math.round((pv?.estimate.seconds ?? 0) * count)} s · {String(pv?.params?.label ?? '')}</>}</div>
      {keyCount > 0 && <div className="shot-keys-seed" data-testid="keys-seed">
        <span title="every key of this shot is drawn with this seed, so the keys share one look (E87); a new seed redraws nothing by itself">keys' seed</span>
        <NumField label="the keys' seed" min={1} step={1} digits={0} value={keySeed ?? 0} onCommit={(v) => void st().setKeySeed(v >= 1 ? Math.round(v) : null)} />
        <CommandButton id="stage.shotKey.newSeed" />{keySeed == null && <span className="muted">a new one on the first draw</span>}
      </div>}
      {clayKeys > 0 && <div className="shot-keys-draw">
        <button className="primary" disabled={!!reason} onClick={() => runCommand('stage.shotKey.draw')} data-testid="draw-keys"
          title="Each shot key still clay drawn with this form's model and settings — one job each on the queue, the picture on its key">Draw the keys ×{clayKeys} ▶</button>
        {!reason && <div className="estimate">≈ {Math.round((pv?.estimate.seconds ?? 0) * clayKeys)} s · one job a key</div>}
      </div>}
    </div>
  )
}

// ------------------------------------------------------------------ keys (U1, D157: the shell's, frame/keyHosts.tsx — not the Strip's)
function useStageKeys(): void {
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (useSession.getState().ui.suite !== 'stage') return
      if (document.querySelector('.ctx-menu')) return                     // D90: an open menu owns the arrows, Space and Enter
      if (inField(e)) { if (!plainly()) primaryInField(e, ['stage.shot.passes']); return }   // D90 (B1): a key typed into a field never reaches the tools (Delete deleted the object)
      if (viewport.alone) { handleKeyFor('stage', e, (c) => ['stage.undo', 'stage.redo', 'stage.pose.mirror', 'stage.frameAll'].includes(c.id)); return }   // 3d: only what a pose needs
      if (st().current?.purpose === 'keyframe' || plainly()) { handleKeyFor('stage', e); return }   // D300: nothing moves in it: no transport
      handleKeysAt('stage', e)                                           // D121: Clay's reach — the stage's keys, then the one transport and the mode keys (animateCommands.ts)
    }
    window.addEventListener('keydown', h)
    // viewport check: a choice made in one of Clay's selects gives the keys back to the tools — the select kept the focus, and its typeahead
    // took the next tool key (R turned the pose preset into `run`, wiping the pins and contacts)
    const blur = (e: Event) => { const t = e.target; if (t instanceof HTMLSelectElement && t.closest('.stage-panel, .sel-facts') && useSession.getState().ui.suite === 'stage') t.blur() }
    document.addEventListener('change', blur, true)
    return () => { window.removeEventListener('keydown', h); document.removeEventListener('change', blur, true) }
  }, [])
}
registerKeyHost('stage', function StageKeys() { useStageKeys(); return null })

// ------------------------------------------------------------------ Strip
export function Strip() {
  const guides = useStage((s) => s.guides)
  const pip = useStage((s) => s.pip)
  const current = useStage((s) => s.current)
  if (!current) return <div className="stage-strip-wrap"><div className="stage-strip"></div></div>
  return (
    <div className="stage-strip-wrap">
      <div className="stage-strip">
        
        <CommandButton id="stage.guides" active={guides} />
        <CommandButton id="stage.view.pip" active={pip} />{/* D121 (AW4); the view switch is the camera pill over the viewport */}
        <CommandButton id="stage.frameAll" />
        <span className="spacer" />
        <span className="hint">{current.name} · {current.size.w}×{current.size.h}</span>
      </div>
    </div>
  )
}

// ST4 (16 §8) → D121 (AW2): Clay's timeline — the one transport (anim.*: play, step, the range's ends, previous / next key) with the frame
// field, the range and the stage's key verbs; then the one timeline: the range as the work area (its ends dragged), a row for the active
// camera and one for each keyed object — a motion clip's bake as a bar, single keys as diamonds (drag one to move it, right-click to remove
// it, click to go to it). Nothing keyed: the ruler alone (the bar), as ArtCraft's collapsed timeline.
/** U5d: the shot this stage camera is for — the Story store's open shot when it is, else the first whose current version looks through it. */
function useLineShot(stageId: string, cameraId: string | null) {
  const shots = useStory((s) => s.shots)
  const sel = useStory((s) => s.shotId)
  return useMemo(() => {
    const mine = (x: (typeof shots)[number]) => { const v = x.versions.find((y) => y.id === x.current) ?? x.versions[0]; return !!cameraId && v?.stage_id === stageId && v.camera_id === cameraId }
    return shots.find((x) => x.id === sel && mine(x)) ?? shots.find(mine) ?? null
  }, [shots, sel, stageId, cameraId])
}

/** U5d: the timeline's read-only rows — the shot's lines (each as long as its voice) and each bound figure's stretches with its back to
 *  the active camera, saying when its character has no back view (right-click: make it in World). */
function useReadOnlyRows(current: StageDoc, cam: StageCamera | null, start: number, end: number): Lane[] {
  const shot = useLineShot(current.id, cam?.id ?? null)
  const node = useStory((s) => (shot?.owner_node ? s.flowNodes[shot.owner_node] : undefined))
  const secs = useStory((s) => s.audioSecs)
  const profiles = useStory((s) => s.profiles)
  const version = useBlocks((s) => s.version)
  const picked = useStage((s) => s.selectedLine)
  useEffect(() => { const ids = (node?.lines ?? []).map((l) => l.audio_asset_id).filter((x): x is string => !!x); if (ids.length) void useStory.getState().loadAudioSecs(ids) }, [node])
  const away = useMemo(() => (cam ? current.objects.filter((o) => o.kind === 'mannequin' && o.visible).map((o) => ({ o, at: awayStretches(current, o.id, cam.id, start, end) })).filter((x) => x.at.length) : []),
    [current, cam, start, end, version])   // eslint-disable-line react-hooks/exhaustive-deps
  const out: Lane[] = []
  const v = shot ? shot.versions.find((x) => x.id === shot.current) ?? shot.versions[0] : null
  const spans = node ? lineSpans(node.lines, secs, v?.range?.start ?? start, current.size.fps || 24) : []
  const who = (id: string | null) => (id ? profiles.find((p) => p.id === id)?.name ?? 'someone' : 'narrator')
  // RS4b (D197 Q19): the Lines track — the shot's lines at their place, each as long as its voice; a click puts its editor in the Inspector, the
  // right-click adds one or voices / removes the one under it
  const lineAt = (e?: React.MouseEvent) => { const x = (e?.target as HTMLElement | undefined)?.closest('[data-line]')?.getAttribute('data-line'); return x == null ? null : Number(x) }
  const addLine = () => { if (!node) return; const i = node.lines.length
    void useStory.getState().patchNode(node.id, { lines: [...node.lines, { speaker: null, text: '', audio_asset_id: null, audio_text: null, speed: null, audio_speed: null }] }).then(() => st().selectLine(i)) }
  if (node) out.push({ id: 'lines', label: 'Lines', data: { kind: 'lin' }, selected: picked != null,
    title: spans.length ? `${shot?.name}'s lines, one after another from the shot's start, each as long as its voice — a click: its editor; right-click: add one` : 'no lines yet — right-click: add one',
    onSelect: (e) => { const i = lineAt(e); if (i != null) st().selectLine(i) },
    lane: 'lines', empty: !spans.length, main: true, readOnly: true,
    menuItems: (e): MenuItem[] => { const i = lineAt(e)
      return [...(i != null ? [{ label: `Edit line ${i + 1}`, run: () => st().selectLine(i) },
        { label: node.lines[i]?.audio_asset_id ? 'Voice it again' : 'Voice it', run: () => void import('../story/storyCommands').then((m) => m.runOnItem({ line: { node: node.id, index: i } }, 'story.flow.voiceLine')) },
        { label: 'Remove the line', danger: true, run: () => { void useStory.getState().patchNode(node.id, { lines: node.lines.filter((_, k) => k !== i) }); st().selectLine(null) } }, sep] : []),
        { label: 'Add a line', run: addLine }] },
    bars: spans.map((l) => ({ id: `ln${l.index}`, from: l.from, to: l.to, className: `line${l.estimated ? ' estimated' : ''}${picked === l.index ? ' picked' : ''}`, label: `${who(l.speaker)}: ${l.text}`,
      data: { line: String(l.index) },
      title: `${who(l.speaker)}: “${l.text}” — ${l.seconds.toFixed(1)} s${l.estimated ? ' (not voiced yet: timed by its words)' : ''} — a click: its editor` })) })
  for (const { o, at } of away) {
    const p = o.profile_id ? profiles.find((x) => x.id === o.profile_id) : undefined
    const pv = p ? p.versions.find((x) => x.id === (o.version ?? p.current)) ?? p.versions[0] : undefined
    const noBack = !!p && p.cls === 'character' && !pv?.anim_ref_back_asset_id
    out.push({ id: `away:${o.id}`, label: 'back to camera', data: { kind: 'away' },
      bars: at.map(([a, b]) => ({ id: `aw${a}`, from: a, to: b, className: `away${noBack ? ' warn' : ''}`, label: noBack ? 'no back view' : 'back to camera',
        title: `${p?.name ?? o.name} faces away from ${cam!.name} here${noBack ? `, and has no back view — right-click: make it in World` : ''}` })),
      lane: 'away', empty: false, readOnly: true,
      menuItems: () => [{ label: `Make ${p?.name ?? o.name}'s back view in World ▸`, disabled: !p || p.cls !== 'character',
        run: () => { if (!p) return; useStory.getState().selectProfile(p.id, pv?.id ?? null); navigate({ suite: 'story', tab: 'cast' }) } }] })
  }
  return out
}

/** What the timeline of a scene shows and does: its lanes with their keys, motions and menus. Today's Clay has it under its viewer; the Shot
 *  room lays the lanes under its keyframes (D304, `bare`: without the shot's keys, its lines and the marks for a missing back view). */
export function useSceneTimeline(bare = false) {
  const w = (today: string, plain: string) => (bare ? plain : today)
  const current = useStage((s) => s.current)!
  const frame = useStage((s) => s.frame)
  const playing = useStage((s) => s.playing)
  const selected = useStage((s) => s.selected)
  const selectedCamera = useStage((s) => s.selectedCamera)
  const sketchLayer = useStage((s) => s.sketchLayer)
  const pickedBid = useStage((s) => s.selectedBar)                                                   // S4: the motion that is picked
  const pickedName = useStage((s) => s.selectedJoint), pickedBone = useStage((s) => s.selectedFinger)   // S2 (D315): the row of its part is lit
  const timelineView = useStage((s) => s.timelineView)
  const lineShot = useLineShot(current.id, current.active_camera ?? null)              // D246 (KY1): the open shot's keys
  const keyVersion = versionOf(lineShot)
  const shotKeys = useMemo(() => keyVersion?.keys ?? [], [keyVersion])
  const kr0 = keyVersion?.range?.start ?? current.range.start, kr1 = keyVersion?.range?.end ?? current.range.end
  const keyStates = useMemo(() => shotKeys.map((sk) => keyState(current, sk, { start: kr0, end: kr1 })), [current, shotKeys, kr0, kr1])
  const k = keyframesOf(current)                                                  // derived from `current` (subscribed): a selector must not return a fresh object
  const keyed = [...new Set([...keyedFramesOf(k, current.active_camera), ...barFrames(current)])].sort((a, b) => a - b)
  const { start, end } = current.range
  const cam = current.cameras.find((c) => c.id === current.active_camera) ?? null
  const camKeys = cam ? (k.camera[cam.id] ?? []).map((x) => x.frame) : []
  const tracks = current.tracks ?? {}, pickedAt = pickedJoint({ selectedJoint: pickedName, selectedFinger: pickedBone })
  const blockErrors = useBlocks((s) => s.errors)
  // U5e (04 §3.2): a thing held in a figure's hand has a track too — carried, it goes where the hand goes
  const objects = current.objects.filter((o) => (o.kind === 'mannequin' && o.visible) || (k.objects[o.id] ?? []).length > 0 || (tracks[o.id] ?? []).length > 0 || (!!o.parent_joint && !!o.parent))   // C2: every figure has its track (a clip is dropped on it)
  const skeletons = current.objects.filter((o) => (k.skeleton?.[o.id] ?? []).length > 0)        // CS3: the figures with skeleton keys
  const blockEnd = (b: MotionBlock) => b.start + Math.max(1, b.length) - 1
  const span = stageSpan(Math.max(end, sceneLength(current) - 1), [...camKeys, ...objects.flatMap((o) => (k.objects[o.id] ?? []).map((x) => x.frame)), ...objects.flatMap((o) => (tracks[o.id] ?? []).map(blockEnd)),
    ...skeletons.flatMap((o) => k.skeleton![o.id].map((x) => x.frame + x.transition)), ...sketchOf(current).flatMap((l) => l.keys.map((x) => x.frame))])
  markUsed('stage.anim.keyCamera'); markUsed('stage.anim.keyObject'); markUsed('stage.anim.removeKey')
  const row = (id: string, label: string, frames: number[], sel: boolean, onSelect: () => void, onKey?: () => void): TLRow => {   // C1 (P11): the row's own key
    const { runs, singles } = keyRuns(frames)
    return { id, label, selected: sel, onSelect, data: { kind: id.slice(0, 3) }, ...(onKey ? { onKey, keyTitle: `Key ${label} at frame ${frame}` } : {}),
      bars: runs.map(([a, b]) => ({ id: `${a}`, from: a, to: b, label: `motion · ${b - a + 1}`, className: 'motion', title: w(`${b - a + 1} keys frame by frame (a motion clip), frames ${a}–${b}`, `a motion as ${b - a + 1} keys, one a frame, from ${a} to ${b}`) })),
      keys: singles.map((f) => ({ frame: f, title: `key at frame ${f} — click: go there; drag: move it; right-click: move it to the playhead or remove it` })) }
  }
  // D247: a group per thing, a lane per kind of key in it — folded, hidden, added and deleted from the lanes' menus; kept with the scene
  const readOnly = useReadOnlyRows(current, cam, start, end), extraRows = bare ? [] : readOnly
  const lanes = lanesOf(current)
  const added = new Set(lanes.added)
  const wayOf = (ks: { frame: number; ease: string }[] | undefined, f: number) => WAYS.find((x) => x.ease === ks?.find((y) => y.frame === f)?.ease)?.label.toLowerCase() ?? ''   // CV1: the key's way in, in its title
  const keyTitle = (ks: { frame: number; ease: string }[] | undefined) => (kk: { frame: number }) => `key at frame ${kk.frame} (${wayOf(ks, kk.frame)}) — click: go there; drag: move it; right-click: how it is reached, move it to the playhead or remove it`
  const groups: LaneGroup[] = []
  // D246 (KY1): the shot's keys on a lane of their own, at the top — never touched by the animation keys' commands
  if (!bare && lineShot && keyVersion) groups.push({ id: 'g:shk', label: 'Shot keys', lanes: [{ id: `shk:${lineShot.id}`, label: 'Shot keys', lane: 'shk', empty: !shotKeys.length, main: true, readOnly: true,
    data: { kind: 'shk' }, onKey: () => void st().takeShotKey(), keyTitle: `Take a shot key at frame ${frame}`,
    title: shotKeys.length ? `${lineShot.name}'s keys — the moments its clip is made from` : 'no shot keys yet — the ◆ takes one at the playhead',
    keys: shotKeys.map((sk, i) => ({ frame: sk.frame, className: `shot-key ${keyStates[i]}`,
      title: `shot key at frame ${sk.frame} — ${KEY_STATE_WORDS[keyStates[i]]}; click: go there; drag: move it; right-click: take it again or remove it` })),
    menuItems: () => [{ cmd: 'stage.shotKey.take' }, { cmd: 'stage.shotKey.draw' }, ...(shotKeys.length ? [{ cmd: 'stage.shotKey.newSeed' }, sep, { cmd: 'clay.draft.new.fromKeys' }, { cmd: 'clay.draft.new.fromKeysDepth' },   // KY3
      sep, { label: 'Remove every shot key…', danger: true, run: () => void removeShotKeys(null) }] : [])] }] })
  if (cam) {                                                                    // U5e (04 §3.2): the camera's track, keyed or not
    const cr = row(`cam:${cam.id}`, `camera · ${cam.name}`, camKeys, selectedCamera === cam.id, () => st().selectCamera(cam.id), () => st().keyCamera())
    cr.keys = cr.keys?.map((kk) => ({ ...kk, title: keyTitle(k.camera[cam.id])(kk) }))
    groups.push({ id: 'g:cam', label: `camera · ${cam.name}`, lanes: [{ ...cr, lane: 'cam', empty: !camKeys.length, main: true }] })
  }
  const skeletonOf = (id: string) => k.skeleton?.[id] ?? []
  const propsOf = propKeysOf(current)
  const awayOf = new Map(extraRows.filter((r) => r.id.startsWith('away:')).map((r) => [r.id.slice(5), r]))
  const things = current.objects.filter((o) => objects.includes(o) || skeletonOf(o.id).length || Object.values(propsOf[o.id] ?? {}).some((ks) => ks.length) || awayOf.has(o.id)
    || lanes.added.some((a) => a.slice(a.indexOf(':') + 1).split('|')[0] === o.id))
  for (const o of things) {
    const ls: Lane[] = []
    const all = k.objects[o.id] ?? []
    const poseKeys = all.filter((x) => !(x as { correction?: boolean }).correction), corrections = all.filter((x) => (x as { correction?: boolean }).correction)
    const figure = o.kind === 'mannequin'
    if (figure || poseKeys.length || added.has(`obj:${o.id}`) || !(tracks[o.id] ?? []).length && !corrections.length && !skeletonOf(o.id).length && !Object.keys(propsOf[o.id] ?? {}).length) {
      const r = row(`obj:${o.id}`, figure ? w('pose & place', 'pose and spot') : w('place', 'spot'), poseKeys.map((x) => x.frame), selected === o.id, () => st().select(o.id), () => st().keyObject(o.id))
      const partial = poseKeys.filter((x) => x.holds)                                  // S2 (D315): keys for a part of the body — drawn so here, and by themselves on a row for each part
      r.keys = r.keys?.map((kk) => { const pk = partial.find((x) => x.frame === kk.frame); return { ...kk, ...(pk ? { className: 'part' } : {}), title: `${pk ? `${heldWords(pk)}: ` : ''}${keyTitle(k.objects[o.id])(kk)}` } })
      ls.push({ ...r, lane: 'obj', empty: !poseKeys.length, main: true,
        menuItems: () => { const around = keysAround(k.objects[o.id], frame)       // CV1 (D242): a key between two, at the playhead
          return [...(bare && figure ? [{ label: 'Make these keys a motion', disabled: poseKeys.length < 2, run: () => keysToBar(o.id, null) }] : []), { label: `Key between at frame ${frame}`, items: [0.25, 0.5, 0.75].map((w) => ({ label: `${Math.round(w * 100)} % of the way`, disabled: !around, run: () => st().keyBetween(`obj:${o.id}`, w) })) }] } })
    }
    const partial = figure ? poseKeys.filter((x) => x.holds) : []
    for (const part of KEY_PARTS.filter((p) => partial.some((x) => partsOf(x)!.includes(p)))) ls.push({ id: `prt:${o.id}|${part}`, label: keyPartWord(part), lane: 'prt', empty: false, className: 'tl-part',
      selected: selected === o.id && !!pickedAt && partOf(pickedAt) === part, onSelect: () => st().select(o.id), data: { kind: 'prt' },
      onKey: () => { const on = part === PLACE ? [PLACE] as Held[] : jointsOf(part); st().keyHeld(o.id, on, 'moved') }, keyTitle: `Key ${o.name}'s ${keyPartWord(part)} at frame ${frame}`,
      ...(bare ? { menuItems: () => [{ label: 'Make these keys a motion', run: () => keysToBar(o.id, part) }] } : {}),          // S4: with nothing looking different
      keys: poseKeys.flatMap((x) => (!x.holds ? [{ frame: x.frame, fixed: true, className: 'whole', title: `a key for everything at frame ${x.frame}; it is moved on the row above` }]
        : partsOf(x)!.includes(part) ? [{ frame: x.frame, title: `${heldWords({ holds: x.holds.filter((h) => (h === PLACE ? part === PLACE : isJoint(h) && partOf(h) === part)) })}: ${keyTitle(k.objects[o.id])(x)}` }] : [])) })
    if (corrections.length) ls.push({ id: `cor:${o.id}`, label: 'corrections', lane: 'cor', empty: false, selected: selected === o.id, onSelect: () => st().select(o.id), data: { kind: 'cor' },
      keys: corrections.map((ck) => ({ frame: ck.frame, className: 'correction', title: `correction at frame ${ck.frame}: ${correctionWords(ck)} — over the ${w('clip', 'motion')}, eased in and out; drag: move it; right-click: remove it` })) })
    // U5 (G8): the figure's clip blocks — the clip and its loops, past the range's end when longer than the shot (the range never moves by itself)
    const holder = o.parent_joint && o.parent ? current.objects.find((x) => x.id === o.parent) : undefined
    if ((tracks[o.id] ?? []).length || holder || added.has(`clp:${o.id}`)) {
      const all = tracks[o.id] ?? [], picked = selected === o.id ? pickedBid : null
      const bar = (b: MotionBlock): TLBar => ({ id: `blk:${b.id}`, from: b.start, to: blockEnd(b), className: `block${liesOver(b) ? ' over' : ''}${b.lies === 'on_top' ? ' top' : ''}${bare && b.id === picked ? ' picked' : ''}${blockErrors[b.id] ? ' failed' : ''}`, drag: true, data: { block: b.id },
        ...(liesOver(b) ? { style: { '--in': `${Math.round(Math.min(1, b.blend_in / Math.max(1, b.length)) * 100)}%`, '--out': `${Math.round((1 - Math.min(1, b.blend_out / Math.max(1, b.length))) * 100)}%` } as React.CSSProperties } : {}),
        label: liesOver(b) ? barLabel(b) : `${b.source.clip || w('animation', 'motion')}${b.loops > 1 ? ` ×${b.loops}` : b.loops === 0 ? ' · along its path' : ''}`,
        title: blockErrors[b.id] ? `${b.source.clip}: ${blockErrors[b.id]}` : `${b.source.clip || 'an animation'}: frames ${b.start}–${blockEnd(b)}${blockEnd(b) > end ? " (past the shot's range)" : ''}${liesOver(b) ? `, moves ${barWords(b)}` : ''} — ${bare ? `a click: its settings; drag it along, or up and down to another row, ${isOwn(b) ? 'its ends to make it longer or shorter (Alt: its keys in it)' : 'its ends to trim or repeat it (Alt: slide the motion in it)'}; right-click: everything else`
          : 'drag to move it, its edges to trim or loop it (Alt: slide the clip in it); right-click: speed, loops, blend, bake, save'}` })
      // S4 (D315): a row for each height motions lie at, the uppermost first; a motion's own keys, or the corrections in it, on its row
      const inRow = (n: number) => { const bs = all.filter((b) => (b.row ?? 0) === n)
        const words = [...new Set(bs.flatMap((b) => partsMoved(b) ?? []))], says = words.length && bs.every((b) => b.parts) ? barWords({ parts: words as MotionBlock['parts'] }) : ''
        return { bars: bs.map(bar), keys: bs.flatMap((b) => (b.keys as unknown as { frame: number; ease: string; holds?: string[] }[]).map((x) => ({ frame: x.frame + b.start, className: isOwn(b) ? 'part' : 'correction', title: isOwn(b) ? `${x.holds ? `${heldWords(x)}: ` : ''}${keyTitle([{ ...x, frame: x.frame + b.start }])({ frame: x.frame + b.start })}` : `a correction in ${barLabel(b)} at frame ${x.frame + b.start}: ${correctionWords(x as never)} — drag: move it; right-click: remove it` }))),
          label: says ? `over: ${says.split(', ')[0]}${says.includes(', ') ? ` +${says.split(', ').length - 1}` : ''}` : w(`clips ${n + 1}`, `motions ${n + 1}`), title: says ? `Over the rows below, for ${says}` : 'Over the rows below' } }
      const own = [...(bare ? [{ label: 'A motion of its own here', items: [{ label: 'Everything', run: () => ownHere(o.id, null, 'instead', 24) }, sep, ...KEY_PARTS.map((p) => ({ label: keyPartWord(p), run: () => ownHere(o.id, [p], 'instead', 24) }))] }] : [])]
      const menuItems = (e: React.MouseEvent): MenuItem[] => { const bid = (e.target as HTMLElement).closest('[data-block]')?.getAttribute('data-block')
        return bid ? (bare ? barMenu : blockMenu)(o.id, bid) : [...own, { label: w(`Save ${o.name}'s motion in the shot's range as an animation…`, `Save how ${o.name} moves as a motion…`), run: () => void saveRangeAsAnimation(o.id) }] }
      const onSelect = (e?: React.MouseEvent) => { const bid = (e?.target as HTMLElement | undefined)?.closest('[data-block]')?.getAttribute('data-block'); if (bid) st().pickBar(o.id, bid); else st().select(o.id) }
      for (const n of [...new Set(all.map((b) => b.row ?? 0))].filter((x) => x > 0).sort((a, b) => b - a)) { const r = inRow(n)
        ls.push({ id: `clp:${o.id}|${n}`, label: r.label, title: r.title, lane: 'clp', empty: false, selected: selected === o.id && all.some((b) => b.id === picked && b.row === n), onSelect, data: { kind: 'clp', row: `${n}` }, bars: r.bars, keys: r.keys, menuItems }) }
      const { bars, keys } = inRow(0)
      if (holder) bars.push({ id: 'held', from: start, to: end, className: 'held', label: `in ${holder.name}'s ${o.parent_joint === 'r_hand' ? 'right' : 'left'} hand`,
        title: `${o.name} is held by ${holder.name} — it moves with the hand (its right-click on the stage: put it down)` })
      ls.push({ id: `clp:${o.id}`, label: w('clips', 'motions'), lane: 'clp', empty: !(tracks[o.id] ?? []).length, selected: selected === o.id, onSelect, data: { kind: 'clp' }, bars, ...(keys.length ? { keys } : {}),
        title: (tracks[o.id] ?? []).length ? undefined : w('no clips yet — drop one from the Library here', 'no motion yet: drag one here'),
        menuItems })
    }
    const ks = skeletonOf(o.id)
    if (ks.length || added.has(`skl:${o.id}`)) {                                  // CS3: a skeleton key a diamond, its transition a bar after it
      const what = (x: { body: unknown; transition: number }) => `${x.body ? 'the body held as it was keyed' : w("World's skeleton", 'the body the cast has')}${x.transition ? `, reached over ${x.transition} frames` : ', a cut'}`
      ls.push({ id: `skl:${o.id}`, label: w('skeleton', 'body'), lane: 'skl', empty: !ks.length, selected: selected === o.id, onSelect: () => st().select(o.id), data: { kind: 'skl' },
        onKey: () => st().setSkeletonKey(o.id, { frame, transition: 0, body: null }), keyTitle: w(`Key World's skeleton for ${o.name} at frame ${frame}`, `Key ${o.name}'s body at frame ${frame}`),
        bars: ks.filter((x) => x.transition > 0).map((x) => ({ id: `t${x.frame}`, from: x.frame, to: x.frame + x.transition, label: x.body ? '→ held' : w('→ World', '→ the cast'), className: 'transition', title: `frames ${x.frame}–${x.frame + x.transition}: ${what(x)}` })),
        keys: ks.map((x) => ({ frame: x.frame, title: `skeleton key at frame ${x.frame}: ${what(x)} — right-click: its transition, held or World's, remove it` })) })
    }
    // K7c (proto03 17 §2.3): each keyed property's lane — its keys as diamonds (moved, removed and eased like any key)
    const paths = [...new Set([...Object.entries(propsOf[o.id] ?? {}).filter(([, v]) => v.length).map(([p]) => p), ...lanes.added.filter((a) => a.startsWith(`prp:${o.id}|`)).map((a) => a.split('|')[1])])]
    for (const path of paths) {
      const kp = keyable(path), pk = propsOf[o.id]?.[path] ?? []
      if (!kp) continue
      ls.push({ id: `prp:${o.id}|${path}`, label: kp.label, lane: 'prp', empty: !pk.length, selected: selected === o.id, data: { kind: 'prp' }, onSelect: () => st().select(o.id),
        onKey: () => st().keyProp(o.id, path), keyTitle: `Key ${o.name}'s ${kp.label} at frame ${frame}`, menuItems: () => propMenu(o.id, path),
        keys: pk.map((x) => ({ frame: x.frame, title: `${o.name}'s ${kp.label} at frame ${x.frame}: ${String(x.value)} (${x.ease}) — click: go there; drag: move it; right-click: its ease, move it to the playhead or remove it` })) })
    }
    const aw = awayOf.get(o.id)                                                   // F42: a figure's back to the camera, marked
    if (aw) ls.push(aw)
    if (ls.length) groups.push({ id: `g:${o.id}`, label: o.name, lanes: ls, selected: selected === o.id, onSelect: () => st().select(o.id), onKey: () => st().keyObject(o.id), keyTitle: `Key ${o.name} at frame ${frame}` })
  }
  // K5c (proto03 15): each sketch layer's lane — its keys (each holds until the next), its own key button a copy of the drawing here
  const sketches = sketchOf(current)
  if (sketches.length) groups.push({ id: 'g:skt', label: sketches.length === 1 ? 'sketch' : 'sketches', lanes: sketches.map((l): Lane => ({ id: `skt:${l.id}`, label: `${l.name}${l.shown ? '' : ' (hidden)'}`,
    lane: 'skt', empty: !l.keys.length, selected: sketchLayer === l.id, data: { kind: 'skt' },
    onSelect: () => st().setSketchLayer(l.id), onKey: () => st().keySketch(true, l.id), keyTitle: `Key the drawing of ${l.name} at frame ${frame}`,
    menuItems: () => { st().setSketchLayer(l.id); return [{ cmd: 'stage.sketch.key.here' }, { cmd: 'stage.sketch.key.blank' }, sep, { cmd: 'stage.tool.draw' }, { cmd: 'stage.tool.erase' },
      ...(bare ? [] : [sep, { label: 'Draw its keys for the clip', run: () => void st().drawSketchKeys(l.id) }])] },   // D250 (KY4b): for a Sketch keys node
    keys: l.keys.map((x) => ({ frame: x.frame, title: `${l.name}'s key at frame ${x.frame} (${x.strokes.length} stroke${x.strokes.length === 1 ? '' : 's'}; it holds until the next) — click: go there; drag: move it; right-click: move it to the playhead or remove it` })) })) })
  // U5d (04 §3.2): the open shot's lines, read-only, at their place on the scene's timeline
  const linesLane = extraRows.find((r) => r.id === 'lines')
  if (linesLane) groups.push({ id: 'g:lines', label: 'Lines', lanes: [linesLane] })
  const laneName = new Map<string, string>()
  for (const g of groups) { laneName.set(g.id, g.label); for (const l of g.lanes) laneName.set(l.id, g.lanes.length === 1 && l.main ? g.label : `${g.label} · ${typeof l.label === 'string' ? l.label : l.lane}`) }
  const deleteLane = async (l: Lane) => {
    const name = laneName.get(l.id) ?? l.id
    if (l.empty) { st().layoutLanes((d) => withAdded(d, l.id, false)); return }
    if (!(await askConfirm({ title: `Delete ${name}?`, text: 'The lane goes with every key in it (an undo brings them back).', okLabel: 'Delete', danger: true }))) return
    st().apply((d) => withoutLane(d, l.id), 'delete a lane')
  }
  const laneMenu = (l: Lane) => (e: React.MouseEvent) => {
    e.preventDefault()
    const own = l.menuItems?.(e) ?? []
    showMenu(e, [...own, ...(own.length ? [sep] : []), { label: 'Hide the lane', run: () => st().layoutLanes((d) => withHidden(d, l.id, true)) },
      ...(l.readOnly ? [] : [{ label: l.empty ? 'Remove the lane' : 'Delete the lane and its keys…', danger: !l.empty, run: () => void deleteLane(l) }])])
  }
  for (const g of groups) {
    for (const l of g.lanes) l.onMenu = laneMenu(l)
    const folded = lanes.collapsed.includes(g.id)
    g.menu = (e) => { e.preventDefault()
      showMenu(e, [{ label: folded ? 'Unfold the group' : 'Fold the group into one row', run: () => st().layoutLanes((d) => withCollapsed(d, g.id, !folded)) },
        { label: 'Hide the group', run: () => st().layoutLanes((d) => withHidden(d, g.id, true)) }]) }
  }
  const rows = laneRows(groups, lanes, (g, folded) => <><button type="button" className="tl-fold" aria-label={`${folded ? 'unfold' : 'fold'} ${g.label}`} aria-expanded={!folded}
    title={folded ? `Unfold ${g.label}'s lanes` : `Fold ${g.label}'s lanes into one row`} onPointerDown={(e) => e.stopPropagation()}
    onClick={(e) => { e.stopPropagation(); st().layoutLanes((d) => withCollapsed(d, g.id, !folded)) }}>{folded ? '▸' : '▾'}</button><span className="tl-name">{g.label}</span></>)
  // D247: the timeline's Lanes ▾ — fold or unfold every group, add a lane for the selection, show what is hidden
  const sel = selected ? current.objects.find((o) => o.id === selected) : undefined
  const shownIds = new Set(groups.flatMap((g) => g.lanes.map((l) => l.id)))
  const addable: MenuItem[] = sel ? [
    ...(!shownIds.has(`clp:${sel.id}`) && sel.kind === 'mannequin' ? [{ label: `${sel.name} · ${w('clips', 'motions')}`, run: () => st().layoutLanes((d) => withAdded(d, `clp:${sel.id}`, true)) }] : []),
    ...(!shownIds.has(`skl:${sel.id}`) && sel.kind === 'mannequin' ? [{ label: `${sel.name} · ${w('skeleton', 'body')}`, run: () => st().layoutLanes((d) => withAdded(d, `skl:${sel.id}`, true)) }] : []),
    ...(!shownIds.has(`obj:${sel.id}`) ? [{ label: `${sel.name} · ${sel.kind === 'mannequin' ? w('pose & place', 'pose and spot') : w('place', 'spot')}`, run: () => st().layoutLanes((d) => withAdded(d, `obj:${sel.id}`, true)) }] : []),
    ...KEYABLE.filter((kp) => kp.of(sel) && !shownIds.has(`prp:${sel.id}|${kp.path}`)).map((kp) => ({ label: `${sel.name} · ${kp.label}`, run: () => st().layoutLanes((d) => withAdded(d, `prp:${sel.id}|${kp.path}`, true)) })),
  ] : []
  const hiddenIds = lanes.hidden.filter((h) => laneName.has(h))
  const lanesMenu = (): MenuItem[] => [{ cmd: 'stage.lanes.collapseAll' }, { cmd: 'stage.lanes.expandAll' }, sep,
    { label: sel ? `Add a lane for ${sel.name}` : 'Add a lane (select a thing first)', disabled: !addable.length, items: addable }, { cmd: 'stage.sketch.layer.add' },
    ...(hiddenIds.length ? [sep, ...hiddenIds.map((h) => ({ label: `Show ${laneName.get(h)}`, run: () => st().layoutLanes((d) => withHidden(d, h, false)) })), { cmd: 'stage.lanes.showHidden' }] : [])]
  const removeShotKeys = async (ids: string[] | null, what = 'every shot key of the shot') => {
    if (!(await askConfirm({ title: `Remove ${what}?`, text: "Shot keys are kept on the shot, not in the scene — the scene's undo does not bring them back.", okLabel: 'Remove', danger: true }))) return
    void st().removeShotKeys(ids)
  }
  const shotKeyMenu = (e: React.MouseEvent, f: number) => {
    const sk = shotKeys.find((x) => x.frame === f)
    if (!sk) return
    showMenu(e, [{ label: `Go to frame ${f}`, run: () => { st().setPlaying(false); st().setFrame(f) } },
      { label: `Move this key to the playhead (frame ${frame})`, disabled: frame === f || shotKeys.some((x) => x.frame === frame), run: () => void st().moveShotKey(sk.id, frame) },
      { label: 'Take it again', run: () => void st().takeShotKey(sk.id) }, sep,
      { label: sk.picture ? 'Draw it again ▶' : 'Draw it ▶', run: () => void st().drawShotKeys([sk.id]) },   // KY2: the Still's model and form
      { label: 'Edit the key…', run: () => void st().editShotKey(sk.id) },
      { label: 'A picture from the Bin…', run: () => { useSession.getState().setUi({ dockTab: 'bin', dockOpen: true, pick: { verb: `shot.key:${sk.id}`, cmd: 'clay.still.fromBin', label: `The picture of the key at frame ${f}` } })   // D259
        useSession.getState().toast('Pick a picture in the Bin below (its corner button, or double-click)', 'info') } },
      ...(lineShot && keyVersion ? [sep, ...strengthItems(lineShot.id, keyVersion.id, sk, sk.frame === kr0, 'the clip\'s or the pass\'s')] : []),   // D252
      ...(sk.pictures.length ? [{ label: 'Its pictures', items: [{ label: 'Its clay', checked: !sk.picture, run: () => void st().useShotKeyPicture(sk.id, null) },
        ...sk.pictures.map((pic, n) => ({ label: `${n + 1} · ${pic.kind === 'bin' ? 'from the Bin' : pic.kind}${pic.stamp !== sk.stamp ? ' (of the clay before)' : ''}`, checked: sk.picture === pic.asset_id, run: () => void st().useShotKeyPicture(sk.id, pic.asset_id) }))] }] : []),
      sep, { label: 'Remove this shot key…', danger: true, run: () => void removeShotKeys([sk.id], `the shot key at frame ${f}`) }])
  }
  const keyMenu = (e: React.MouseEvent, r: string, f: number) => {
    const skl = r.startsWith('skl:') ? (k.skeleton?.[r.slice(4)] ?? []).find((x) => x.frame === f) : undefined
    const id = r.slice(4)
    const [pid, ppath] = r.startsWith('prp:') ? id.split('|') : ['', '']                                    // K7c: a property key's ease
    const pkey = pid ? propKeysOf(current)[pid]?.[ppath]?.find((x) => x.frame === f) : undefined
    const inBar = rowBar(r), mine = inBar && barOf(current, ...inBar)                                                  // S4: a key of a motion's own
    const okey = mine ? (mine.keys as unknown as ObjectKey[]).find((x) => x.frame === f - mine.start) : r.startsWith('obj:') || r.startsWith('prt:') ? (k.objects[id.split('|')[0]] ?? []).find((x) => x.frame === f) : r.startsWith('cam:') ? (k.camera[id] ?? []).find((x) => x.frame === f) : undefined
    const ways = okey && !(okey as { correction?: boolean }).correction ? [sep, ...WAYS.map((x) => ({ label: x.label, checked: okey.ease === x.ease, run: () => st().setKeyEase(r, f, x.ease) }))] : []   // CV1 (D242)
    const eases = pkey && keyable(ppath)?.kind !== 'bool' ? [sep, ...(['linear', 'ease', 'hold'] as const).map((ease) => ({ label: ease === 'hold' ? 'Hold until this key' : ease === 'ease' ? 'Ease into this key' : 'Straight into this key',
      checked: pkey.ease === ease, run: () => st().setPropEase(pid, ppath, f, ease) }))] : []
    showMenu(e, [{ label: `Go to frame ${f}`, run: () => { st().setPlaying(false); st().setFrame(f) } },
      { label: `Move this key to the playhead (frame ${frame})`, disabled: frame === f, run: () => st().moveKey(r, f, frame) },   // D32: the drag's menu equivalent
      ...(plainly() && /^(obj|prt|cam|bar):/.test(r) && !(okey as { correction?: boolean } | undefined)?.correction ? [{ label: `Copy this key to the playhead (frame ${frame})`, disabled: frame === f, run: () => st().copyKey(r, f, frame) }] : []),   // S2d (D315)
      ...(skl ? [sep, ...[0, 12, 24, 48].map((n) => ({ label: n ? `Reached over ${n} frames` : 'A cut', checked: skl.transition === n, run: () => st().setSkeletonKey(id, { ...skl, transition: n }) })), sep,
        { label: w("World's skeleton from here", 'The body the cast has, from here'), checked: !skl.body, run: () => st().setSkeletonKey(id, { ...skl, body: null }) },
        { label: 'Hold the body it has here', checked: !!skl.body, disabled: !!skl.body, run: () => { const b = sampleDoc(current, f).objects.find((o) => o.id === id)?.body; if (b) st().setSkeletonKey(id, { ...skl, body: JSON.parse(JSON.stringify(b)) }) } }] : []), ...ways, ...eases,
      ...(r.startsWith('skt:') && !bare ? [sep, { label: 'Use as a shot key (drawn from this sketch)', run: () => void st().takeShotKey(undefined, { frame: f, sketchLayer: r.slice(4) }) }] : []),   // KQ5 (D246)
      sep, { label: 'Remove this key', danger: true, run: () => st().removeRowKey(r, f) }])
  }
  const onKeyDrag = (r: string, from: number, to: number) => { if (r.startsWith('shk:')) { const sk = shotKeys.find((x) => x.frame === from); if (sk) void st().moveShotKey(sk.id, to) } else st().moveKey(keyRowOf(r, from, current, pickedBid), from, to) }
  const onKeyMenu = (e: React.MouseEvent, r: string, f: number) => (r.startsWith('shk:') ? shotKeyMenu(e, f) : keyMenu(e, keyRowOf(r, f, current, pickedBid), f))
  const onBarDrag = (r: string, bar: string, mode: BarDrag, delta: number) => { if (r.startsWith('clp:') && bar.startsWith('blk:')) dragBlock(r.slice(4).split('|')[0], bar.slice(4), mode, delta) }
  const onBarRow = (r: string, bar: string, way: 1 | -1) => { if (bare && r.startsWith('clp:') && bar.startsWith('blk:')) shiftRow(r.slice(4).split('|')[0], bar.slice(4), way) }   // S4
  const acceptDrop = (p: DragPayload, r: string) => (r.startsWith('obj:') || r.startsWith('clp:')) && p.items.some((i) => i.kind === 'preset' && !!clipDrop(i.id))
  return { current, frame, playing, selected, timelineView, start, end, span, keyed, rows, hiddenIds, lanesMenu, shotKeys, keyStates, first: kr0, shotKeyMenu, onKeyDrag, onKeyMenu, onBarDrag, onBarRow, acceptDrop, onDrop: dropOnTrack }
}
/** How the key at the playhead is reached, and a key between the two around it: the transport's two menus. */
export const KeyWays = () => { const frame = useStage((s) => s.frame); useStage((s) => s.current); useStage((s) => s.selected)
  return <><MenuButton label="How the key at the playhead is reached" icon={Spline} items={() => WAYS.map((x) => ({ cmd: `stage.anim.way.${x.ease}`, checked: keyRow()?.keys.find((y) => y.frame === frame)?.ease === x.ease }))} />{/* CV1 (D242) */}
    <MenuButton label="Key between the keys around the playhead" icon={DiamondPlus} items={() => [25, 50, 75].map((n) => ({ cmd: `stage.anim.between.${n}` }))} /></> }
export { CurvesView }

function Timeline() {
  const { current, frame, playing, selected, timelineView, start, end, span, keyed, rows, hiddenIds, lanesMenu, shotKeys, keyStates, first: kr0, shotKeyMenu, onKeyDrag, onKeyMenu, onBarDrag, acceptDrop, onDrop } = useSceneTimeline()
  return (
    <div className="stage-timeline" onPointerDown={(e) => e.stopPropagation()}>
      {shotKeys.length > 0 && <div className="shot-keys-strip" data-testid="shot-keys-strip" aria-label="the shot's keys">{/* D246 (KY1): the keys as pictures, in order */}
        {shotKeys.map((sk, i) => (
          <button key={sk.id} type="button" className={`shot-key-card ${keyStates[i]}${sk.frame === frame ? ' here' : ''}`} data-frame={sk.frame}
            title={`frame ${sk.frame} — ${KEY_STATE_WORDS[keyStates[i]]}${sk.frame === kr0 ? ' · held at 1 (the first key)' : sk.strength != null ? ` · strength ${sk.strength}` : ''}; right-click: take it again, move or remove it, its strength`}
            onClick={() => { st().setPlaying(false); st().setFrame(sk.frame) }} onContextMenu={(e) => { e.preventDefault(); shotKeyMenu(e, sk.frame) }}>
            {(() => { const pic = keyPicture(sk)
              return <>{pic.asset ? <img src={api.thumbUrl(pic.asset)} alt={`the key at frame ${sk.frame} (${pic.kind})`} loading="lazy" /> : <span className="none">no clay pass</span>}
                <span className="cap" data-kind={pic.kind}>{sk.frame} · {pic.kind === 'bin' ? 'from the Bin' : pic.kind}{sk.strength != null && sk.frame !== kr0 ? ` · ${sk.strength}` : ''}{keyStates[i] === 'stale' ? ' · out of date' : keyStates[i] === 'outside' ? ' · outside' : pic.behind ? ' · draw again' : ''}</span></> })()}
          </button>
        ))}
      </div>}
      <TransportBar frame={frame} last={span[1]} playing={playing} onFrame={(f) => st().setFrame(f)} counter={`${(frame / Math.max(1, current.size.fps)).toFixed(2)} s`}>
        <span className="range-field" title="the clip's range (frames, inclusive) at the project's fps — or drag its ends on the ruler">
          {/* review K60: committed on blur / Enter — every keystroke was a range, an undo step and a clamp with a toast (48 typed into the end gave 25) */}
          <NumField label="the range's first frame" min={0} step={1} digits={0} value={start} onCommit={(v) => st().setRange(Math.round(v), end)} />–<NumField label="the range's last frame" min={1} step={1} digits={0} value={end} onCommit={(v) => st().setRange(start, Math.round(v))} /> · {current.size.fps} fps
        </span>
        <CommandRow ids={['anim.setIn', 'anim.setOut']} />
        <span className="sep" />
        <CommandButton id="stage.anim.keyCamera" text label="Key camera" active={keyed.includes(frame) && !!(st().keys().camera[current.active_camera ?? ''] ?? []).some((x) => x.frame === frame)} />
        <CommandButton id="stage.anim.keyObject" text label={selected ? 'Key object' : 'Key object (select one)'} />
        <CommandButton id="stage.anim.removeKey" />
        <KeyWays />
        <span className="sep" />
        <CommandButton id="stage.shotKey.take" text label="Shot key" />{/* D246 (KY1) */}
        <MenuButton label={hiddenIds.length ? `Lanes · ${hiddenIds.length} hidden` : 'Lanes'} icon={Rows3} text items={lanesMenu} />{/* D247 */}
        <CommandButton id="stage.timeline.curves" text active={timelineView === 'curves'} />{/* K7c */}
      </TransportBar>
      {timelineView === 'curves' ? <CurvesView doc={current} span={span} frame={frame} focus={selected} /> : <TimelineView className="stage-tl" span={span} fps={current.size.fps} frame={frame} onSeek={(f) => { st().setPlaying(false); st().setFrame(f) }}
        work={{ from: start, to: end, title: "the clip's range", onChange: (a, b) => st().setRange(a, b) }} rows={rows}
        onKeyDrag={onKeyDrag} onKeyMenu={onKeyMenu} onBarDrag={onBarDrag} acceptDrop={acceptDrop} onDrop={onDrop} />}
    </div>
  )
}

/** D247: a figure's corrections are its keys (a lane of their own): moved, eased and removed as the figure's keys. */
function keyRowOf(r: string, frame: number, doc: StageDoc, picked: string | null): string {
  if (r.startsWith('cor:')) return `obj:${r.slice(4)}`
  if (!r.startsWith('clp:')) return r
  const [oid, n] = r.slice(4).split('|'), here = (doc.tracks?.[oid] ?? []).filter((b) => (b.row ?? 0) === Number(n ?? 0) && b.keys?.some((x) => (x as { frame: number }).frame + b.start === frame))   // S4: a key of the motion that has it there
  const b = here.find((x) => x.id === picked) ?? here[0]
  return b ? barRow(oid, b.id) : r
}

/** C2 (P10): a clip or a template dropped on a figure's track lands where it was let go. */
function dropOnTrack(row: string, frame: number, p: DragPayload): void {
  const oid = row.slice(4).split('|')[0]
  const it = p.items.find((i) => i.kind === 'preset'), d = it ? clipDrop(it.id) : null
  if (!d) return
  if (d.kind === 'clip') { void useMotion.getState().applyAt(oid, frame, d.file, d.clip); return }
  const t = [...useTemplates.getState().items, ...useTemplates.getState().library].find((x) => x.id === d.id)
  if (t) void applyTemplate(t, oid, frame)
}

// ------------------------------------------------------------------ D121 (AW4): the viewport's camera chrome
/** The active camera as the viewport shows it — sampled at the playhead (a keyed camera's lens and place are its keys'), T8. */
function useShotCamera(): StageCamera | null {
  const current = useStage((s) => s.current)
  const frame = useStage((s) => s.frame)
  return useMemo(() => { const cam = current?.cameras.find((c) => c.id === current.active_camera); return current && cam ? sampleCamera(cam, keyframesOf(current).camera[cam.id], frame) : null }, [current, frame])
}

/** The camera pill over the viewport's top right — the camera the shot renders through and its lens; a click looks through it (again: back
 *  to the free view); its menu picks another camera, sets the lens, sets the camera from the view, adds one, toggles the PiP and guides. */
function CameraPill() {
  const current = useStage((s) => s.current)
  const view = useStage((s) => s.view)
  const pip = useStage((s) => s.pip)
  const guides = useStage((s) => s.guides)
  const cam = useShotCamera()
  const mode = useStage((s) => s.mode)
  markUsed('stage.view.camera'); markUsed('stage.view.free')
  if (!current || !cam) return null
  if (mode === 'record') return <div className="cam-pill" onPointerDown={(e) => e.stopPropagation()}><span className="cam-pill-main active"><Video size={14} /> {cam.name} · {cam.focal_mm} mm</span></div>   // C1: Record looks through it, nothing to pick
  const through = view === 'camera'
  const items = (): MenuItem[] => [
    ...current.cameras.map((c) => ({ label: `${c.id === current.active_camera ? '★ ' : ''}${c.name} · ${c.focal_mm} mm`, run: () => st().selectCamera(c.id) })), sep,
    ...FOCALS.map((f) => ({ label: `${f} mm`, checked: cam.focal_mm === f, run: () => st().updateCamera(cam.id, { focal_mm: f }) })), sep,
    { cmd: 'stage.camera.setFromView' }, { cmd: 'stage.camera.middle' }, { cmd: 'stage.camera.add' }, sep, { cmd: 'stage.view.pip', checked: pip }, { cmd: 'stage.guides', checked: guides }]
  return (
    <div className="cam-pill" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <button type="button" className={`cam-pill-main${through ? ' active' : ''}`} aria-pressed={through} onClick={() => runCommand(through ? 'stage.view.free' : 'stage.view.camera')}
        title={through ? `Looking through ${cam.name} — a click goes back to the free view (0)` : `The shot renders through ${cam.name} — a click looks through it (0)`}>
        <Video size={14} /> {through ? `${cam.name} · ${cam.focal_mm} mm` : `Free view · ★ ${cam.name} · ${cam.focal_mm} mm`}
      </button>
      <MenuButton label="Cameras and lens" icon={Aperture} items={items} />
    </div>
  )
}

/** The lens in large type over the viewport for a moment after it changes (the pill's menu, the camera's row, a key) — ArtCraft's focal display. */
function LensReadout() {
  const cam = useShotCamera()
  const playing = useStage((s) => s.playing)
  const [shown, setShown] = useState<number | null>(null)
  const last = useRef<{ id: string; focal: number } | null>(null)
  useEffect(() => {
    if (!cam) return
    const prev = last.current
    last.current = { id: cam.id, focal: cam.focal_mm }
    if (!prev || (prev.id === cam.id && prev.focal === cam.focal_mm) || playing) return  // the first sight of a camera is no change; a zoom played is not shown
    setShown(cam.focal_mm)
    const t = window.setTimeout(() => setShown(null), 1200)
    return () => window.clearTimeout(t)
  }, [cam?.id, cam?.focal_mm]) // eslint-disable-line react-hooks/exhaustive-deps
  return shown === null ? null : <div className="lens-readout" aria-live="polite">{shown} mm</div>
}

// ------------------------------------------------------------------ Stage · the viewport
/** D300: the view as a keyframe's clay has it in the Storyboard room — its own menus, no recording, something laid over what the camera sees,
 *  and, asked for, the camera moved with the mouse while one looks through it. `alone` (3d): one member of the cast by itself — a click takes
 *  a joint and nothing else, nothing is dropped into it, and no camera shows. `poses` (S1, D315): everybody's openpose over all of it, or on
 *  black in its place. */
export interface ViewOwn { over?: React.ReactNode; poses?: 'over' | 'alone' | null; steer?: boolean; alone?: boolean; menu: (on: 'thing' | 'floor' | 'camera') => MenuItem[] }
/** What the new version calls a thing in an arrangement. */
export const kindWord = (o: StageObject): string => (o.ground ? 'ground' : o.sky ? 'sky' : ({ mannequin: 'somebody', set: o.preset === 'image' ? 'picture in depth' : 'place', prop: 'block', mesh: '3D model', plane: 'picture', light: 'light', scatter: 'scattered' } as Record<string, string>)[o.kind] ?? o.kind)

export function Viewport({ look = false, own }: { look?: boolean; own?: ViewOwn } = {}) {
  const ownRef = useRef(own)
  useEffect(() => { ownRef.current = own })
  const steerRef = useRef<{ x: number; y: number; how: Steer; cam: StageCamera } | null>(null)
  /** The camera as steered from where the press began; `done`: into the arrangement, one step to undo. */
  const steerTo = (cam: StageCamera, how: Steer, dx: number, dy: number, done: boolean) => {
    const e = engineRef.current, doc = st().current
    if (!e || !doc) return
    const to = steered(cam, how, dx, dy, e.frameRect().h, doc.size.w / doc.size.h)
    if (done) st().updateCamera(cam.id, to)
    else e.sync(shownInViewport(sampleDoc({ ...doc, cameras: doc.cameras.map((c) => (c.id === cam.id ? { ...c, ...to } : c)) }, st().frame)))
  }
  const hostRef = useRef<HTMLDivElement>(null)
  const canvasHolderRef = useRef<HTMLDivElement>(null)
  const engineRef = useRef<StageEngine | null>(null)
  const lastPointer = useRef<{ x: number; y: number } | null>(null)
  const pathDrag = useRef<{ id: string; index: number; path?: string; x: number; y: number; moved: boolean } | null>(null)   // C2 (P9): a path point grabbed
  const active = useStageActive()
  const current = useStage((s) => s.current)
  const selected = useStage((s) => s.selected)
  const tool = useStage((s) => s.tool)
  const snap = useStage((s) => s.snap)
  const steps = useSnapSteps()
  const view = useStage((s) => s.view)
  const guides = useStage((s) => s.guides)
  const frameReq = useStage((s) => s.frameRequest)
  const selectedJoint = useStage((s) => s.selectedJoint)
  const poseMode = useStage((s) => s.posing)                                           // D121: the pose pill (not the Motion section on screen) shows the joint pickers
  const figure = useStage((s) => { const o = s.object(s.selected); return o?.kind === 'mannequin' ? o : null })
  const [rect, setRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const [pipRect, setPipRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null)   // D121 (AW4): where the PiP sits
  const pip = useStage((s) => s.pip)
  const shotCam = useShotCamera()
  const mode = useStage((s) => s.mode)
  const rec = mode === 'record'                                                                                        // C1 (D181): Record — the chrome away, the view locked
  const { ref: dropRef, over } = useDropTarget((d) => !own?.alone && !!useStage.getState().current && useStage.getState().mode !== 'record' && ((onlyAssets(d) && d.items.some((i) => i.media !== 'video')) || d.items.some((i) => i.kind === 'preset')),
    (d, info) => { const e = engineRef.current; if (!e) return
      const at = e.place(info.x, info.y) ?? e.centre()                                                                 // C1: by raycast, where the mouse points
      const pr = d.items.find((i) => i.kind === 'preset')
      if (pr) { dropPreset(pr.id, at); return }
      const it = d.items.find((i) => i.kind === 'asset' && i.media !== 'video')
      if (!it) return
      const face = it.media !== 'mesh' ? e.faceAt(info.x, info.y) : null                                         // PW2a (D273): onto a face — the author says which
      if (face) { showMenu({ clientX: info.x, clientY: info.y }, faceDropMenu(face, it.id, at)); return }
      st().addObject(it.media === 'mesh' ? 'mesh' : 'plane', null, at, it.id) },         // P18: a mesh lands as a prop
    (d) => { if (d.items.some((i) => i.kind === 'preset')) return { ok: true, label: 'Place it here' }
      const it = d.items.find((i) => i.kind === 'asset' && i.media !== 'video'); return it ? { ok: true, label: it.media === 'mesh' ? 'Place the prop here' : 'On a face, tiled — or as an image plane' } : { ok: false, reason: 'Only images and meshes go on the stage' } })
  // the engine: one per mounted viewport (kept alive with the suite, D69). U0 (F34): the canvas is made here, a fresh one per mount — dispose()
  // force-loses its GL context (V82), and StrictMode's mount → cleanup → mount in a dev build would hand the second engine that dead context
  useEffect(() => {
    const holder = canvasHolderRef.current, host = hostRef.current
    if (!holder || !host) return
    const canvas = document.createElement('canvas')
    canvas.className = 'stage-canvas'
    holder.appendChild(canvas)
    const engine = new StageEngine(canvas, {
      onPick: (id) => st().select(id),
      onTransformed: (id, t) => st().setTransform(id, t),
      onPickCamera: (id) => st().selectCamera(id),
      onCameraMoved: (id, pos) => st().moveCamera(id, pos),                                                // D119 (SC1): the camera's body dragged
      onCameraTurned: (id, target, roll) => st().updateCamera(id, { target, roll }),                      // the body turned with the rotate tool
      onPosed: (id, joints, moved) => st().setJoints(id, joints, moved),
      onFingered: (id, bone, turn, label) => st().setBones(id, { [bone]: turn }, label),   // D240: kept with the pose, as a hand preset is
      onDetailError: (_id, message) => useSession.getState().toast(`The Detailed mannequin did not load — the figure stays Simple: ${message}`, 'error'),   // CA1
      onMeshThumb: (assetId, view) => void st().uploadMeshThumbnail(assetId, view),
    })
    engineRef.current = engine
    let wheel = 0, rolled: number | null = null
    const onWheel = (e: WheelEvent) => {                                         // D300: closer or farther, while the camera is in hand
      const cam = st().activeCamera()
      if (!ownRef.current?.steer || st().view !== 'camera' || !cam) return
      e.preventDefault()
      wheel += Math.sign(e.deltaY)
      steerTo(cam, 'near', 0, wheel, false)
      if (rolled) window.clearTimeout(rolled)
      rolled = window.setTimeout(() => { const n = wheel; wheel = 0; rolled = null; if (st().activeCamera()?.id === cam.id) steerTo(cam, 'near', 0, n, true) }, 250)
    }
    host.addEventListener('wheel', onWheel, { passive: false })
    viewport.centre = () => engine.centre(); viewport.drawn = () => engine.drawn(); viewport.heightsUnder = (id, n, which) => engine.heightsUnder(id, n, which); viewport.drawnModel = (id) => engine.drawnModel(id)
    viewport.dropToSurface = (id) => engine.dropToSurface(id); viewport.freePose = () => engine.freePose(); viewport.freeView = () => engine.freeView(); viewport.freeTo = (pos, target) => engine.freeTo(pos, target); viewport.frame = (ids) => engine.frame(ids); viewport.settled = () => engine.settled(); viewport.snapshot = (id) => engine.snapshotOf(id); useStage.setState({ worldOf: (id) => engine.worldOf(id), namedOf: (id) => engine.namedTurns(id) }); engine.allJoints = plainly()
    viewport.handPreset = (id, side, preset) => engine.handPreset(id, side, preset)                                   // CA1
    viewport.boneOf = (id, joint) => engine.boneOf(id, joint)       // S2 (D315)
    viewport.fingerJoint = (bone) => engine.fingerJoint(bone)                                                          // D240
    if (DEV_HOOKS) Object.assign(devHook(), { fingerAt: (bone: string) => engine.fingerScreen(bone), turnHeldFinger: (deg: number) => engine.turnHeldFinger(deg),   // D240
      trailDot: (f: number) => engine.trailDotScreen(f), trailPoints: () => engine.trailPoints(),   // CV2 (D243)
      worldOf: (id: string) => engine.worldOf(id), heightOf: (id: string) => engine.heightOf(id), screenOf: (at: string) => engine.screenOf(at as TreeJoint), cameraScreen: (id: string) => engine.cameraScreen(id), pathScreen: (id: string, i: number, path?: string) => engine.pathScreen(id, i, path), pick: (x: number, y: number) => engine.pick(x, y), gizmoAxis: () => engine.gizmo.axis, pathDragging: () => pathDrag.current, gizmoMode: () => engine.gizmoMode(), pipRect: () => engine.pipRect(), imageSetLayers: (id: string) => engine.imageSetLayers(id),
      frameTime: (n: number, on: boolean) => { const was = useStage.getState().pip; engine.setPip(on); const t = engine.measureFrame(n); engine.setPip(was); return t }, meshes: () => ({ loaded: [...engine.meshesLoaded], failed: Object.fromEntries(engine.meshesFailed) }) })   // the smoke test aims the mouse at joints and handles; P18 asks which props loaded
    const ro = new ResizeObserver(() => { const r = host.getBoundingClientRect(); engine.resize(Math.round(r.width), Math.round(r.height)); setRect({ ...engine.frameRect() }); setPipRect(engine.pipRect()) })
    ro.observe(host)
    engine.setAlone(!!ownRef.current?.alone); viewport.alone = !!ownRef.current?.alone
    engine.start()
    return () => { viewport.alone = false; host.removeEventListener('wheel', onWheel); if (rolled) window.clearTimeout(rolled); ro.disconnect(); engine.dispose(); canvas.remove(); engineRef.current = null; viewport.centre = undefined; viewport.freePose = undefined; viewport.freeTo = undefined; viewport.frame = undefined; viewport.settled = undefined; viewport.handPreset = undefined; viewport.boneOf = undefined; viewport.snapshot = undefined; useStage.setState({ worldOf: null, namedOf: null }) }
  }, [])
  useEffect(() => { const e = engineRef.current; if (!e) return; if (active) e.start(); else e.stop() }, [active])
  const posesRef = useRef<HTMLCanvasElement>(null), poses = own?.poses ?? null
  useEffect(() => { engineRef.current?.setPoses(poses ? posesRef.current : null, poses === 'alone') }, [poses])            // S1 (D315)
  const frame = useStage((s) => s.frame)
  const playing = useStage((s) => s.playing)
  const blocksVersion = useBlocks((s) => s.version)                                                                 // U5: a clip block evaluated — sync again
  useEffect(() => { const e = engineRef.current; if (e && current) { e.setAspect(current.size.w / current.size.h); e.sync(shownInViewport(sampleDoc(current, frame))); e.setFrame(frame); setRect({ ...e.frameRect() }); setPipRect(e.pipRect()) } }, [current, frame, blocksVersion])   // ST4: the document at the frame (K5c: the sketch keyed there)
  useEffect(() => {                                                                                                     // ST4: playback loops over the range at the project's fps
    if (!playing || !current || !active) return                                                                         // V87 (D69): hidden, the loop rests; it goes on when the level is back
    const t = window.setInterval(() => { const s = st(); const cur = s.current; if (!cur) return; s.setFrame(s.frame + 1 > cur.range.end ? cur.range.start : s.frame + 1) }, 1000 / Math.max(1, current.size.fps))
    return () => window.clearInterval(t)
  }, [playing, active, current?.size.fps]) // eslint-disable-line react-hooks/exhaustive-deps
  // CV2 (D243): the motion trail over the clip's range — read after the frame's own sync (the engine restores the figure to it)
  const trail = useStage((s) => s.trail), trailSpan = useStage((s) => s.trailSpan), trailEvery = useStage((s) => s.trailEvery)
  const trailJoint = trail?.kind === 'figure' && trail.end === 'picked' ? selectedJoint : null
  useEffect(() => {
    const e = engineRef.current
    if (!e || !current) return
    if (!trail) { e.setTrail(null); return }
    const k = keyframesOf(current), frames: number[] = []
    for (let f = current.range.start; f <= current.range.end; f++) frames.push(f)
    if (trail.kind === 'camera') {
      const cam = current.cameras.find((c) => c.id === trail.id)
      e.setTrail(cam ? { id: trail.id, points: frames.map((f) => ({ frame: f, at: sampleCamera(cam, k.camera[cam.id], f).pos })), keys: (k.camera[cam.id] ?? []).map((x) => x.frame), frame, every: trailEvery, span: trailSpan } : null)
      return
    }
    if (!current.objects.some((o) => o.id === trail.id)) { e.setTrail(null); return }
    e.setTrail({ id: trail.id, end: trail.end === 'picked' ? endOfJoint(trailJoint) : trail.end, samples: frames.map((f) => ({ frame: f, doc: shownInViewport(sampleDoc(current, f)) })),
      keys: [...new Set([...(k.objects[trail.id] ?? []).filter((x) => !x.correction).map((x) => x.frame), ...barFrames({ tracks: { [trail.id]: (current.tracks?.[trail.id] ?? []).filter(isOwn) } })])], frame, every: trailEvery, span: trailSpan })
  }, [current, blocksVersion, trail, trailSpan, trailEvery, trailJoint]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { engineRef.current?.setTrailFrame(frame) }, [frame])
  const trailDrag = useRef<{ id: string; frame: number; x: number; y: number; moved: boolean } | null>(null)
  const selectedCamera = useStage((s) => s.selectedCamera)
  useEffect(() => { engineRef.current?.select(selected) }, [selected])
  useEffect(() => { engineRef.current?.selectCamera(selectedCamera) }, [selectedCamera])                   // D119 (SC1)
  useEffect(() => {
    const e = engineRef.current
    if (!e) return
    e.setTool(tool, snap ? { move: steps.move, turn: steps.turn, scale: steps.scale } : null)
    const c = e.ikChain()
    if (tool === 'rotate' && c) st().selectJoint(CHAINS[c].lower)            // viewport check: Rotate on a hand / foot handle turns its elbow / knee
  }, [tool, snap, steps.move, steps.turn, steps.scale]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const e = engineRef.current; if (!e) return; e.setView(view); if (view === 'camera' && current) e.sync(shownInViewport(sampleDoc(current, st().frame)));   // the scene as it is read (copies, scatters, a place's pieces, the keys) — the bare document hid them until the next edit
    setPipRect(e.pipRect()) }, [view]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const e = engineRef.current; if (!e) return; e.setPip(pip); setPipRect(e.pipRect()) }, [pip])   // D121 (AW4)
  useEffect(() => { if (frameReq.n) engineRef.current?.frame(frameReq.ids) }, [frameReq])
  useEffect(() => { engineRef.current?.setPoseMode(poseMode); if (!poseMode) st().selectJoint(null) }, [poseMode])
  useEffect(() => { const e = engineRef.current; if (e && selected) e.selectJoint(selected, selectedJoint as TreeJoint | null) }, [selectedJoint]) // eslint-disable-line react-hooks/exhaustive-deps
  const down = useRef<{ x: number; y: number; t: number; hot: boolean; picker: boolean } | null>(null)
  const rightDown = useRef<{ x: number; y: number } | null>(null)
  const yielded = useRef(false)
  const onPicker = useRef(false)                                                                // review K108: this press began on a joint or a cube
  // viewport check: the posed joint's rings cover the neighbouring pickers and the hand / foot cubes — a press on another picker is the
  // picker's (the gizmo's own listener on the canvas runs after this capture-phase one, and so do the orbit's)
  const onDownCapture = (e: ReactPointerEvent) => {
    onPicker.current = false
    if (e.button !== 0) return
    const eng = engineRef.current, s = st()
    if (!eng || !s.posing || s.mode === 'record') return
    const p = eng.pick(e.clientX, e.clientY)
    if (p.ik && p.id && p.ik !== eng.ikChain() && s.tool !== 'rotate') {                         // review K108: a press on a hand / foot cube grabs it —
      st().selectJoint(null); eng.grabIk(p.id, p.ik); return                                     // a press-drag moves the hand (it orbited the view)
    }
    if ((p.joint && p.joint !== s.selectedJoint) || (p.ik && p.ik !== eng.ikChain())) {      // not the live handle's own cube
      if (eng.gizmo.object) { eng.yieldPress(); yielded.current = true }
      onPicker.current = true; eng.holdOrbit()                                                  // review K108: a press on a picker never swings the view
    }
  }
  const onDown = (e: ReactPointerEvent) => {
    if (own?.steer && st().view === 'camera' && (e.button === 0 || e.button === 2) && !engineRef.current?.gizmo.axis && !onPicker.current) {   // D300: the camera in hand
      const cam = st().activeCamera()
      if (cam) steerRef.current = { x: e.clientX, y: e.clientY, how: e.button === 2 || e.shiftKey ? 'slide' : e.ctrlKey ? 'look' : 'around', cam }
    }
    if (e.button === 2) { rightDown.current = { x: e.clientX, y: e.clientY }; return }   // viewport check: a right-drag pans (OrbitControls) — no menu after it
    if (e.button !== 0) return
    const eng = engineRef.current
    const hot = !!eng?.gizmo.object && !!eng.gizmo.axis                                                         // on a gizmo handle (a stale axis with nothing attached is not)
    const p = eng && st().mode !== 'record' && !hot ? eng.pick(e.clientX, e.clientY) : null
    if (p && p.trailKey !== undefined && p.id) {                                                              // CV2 (D243): a trail's key dot grabbed
      trailDrag.current = { id: p.id, frame: p.trailKey, x: e.clientX, y: e.clientY, moved: false }
      eng!.beginTrailDrag(p.trailKey); e.currentTarget.setPointerCapture(e.pointerId); down.current = null
      return
    }
    if (p && p.pathPoint !== undefined && p.id) {                                                              // C2 (P9): grab the point; it follows the floor until let go
      pathDrag.current = { id: p.id, index: p.pathPoint, path: p.path, x: e.clientX, y: e.clientY, moved: false }
      eng!.beginPathDrag(); e.currentTarget.setPointerCapture(e.pointerId); down.current = null
      return
    }
    const s0 = st()
    if (eng && s0.mode !== 'record' && (s0.tool === 'draw' || s0.tool === 'erase')) {               // K5b: the sketch's tools take the press
      const layer = sketchOf(s0.current!).find((l) => l.id === s0.sketchLayer) ?? sketchOf(s0.current!).at(-1)
      e.preventDefault()                                                                          // no text selected under the drag
      if (s0.tool === 'draw') eng.beginStroke(e.clientX, e.clientY, s0.sketchWidth, layer?.colour ?? SKETCH_COLOUR)
      else { erasing.current = true; eng.holdOrbit(); eraseAt(e.clientX, e.clientY) }
      e.currentTarget.setPointerCapture(e.pointerId); down.current = null
      return
    }
    down.current = { x: e.clientX, y: e.clientY, t: Date.now(), hot: hot && !yielded.current, picker: onPicker.current }   // on a gizmo handle: the click is the gizmo's
  }
  const erasing = useRef(false)
  /** K5b: the stroke under the pointer erased (one undo step each). */
  const eraseAt = (x: number, y: number) => { const hit = engineRef.current?.strokeAt(x, y); if (hit) st().eraseSketchStrokes(hit.layer, hit.frame, [hit.index]) }
  const onMove = (e: ReactPointerEvent) => {
    lastPointer.current = { x: e.clientX, y: e.clientY }
    const s = steerRef.current
    if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 4) { if (!e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.setPointerCapture(e.pointerId); steerTo(s.cam, s.how, e.clientX - s.x, e.clientY - s.y, false); return }
    if (engineRef.current?.isDrawing) { engineRef.current.extendStroke(e.clientX, e.clientY); return }   // K5b
    if (erasing.current) { eraseAt(e.clientX, e.clientY); return }
    const td = trailDrag.current
    if (td) { if (Math.hypot(e.clientX - td.x, e.clientY - td.y) > 2) td.moved = true; if (td.moved) engineRef.current?.moveTrailDot(e.clientX, e.clientY); return }   // CV2
    const d = pathDrag.current, eng = engineRef.current
    if (!d || !eng) return
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 2) d.moved = true
    if (!d.moved) return
    const held = st().object(d.id)
    if (held && held.kind !== 'mannequin') { const at = eng.groundPoint(d.id, e.clientX, e.clientY); if (at) eng.moveHandleTo(d.path, d.index, toOwn(held, at[0], at[1])); return }   // D285
    const at = eng.place(e.clientX, e.clientY)
    if (at) eng.movePathPointTo(d.id, d.index, at[0], at[2])
  }
  const onUp = (e: ReactPointerEvent) => {
    const held = steerRef.current
    steerRef.current = null
    if (held && Math.hypot(e.clientX - held.x, e.clientY - held.y) > 4) { down.current = null; steerTo(held.cam, held.how, e.clientX - held.x, e.clientY - held.y, true); return }
    if (engineRef.current?.isDrawing || erasing.current) {                                       // K5b: the stroke kept, the eraser let go
      const pts = engineRef.current?.isDrawing ? engineRef.current.endStroke() : null
      if (erasing.current) erasing.current = false                                                  // holdOrbit lets go on the pointer-up itself
      try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* released */ }
      if (pts) st().addSketchStroke(pts)
      return
    }
    const td = trailDrag.current
    if (td) {                                                                                                     // CV2 (D243): the key re-posed where the dot was let go; a click goes to its frame
      trailDrag.current = null
      const eng = engineRef.current, r = eng?.endTrailDrag(), s = st(), tr = s.trail, cur = s.current
      try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* released */ }
      if (!td.moved || !r || !tr || !cur || !eng) { s.setPlaying(false); s.setFrame(td.frame); return }
      if (tr.kind === 'camera') { s.reachAtKey(`cam:${tr.id}`, r.frame, { pos: [r.at.x, r.at.y, r.at.z] }); return }
      const end = tr.end === 'picked' ? endOfJoint(s.selectedJoint) : tr.end
      const change = eng.reachFor(tr.id, end, shownInViewport(sampleDoc(cur, r.frame)), r.at)
      if (change) s.reachAtKey(`obj:${tr.id}`, r.frame, change)
      else { useSession.getState().toast('The head has no reach — turn the neck in pose mode at that key', 'info'); s.setTrail({ ...tr }) }   // the dot back where the key is
      return
    }
    const pd = pathDrag.current
    if (pd) {                                                                                                     // C2 (P9): the point let go — written where the floor is under the pointer
      pathDrag.current = null
      const eng = engineRef.current; eng?.endPathDrag()
      try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* released */ }
      if (st().selected !== pd.id) st().select(pd.id)
      const held = st().object(pd.id), q = (v: number) => onStep(v, st().snap)
      if (held && held.kind !== 'mannequin') {                                                                     // D285: a ground's path, a scatter's place
        const p = pd.moved && eng ? eng.groundPoint(pd.id, e.clientX, e.clientY) : null
        if (p) st().setPathPoint(pd.id, pd.index, toOwn(held, q(p[0]), q(p[1])), pd.path)
        else { const was = pointsOf(held, pd.path)?.[pd.index]; if (was && pd.moved) eng?.moveHandleTo(pd.path, pd.index, was) }   // let go over the sky: back where it was
        return
      }
      const at = pd.moved && eng ? eng.place(e.clientX, e.clientY) : null
      if (at) { st().setPathPoint(pd.id, pd.index, [q(at[0]), q(at[2])]) }
      else if (eng) { const cur = st().object(pd.id)?.path?.[pd.index]; if (cur) eng.movePathPointTo(pd.id, pd.index, cur[0], cur[1]) }   // a click: the point stays
      return
    }
    const d = down.current; down.current = null
    const eng = engineRef.current
    if (yielded.current) { yielded.current = false; queueMicrotask(() => eng?.regizmo()) }   // the gizmo back after the press (a pick below re-targets it)
    if (!d || !eng || e.button !== 0 || d.hot || (!d.picker && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) || eng.gizmo.dragging) return   // review K108: a press on a picker is its pick, moved or not
    const s = st()
    if (s.mode === 'record') return                                                    // C1: nothing is picked in Record
    const fig = s.object(s.selected)
    const p = eng.pick(e.clientX, e.clientY)
    if (s.tool === 'path' && (fig?.kind === 'mannequin' || fig?.kind === 'scatter' || fig?.ground)) {   // CA1: a click on the floor adds to the figure's path; K7b: to a scatter's place
      const at = eng.place(e.clientX, e.clientY)
      if (at) s.addPathPoint(fig.id, [at[0], at[2]])
      return
    }
    if (p.finger && p.id) { st().selectFinger(p.finger); eng.selectFinger(p.id, p.finger) }   // D240: the rings on a finger joint
    else if (p.joint && p.id) { st().selectJoint(p.joint); eng.selectJoint(p.id, p.joint) }   // the rotate gizmo moves to the joint (FK) — the same joint again too
    else if (p.ik && p.id) {
      if (s.tool === 'rotate') st().selectJoint(CHAINS[p.ik].lower)                     // viewport check: under Rotate a hand / foot turns its elbow / knee
      else { st().selectJoint(null); eng.startIk(p.id, p.ik) }                          // a translate handle on the hand / foot (IK)
    }
    else if (own?.alone) { if (s.posing) { st().selectJoint(null); eng.dropHandle() } }
    else if (p.camera) st().selectCamera(p.camera)                                      // D119 (SC1): a camera's body — the camera as the selection
    else if (s.posing && s.selected && !p.id) { st().selectJoint(null); eng.dropHandle() }   // viewport check: a near miss drops the joint, not the figure and its pose mode
    else if ((e.ctrlKey || e.shiftKey) && p.id) st().pickAlso(p.id)                      // PW1 (D272): one more picked (Align, Distribute)
    else st().select(p.id)
  }
  const onDouble = (e: React.MouseEvent) => {                                           // D119 (SC1): a double-click on a camera's body looks through it
    if (own?.alone) return
    const eng = engineRef.current
    const p = eng ? eng.pick(e.clientX, e.clientY) : null
    if (p?.camera) { st().selectCamera(p.camera); st().setView('camera') }
  }
  const onMenu = (e: React.MouseEvent) => {
    e.preventDefault()
    const rd = rightDown.current; rightDown.current = null
    if (rd && Math.hypot(e.clientX - rd.x, e.clientY - rd.y) > 4) return                // the end of a pan: no menu, the selection kept
    if (st().mode === 'record') return
    if (own?.alone) { showMenu(e, own.menu('thing')); return }
    const eng = engineRef.current
    const p = eng ? eng.pick(e.clientX, e.clientY) : { id: null }
    if (p.camera) { st().selectCamera(p.camera); showMenu(e, own ? own.menu('camera') : cameraMenu()); return }
    const stroke = eng?.strokeAt(e.clientX, e.clientY)                                   // K5b: a stroke under the right-click
    if (stroke) { showMenu(e, [{ label: 'Erase this stroke', danger: true, run: () => st().eraseSketchStrokes(stroke.layer, stroke.frame, [stroke.index]) }, sep, { cmd: 'stage.tool.draw' }, { cmd: 'stage.tool.erase' }, { cmd: 'stage.sketch.layer.add' }]); return }
    if (p.pathPoint !== undefined && p.id) { const id = p.id, i = p.pathPoint, path = p.path, o = st().object(id); if (st().selected !== id) st().select(id)
      showMenu(e, [...(o && canInsert(o, path, i) ? [{ label: `Add a point after ${i + 1}`, run: () => st().insertPathPoint(id, i, path) }] : []), { label: `Remove point ${i + 1}`, danger: true, run: () => st().removePathPoint(id, i, path) }, ...(path ? [] : [{ cmd: 'stage.path.clear' as const }])]); return }   // C2 (P9)
    const s = st()
    const floor = !!p.id && s.object(p.id)?.kind === 'set' && s.selected !== p.id       // C1 (P11): a set's floor under the right-click is the floor, not a thing to select — its row selects it
    if (p.id && !floor) s.select(p.id)
    useStage.setState({ menuAt: eng && (!p.id || floor) ? eng.place(e.clientX, e.clientY) : null })   // C1: Stand it here — the floor under the right-click
    showMenu(e, own ? own.menu(p.id && !floor ? 'thing' : 'floor') : viewportMenu(!!p.id && !floor))
  }
  markUsed('stage.tool.select'); markUsed('stage.tool.move'); markUsed('stage.tool.rotate'); markUsed('stage.tool.scale'); markUsed('stage.snap'); markUsed('stage.undo'); markUsed('stage.redo')
  return (
    <div ref={(el) => { (hostRef as React.MutableRefObject<HTMLDivElement | null>).current = el; dropRef(el) }} className={`stage-host${over ? ' over' : ''}`}
      onPointerDownCapture={onDownCapture} onPointerDown={onDown} onPointerUp={onUp} onPointerMove={onMove} onContextMenu={onMenu} onDoubleClick={onDouble}>
      <div ref={canvasHolderRef} className="stage-canvas-holder" />
      {own?.over && view === 'camera' && rect && <div className="stage-over" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}>{own.over}</div>}{/* D300: the keyframe's picture over what its camera sees */}
      {poses && <canvas ref={posesRef} className="stage-over" data-testid="openpose" data-how={poses} />}
      {current && !own && <div className="mode-pill" role="group" aria-label="Build or Record" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>{/* C1 (D181): ArtCraft's Build | Record */}
        <CommandButton id="stage.mode.build" text active={!rec} /><CommandButton id="stage.mode.record" text active={rec} />
      </div>}
      {current && rec && <div className="record-bar" data-testid="record-bar" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
        <RecordButton />{/* C3 (D181): the animatic */}
        <CommandButton id="stage.frame.make" text label="Capture a still ▸" /><CommandButton id="stage.shot.passes" text label="Render the passes ▶" />
        <Help text="Record: the scene through the shot's camera over its range, the editing chrome away. Record ▶ writes the animatic — the lit clay frame by frame on the CPU, a clip under the shot that the storyboard plays and Episode cuts until a performance replaces it. Capture a still opens the Still section: a picture of this frame by the model on its card (D186); the passes — clay, depth, pose, masks — are what the performances use." />
      </div>}
      {current && !rec && (tool === 'draw' || tool === 'erase') && <SketchBar />}
      {current && !rec && !look && !own && <div className="gizmo-bar" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>{/* D270: a look has no edit tools */}
        <CommandRow ids={['stage.tool.select', 'stage.tool.move', 'stage.tool.rotate', 'stage.tool.scale', 'stage.tool.path', 'gap', 'stage.tool.draw', 'stage.tool.erase', 'gap', 'stage.snap', 'gap', 'stage.undo', 'stage.redo']} active={`stage.tool.${tool}`} />
        {snap && <span className="hint">snap</span>}
      </div>}
      {current && figure && !rec && !own?.alone && <div className="pose-pill" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>{/* D121: pose mode by the figure, ArtCraft's Enter Pose Mode / Done */}
        <CommandButton id="stage.pose.mode" text active={poseMode} label={poseMode ? `Done posing ${figure.name}` : `Pose ${figure.name}`} />
        {poseMode && <Help text="Orange spheres are joints: click one for its rotate gizmo. Blue cubes are hands and feet: click one for its move handle and drag it — the elbow or knee follows; under Rotate a cube turns its elbow or knee. A click beside the figure drops the joint; Done ends pose mode." />}
      </div>}
      {current && view === 'camera' && rect && guides && <div className="frame-guides" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}><i className="thirds" /><i className="centre" /></div>}
      {current && !own && <CameraPill />}{/* D121 (AW4): which camera, its lens, look through — ArtCraft's camera pill */}
      <LensReadout />
      {current && pipRect && view === 'free' && !rec && <button type="button" className="pip-frame" style={{ left: pipRect.x, top: pipRect.y, width: pipRect.w, height: pipRect.h }}
        onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} onClick={() => runCommand('stage.view.camera')}
        title="The active camera's picture — a click looks through it"><span>{shotCam?.name} · {shotCam?.focal_mm} mm</span></button>}
      {current && !own && !current.objects.length && !hasStrokes(sketchOf(current)) && <div className="stage-empty"><div>Empty stage — add a set and a character from the Scene section, or drop a picture from the Bin.<div className="quick-cards"><ShotPlaceCard stageId={current.id} /><CommandButton id="stage.add.set.image" text />{current.purpose === 'animation' && <CommandButton id="stage.add.mannequin.adult" text />}</div></div></div>}
    </div>
  )
}

/** C1: a preset tile dropped on the viewport — placed where the mouse pointed, by its group (figures, stand-ins, meshes). */
function dropPreset(dragId: string, at: number[]): void {
  const d = presetDrop(dragId)
  if (!d) return
  const yaw = yawAt(at)
  if (d.group === 'figures') { if (d.id.startsWith('char:')) st().placeCharacter(d.id.slice(5), at, yaw); else st().addObject('mannequin', d.id, at, null, yaw); return }
  if (d.group === 'blocks') { st().addObject('prop', 'block', at); return }
  if (d.group === 'props') { addProp(d.id, at); return }                                 // PW1: World's props and places from the library
  if (d.group === 'places') { void st().placePlace(d.id.slice(6)); return }
  if (d.group === 'meshes') st().addObject('mesh', null, at, d.id)
}

export function Stage() {
  const project = useSession((s) => s.project)
  const current = useStage((s) => s.current)
  if (!project?.open) return <div className="placeholder"><div><h2>Stage</h2>open or create a project to begin</div></div>
  if (!current) return <div className="placeholder"><div><h2>Stage</h2>a blocking in 3D: a set, figures, props and cameras at the project size<div className="quick-cards"><CommandButton id="stage.new" text label="New stage…" /></div></div></div>
  return <div className="stage-col"><Viewport /><Timeline /></div>   // D95 (AN1): the transport under the viewer, as at the Performance level
}

/** D270 (proto04_world PW0): the entity's 3D view in World › Clay's Set, Model and Figure tabs — the bench stage drawn as a look: the
 *  viewport alone (orbit, frame, the camera pill), no edit strip and no timeline; the bench's own things are set from WorldLook's fold. */
export function StageLook({ within = false }: { within?: boolean }) {
  const project = useSession((s) => s.project)
  const current = useStage((s) => s.current)
  const id = current?.id
  useEffect(() => {                                                          // D279: from inside — the free view starts at the camera, turning half a metre ahead of it
    const c = within ? st().activeCamera() : null
    if (!c) return
    const d = c.target.map((x, i) => x - c.pos[i]), n = Math.hypot(...d) || 1
    viewport.freeTo?.(c.pos, c.pos.map((x, i) => x + (d[i] / n) * 0.5))
  }, [within, id])
  if (!project?.open || !current) return <div className="w-empty">Opening the 3D view…</div>
  return <div className="stage-col stage-look" data-testid="stage-look"><Viewport look /></div>
}

/** D270: the look's settings (D269: every one reachable) — the figure standing for scale (on, its height), the views. */
export function LookFold() {
  const fig = useStage((s) => s.current?.objects.find((o) => o.kind === 'mannequin' && o.name === '1.75 m for scale'))
  const current = useStage((s) => s.current)
  if (!current) return null
  return (
    <details className="look-fold" open data-testid="look-fold">
      <summary>View <Help text="How the 3D view shows the thing: a figure beside it for scale, the camera to look through, everything framed. The view's own — nothing here changes the entity." /></summary>
      {fig && <div className="kv"><span>figure for scale</span><span>
        <label className="chk"><input type="checkbox" aria-label="the figure for scale" checked={fig.visible !== false} onChange={(e) => st().updateObject(fig.id, { visible: e.target.checked })} /> shown</label>
        <NumField label="the figure's height (m)" min={0.3} max={3} step={0.05} digits={2} value={(fig.body?.height_m as number | undefined) ?? 1.75}
          onCommit={(h) => { if (fig.body) st().updateObject(fig.id, { body: { ...fig.body, height_m: Math.max(0.3, Math.min(3, h)) } }) }} /> m</span></div>}
      <div className="verbs"><CommandButton id="stage.view.camera" text label="Look through the camera" /><CommandButton id="stage.view.free" text /><CommandButton id="stage.frameAll" text /></div>
    </details>
  )
}

/** C2 (P9): the figure's floor path as numbers — each point's x · z typed, a point removed, the path cleared; in the viewport the points
 *  are dragged (and the Path tool adds them by clicking the floor). A clip along the path re-flows as a point moves. */
function PathFields({ o }: { o: StageObject }) {
  const pts = (o.path ?? []) as number[][]
  markUsed('stage.path.clear'); markUsed('stage.tool.path')
  return (
    <div className="path-fields" data-testid="path-fields">
      <div className="kv"><span>path <Help text="The floor path a clip walks along: its points in metres on the floor (x · z). Drag a point in the viewport, type it here, or right-click it to remove it — the walk re-flows. The Path tool adds points by clicking the floor; with Snap on a point lands on the quarter metre." /></span>
        <span className="hint">{pts.length ? `${pts.length} point${pts.length === 1 ? '' : 's'}` : 'none'}</span></div>
      <PointRows o={o} />
      <div className="verbs"><CommandButton id="stage.tool.path" text label={pts.length ? 'Add points (click the floor)' : 'Draw a path (click the floor)'} />{pts.length > 0 && <CommandButton id="stage.path.clear" text />}</div>
    </div>
  )
}

// ------------------------------------------------------------------ Inspector
/** Three numbers (a position, a turn, a scale, a joint's angles); review K93: each typed whole, committed on blur / Enter ("-90" became 90). */
function Vec({ label, v, onChange, step = 0.05 }: { label: string; v: number[]; onChange: (v: number[]) => void; step?: number }) {
  return (
    <div className="kv"><span>{label}</span><span className="vec">{v.map((x, i) => <NumField key={i} step={step} label={`${label} ${'xyz'[i] ?? i}`} value={x} onCommit={(n) => { const next = [...v]; next[i] = n; onChange(next) }} />)}</span></div>
  )
}

/** D95 (AN1): the stage's selection — an object, else the stage and its active camera — in Animate's Selection section. */

/** D125 (A3): the camera's Story verb — with Animate's For chip it is used for that shot (no second shot), without one a new shot is made from it. */
function CameraShotVerb({ text = true }: { text?: boolean }) {
  useMakeFor((s) => s.animate)
  useClay((s) => s.from)                                              // RS4b: the bench's shot
  useStory((s) => s.shots)                                            // linked meanwhile: the verb's state follows
  const f = shotForCamera()
  return f ? <CommandButton id="stage.camera.useForShot" text={text} label={`Use this camera for ${f.name}`} /> : null   // RS3: no shot from another shot's camera
}

/** K5b (proto03 15): the sketch bar over the viewport while Draw or Erase is on — the layers (the one drawn on picked, each shown or hidden,
 *  added, renamed and removed from its right-click), the width a new stroke takes and the layer's colour. */
const BAR_AT = 'loom2.stage.drawBar'
function SketchBar() {
  const [foot, setFoot] = useState(() => { try { return localStorage.getItem(BAR_AT) === 'foot' } catch { return false } })
  const current = useStage((s) => s.current)
  const active = useStage((s) => s.sketchLayer)
  const width = useStage((s) => s.sketchWidth)
  const frame = useStage((s) => s.frame)
  const layers = current ? sketchOf(current) : []
  const on = layers.find((l) => l.id === active) ?? layers.at(-1)
  const held = on ? keyAt(on, frame) : null                                    // K5c: the key a new stroke goes into
  const keyWord = !on ? '' : !held ? `no key before ${frame}: a stroke makes one here` : held.frame === frame ? `key at ${frame}` : `drawing into the key at ${held.frame}`
  const menu = (e: React.MouseEvent, id: string, name: string) => {
    e.preventDefault()
    showMenu(e, [
      { label: 'Rename…', run: () => void askText({ title: 'Rename the sketch layer', initial: name, okLabel: 'Rename' }).then((v) => { if (v?.trim()) st().patchSketchLayer(id, { name: v.trim() }) }) },
      { label: 'Remove the layer', danger: true, run: () => void askConfirm({ title: `Remove ${name}?`, okLabel: 'Remove', danger: true, text: 'Its strokes on every key go with it (Undo brings them back).' }).then((ok) => { if (ok) st().removeSketchLayer(id) }) },
    ])
  }
  return (
    <div className={`sketch-bar${foot ? ' foot' : ''}`} data-testid="sketch-bar" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
      <span className="label">Sketch <Help text="Drag over the scene to draw: each stroke lies on the plane facing the camera you look through, through the point the view turns about, and goes on the layer picked here, in its key at the playhead. Erase takes a stroke away with a click or a drag across it. The strokes are a pass of their own for a still." /></span>
      {layers.map((l) => (
        <span key={l.id} className={`chip${on?.id === l.id ? ' active' : ''}`} data-layer={l.id} onContextMenu={(e) => menu(e, l.id, l.name)}>
          <button type="button" className="quiet" title={l.shown ? 'Hide this layer' : 'Show this layer'} aria-label={`${l.shown ? 'hide' : 'show'} ${l.name}`}
            onClick={() => st().patchSketchLayer(l.id, { shown: !l.shown })}>{l.shown ? <Eye size={13} /> : <EyeOff size={13} />}</button>
          <button type="button" className="quiet" title="Draw on this layer (right-click: rename, remove)" onClick={() => st().setSketchLayer(l.id)}>{l.name}</button>
        </span>
      ))}
      <CommandButton id="stage.sketch.layer.add" />
      <span className="sep" />
      {current?.purpose !== 'keyframe' && <><CommandButton id="stage.sketch.key.here" />
      <CommandButton id="stage.sketch.key.blank" />
      <span className="hint" data-sketch-key>{keyWord}</span></>}
      <label title="The width a new stroke takes, in pixels at the picture's size">width
        <input type="number" min={0.5} max={48} step={0.5} value={width} aria-label="stroke width" onChange={(e) => st().setSketchWidth(Number(e.target.value) || 3)} /></label>
      {on && <label title="The layer's colour (a new stroke takes it)">colour
        <input type="color" value={on.colour} aria-label="layer colour" onChange={(e) => st().patchSketchLayer(on.id, { colour: e.target.value })} /></label>}
      <button type="button" className="quiet" data-bar-to={foot ? 'top' : 'foot'} title={`Put this bar at the ${foot ? 'top' : 'foot'} of the view, to see what lies under it (it steps back by itself while you draw)`} aria-label={foot ? 'bar to the top' : 'bar to the foot'}
        onClick={() => { const next = !foot; setFoot(next); try { localStorage.setItem(BAR_AT, next ? 'foot' : 'top') } catch { /* kept for this view only */ } }}>{foot ? <ArrowUpToLine size={13} /> : <ArrowDownToLine size={13} />}</button>
    </div>
  )
}
