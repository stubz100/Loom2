// P13 / ST1 (D81): the Stage suite's verbs — every one has a mouse home (the gizmo bar, the panel, the Inspector, the viewport's
// right-click menu) per D32; G / R / S / W, F, Delete, Ctrl+Z / Ctrl+Shift+Z are accelerators.
import { groundFromPicture, groundFromScene } from './groundPick'
import { AlignHorizontalJustifyCenter, AlignHorizontalSpaceAround, ArrowDownFromLine, ArrowDownToLine, ArrowUpFromLine, CloudSun, Group, Hammer, ImageUp, LocateFixed, MapPinPlus, Mountain, Sprout, Waypoints, Paintbrush, Projector, Rows3, SquarePlus, Ungroup } from 'lucide-react'
import { castOnto, takesCast, useProjection, type DrawnModel } from './project'
import { addToPlace, makePlaceOf, middleOfPlace, placeOf, putBack, takeApart, whyNotPieces } from './placePieces'
import { facesToPaint, marked, queuePaint, runnable, type SurfacePaint } from './paint'
import { defaultModel } from '../../store/modelCaps'
import type { StageObject } from '../../api/types'
import { BOX_FACES, FACE_NAME, type BlockFace } from './surface'
import { declaredDefaults } from '../../frame/params'
import { askPicture } from './surfacePick'
import { REPEAT_START } from './repeat'
import { aligned, distributed, useArrange, type Placed } from './arrange'
import { faceCamera, landing } from './placement'
import { ChartSpline, ChevronsDownUp, ChevronsUpDown, Eraser, Layers3, PenLine, Sparkles, Spline, SquareDashed, SquarePen, Users } from 'lucide-react'
import { propKeysOf } from './propKeys'
import { viewLayersOf, withObjectIn, withViewLayer, withoutViewLayer, viewLayerPatched } from './viewLayers'
import { Aperture, BookmarkPlus, Box, Dices, FlaskConical, Hand, MapPin, PersonStanding, Pin, PinOff, PictureInPicture2, Sun, UserRound, UserX, Camera, Clapperboard, Copy, Crosshair, Diamond, Eye, EyeOff, Focus, Frame, Grid3x3, ImagePlus, Layers, Pencil, Lock, LockOpen, Magnet, Move3d, MousePointer2, Play, Plus, Redo2, Rotate3d, Route, Scaling, Trash2, Undo2, User, Video, X } from 'lucide-react'
import { registerCommands, sep, type Command, type MenuItem } from '../../frame/commands'
import { askConfirm, askText, useSession } from '../../store/session'
import { MANNEQUIN_PRESETS } from './builders'
import { pickedBar, history, keysAround, st, useStage, type Kind, type Tool, type TrailEnd } from './stageStore'
import { groupIds, lanesOf, withLanes } from './lanes'
import { keyframesOf, type Ease } from './anim'
import { nextFinalStep, useFinals } from './finalShot'
import type { HandPreset } from './detailed'
import { canHold, HAND_LABEL, holders } from './held'
import { placeBefore, profilesForMentions, useStory } from '../story/storyStore'
import { useMakeFor } from '../../store/origin'
import { useClay } from '../../ui2/clay/clayStore'
import { movesNothing, useMotion } from './motion/motionStore'
import { canShift, intoOwn, ownHere, pickedPart, shiftRow } from './barEdit'
import { isOwn } from './motionBars'
import { plainly } from '../../frame/say'

const hasStage = () => !!st().current
/** D300: a keyframe's own arrangement does not move, and no pictures are rendered from it here: keys, clips and passes are a scene's. */
const moves = () => hasStage() && st().current?.purpose !== 'keyframe'
/** CV1 (D242): the keys the way-in and *Key between* commands work on — the selected object's (when it has keys), else the active camera's. */
export function keyRow(): { row: string; keys: { frame: number; ease: Ease }[] } | null {
  const cur = st().current
  if (!cur) return null
  const k = keyframesOf(cur), id = st().selected
  if (id && (k.objects[id] ?? []).length) return { row: `obj:${id}`, keys: k.objects[id] }
  const cam = cur.active_camera
  return cam && (k.camera[cam] ?? []).length ? { row: `cam:${cam}`, keys: k.camera[cam] } : null
}
const keyHere = () => { const r = keyRow(); return r?.keys.find((x) => x.frame === st().frame) ?? null }
/** CV2 (D243): the ends a figure's motion trail can follow, in its menus' order. */
export const TRAIL_ENDS: { end: TrailEnd; label: string }[] = [
  { end: 'picked', label: 'the picked joint' }, { end: 'r_hand', label: 'the right hand' }, { end: 'l_hand', label: 'the left hand' },
  { end: 'r_foot', label: 'the right foot' }, { end: 'l_foot', label: 'the left foot' }, { end: 'hips', label: 'the hips' }, { end: 'head', label: 'the head' }]
const trailOn = (end: TrailEnd) => { const t = st().trail; return !!t && t.kind === 'figure' && t.id === st().selected && t.end === end }
/** The figure's *Motion trail* menu: one entry per end (ticked when shown), and *Hide the trail*. */
export function trailItems(): MenuItem[] { return [...TRAIL_ENDS.map((x) => ({ cmd: `stage.trail.${x.end}`, checked: trailOn(x.end) })), sep, { cmd: 'stage.trail.hide' }] }
export const WAYS: { ease: Ease; label: string }[] = [
  { ease: 'linear', label: 'Straight into this key' }, { ease: 'ease', label: 'Ease into this key' },
  { ease: 'smooth', label: 'Smooth through this key' }, { ease: 'hold', label: 'Hold until this key' }]
const propTarget = () => { const t = st().propTarget; return t && st().current?.objects.some((o) => o.id === t.id) ? t : null }   // K7c
const sel = () => st().object(st().selected)
const hasSel = () => !!sel()
/** review K59 (T8): the selected object as the viewport shows it at the playhead — a keyed one's own transform is only its unkeyed base. */
const shown = () => { const id = st().selected; return id ? st().sampledDoc()?.objects.find((o) => o.id === id) ?? sel() : undefined }
/** The viewport engine registers itself so the commands can place, frame and read the free view (engine.ts is not a store). */
export const viewport: { alone?: boolean; centre?: () => number[]; drawn?: () => string[]; heightsUnder?: (id: string, n: number, which: 'highest' | 'lowest') => (number | null)[] | null; drawnModel?: DrawnModel; dropToSurface?: (id: string) => number[] | null; freePose?: () => { pos: number[]; target: number[] }; freeView?: () => { pos: number[]; target: number[]; mm: number; aspect: number }; settled?: () => Promise<void>; frame?: (ids: string[] | null) => void; lookThrough?: () => void; freeTo?: (pos: number[], target: number[]) => void
  snapshot?: (id: string) => Promise<Blob | null>                                                       // CW3: one object alone, for Prototype ▸
  handPreset?: (id: string, side: 'r' | 'l', preset: HandPreset) => Record<string, number[]> | null
  /** S2 (D315): the bone that is a finger joint of a figure on screen. */
  boneOf?: (id: string, joint: string) => string | null
  fingerJoint?: (bone: string) => { side: 'r' | 'l'; finger: 'thumb' | 'index' | 'middle' | 'ring' | 'pinky'; k: number } | null } = {}   // D240   // CA1: the mounted viewport's Detailed figures

/** C1 (F35, P7): where ＋ puts a thing — on the floor in the active camera's frame, beside what stands there; else the viewport's centre. */
export const landAt = (): number[] => { const s = st(); return landing(s.activeCamera() ?? null, s.current?.objects ?? [], viewport.centre?.() ?? [0, 0, 0]) }
/** C1: a figure added faces the active camera (undefined without one). */
export const yawAt = (p: number[]): number | undefined => { const cam = st().activeCamera(); return cam ? faceCamera(p, cam.pos) : undefined }

const tool = (id: Tool, label: string, icon: typeof MousePointer2, key: string): Command => ({
  id: `stage.tool.${id}`, scope: 'stage', label, icon, keys: key, placement: ['toolbar', 'context'], when: id === 'path' ? () => hasStage() && (moves() || !!sel()?.ground || !!sel()?.scatter) : hasStage, run: () => st().setTool(id),
})
const addCmd = (kind: Kind, preset: string, label: string, icon: typeof Box): Command => ({
  id: `stage.add.${kind}.${preset}`, scope: 'stage', label, icon, placement: ['panel', 'context'],
  when: kind === 'mannequin' ? () => hasStage() && st().current?.purpose === 'animation' : hasStage,   // D183 (C2c): the dummy is the animation bench's; a scene holds characters
  run: () => { const p = landAt(); st().addObject(kind, preset, p, null, kind === 'mannequin' ? yawAt(p) : undefined) },   // C1: on the floor in the camera's frame, facing it
})

/** D125 (A3): the version Animate's For chip names (read from Story's shots), or undefined. */
/** RS4b (D197): the shot a camera is for — the shot open on Clay's bench when this is its scene, else Animate's For chip's (an older way in). */
export function shotForCamera(): { shot_id: string; version: string; name: string } | null {
  const f = useClay.getState().from, cur = st().current
  if (f && useClay.getState().rail === 'shot') {
    const s = useStory.getState().shots.find((x) => x.id === f.shot), v = s?.versions.find((y) => y.id === f.version)
    if (s && v && (!cur || v.stage_id === cur.id)) return { shot_id: s.id, version: v.id, name: (s.owner_node && useStory.getState().flowNodes[s.owner_node]?.title) || s.name }
  }
  return useMakeFor.getState().animate ?? null
}
const forVersion = () => { const f = shotForCamera(); return f ? useStory.getState().shots.find((x) => x.id === f.shot_id)?.versions.find((v) => v.id === f.version) : undefined }
/** D125 (A3): the camera's Story verb for menus — Use it for the shot (RS4b: the bench's), else New shot. */
const cameraShotItem = (): MenuItem => { const f = shotForCamera(); return f ? { cmd: 'stage.camera.useForShot', label: `Use this camera for ${f.name}` } : { cmd: 'stage.new' } }   // RS3: no shot from another shot's camera

/** proto04_UI WF19 (WD2): the World place the open shot's Flow node is set in (its own, else the one before it), when the stage shown is the
 *  shot's scene — and whether the place has a set built. */
export function shotPlace(): { id: string; name: string; version: string; built: boolean } | null {
  const s = useStory.getState(), v = s.shotVersion(), sh = s.shot(), cur = st().current
  if (!sh?.owner_node || !cur || v?.stage_id !== cur.id) return null
  const id = s.flowNodes[sh.owner_node]?.place_id ?? (s.flowGraph ? placeBefore(sh.owner_node, s.flowGraph.edges, s.flowNodes) : null)
  const p = id ? s.profiles.find((x) => x.id === id && x.cls === 'place') : undefined
  if (!p) return null
  return { id: p.id, name: p.name, version: p.current, built: !!p.versions.find((x) => x.id === p.current)?.place_set }
}

/** PW2c: the faces a click would paint — named by words, none of them being painted now. */
export const paintable = (o: StageObject) => facesToPaint(o.paint_words ?? {}).filter((x) => !o.surfaces?.[x.face]?.paint_job_id)
async function paintSelected(face: BlockFace | null): Promise<void> {
  const doc = st().current, o = sel()
  if (!doc || !o) return
  const faces = paintable(o).filter((x) => !face || x.face === face)
  const caps = useSession.getState().capabilities
  const kept = { ...declaredDefaults<SurfacePaint>(caps?.params?.surface_paint), ...(o.paint ?? {}) }
  const paint = runnable(kept, caps?.models?.[kept.model_id ?? defaultModel('inpaint', caps) ?? ''])
  try {
    await st().flush()                                                                                  // the server reads the block as the page shows it
    const jobs = await queuePaint(doc.id, doc.objects, o, faces, paint)
    if (st().current?.id !== doc.id) return                                                             // another scene opened meanwhile: the pictures are in the Bin
    st().apply((d) => ({ ...d, objects: d.objects.map((x) => (x.id === o.id ? { ...x, surfaces: marked(x.surfaces ?? {}, jobs) } : x)) }), 'Paint faces')
  } catch (e) { useSession.getState().toast(`Paint ${o.name}: ${(e as { detail?: string }).detail ?? e}`, 'error') }
}

const pickedThings = (): StageObject[] => picked().map((id) => st().object(id)).filter((o): o is StageObject => !!o)
/** PW3: the one place's set picked, and the rest. */
const placeAndOthers = () => { const all = pickedThings(), set = all.find((o) => placeOf(o)); return { set, others: all.filter((o) => o !== set) } }

/** PW2b, D283: the cast itself — the camera picked (else the active one), the things as they stand now, one undo step for what they show. */
async function castPicked(ids: string[], assetId: string): Promise<void> {
  const doc = st().current
  if (!doc) return
  const pr = useProjection.getState()
  const cam = doc.cameras.find((c) => c.id === (pr.camera ?? doc.active_camera)) ?? doc.cameras[0]
  const blocks = ids.map((id) => doc.objects.find((o) => o.id === id)).filter((o): o is NonNullable<typeof o> => !!o)
  try {
    await st().flush()                                                                                  // the server reads the things as the page shows them
    const next = await castOnto(doc.id, doc.objects, blocks, assetId, cam, pr, viewport.drawnModel)
    if (st().current?.id !== doc.id) return                                                             // another scene opened meanwhile: the bakes are in the Bin
    if (Object.keys(next).length) st().apply((d) => ({ ...d, objects: d.objects.map((o) => (next[o.id] ? { ...o, surfaces: next[o.id] } : o)) }), 'Cast a picture')
  } catch (e) { useSession.getState().toast(`Cast a picture: ${(e as { detail?: string }).detail ?? e}`, 'error') }
}

/** PW1: every thing picked — the main one first, then the others. */
export const picked = (): string[] => { const s = st(); return s.selected ? [s.selected, ...s.also.filter((x) => x !== s.selected)] : [] }
const pickedPlaced = (): Placed[] => picked().flatMap((id) => { const o = st().current?.objects.find((x) => x.id === id); return o ? [{ id, pos: o.transform.pos }] : [] })

registerCommands([
  { id: 'stage.shot.place', scope: 'stage', label: "The shot's place", icon: MapPin, placement: ['panel'], when: () => !!shotPlace(),
    hint: "the World place the shot's Flow node is set in: its set laid on the stage, bound (it follows World) — or, while it has none, its set builder in World",
    run: () => { const p = shotPlace(); if (!p) return
      if (p.built) st().placePlace(p.id); else void import('../../ui2/world/worldStore').then((m) => m.useWorld.getState().openClay(p.id, p.version, 'build')) } },
  // RS3 (D197 Q2): a scene is made with its shot — *New shot…* makes both (the shots store's one way)
  { id: 'stage.new', scope: 'stage', label: 'New shot…', icon: Plus, placement: ['panel', 'context'], hint: 'a Shot and its scene, after the open shot',
    run: () => void import('../../ui2/shots/shotsStore').then((m) => m.newShot('new')) },
  { id: 'stage.rename', scope: 'stage', label: 'Rename stage…', icon: Frame, placement: ['inspector', 'context'], when: hasStage,
    run: () => void askText({ title: 'Rename stage', initial: st().current?.name ?? '', placeholder: 'stage name' }).then((n) => { if (n?.trim()) void st().rename(n.trim()) }) },
  { id: 'stage.delete', scope: 'stage', label: 'Delete scene', icon: Trash2, placement: ['inspector', 'context'], when: hasStage,
    run: () => { const cur = st().current; if (!cur) return
      const on = useStory.getState().shots.filter((x) => x.versions.some((v) => v.stage_id === cur.id)).map((x) => x.name || x.id)   // RS3 (Q2): its shot goes with it
      void askConfirm({ title: on.length ? `Delete ${on.join(', ')} and its scene?` : 'Delete this scene?', okLabel: 'Delete', danger: true,
        text: on.length ? 'A shot is its scene: the shot and the scene go together. Their frames and clips stay in the Bin.' : 'The document goes; assets stay in the Bin.' })
        .then((ok) => { if (ok) void st().destroy() }) } },
  tool('select', 'Select', MousePointer2, 'W'), tool('move', 'Move', Move3d, 'G'), tool('rotate', 'Rotate', Rotate3d, 'R'), tool('scale', 'Scale', Scaling, 'S'),
  tool('path', 'Path (click the floor to add to the figure\'s path)', Route, 'P'),                                           // CA1
  tool('draw', 'Draw (drag over the scene: a sketch stroke)', PenLine, 'D'), tool('erase', 'Erase (click or drag across a stroke)', Eraser, 'E'),   // K5b (proto03 15)
  { id: 'stage.sketch.layer.add', scope: 'stage', label: 'New sketch layer', icon: Plus, placement: ['panel', 'context'], when: hasStage,
    hint: 'a layer of its own for the strokes drawn next', run: () => st().addSketchLayer() },
  // K5c (proto03 15): the sketch keyed on the timeline — a key holds until the next
  { id: 'stage.sketch.key.here', scope: 'stage', label: 'Key the drawing here', icon: SquarePen, placement: ['panel', 'context'], when: hasStage,
    hint: 'a key at the playhead on the layer drawn on, starting as a copy of the drawing that shows there — change it from here on', run: () => st().keySketch(true) },
  { id: 'stage.sketch.key.blank', scope: 'stage', label: 'Blank key here', icon: SquareDashed, placement: ['panel', 'context'], when: hasStage,
    hint: 'an empty key at the playhead on the layer drawn on — nothing shows from here until you draw', run: () => st().keySketch(false) },
  { id: 'stage.path.clear', scope: 'stage', label: 'Clear the path', icon: X, placement: ['panel', 'context'], when: () => !!sel()?.path?.length || !!sel()?.scatter?.points.length, run: () => st().clearPath(sel()!.id) },   // K7b: a scatter's place too
  // K7c (proto03 17 §2.3): keys on any declared property — the key button's and the label's right-click, the timeline's Curves
  { id: 'stage.prop.key', scope: 'stage', label: 'Key it here', icon: Diamond, placement: ['inspector', 'context'], when: () => !!propTarget(),
    hint: "the property's value as it shows at the playhead, keyed there — between its keys it eases from one to the next", run: () => { const t = propTarget(); if (t) st().keyProp(t.id, t.path) } },
  { id: 'stage.prop.clear', scope: 'stage', label: 'Clear key', icon: X, placement: ['inspector', 'context'], when: () => { const t = propTarget(); return !!t && !!propKeysOf(st().current!)[t.id]?.[t.path]?.some((k) => k.frame === st().frame) },
    hint: "the property's key at the playhead taken away", run: () => { const t = propTarget(); if (t) st().clearPropKey(t.id, t.path) } },
  { id: 'stage.prop.curves', scope: 'stage', label: 'Show in Curves', icon: ChartSpline, placement: ['inspector', 'context'], when: () => { const t = propTarget(); return !!t && !!propKeysOf(st().current!)[t.id]?.[t.path]?.length },
    hint: "the timeline's Curves view: the property's value over the scene, its keys dragged in time and value", run: () => { const t = propTarget(); if (t) st().select(t.id); st().setTimelineView('curves') } },
  { id: 'stage.timeline.curves', scope: 'stage', label: 'Curves', icon: ChartSpline, placement: ['toolbar'], when: hasStage,
    hint: "the timeline as curves: each keyed property's value over the scene (Lanes again: the tracks)", run: () => st().setTimelineView(st().timelineView === 'curves' ? 'lanes' : 'curves') },
  // K7b (proto03 17 §2.2): a scatter — instances of World's characters over an area or along a path, each walking a clip at its own offset and speed
  { id: 'stage.add.scatter', scope: 'stage', label: 'Add scatter', icon: Sparkles, placement: ['panel', 'context'], when: hasStage,
    hint: "figures of World's characters over a patch of floor or along a path, by count and seed, each walking a clip at its own offset and speed — ordinary figures, drawn again from the seed whenever the scene is read",
    run: () => { st().addScatter(viewport.centre?.() ?? undefined) } },
  { id: 'stage.scatter.makeFigures', scope: 'stage', label: 'Make them things of the scene', icon: Users, placement: ['inspector', 'context'], when: () => sel()?.kind === 'scatter',
    hint: "the scatter's figures written as figures of their own, with their walks — to move one by hand; the scatter goes", run: () => st().makeFigures(sel()!.id) },
  { id: 'stage.snap', scope: 'stage', label: 'Snap', hint: "the gizmo moves, turns and sizes in steps — the steps in Properties' Snap fold", icon: Magnet, keys: 'Q', placement: ['toolbar', 'context'], when: hasStage, run: () => st().setSnap(!st().snap) },
  { id: 'stage.view.free', scope: 'stage', label: 'Free view', icon: Eye, placement: ['toolbar'], when: hasStage, run: () => st().setView('free') },
  { id: 'stage.view.camera', scope: 'stage', label: 'Camera view (look through)', icon: Video, keys: '0', placement: ['strip', 'panel', 'context'], when: () => hasStage() && !!st().activeCamera(), run: () => st().setView(st().view === 'camera' ? 'free' : 'camera') },
  { id: 'stage.guides', scope: 'stage', label: 'Framing guides', icon: Grid3x3, placement: ['strip', 'context'], when: hasStage, run: () => st().setGuides(!st().guides) },
  // D121 (AW4): the active camera's picture in the free view's corner (a click on it looks through); on by default, the strip and the camera pill toggle it
  { id: 'stage.view.pip', scope: 'stage', label: 'Picture-in-picture of the active camera', icon: PictureInPicture2, placement: ['strip', 'context'], when: hasStage, run: () => st().setPip(!st().pip) },
  // D90 (02 §8.2): Shift+F, off Home (the transport's first frame) — beside F (frame the selection)
  { id: 'stage.frameAll', scope: 'stage', label: 'Frame everything', icon: Focus, keys: 'Shift+F', hint: 'F frames the selection; Home is the timeline\'s first frame',placement: ['strip', 'panel', 'context'], when: hasStage, run: () => st().frameView(null) },
  { id: 'stage.frameSel', scope: 'stage', label: 'Frame the selection', icon: Crosshair, keys: 'F', placement: ['context', 'inspector'], when: hasSel, run: () => st().frameView([st().selected!]) },
  ...Object.entries(MANNEQUIN_PRESETS).map(([p, m]) => addCmd('mannequin', p, `Add figure · ${m.label}`, User)),
  addCmd('prop', 'block', 'Add block', Box),                                                       // RS8 (Q22): the scene's simple geometry; its sizes in the Inspector
  // D110 (PS4): a light of the scene — a sun from the upper front-left, aimed at the viewport's centre; its strength, colour, softness
  // and aim in the Inspector
  // K7a (proto03 17): view layers — parts of the scene rendered apart (each its objects alone in a final, out of Main's passes)
  { id: 'stage.viewLayer.new', scope: 'stage', label: 'New view layer…', icon: Layers3, placement: ['panel', 'context', 'inspector'], when: hasStage,
    hint: 'a part of the scene rendered apart — its objects alone (clay, depth, pose on grey) as a layer of the final, left out of the rest; the selected object goes into it',
    run: () => void askText({ title: 'New view layer', placeholder: 'Crowd' }).then((n) => {
      if (!n?.trim()) return
      const picked = st().selected
      st().apply((d) => withViewLayer(d, n.trim(), picked ? [picked] : []).doc, 'new view layer')
    }) },
  { id: 'stage.add.light', scope: 'stage', label: 'Add light', icon: Sun, placement: ['panel', 'context'], when: hasStage, run: () => { st().addLight(viewport.centre?.() ?? [0, 0, 0]) } },
  { id: 'stage.object.delete', scope: 'stage', label: 'Delete', icon: Trash2, keys: 'Delete', placement: ['inspector', 'context'], when: () => hasSel() && !sel()!.locked, run: () => st().removeObject(st().selected!) },
  // D95 (AN1, UX0 #18): renaming was a double-click only (D32: every action has a mouse placement)
  { id: 'stage.object.rename', scope: 'stage', label: 'Rename…', icon: Pencil, placement: ['inspector', 'context'], when: hasSel,
    run: () => { const o = sel()!; void askText({ title: 'Rename', initial: o.name, placeholder: 'name' }).then((n) => { if (n?.trim()) st().updateObject(o.id, { name: n.trim() }) }) } },
  { id: 'stage.add.set.image', scope: 'stage', label: 'Set from an image…', icon: ImagePlus, hint: 'a picture of a place as a relief the camera can move in a little (MoGe, D120) — pick the picture in the Bin', placement: ['panel', 'context'], when: hasStage,
    run: () => { useSession.getState().setUi({ dockTab: 'bin', dockOpen: true, pick: { verb: 'stage.set', cmd: 'stage.add.set.image', label: 'Add to the stage (a set from this image)' } }); useSession.getState().toast('Pick a picture in the Bin: its corner button makes the set (or right-click it)', 'info') } },
  { id: 'stage.add.plane', scope: 'stage', label: 'Add image plane…', icon: ImagePlus, placement: ['panel', 'context'], when: hasStage,
    run: () => { useSession.getState().setUi({ dockTab: 'bin', dockOpen: true, pick: { verb: 'stage.plane', cmd: 'stage.add.plane', label: 'Add to the stage (image plane)' } }); useSession.getState().toast('Pick an image in the Bin: its corner button adds the plane — or drag it onto the viewport, or double-click it (right-click › Add to the stage)', 'info') } },
  // CA1 (proto01_animate 01 step 5): the motion library
  { id: 'stage.motion.apply', scope: 'stage', label: 'Apply the clip at the playhead', icon: Play, hint: 'the picked library clip on the selected figure, as keys from the playhead (one undo step)', placement: ['panel', 'context'],
    when: () => sel()?.kind === 'mannequin' && !!useMotion.getState().picked && !useMotion.getState().applying, run: () => void useMotion.getState().apply() },
  { id: 'stage.motion.applyHere', scope: 'stage', label: 'Apply the clip from the playhead', icon: ArrowDownToLine, hint: 'the picked one on the selected figure, from the frame the playhead stands on', placement: ['panel'],   // D304 (4d): the new version's second button
    when: () => plainly() && sel()?.kind === 'mannequin' && !!useMotion.getState().picked && !useMotion.getState().applying,
    run: () => { const p = useMotion.getState().picked!; void useMotion.getState().applyAt(sel()!.id, st().frame, p.file.id, p.name) } },
  { id: 'stage.bar.own', scope: 'stage', label: 'Begin a motion of its own here', icon: Diamond, hint: 'a bar on the timeline with keys of its own, from the playhead: what it moves as it stands there', placement: ['panel'],   // S4 (D315)
    when: () => plainly() && sel()?.kind === 'mannequin',
    run: () => { const m = useMotion.getState(), part = pickedPart(); if (!movesNothing()) ownHere(sel()!.id, m.parts ?? (part ? [part] : null), m.lies, m.own) } },
  ...([['up', 1, 'The picked motion a row up', ArrowUpFromLine, 'above the next motion it meets'], ['down', -1, 'The picked motion a row down', ArrowDownFromLine, 'beneath the next motion it meets']] as const).map(([id, way, label, icon, hint]): Command => ({
    id: `stage.bar.${id}`, scope: 'stage', label, icon, hint, placement: ['panel'], when: () => { const b = pickedBar(st()); return plainly() && !!b && canShift(st().selected!, b.id, way) }, run: () => shiftRow(st().selected!, pickedBar(st())!.id, way) })),
  { id: 'stage.bar.keys', scope: 'stage', label: 'The picked motion into keys of its own', icon: Diamond, hint: 'a motion of a file becomes keys that can be pulled and bent, for what it moves', placement: ['panel'],
    when: () => { const b = pickedBar(st()); return plainly() && !!b && !isOwn(b) }, run: () => void intoOwn(st().selected!, pickedBar(st())!.id) },
  { id: 'stage.motion.refresh', scope: 'stage', label: 'List the motion files again', icon: Redo2, placement: ['panel'], when: hasStage, run: () => void useMotion.getState().refresh() },
  // PW1 (D272): several things picked (Ctrl- or Shift-click) aligned on an axis or spread along it — their settings in Properties' Arrange
  { id: 'stage.arrange.align', scope: 'stage', label: 'Align', icon: AlignHorizontalJustifyCenter, placement: ['toolbar', 'inspector', 'context'], when: () => picked().length > 1,
    hint: "the things picked moved on one axis to one value — the first one's, the lowest, their middle or the highest (Properties' Arrange: the axis, what to)",
    run: () => { const a = useArrange.getState(); st().placeAll(aligned(pickedPlaced(), st().selected, a.axis, a.to), 'Align') } },
  { id: 'stage.arrange.distribute', scope: 'stage', label: 'Distribute', icon: AlignHorizontalSpaceAround, placement: ['toolbar', 'inspector', 'context'], when: () => picked().length > 1,
    hint: "the things picked spread along one axis in their order — evenly between the first and the last, or at a gap (Properties' Arrange)",
    run: () => { const a = useArrange.getState(); st().placeAll(distributed(pickedPlaced(), a.axis, a.gap), 'Distribute') } },
  // PW2b (D273), D283: a Bin picture cast from a camera onto the picked blocks, grounds and 3D models and baked into them — its settings in Properties' Project fold
  { id: 'stage.surface.project', scope: 'stage', label: 'Cast a picture onto it…', icon: Projector, placement: ['inspector', 'context'],
    hint: "pick a picture in the Bin: it is cast from the camera onto the picked blocks, grounds and 3D models and baked in, along their shape (every setting in Properties' Project fold) — no GPU",
    when: () => picked().some((id) => takesCast(st().object(id))) && !!st().current?.cameras.length,
    run: () => {
      const blocks = picked().map((id) => st().object(id)).filter((o): o is NonNullable<typeof o> => takesCast(o))
      const names = blocks.length === 1 ? blocks[0].name : `${blocks.length} things`
      askPicture(`Cast onto ${names}`, (assetId) => void castPicked(blocks.map((b) => b.id), assetId), 'it is cast from the camera onto them and baked in')
    } },
  // PW4 (D276): ground, sky, and things scattered — no GPU
  { id: 'stage.add.ground', scope: 'stage', label: 'Add ground', icon: Mountain, placement: ['panel', 'context'], when: hasStage, run: () => { st().addGround() },
    hint: 'a ground with a shape — hills, dunes, terraces, a picture, what stands there — its surface, its paths; its settings in Properties' },
  { id: 'stage.add.sky', scope: 'stage', label: 'Add sky', icon: CloudSun, placement: ['panel', 'context'], when: hasStage, run: () => { st().addSky() },
    hint: 'colours, a picture all round or a wide one, a haze; its settings in Properties' },
  { id: 'stage.ground.path', scope: 'stage', label: 'Draw a path', icon: Waypoints, placement: ['inspector', 'context'], hint: 'a strip on the ground: each click on it a point; its width and surface in Properties',
    when: () => !!sel()?.ground, run: () => st().newGroundPath(st().selected!) },
  { id: 'stage.ground.fromPicture', scope: 'stage', label: 'Shape from a picture…', icon: ImageUp, placement: ['inspector'], hint: 'a Bin picture’s light parts high, its dark ones low', when: () => !!sel()?.ground, run: () => groundFromPicture(st().selected!) },
  { id: 'stage.ground.fromLowest', scope: 'stage', label: 'Shape from under what stands here', icon: ArrowDownFromLine, placement: ['inspector'],
    hint: 'the lowest surface on its place — a photograph’s relief gives the ground it shows, without what stands on it', when: () => !!sel()?.ground && !!viewport.heightsUnder, run: () => groundFromScene(st().selected!, 'lowest', viewport.heightsUnder!) },
  { id: 'stage.ground.fromHighest', scope: 'stage', label: 'Shape from over what stands here', icon: ArrowUpFromLine, placement: ['inspector'],
    hint: 'the highest surface on its place — laid over blocks as a cloth is', when: () => !!sel()?.ground && !!viewport.heightsUnder, run: () => groundFromScene(st().selected!, 'highest', viewport.heightsUnder!) },
  { id: 'stage.scatter.things', scope: 'stage', label: 'Scatter them', icon: Sprout, placement: ['toolbar', 'inspector', 'context'],
    hint: 'the blocks, 3D models and image planes picked become what a scatter lays over an area or along a path — how many, how large, how they stand in Properties',
    when: () => { const t = pickedThings(); return t.length > 0 && t.every((o) => ['prop', 'mesh', 'plane'].includes(o.kind) && !o.ground && !o.parent_joint) }, run: () => { st().scatterThings(pickedThings().map((o) => o.id)) } },
  // PW3 (D275): a place put together here — its pieces are scene things (placePieces.ts)
  { id: 'stage.place.make', scope: 'stage', label: 'Make a place of them…', icon: MapPinPlus, placement: ['toolbar', 'inspector', 'context'],
    hint: 'what is picked — blocks, 3D models, picture sets, image planes, a place’s set — becomes one World place, its pieces where they stand',
    when: () => pickedThings().length > 0 && !whyNotPieces(st().current!, pickedThings()), run: () => void makePlaceOf(pickedThings()) },
  { id: 'stage.place.add', scope: 'stage', label: 'Add them to the place', icon: SquarePlus, placement: ['toolbar', 'inspector', 'context'],
    hint: 'a place’s set and other things picked: they become pieces of that place, in every scene that shows it',
    when: () => { const { set, others } = placeAndOthers(); return !!set && others.length > 0 && !set.pieces_out && !whyNotPieces(st().current!, others) },
    run: () => { const { set, others } = placeAndOthers(); void addToPlace(set!, others) } },
  { id: 'stage.place.apart', scope: 'stage', label: 'Take its pieces apart', icon: Ungroup, placement: ['inspector', 'context'],
    hint: 'the place’s pieces as things of this scene — moved, painted, copied with every tool; other scenes keep the place as it is until they are put back',
    when: () => { const o = sel(); return !!placeOf(o) && !!o?.pieces?.length && !o.pieces_out }, run: () => takeApart(sel()!) },
  { id: 'stage.place.back', scope: 'stage', label: 'Put its pieces back', icon: Group, placement: ['inspector', 'context'],
    hint: 'the pieces as they stand now are the place’s, in every scene that shows it', when: () => !!placeOf(sel()) && !!sel()?.pieces_out, run: () => void putBack(sel()!) },
  // PW2c (D273): the picked block's faces painted from their words by Fill — the words and every setting in Properties' Paint
  { id: 'stage.surface.paint', scope: 'stage', label: 'Paint its faces ▶', icon: Paintbrush, placement: ['inspector', 'context'],
    hint: "each face with words painted from them by Fill, a GPU job a face (Properties' Paint: the words, the model and every setting)",
    when: () => { const o = sel(); return o?.kind === 'prop' && paintable(o).length > 0 }, run: () => void paintSelected(null) },
  ...BOX_FACES.map((f): Command => ({ id: `stage.surface.paint.${f}`, scope: 'stage', label: `Paint the ${FACE_NAME[f]} ▶`, icon: Paintbrush, placement: ['inspector'],
    hint: 'this face alone, from its words', when: () => { const o = sel(); return o?.kind === 'prop' && paintable(o).some((x) => x.face === f) }, run: () => void paintSelected(f) })),
  // PW1 (D272): the picked thing stood on what is below it (another thing's top, a set's floor, the floor)
  { id: 'stage.object.toSurface', scope: 'stage', label: 'Onto the surface below', icon: ArrowDownToLine, placement: ['toolbar', 'inspector', 'context'], when: hasSel,
    hint: 'the picked thing dropped straight down until its bottom stands on the first surface under it — a table top, a shelf, a set\'s floor, the floor',
    run: () => { const id = st().selected; const pos = id ? viewport.dropToSurface?.(id) : null; const o = id ? st().current?.objects.find((x) => x.id === id) : undefined
      if (id && pos && o) st().setTransform(id, { ...o.transform, pos }) } },
  // PW1 (D272): live copies of the picked thing in a row or a grid — every setting in Properties' Repeat fold; off again folds them back
  { id: 'stage.object.repeat', scope: 'stage', label: 'Repeat', icon: Rows3, placement: ['toolbar', 'inspector', 'context'],
    hint: "live copies of it in a row or a grid — how many, the step, rows, turn and jitter in Properties' Repeat; a change to it shows in every copy",
    when: () => { const o = sel(); return !!o && o.kind !== 'mannequin' && o.kind !== 'light' && o.kind !== 'scatter' },
    run: () => { const o = sel()!; st().updateObject(o.id, { repeat: o.repeat ? null : { ...REPEAT_START } }) } },
  { id: 'stage.object.duplicate', scope: 'stage', label: 'Duplicate', icon: Copy, keys: 'Ctrl+D', placement: ['inspector', 'context'], when: hasSel, run: () => st().duplicateObject(st().selected!) },
  // D129 (HP1): a prop held — its own model in a figure's hand, never drawn into the character; put in a hand from the right-click's Hold ▸
  { id: 'stage.object.letGo', scope: 'stage', label: 'Take it out of the hand', icon: Hand, placement: ['inspector', 'context'], hint: 'it stays where it is now, no longer following the hand',
    when: () => !!sel()?.parent_joint, run: () => st().letGo(st().selected!) },
  { id: 'stage.object.lock', scope: 'stage', label: 'Lock / unlock', icon: Lock, keys: 'Ctrl+L', placement: ['inspector', 'context'], when: hasSel, run: () => { const o = sel()!; st().updateObject(o.id, { locked: !o.locked }) } },
  { id: 'stage.object.hide', scope: 'stage', label: 'Hide / show', icon: EyeOff, keys: 'H', placement: ['inspector', 'context'], when: hasSel, run: () => { const o = sel()!; st().updateObject(o.id, { visible: !o.visible }) } },
  { id: 'stage.object.reset', scope: 'stage', label: 'Reset transform', icon: LockOpen, placement: ['inspector', 'context'], when: hasSel, run: () => { const o = shown()!; st().setTransform(o.id, { pos: [o.transform.pos[0], 0, o.transform.pos[2]], rot: [0, 0, 0], scale: [1, 1, 1] }) } },   // review K59: where it stands now
  { id: 'stage.camera.add', scope: 'stage', label: 'Add camera', icon: Camera, placement: ['panel', 'context'], when: hasStage, run: () => st().addCamera() },
  { id: 'stage.camera.setFromView', scope: 'stage', label: 'Set the camera from the view', icon: Video, placement: ['panel', 'inspector', 'context'], when: () => hasStage() && !!st().activeCamera() && st().view === 'free',
    run: () => { const c = st().activeCamera(); const p = viewport.freePose?.(); if (c && p) st().updateCamera(c.id, { pos: p.pos, target: p.target }) } },
  { id: 'stage.camera.middle', scope: 'stage', label: "Put the camera in the place's middle", icon: LocateFixed, placement: ['panel', 'inspector', 'context'],
    hint: 'a place made all round looks right from where its picture was seen; from further off it stretches. The camera keeps the way it looks',
    when: () => hasStage() && !!st().activeCamera() && !!middleOfPlace(st().current, st().selected), why: () => (middleOfPlace(st().current, st().selected) ? null : 'no place made all round stands in this scene'),
    run: () => { const id = st().activeCamera()?.id, c = st().sampledDoc()?.cameras.find((x) => x.id === id), at = middleOfPlace(st().current, st().selected)   // as keyed at the playhead (K59)
      if (c && at) st().updateCamera(c.id, { pos: at, target: c.target.map((x, i) => +(x + at[i] - c.pos[i]).toFixed(4)) }) } },
  // D125 (A3): with Animate's For chip the camera becomes that shot version's source (no second shot); its stills and clips come back by it
  { id: 'stage.camera.useForShot', scope: 'stage', label: 'Use this camera for the shot', icon: Clapperboard, placement: ['panel', 'inspector', 'context'], hint: "the shot looks through this camera — its renders, its stills and its clips (RS4b: the camera's row in the outliner says which is the shot's)",
    when: () => { const cur = st().current; const cam = st().activeCamera(); const v = forVersion(); return !!cur && !!cam && !!v && v.state === 'open' && !(v.stage_id === cur.id && v.camera_id === cam.id) },
    run: () => { const f = shotForCamera(); const cur = st().current; const cam = st().activeCamera(); if (f && cur && cam) void st().flush().then(() => useStory.getState().linkStage(f.shot_id, f.version, cur.id, cam.id)).then((ok) => {
      if (!ok) return
      const from = useClay.getState().from
      if (from?.shot === f.shot_id) useClay.setState({ from: { ...from, camera: cam.id } })
      useSession.getState().toast(`${f.name} looks through ${cam.name}`, 'success') }) } },
  // RS3 (D197 Q2): *New shot from this camera…* is gone — a scene is one shot's; *Another angle* in Shots copies it
  { id: 'stage.camera.rename', scope: 'stage', label: 'Rename camera…', icon: Pencil, placement: ['panel', 'context'], when: () => !!st().activeCamera(),
    run: () => { const c = st().activeCamera()!; void askText({ title: 'Rename camera', initial: c.name }).then((n) => { if (n?.trim()) st().updateCamera(c.id, { name: n.trim() }) }) } },
  { id: 'stage.camera.delete', scope: 'stage', label: 'Delete camera', icon: Trash2, placement: ['panel', 'inspector', 'context'], when: () => (st().current?.cameras.length ?? 0) > 1, run: () => { const c = st().activeCamera(); if (c) st().removeCamera(c.id) } },
  // ST2: posing
  { id: 'stage.pose.mirror', scope: 'stage', label: 'Mirror the pose', icon: Copy, keys: 'M', placement: ['panel', 'inspector', 'context'], when: () => sel()?.kind === 'mannequin', run: () => st().mirrorPose(st().selected!) },
  // D240: a finger joint turned by hand (its rings in the viewport) — straightened back to flat
  { id: 'stage.pose.finger.straighten', scope: 'stage', label: 'Straighten the finger joint', icon: LockOpen, placement: ['panel', 'context'],
    when: () => sel()?.kind === 'mannequin' && !!st().selectedFinger, hint: 'the picked finger joint flat on its rest (the hand preset no longer curls it)',
    run: () => { const b = st().selectedFinger; if (b) st().setBones(st().selected!, { [b]: [0, 0, 0] }, 'finger straightened') } },
  { id: 'stage.pose.reset', scope: 'stage', label: 'Reset the pose (stand)', icon: LockOpen, placement: ['panel', 'inspector', 'context'], when: () => sel()?.kind === 'mannequin', run: () => st().resetPose(st().selected!) },
  { id: 'stage.pose.save', scope: 'stage', label: 'Save pose…', icon: Plus, placement: ['panel', 'context'], when: () => sel()?.kind === 'mannequin',
    run: () => void askText({ title: 'Save pose', text: "The figure's joints, as a preset of this project.", placeholder: 'pose name' }).then((n) => { if (n?.trim()) void st().savePose(n.trim(), st().selected!) }) },
  // AP1b (D141): the pose editor's pins — a hand or a foot held where it is while the hips, the spine or the other limbs turn; dragging its
  // cube moves the pin. Save for ‹character›: the pose in the character's own library (a starter pose's name makes that preset take it)
  { id: 'stage.pose.pinFeet', scope: 'stage', label: 'Pin the feet', icon: Pin, hint: 'the feet stay where they are while the rest of the pose changes', placement: ['context'],
    when: () => sel()?.kind === 'mannequin', run: () => st().pinEnds(st().selected!, ['r_foot', 'l_foot']) },
  { id: 'stage.pose.pinHands', scope: 'stage', label: 'Pin the hands', icon: Pin, hint: 'the hands stay where they are while the rest of the pose changes', placement: ['context'],
    when: () => sel()?.kind === 'mannequin', run: () => st().pinEnds(st().selected!, ['r_hand', 'l_hand']) },
  { id: 'stage.pose.unpin', scope: 'stage', label: 'Unpin the hands and feet', icon: PinOff, placement: ['panel', 'inspector', 'context'],
    when: () => sel()?.kind === 'mannequin' && Object.keys(st().sampledDoc()?.objects.find((o) => o.id === st().selected)?.pose?.pins ?? {}).length > 0, run: () => st().unpinEnds(st().selected!) },
  // AP1b, the rest: the gaze and the contacts' common verbs (the Poses panel's rows pick a thing or a joint)
  { id: 'stage.pose.lookAtCamera', scope: 'stage', label: 'Look at the camera', icon: Eye, hint: 'the head turns to the active camera, and keeps turning to it through keys and clips', placement: ['panel', 'context'],
    when: () => sel()?.kind === 'mannequin' && !st().sampledDoc()?.objects.find((o) => o.id === st().selected)?.pose?.gaze?.camera, run: () => st().setGaze(st().selected!, { camera: true, object_id: null, joint: null }) },
  { id: 'stage.pose.lookAway', scope: 'stage', label: 'Stop looking', icon: EyeOff, hint: "the head is the pose's own again", placement: ['panel', 'context'],
    when: () => sel()?.kind === 'mannequin' && !!st().sampledDoc()?.objects.find((o) => o.id === st().selected)?.pose?.gaze, run: () => st().setGaze(st().selected!, null) },
  { id: 'stage.pose.release', scope: 'stage', label: 'Hold the pins in place', icon: PinOff, hint: "every pinned hand and foot held where it is now, in the figure's own space, no longer to a thing or a joint", placement: ['context'],
    when: () => sel()?.kind === 'mannequin' && Object.keys(st().sampledDoc()?.objects.find((o) => o.id === st().selected)?.pose?.contacts ?? {}).length > 0,
    run: () => { const id = st().selected!; for (const end of Object.keys(st().sampledDoc()?.objects.find((o) => o.id === id)?.pose?.contacts ?? {})) st().setContact(id, end as never, null) } },
  { id: 'stage.pose.saveForCharacter', scope: 'stage', label: 'Save the pose for the character…', icon: BookmarkPlus, placement: ['panel', 'inspector', 'context'],
    when: () => sel()?.kind === 'mannequin' && !!sel()?.profile_id,
    run: () => {
      const o = sel(); const who = useStory.getState().profiles.find((p) => p.id === o?.profile_id)?.name ?? 'the character'
      if (o) void askText({ title: `Save the pose for ${who}`, text: `Kept with ${who} in World, fitted to this body. A starter pose's name (crouch, sit …) makes that preset take it on ${who}'s figures.`, initial: o.pose?.preset ?? '', placeholder: 'pose name' })
        .then((n) => { if (n?.trim()) void st().saveForCharacter(o.id, n.trim()) })
    } },
  // D93 (C8): a figure bound to a Cast character (the Inspector's tiles, "Bind to a character ▸" pick it; these end it or open the character)
  { id: 'stage.figure.unbind', scope: 'stage', label: 'Unbind the character', icon: UserX, placement: ['inspector', 'context'], when: () => !!sel()?.profile_id, run: () => st().bindFigure(st().selected!, null) },
  // CS3 (proto01_UIcast 06 §2.10, D136 U19): skeleton keys — a change of body in a shot is deliberate: held from a frame, or Cast's from it
  { id: 'stage.skeleton.hold', scope: 'stage', label: 'Hold the skeleton from here', icon: Diamond, hint: "a skeleton key at the playhead: the figure keeps the body it has here, whatever World's becomes",
    placement: ['inspector', 'context'], when: () => sel()?.kind === 'mannequin' && !!st().sampledDoc()?.objects.find((o) => o.id === sel()?.id)?.body,
    run: () => { const o = st().sampledDoc()?.objects.find((x) => x.id === sel()?.id); if (o?.body) st().setSkeletonKey(o.id, { frame: st().frame, transition: 0, body: JSON.parse(JSON.stringify(o.body)) }) } },
  { id: 'stage.skeleton.cast', scope: 'stage', label: "World's skeleton from here", icon: Diamond, hint: "a skeleton key at the playhead: from here the figure takes its character's body as World has it (a key before it holds the old one)",
    placement: ['inspector', 'context'], when: () => sel()?.kind === 'mannequin' && !!sel()?.profile_id,
    run: () => { const o = sel(); if (o) st().setSkeletonKey(o.id, { frame: st().frame, transition: 0, body: null }) } },
  { id: 'stage.figure.skeleton', scope: 'stage', label: 'Fine-tune the skeleton in World…', icon: PersonStanding, placement: ['inspector', 'context'], when: () => !!sel()?.profile_id,   // CS2
    run: () => { const o = sel(); if (o?.profile_id) void Promise.all([import('../../store/origin'), import('../story/storyStore')]).then(([m, s]) => { m.goToStory({ tab: 'cast', id: o.profile_id!, ...(o.version ? { version: o.version } : {}) }); s.useStory.getState().setSkeleton(true) }) } },
  // D142 / CW3–CW5: the way back from a bench or the line-up; the line-up's verbs; a free copy of a bound thing
  { id: 'stage.bench.back', scope: 'stage', label: 'Back to World', icon: X, placement: ['panel'], hint: 'where the bench or the line-up was opened from',
    when: () => (st().current?.purpose ?? 'stage') !== 'stage', run: () => st().backFromBench() },
  { id: 'stage.lineup.send', scope: 'stage', label: 'Send to a new stage…', icon: Plus, placement: ['panel'], hint: "the line-up's figures and props, where they stand, in a stage of their own",
    when: () => st().current?.purpose === 'lineup', run: () => void st().sendLineup(null) },
  { id: 'stage.lineup.pose', scope: 'stage', label: 'Stand them all', icon: PersonStanding, placement: ['panel'], when: () => st().current?.purpose === 'lineup', run: () => st().poseAll('stand') },
  { id: 'stage.object.prototype', scope: 'stage', label: 'Make an entity from it…', icon: FlaskConical, placement: ['inspector', 'context'],
    hint: "a draft character (its body and shell) or prop (its model and height) in World, with Clay's view of it as its hero",
    when: () => { const o = sel(); return !!o && !o.profile_id && (o.kind === 'mannequin' || (o.kind === 'mesh' && !!o.asset_id)) && !!viewport.snapshot },
    run: () => void st().prototypeObject(st().selected!) },
  { id: 'stage.set.things', scope: 'stage', label: 'Add its things that move', icon: Box, placement: ['context', 'inspector'],
    hint: "D180: the place's things that move (picked in World › Build), each its own object here — its 3D model, else its card — to key",
    when: () => { const o = sel(); return o?.kind === 'set' && !!o.profile_id && !!o.place_set?.things?.length },
    run: () => { const o = sel(); if (!o) return; const n = st().addSetThings(o.id)
      useSession.getState().toast(n ? `${n} thing${n === 1 ? '' : 's'} added — each an object you can key` : 'Its things are on the stage already', n ? 'success' : 'info') } },
  { id: 'stage.object.freeCopy', scope: 'stage', label: 'Make a free copy', icon: Copy, placement: ['inspector', 'context'], hint: "beside it, free of World: its body and shell (or its model and height, or a set's faces) as they are now, to experiment with",
    when: () => !!sel()?.profile_id && (sel()?.kind === 'mannequin' || sel()?.kind === 'mesh' || (sel()?.kind === 'set' && sel()?.preset === 'built')), run: () => st().freeCopy(st().selected!) },
  // CW7 (02 §9): a picture set becomes a Cast place — the picture its set picture, its set built from it
  { id: 'stage.set.toPlace', scope: 'stage', label: 'Make a place from it…', icon: MapPin, placement: ['inspector', 'context'],
    hint: "a World place with this set's picture as its set picture, and Build the set ▶ on it: a room, a corridor or a street fitted to the picture",
    when: () => sel()?.kind === 'set' && sel()?.preset === 'image' && !!sel()?.plate_asset_id, run: () => void st().setToPlace(st().selected!) },
  { id: 'stage.figure.openInCast', scope: 'stage', label: 'Edit in World', icon: UserRound, placement: ['inspector', 'context'], when: () => !!sel()?.profile_id,
    run: () => { const o = sel(); if (o?.profile_id) void import('../../store/origin').then((m) => m.goToStory({ tab: 'cast', id: o.profile_id!, ...(o.version ? { version: o.version } : {}) })) } },
  // ST3: the frame (the Render tab; D90 02 §8.1: a shot is a Story shot)
  { id: 'stage.shot.generate', scope: 'stage', label: 'Render frame', icon: Aperture, placement: ['panel', 'context'], when: () => hasStage() && !!st().activeCamera() && !st().rendering,
    run: () => void st().generateShot() },
  { id: 'stage.shot.passes', scope: 'stage', label: 'Render the passes', icon: Layers, keys: 'Ctrl+Enter', placement: ['panel', 'context'], when: () => moves() && !!st().activeCamera() && !st().rendering, run: () => void st().renderPasses() },
  { id: 'stage.shot.clearRefs', scope: 'stage', label: 'Clear the references', icon: X, placement: ['panel'], when: () => st().shot.refs.length > 0, run: () => st().setShot({ refs: [] }) },
  // ST4: keyframes and the clip — D90 (02 §8.2): the transport keys of Animate and the Episode lane; the previous / next key moved to Alt+← / →
  // D121 (AW2): play, step, first / last, the range's ends and previous / next key are the one transport's (anim.*, transport.ts); the stage's
  // own timeline verbs are the keys
  { id: 'stage.anim.keyCamera', scope: 'stage', label: 'Key the camera here', icon: Diamond, placement: ['strip', 'context'], when: () => moves() && !!st().activeCamera(), run: () => st().keyCamera() },
  { id: 'stage.anim.keyObject', scope: 'stage', label: 'Key the selection here (the object; nothing selected: the camera)', icon: Diamond, keys: 'Shift+K', placement: ['strip', 'inspector', 'context'], when: () => moves() && (!!st().selected || !!st().activeCamera()),
    run: () => { const id = st().selected; if (id) st().keyObject(id); else st().keyCamera() } },   // D99 (UX0 #19): Shift+K keys the selection, else the camera
  // CV1 (D242, proto04_keys 06 §2): how the key at the playhead is reached, and a key placed between two
  ...WAYS.map(({ ease, label }): Command => ({ id: `stage.anim.way.${ease}`, scope: 'stage', label, icon: Diamond, placement: ['strip', 'context'],
    when: () => hasStage() && !!keyHere() && !(keyHere() as { correction?: boolean }).correction,
    why: () => (keyHere() ? null : 'no key of the selection (or the camera) at the playhead'),
    run: () => { const r = keyRow(); if (r) st().setKeyEase(r.row, st().frame, ease) } })),
  ...[0.25, 0.5, 0.75].map((share): Command => ({ id: `stage.anim.between.${Math.round(share * 100)}`, scope: 'stage', label: `Key between · ${Math.round(share * 100)} %`,
    icon: Diamond, placement: ['strip', 'context'], when: () => hasStage() && !!keysAround(keyRow()?.keys, st().frame),
    why: () => (keysAround(keyRow()?.keys, st().frame) ? null : 'the playhead is not between two keys of the selection (or the camera)'),
    run: () => { const r = keyRow(); if (r) st().keyBetween(r.row, share) } })),
  // CV2 (D243): the motion trail — a figure's end, or the camera's place, over the clip's range
  ...TRAIL_ENDS.map(({ end, label }): Command => ({ id: `stage.trail.${end}`, scope: 'stage', label: `Show the trail of ${label}`, icon: Spline, placement: ['context', 'panel'],
    when: () => hasStage() && sel()?.kind === 'mannequin', why: () => (sel()?.kind === 'mannequin' ? null : 'select a figure'),
    run: () => { const id = st().selected; if (id) st().setTrail(trailOn(end) ? null : { kind: 'figure', id, end }) } })),
  { id: 'stage.trail.camera', scope: 'stage', label: "Show the camera's trail", icon: Spline, placement: ['context'], when: () => hasStage() && !!st().current?.active_camera,
    run: () => { const id = st().current?.active_camera, t = st().trail; if (id) st().setTrail(t?.kind === 'camera' && t.id === id ? null : { kind: 'camera', id }) } },
  { id: 'stage.trail.hide', scope: 'stage', label: 'Hide the trail', icon: X, placement: ['context', 'panel'], when: () => !!st().trail, run: () => st().setTrail(null) },
  // D246 (KY1): a key of the open shot at the playhead — the scene's passes there through the shot's camera, on the Shot keys lane
  { id: 'stage.shotKey.take', scope: 'stage', label: 'Take a shot key here', icon: Frame, placement: ['strip', 'context'], when: hasStage, run: () => void st().takeShotKey() },
  { id: 'stage.shotKey.newSeed', scope: 'stage', label: "A new seed for the keys", hint: 'every key is drawn with it next time (D248); nothing is redrawn by itself', icon: Dices, placement: ['panel', 'context'],
    when: hasStage, run: () => void st().setKeySeed(1 + Math.floor(Math.random() * 2147483646)) },
  { id: 'stage.shotKey.draw', scope: 'stage', label: 'Draw the keys', hint: "every shot key still clay, with the Still's model and form — one job each", icon: Aperture, placement: ['panel', 'context'],
    when: () => hasStage() && !st().rendering, run: () => void st().drawShotKeys(null) },
  // D247: the timeline's lanes — every group folded into one row or unfolded, every hidden lane shown again (each lane's own right-click hides it)
  { id: 'stage.lanes.collapseAll', scope: 'stage', label: 'Fold every group into one row', icon: ChevronsDownUp, placement: ['strip'], when: hasStage,
    run: () => st().layoutLanes((d) => withLanes(d, { collapsed: groupIds(d) })) },
  { id: 'stage.lanes.expandAll', scope: 'stage', label: 'Unfold every group', icon: ChevronsUpDown, placement: ['strip'], when: () => hasStage() && lanesOf(st().current).collapsed.length > 0,
    run: () => st().layoutLanes((d) => withLanes(d, { collapsed: [] })) },
  { id: 'stage.lanes.showHidden', scope: 'stage', label: 'Show every hidden lane', icon: Eye, placement: ['strip'], when: () => hasStage() && lanesOf(st().current).hidden.length > 0,
    run: () => st().layoutLanes((d) => withLanes(d, { hidden: [] })) },
  { id: 'stage.anim.removeKey', scope: 'stage', label: 'Remove the keys at this frame', icon: X, keys: 'Alt+Shift+K', placement: ['strip', 'context'], when: () => hasStage() && st().keyedFrames().includes(st().frame), run: () => st().removeKeyAt(st().frame) },
  { id: 'stage.clip.guide', scope: 'stage', label: 'Render the sequence', icon: Layers, placement: ['panel', 'context'], when: () => hasStage() && !!st().activeCamera() && !st().rendering, run: () => void st().renderGuide() },
  { id: 'stage.clip.animate', scope: 'stage', label: 'Render clip', icon: Clapperboard, placement: ['panel', 'context'], when: () => hasStage() && !!st().activeCamera() && !!st().shotStart && !st().rendering && !!st().clipCaps(),
    run: () => void (async () => { if ((!st().guideEntry() || st().guideStale()) && !(await st().renderGuide())) return; await st().animateShot() })() },   // D121: the sequence first when missing or stale
  // D186: the stills of a stage are made in Clay's Still section (D121's Image › From a stage is gone) — the stage clip's start picker and
  // the Record bar send there; pose mode by the figure, not by the column
  { id: 'stage.frame.make', scope: 'stage', label: 'Make a still (Clay · Still)', icon: Aperture, placement: ['panel'], when: hasStage,
    hint: 'the Still section: its method and model, image 1 (the pass), the references and the prompt — Render frame ▶ in the foot',
    run: () => { const cur = st().current; if (cur) void import('../../ui2/clay/clayStore').then((c) => c.useClay.getState().openScene(cur.id, undefined, 'still')) } },
  { id: 'stage.pose.mode', scope: 'stage', label: 'Pose the figure', hint: 'its joints and hands in the viewport; again (Done) to stop', icon: PersonStanding, placement: ['toolbar', 'context'],
    when: () => sel()?.kind === 'mannequin', run: () => st().setPosing(!st().posing) },
  // D111 (PS5): the finished scene split into layers (the passes rendered here; the layers are made from them on the queue)
  { id: 'stage.final.make', scope: 'stage', label: 'Make the final shot…', icon: Layers, hint: 'the scene through the active camera, split into layers: the plate, each character, each prop, the shadows',
    placement: ['panel'], when: () => hasStage() && !!st().activeCamera() && !useFinals.getState().making && !st().rendering, run: () => void useFinals.getState().make(16) },
  // D121: Performance › Final shot's foot — the newest final's next step (make it, the plate, each character, assemble, compose, open in Final)
  { id: 'stage.final.next', scope: 'stage', label: "The final shot's next step", icon: Layers, placement: ['panel'], when: () => !!nextFinalStep(st().current?.id ?? null).run,
    run: () => nextFinalStep(st().current?.id ?? null).run?.() },
  // C1 (D181, 26 §2): Build | Record — the mode pill over the viewport; Stand it here — the floor's right-click puts the selection there
  { id: 'stage.mode.build', scope: 'stage', label: 'Build', icon: Hammer, placement: ['toolbar'], when: hasStage, run: () => st().setMode('build'),
    hint: 'arrange the scene — the outliner, the gizmos, the pose and camera tools' },
  { id: 'stage.mode.record', scope: 'stage', label: 'Record', icon: Video, placement: ['toolbar'], when: () => hasStage() && !!st().activeCamera(), run: () => st().setMode('record'),
    hint: "the scene through the shot's camera over its range, nothing else on screen: record the animatic, capture a still, render the passes" },
  // C3 (D181, 04 §4.3; Q6): the animatic — the lit clay through the shot's camera over its range, frame by frame on the CPU, the shot's clip until a performance replaces it
  { id: 'stage.record.animatic', scope: 'stage', label: 'Record ▶', icon: Video, placement: ['panel'], when: () => hasStage() && st().mode === 'record' && !!st().activeCamera() && !st().rendering,
    hint: "the animatic: the scene's lit clay through the shot's camera over the shot's range, frame-stepped to a clip on the CPU — the storyboard's first deliverable, before any GPU minute",
    run: () => void import('../../ui2/clay/clayStore').then(async ({ useClay }) => {
      const f = useClay.getState().from
      if (!f) { useSession.getState().toast("Open the scene from its shot (Story, then Clay): the animatic is the shot's", 'info'); return }
      await (await import('./animatic')).recordAnimatic({ shot: f.shot, version: f.version })
    }) },
  { id: 'stage.object.standHere', scope: 'stage', label: 'Stand it here', icon: MapPin, placement: ['context'], hint: 'the selected thing moved to where you right-clicked on the floor',
    when: () => !!sel() && !sel()!.locked && !!st().menuAt, run: () => { const o = shown(), at = st().menuAt; if (o && at) st().setTransform(o.id, { ...o.transform, pos: [at[0], at[1], at[2]] }) } },   // review K59: its turn and scale as now
  { id: 'stage.undo', scope: 'stage', label: 'Undo', icon: Undo2, keys: 'Ctrl+Z', placement: ['toolbar', 'context'], when: () => history.own?.can('back') ?? st().undo.length > 0, run: () => (history.own ? history.own.step('back') : st().undoEdit()) },
  { id: 'stage.redo', scope: 'stage', label: 'Redo', icon: Redo2, keys: 'Ctrl+Shift+Z', placement: ['toolbar', 'context'], when: () => history.own?.can('on') ?? st().redo.length > 0, run: () => (history.own ? history.own.step('on') : st().redoEdit()) },
])

export const addMenu = (): MenuItem => ({ label: 'Add', icon: Plus, items: [
  ...(st().current?.purpose === 'animation' ? [...Object.keys(MANNEQUIN_PRESETS).map((p) => ({ cmd: `stage.add.mannequin.${p}` })), sep] : []),   // D183: the dummy only on the animation bench
  { cmd: 'stage.add.set.image' }, sep,
  { cmd: 'stage.add.prop.block' }, sep,
  { cmd: 'stage.add.light' },
] })

/** D93 (C8): "Bind to a character ▸" — the right-click submenu of a figure (the viewport, the Outliner row): the Cast's characters (the one
 *  bound checked), then unbind and open it in Cast. */
export function bindItems(): MenuItem[] {
  const o = sel()
  if (!o || o.kind !== 'mannequin') return []
  const chars = profilesForMentions().filter((p) => p.cls === 'character')
  return [{ label: 'Bind to a character', icon: UserRound, items: [
    ...(chars.length ? chars.map((p): MenuItem => ({ label: p.name, checked: o.profile_id === p.id, run: () => st().bindFigure(o.id, p.id) })) : [{ label: 'no characters yet — make one in World', disabled: true, run: () => {} }]),
    sep, { cmd: 'stage.figure.unbind' }, { cmd: 'stage.figure.openInCast' }, { cmd: 'stage.figure.skeleton' }, sep, { cmd: 'stage.skeleton.hold' }, { cmd: 'stage.skeleton.cast' }] }]
}

/** D129 (HP1): *Hold ▸ <figure> · right hand / left hand* for a prop (a 3D model, a stand-in or an image plane), and *Take it out of the hand*. */
export function holdItems(nobody = 'no figure on the stage'): MenuItem[] {
  const o = sel()
  if (!o || !canHold(o)) return []
  const figs = holders(st().current?.objects ?? [])
  const items: MenuItem[] = figs.length ? figs.flatMap((f): MenuItem[] => (['r_hand', 'l_hand'] as const).map((h) => ({ label: `${f.name} · ${HAND_LABEL[h]}`, checked: o.parent === f.id && o.parent_joint === h,
    run: () => st().hold(o.id, f.id, h) }))) : [{ label: nobody, disabled: true, run: () => {} }]
  return [{ label: 'Hold in a hand', icon: Hand, items: [...items, sep, { cmd: 'stage.object.letGo' }] }, sep]
}

/** Right-click on an object (selected by the caller) or on empty space. */
export function viewportMenu(onObject: boolean): MenuItem[] {
  return onObject
    ? [{ cmd: 'stage.frameSel' }, { cmd: 'stage.object.rename' }, { cmd: 'stage.object.toSurface' }, { cmd: 'stage.arrange.align' }, { cmd: 'stage.arrange.distribute' }, { cmd: 'stage.object.repeat' }, { cmd: 'stage.surface.project' }, { cmd: 'stage.surface.paint' }, { cmd: 'stage.scatter.things' }, { cmd: 'stage.ground.path' }, { cmd: 'stage.place.make' }, { cmd: 'stage.place.add' }, { cmd: 'stage.place.apart' }, { cmd: 'stage.place.back' }, { cmd: 'stage.object.duplicate' }, { cmd: 'stage.object.lock' }, { cmd: 'stage.object.hide' }, { cmd: 'stage.object.reset' }, sep,
      ...holdItems(),
      ...(sel()?.kind === 'mannequin' ? [...bindItems(), { cmd: 'stage.pose.mode' }, ...(st().selectedFinger ? [{ cmd: 'stage.pose.finger.straighten' }] : []), { label: 'Motion trail', icon: Spline, items: trailItems() }, { label: 'Pins', icon: Pin, items: [{ cmd: 'stage.pose.pinFeet' }, { cmd: 'stage.pose.pinHands' }, sep, { cmd: 'stage.pose.release' }, { cmd: 'stage.pose.unpin' }] }, { label: 'Looks at', icon: Eye, items: [{ cmd: 'stage.pose.lookAtCamera' }, { cmd: 'stage.pose.lookAway' }] }, { cmd: 'stage.pose.mirror' }, { cmd: 'stage.pose.reset' }, { cmd: 'stage.pose.save' }, { cmd: 'stage.pose.saveForCharacter' }, { cmd: 'stage.motion.apply' }, { cmd: 'stage.path.clear' }, sep] : []),
      ...(sel()?.profile_id ? [{ cmd: 'stage.object.freeCopy' }] : sel()?.kind === 'mannequin' || sel()?.kind === 'mesh' ? [{ cmd: 'stage.object.prototype' }] : []),
      ...(sel()?.kind === 'set' && sel()?.profile_id ? [{ cmd: 'stage.figure.openInCast' }, { cmd: 'stage.set.things' }] : []),   // CW7: a bound set's way to its place; D180: its things
      ...(sel()?.kind === 'set' && sel()?.preset === 'image' ? [{ cmd: 'stage.set.toPlace' }] : []),
      { cmd: 'stage.anim.keyObject' }, { cmd: 'stage.viewLayer.new' }, ...(sel()?.kind === 'scatter' ? [{ cmd: 'stage.scatter.makeFigures' }, { cmd: 'stage.path.clear' }] : []), sep, { cmd: 'stage.object.delete' }, sep, { cmd: 'stage.undo' }, { cmd: 'stage.redo' }]
    : [{ cmd: 'stage.object.standHere' }, sep, addMenu(), { cmd: 'stage.add.plane' }, { cmd: 'stage.add.ground' }, { cmd: 'stage.add.sky' }, { cmd: 'stage.add.scatter' }, { cmd: 'stage.camera.add' }, { cmd: 'stage.camera.setFromView' }, cameraShotItem(), sep, { cmd: 'stage.tool.select' }, { cmd: 'stage.tool.move' }, { cmd: 'stage.tool.rotate' }, { cmd: 'stage.tool.scale' }, { cmd: 'stage.tool.path' }, { cmd: 'stage.tool.draw' }, { cmd: 'stage.tool.erase' }, { cmd: 'stage.snap' }, sep, { cmd: 'stage.frameAll' }, sep,
      { cmd: 'stage.shot.passes' }, { cmd: 'stage.shot.generate' }, sep, { cmd: 'stage.anim.keyCamera' }, { cmd: 'stage.anim.removeKey' }, { cmd: 'stage.trail.camera', checked: st().trail?.kind === 'camera' }, { cmd: 'stage.clip.guide' }, { cmd: 'stage.clip.animate' }, sep,
      { cmd: 'stage.undo' }, { cmd: 'stage.redo' }, sep, { label: 'Stage', icon: Frame, items: [{ cmd: 'stage.rename' }, { cmd: 'stage.delete' }, sep, { cmd: 'stage.new' }] }]
}

/** The right-click menu of a camera row (the camera is made active first). */
export function cameraMenu(): MenuItem[] {
  return [{ cmd: 'stage.view.camera' }, { cmd: 'stage.camera.setFromView' }, { cmd: 'stage.camera.middle' }, cameraShotItem(), { cmd: 'stage.trail.camera', checked: st().trail?.kind === 'camera' }, sep, { cmd: 'stage.camera.rename' }, { cmd: 'stage.camera.add' }, sep, { cmd: 'stage.camera.delete' }]
}

export { useStage }

/** K7a: a view layer's right-click — rename, show or hide in the viewport, remove (its objects back to Main). */
export function viewLayerMenu(id: string): MenuItem[] {
  const l = () => viewLayersOf(st().current!).find((x) => x.id === id)
  return [
    { label: 'Rename…', run: () => void askText({ title: 'Rename the view layer', initial: l()?.name ?? '' }).then((n) => { if (n?.trim()) st().apply((d) => viewLayerPatched(d, id, { name: n.trim() }), 'rename view layer') }) },
    { label: l()?.shown === false ? 'Show in the viewport' : 'Hide in the viewport', run: () => st().apply((d) => viewLayerPatched(d, id, { shown: !(l()?.shown ?? true) }), 'view layer shown') },
    ...(st().selected ? [{ label: 'Put the selected object in it', run: () => st().apply((d) => withObjectIn(d, st().selected!, id), 'into view layer') }] : []),
    sep,
    { label: 'Remove — its objects go back to Main', run: () => void askConfirm({ title: `Remove the view layer "${l()?.name ?? id}"?`, okLabel: 'Remove', danger: true }).then((ok) => { if (ok) st().apply((d) => withoutViewLayer(d, id), 'remove view layer') }) },
  ]
}
