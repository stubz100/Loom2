// P13 / ST1 (D81): the Stage suite's state — the project's stages (`stages/<id>.json` on the server), the open document, selection, the
// tool and view, a command-pattern undo stack over the document, and debounced saves that carry the document's revision (409 → reload,
// the change is lost and the toast says so). The three.js engine (engine.ts) renders from this store and reports edits back to it;
// project data never lives in the engine or in component state.
import { SURFACE_START } from './surface'
import { inserted, pointsOf, withPoints } from './points'
import { GROUND_START, onGround, SKY_START, type GroundPath, type GroundSpec } from './ground'
import { settledPaints } from './paint'
import { create } from 'zustand'
import { api, ApiError, http, sha256Hex, unwrap } from '../../api/client'
import { isDocumentPreview, type Asset, type DocumentPreview, type Job, type Profile, type StageCamera, type StageDoc, type StageObject, type StageTemplate } from '../../api/types'
import { useSetImage } from './SetImageSheet'
import { useSession } from '../../store/session'
import { registerTransport } from '../animate/transport'
import { beneath, sampleFigure, clipFrames, EMPTY_KEYS, keyedFrames as keyedFramesOf, keyframesOf, mixObjects, sampleCamera, sampleDoc, sampleObject, withKey, withoutKey, type CameraKey, type Ease, type Keyframes, type ObjectKey, type SkeletonKey } from './anim'
import { JOINTS, MANNEQUIN_PRESETS, POSES } from './builders'
import { CALM, type JointCurves, type Range } from './calm'
import { PLACE, type Held } from './jointKeys'
import { isJoint, jointOfOld, partOf, SKELETON, type SkeletonJoint } from './jointNames'
import { handsOf, inOrder, isFinger, namedFigure, namedPose, TWELVE, type Named } from './jointTurns'
import { jointRemoved, only, partKey, partMoved, partRemoved, touched, type KeyPart, type KeyWay } from './partKeys'
import { layerPatched, SKETCH_WIDTH, withKeyHere, withKeyMoved, withLayer, withoutKeyAt, withoutLayer, withoutStrokes, withStroke, type SketchLayer } from './sketch'
import { mirrorJoints, type Chain } from './ik'
import { lensGuess } from './lens'
import { figureMentions, prebind as prebindOf } from './figures'
import { matrixOf, transformOf } from './held'
import { chainOf, clearArms, endsOf, mirrorPins, pinPose, poseContact, type End, type Pins } from './motion/contact'
import { docFrames, mirrorContacts, portable, resolvePins, toContact, type Contact, type Contacts, type Gaze } from './motion/contacts'
import { setShellPoints } from './proxy'
import { withChannel } from './figureChannels'
import { setShellVersion } from './shellRig'
import { clayStamp, shotOfStage, versionOf } from './shotKeys'
import type { Keypoint, WholeBody } from './passes'
import { instancesOf } from './scatter'
import { keyable, propKeysOf, withoutPropKey, withoutPropKeysAt, withPropEase, withPropKey, withPropKeyMoved, type PropEase, type PropValue } from './propKeys'
import { clampLength, sceneLength, sceneSeconds } from './sceneLength'
import { profilesForMentions, useStory, versionPointsOfShell, versionOfShell } from '../story/storyStore'
import { plainly, say } from '../../frame/say'
import { navigate, type Layer } from '../../frame/router'
import { contextSlot } from '../../store/contexts'
import { blockRuns, blocksReady, liesOver, type MotionBlock } from './blocks'
import { barFrames, barOf, barsOf, heldIn, isOwn, keysThrough, placed, rowBar, withBar, withBars } from './motionBars'
import { keyedIn, sharedOut, type State as Stand } from './rowEdit'
import { correctionKey, diffJoints } from './corrections'
import { thingFields } from './placeThings'

/** CA0: the body of a bound figure's Cast version (its pinned version, else the character's current one); null = the preset's dummy;
 *  undefined = the character is not loaded (the figure keeps what it has). */
function castBody(profileId: string | null | undefined, version: string | null | undefined): StageObject['body'] | undefined {
  if (!profileId) return null
  const p = useStory.getState().profiles.find((x) => x.id === profileId)
  if (!p) return undefined
  return p.versions.find((x) => x.id === (version ?? p.current))?.body ?? null
}
/** AP1b (D141): a bound figure's character's own poses (its Cast version's, pinned else the current) — by name; {} unbound or not loaded. */
export function castPoses(o: Pick<StageObject, 'profile_id' | 'version'> | null | undefined): Record<string, NonNullable<StageObject['pose']>> {
  const p = o?.profile_id ? useStory.getState().profiles.find((x) => x.id === o.profile_id) : undefined
  return (p?.versions.find((x) => x.id === (o?.version ?? p.current))?.poses ?? {}) as Record<string, NonNullable<StageObject['pose']>>
}
/** AP1b: the limb whose own joints an edit turned (the first; null when only the root, spine, neck or head turned). */
function movedChain(before: Record<string, number[]>, after: Record<string, number[]>): Chain | null {
  for (const j of JOINTS) {
    const a = before[j] ?? [0, 0, 0], b = after[j] ?? a
    if (chainOf(j) && a.some((v, k) => Math.abs(v - (b[k] ?? 0)) > 0.05)) return chainOf(j)
  }
  return null
}
/** D110 (PS3): the 3D model of the Cast prop version a mesh is bound to (pinned, else the current); undefined while the profile is not
 *  loaded or the version has no model (the mesh keeps what it shows). */
export function castModel(profileId: string | null | undefined, version: string | null | undefined): string | undefined {
  if (!profileId) return undefined
  const p = useStory.getState().profiles.find((x) => x.id === profileId)
  return p?.versions.find((x) => x.id === (version ?? p.current))?.model_asset_id ?? undefined
}
/** CW4 (03 §4): a bound prop version's height (metres); undefined while the profile is not loaded or the version has none. */
function castHeight(profileId: string | null | undefined, version: string | null | undefined): number | undefined {
  const p = profileId ? useStory.getState().profiles.find((x) => x.id === profileId) : undefined
  return p?.versions.find((x) => x.id === (version ?? p.current))?.height_m ?? undefined
}
/** D110: a bound mesh shows its prop version's model — remade, or another version picked, it follows; CW4: at the prop's height. */
function withModel(o: StageObject): StageObject {
  if (o.kind !== 'mesh' || !o.profile_id) return o
  const m = castModel(o.profile_id, o.version), h = castHeight(o.profile_id, o.version)
  const next = m && m !== o.asset_id ? { ...o, asset_id: m } : o
  return h !== undefined && h !== next.height_m ? { ...next, height_m: h } : next
}
/** A new object of a kind with every field at its default (a figure standing, its Detailed mannequin; a light aimed ahead). */
function newObject(cur: StageDoc, kind: Kind, preset: string | null = null, pos?: number[], assetId: string | null = null, yaw = 0): StageObject {
  const scale = kind === 'mannequin' ? (MANNEQUIN_PRESETS[preset ?? 'adult']?.scale ?? 1) : 1
  return { id: newId(kind === 'mannequin' ? 'fig' : kind), kind, name: `${(cur.purpose === 'keyframe' ? OWN_NAMES : NAMES)[kind] ?? kind} ${cur.objects.filter((o) => o.kind === kind).length + 1}`, preset, asset_id: assetId,
    transform: { pos: pos ?? [0, 0, 0], rot: [0, yaw, 0], scale: [scale, scale, scale] }, parent: null, parent_joint: null,
    locked: false, visible: true, exact: true, colour_id: (cur.objects.length % 12) + 1, pose: kind === 'mannequin' ? { preset: 'stand', joints: {}, extra: {}, ground: 0, pins: {}, contacts: {}, gaze: null } : null, billboard: kind === 'plane', profile_id: null, version: null, body: null, detail: kind === 'mannequin' ? newDetail(cur.objects) : null, path: null, shadow_proxy: null,
    light: kind === 'light' ? { ...NEW_LIGHT, target: [...NEW_LIGHT.target] } : null,
    lens_deg: null, plate_asset_id: null, floor_y: null, plate_camera_id: null, level: null, things: [], things_document_id: null, height_m: null, place_set: null, view_layer: null, scatter: null, repeat: null, surfaces: {}, paint: null, paint_words: {}, pieces: [], walls_open: false, curves: null, pieces_out: false, piece_of: null, ground: null, sky: null }
}
/** PW3: a thing of a kind with everything unset, these fields given — for a place's piece, no scene open. */
export const thingOf = (kind: Kind, fields: Partial<StageObject>): StageObject => ({ ...newObject({ objects: [] } as unknown as StageDoc, kind), ...fields })
/** CW6: a built set bound to a Cast place shows its version's set (pinned, else the current) — refitted, baked or filled, it follows;
 *  kept as it is while the place is not loaded or its version has no set. */
function withPlaceSet(o: StageObject): StageObject {
  if (o.kind !== 'set' || o.preset !== 'built' || !o.profile_id) return o
  const p = useStory.getState().profiles.find((x) => x.id === o.profile_id)
  const v = p?.versions.find((x) => x.id === (o.version ?? p.current))
  if (!v) return o
  const ps = v.place_set
  const next = ps && JSON.stringify(ps) !== JSON.stringify(o.place_set) ? { ...o, place_set: ps } : o
  if (o.pieces_out) return next                                                                // PW3 (D275): taken apart here — its pieces are this scene's until they are put back
  const pieces = ((v.pieces ?? []) as StageObject[]).map((x) => (x.kind === 'set' && x.preset === 'built' ? withPlaceSet(x) : x.kind === 'mesh' ? withModel(x) : x))
  return JSON.stringify(pieces) !== JSON.stringify(o.pieces ?? []) ? { ...next, pieces } : next
}
/** CS2 (D136 U6): the shell of a bound figure's Cast version (pinned, else the current) — its shadow proxy; undefined while the character
 *  is not loaded or the version has none (the figure keeps what it has). */
function castShell(profileId: string | null | undefined, version: string | null | undefined): string | undefined {
  if (!profileId) return undefined
  const p = useStory.getState().profiles.find((x) => x.id === profileId)
  return p?.versions.find((x) => x.id === (version ?? p.current))?.shell_asset_id ?? undefined
}
/** A figure with its Cast body: a body sets the height, so a figure taking one stands at scale 1 (the Child preset's 0.7 would shrink it);
 *  U18 (proto01_UIcast): and its mannequin, ♀ or ♂, is the character's; CS2: and its shell casts its shadow. */
function withBody(o: StageObject, body: StageObject['body'] | undefined): StageObject {
  const shell = castShell(o.profile_id, o.version)
  const sameBody = body === undefined || JSON.stringify(o.body ?? null) === JSON.stringify(body)
  const next = shell !== undefined && shell !== o.shadow_proxy ? { ...o, shadow_proxy: shell } : o
  if (sameBody) return next
  const scale = body && !o.body ? [1, 1, 1] : o.transform.scale
  return { ...next, body, transform: { ...o.transform, scale }, ...(body?.figure ? { detail: body.figure } : {}) }
}
/** A figure bound to another character (or none): the last one's shell is not its shadow. */
const rebound = (x: StageObject, profileId: string | null, version: string | null): StageObject =>
  ({ ...x, profile_id: profileId, version, ...(x.profile_id !== profileId ? { shadow_proxy: null } : {}) })
/** M8 (W36): the name a figure takes when it is bound — the character's, unless the author named it (a name that is only a default, the
 *  scale figure's or the character it was bound to before follows the binding; on unbinding, a character's name falls back to a default). */
export function figureName(x: StageObject, was: string | null | undefined, now: string | null | undefined, n: number): string {
  const plain = /^Figure \d+$/.test(x.name) || x.name === '1.75 m for scale' || (!!was && x.name === was)
  return !plain ? x.name : now ?? (was && x.name === was ? `Figure ${n}` : x.name)
}
/** U18: the mannequin a new figure is — the Detailed ♀ unless the stage's figures are all ♂ (the Simple dummy is retired). */
const newDetail = (objects: StageObject[]): 'male' | 'female' => { const f = objects.filter((o) => o.kind === 'mannequin'); return f.length && f.every((o) => o.detail === 'male') ? 'male' : 'female' }

export interface PoseDef { preset?: string | null; joints: Record<string, number[]> }
// ---- ST3 (16 §3e / §7): the Shot tab ----
export interface ShotRef { asset_id: string; note?: string | null }
export interface ShotState { method: string; model_id: string | null; te_id?: string | null; prompt_text: string; refs: ShotRef[]; count: number; tier: 'draft' | 'full'; use_as_is: boolean }   // D186: model_id — the Still's card (null: the method's measured default)
export interface RenderedPasses { size: { w: number; h: number }; blobs: Record<string, Blob>; keypoints: number[][][]; legend: Record<string, string> }
/** The document's record of a camera's rendered passes (stages/<id>.json `passes[]`). */
export interface PassesEntry { camera_id: string; revision: number; size: { w: number; h: number }; assets: Record<string, string>; keypoints: unknown[]; legend: Record<string, unknown>; rendered_at?: string }
/** RS6j (D31): the Still's encoder when the model it runs pairs with it (none: the model's preset's). */
export function stillTe(sh: ShotState, modelId: string | null | undefined): string | undefined {
  const opts = modelId ? useSession.getState().capabilities?.models[modelId]?.te_options : undefined
  return sh.te_id && opts?.some((o) => o.id === sh.te_id) ? sh.te_id : undefined
}
export const DEFAULT_SHOT: ShotState = { method: 'clay', model_id: null, te_id: null, prompt_text: '', refs: [], count: 1, tier: 'draft', use_as_is: false }
const snap16 = (v: number) => Math.max(16, Math.round(v / 16) * 16)
const snapTo = (v: number, m: number) => Math.max(m, Math.round(v / m) * m)
// ---- ST4 (16 §8): keyframes and the clip ----
export type GuideKind = 'depth' | 'pose'
/** CN4 (19 §3d): how the stage becomes a clip — LTX-2.3's IC-LoRA on a pass sequence (ST4), or Wan2.2 Animate performing the pose pass. */
export type ClipMethod = 'guided' | 'animate'
type ClipCaps = { model_id: string; label: string; health: string; seconds?: number | null; kinds: string[]; fps?: number | null; frame_step?: number | null; size: number[]; size_mult?: number | null; frames_max?: number | null; figures_max?: number | null }
/** A rendered pass sequence recorded under a camera's passes entry (`guides[kind]`). */
export interface GuideEntry { asset_id: string; frames: number; fps: number; size: { w: number; h: number }; range: { start: number; end: number }; revision: number; rendered_at?: string }
/** D111 (PS5b): the plate projected along the camera path (engine.renderProjected). */
export type PlateProjector = (frames: { cam: StageCamera; doc: StageDoc }[], w: number, h: number, plate: TexImageSource, proj: StageCamera, projAspect: number, restoreDoc: StageDoc, onProgress?: (done: number, total: number) => void, coverage?: boolean) => Promise<Blob[]>
export type SequenceRenderer = (frames: { cam: StageCamera; doc: StageDoc; frame?: number }[], w: number, h: number, kind: GuideKind | 'clay' | 'proxy' | 'proxymask' | 'beauty' | 'colour' | 'sketch', restoreDoc: StageDoc, onProgress?: (done: number, total: number) => void, depth?: { near: number; far: number } | null) => Promise<{ blobs: Blob[]; keypoints: Keypoint[][][]; wholebody?: (WholeBody | null)[][] }>
/** D167 (W43): a final's one depth range, measured over its frames from where its figures stand. */
export type DepthRanger = (frames: { cam: StageCamera; doc: StageDoc }[], restoreDoc: StageDoc) => Promise<{ near: number; far: number }>
/** A result of this stage: a shot carries `stage_id` in its params, a clip (ST4) only its job's origin. */
const ofStage = (a: Asset, stageId: string): boolean => (a.params as { stage_id?: string }).stage_id === stageId || (a.origin?.suite === 'stage' && a.origin?.ref === stageId)
/** D254 (KQ10): a key the author makes passes through smoothly, not eased to a stop; a pause is ease or hold from its right-click. */
export const NEW_KEY_WAY: Ease = 'smooth'
/** CV1 (D242): a key written again at its frame keeps the way it is reached (a smooth or held key stays so when its pose is edited). */
const keepWay = <T extends { frame: number; ease: Ease }>(ks: T[] | undefined, key: T): T => { const old = ks?.find((x) => x.frame === key.frame); return old ? { ...key, ease: old.ease } : key }
const withCameraKey = (d: StageDoc, camId: string, key: CameraKey): StageDoc => { const k = keyframesOf(d); return { ...d, keyframes: { ...k, camera: { ...k.camera, [camId]: withKey(k.camera[camId], keepWay(k.camera[camId], key)) } } } }
/** S3c (D318): a figure that gets its very first key in the new version goes with calm curves; one that moved before keeps its way. S4: its first
 *  motion with keys of its own counts too, over recorded ones that do not go over into one another (those play the same with calm curves). */
const startsCalm = (d: StageDoc, id: string, bar = false): StageDoc => (!plainly() || keyframesOf(d).objects[id]?.length || d.tracks?.[id]?.some((b) => !bar || isOwn(b) || b.blend_in > 0) ? d
  : { ...d, objects: d.objects.map((o) => (o.id === id && o.kind === 'mannequin' && !o.curves ? { ...o, curves: { ...CALM } } : o)) })
const withObjectKey = (d0: StageDoc, id: string, key: ObjectKey): StageDoc => { const d = startsCalm(d0, id), k = keyframesOf(d); return { ...d, keyframes: { ...k, objects: { ...k.objects, [id]: withKey(k.objects[id], keepWay(k.objects[id], key)) } } } }
const HOLDS_KEY = 'loom2.keyHolds'
const heldWay = (): KeyWay => { try { const w = localStorage.getItem(HOLDS_KEY); return w === 'part' || w === 'all' ? w : 'moved' } catch { return 'moved' } }
const WAY_LABEL: Record<Ease, string> = { linear: 'straight into the key', ease: 'eased into the key', smooth: 'smooth through the key', hold: 'held until the key' }
/** CV2 (D243): what a motion trail follows — a figure's end, or a camera's place. */
export type TrailEnd = 'picked' | 'r_hand' | 'l_hand' | 'r_foot' | 'l_foot' | 'hips' | 'head'
export type Trail = { kind: 'figure'; id: string; end: TrailEnd } | { kind: 'camera'; id: string }
/** The end a joint picked in pose mode stands for: an arm's joints the hand, a leg's the foot, the neck the head, the trunk the hips. */
export function endOfJoint(j: string | null | undefined): Exclude<TrailEnd, 'picked'> {
  if (!j) return 'hips'
  const part = isJoint(j) ? partOf(j) : null                                        // S2: the joints beyond the twelve too
  if (part && /_(arm|hand)$/.test(part)) return part[0] === 'r' ? 'r_hand' : 'l_hand'
  if (part && /_leg$/.test(part)) return part[0] === 'r' ? 'r_foot' : 'l_foot'
  if (j.startsWith('r_shoulder') || j.startsWith('r_elbow') || j === 'r_hand') return 'r_hand'
  if (j.startsWith('l_shoulder') || j.startsWith('l_elbow') || j === 'l_hand') return 'l_hand'
  if (j.startsWith('r_hip') || j.startsWith('r_knee') || j === 'r_foot') return 'r_foot'
  if (j.startsWith('l_hip') || j.startsWith('l_knee') || j === 'l_foot') return 'l_foot'
  return j === 'neck' || j === 'head' ? 'head' : 'hips'
}
/** CV1: the keys before and after a frame on a camera's or an object's keys (none on a key's own frame). */
export function keysAround<T extends { frame: number }>(ks: T[] | undefined, frame: number): [T, T] | null {
  const before = (ks ?? []).filter((x) => x.frame < frame), after = (ks ?? []).filter((x) => x.frame > frame)
  return before.length && after.length && !(ks ?? []).some((x) => x.frame === frame) ? [before[before.length - 1], after[0]] : null
}
/** The full joint map a figure shows: the preset's angles under the figure's own edits (ST2). */
export function effectiveJoints(o: StageObject): Record<string, number[]> {
  const preset = POSES[o.pose?.preset ?? 'stand'] ?? POSES.stand
  const out: Record<string, number[]> = {}
  for (const j of JOINTS) out[j] = [...(o.pose?.joints?.[j] ?? preset.j[j] ?? [0, 0, 0])]
  return inOrder({ ...out, ...Object.fromEntries(Object.entries(o.pose?.joints ?? {}).filter(([j]) => !TWELVE.has(j)).map(([j, v]) => [j, [...v]])) })   // S2: and the joints beyond the twelve that were turned
}

/** D304: a shot keeps one history of its times and its clay: while its clay is open, Undo and Redo of the scene are the shot's. */
export const history: { own: { can: (way: 'back' | 'on') => boolean; step: (way: 'back' | 'on') => void } | null } = { own: null }

export type Tool = 'select' | 'move' | 'rotate' | 'scale' | 'path' | 'draw' | 'erase'   // K5b: draw and erase the sketch                        // CA1: path — clicks on the floor add to the selected figure's path
export type View = 'free' | 'camera'
export type Kind = StageObject['kind']
export interface Transform { pos: number[]; rot: number[]; scale: number[] }

export const newId = (p: string) => `${p}_${Math.random().toString(36).slice(2, 10)}`
/** D110 (PS4): a new light — E23c's strength, white, a slightly soft shadow, aimed a metre above the origin. */
export const NEW_LIGHT = { intensity: 2.3, colour: '#ffffff', softness: 0.3, shadows: true, target: [0, 1, 0] }
/** What a new scatter starts as — every value then the author's. */
const NEW_SCATTER: NonNullable<StageObject['scatter']> = { entities: [], where: 'area', points: [], count: 6, seed: 1, actions: [], heading: 'towards', spread: 20, offset: 24, speed: [0.85, 1.15], what: 'figures', things: [], size: [0.9, 1.1], spacing: 0, sink: 0, tilt: 0, jitter: 1, across: 0.3, foot_lock: true, follow_ground: true }
const NAMES: Record<string, string> = { mannequin: 'Figure', set: 'Set', prop: 'Prop', plane: 'Image', mesh: 'Mesh', light: 'Light' }
/** D300: in a keyframe's arrangement a *prop* is one of the cast, and a grey box is a block. */
const OWN_NAMES: Record<string, string> = { ...NAMES, prop: 'Block', plane: 'Picture', mesh: '3D model', set: 'Place' }
/** D119 (SC2): what a stage template holds — the arrangement, not the cast (figures are bound per shot) nor the cameras. */
export const TEMPLATE_KINDS: ReadonlySet<string> = new Set(['set', 'prop', 'mesh', 'plane', 'light'])

interface StageState {
  stages: StageDoc[]
  current: StageDoc | null
  selected: string | null
  /** PW1 (D272): the other things picked with `selected` (Ctrl- or Shift-click) — what Align and Distribute act on with it. */
  also: string[]
  tool: Tool
  snap: boolean
  view: View
  guides: boolean
  pip: boolean                                              // D121 (AW4): the active camera's picture-in-picture in the free view
  mode: 'build' | 'record'                                  // C1 (D181): Build edits; Record locks the view to the shot's camera and hides the chrome
  setMode: (mode: 'build' | 'record') => void
  menuAt: number[] | null                                   // C1: where the viewport's last right-click hit the floor (Stand it here)
  undo: StageDoc[]; redo: StageDoc[]
  saving: boolean
  frameRequest: { ids: string[] | null; n: number }         // the viewport frames these (null = everything) when n changes
  selectedJoint: string | null                              // ST2: the joint the rotate gizmo is on
  /** S4: the motion picked on the timeline (of the figure that is picked): its settings show, and its keys take what is turned. */
  selectedBar: string | null
  pickBar: (objectId: string, blockId: string | null) => void
  selectedFinger: string | null                             // D240: the finger joint (its bone) the rotate rings are on
  posing: boolean                                           // D121: pose mode on the selected figure (the pose pill) — its joint pickers in the viewport
  setPosing: (on: boolean) => void
  userPoses: Record<string, PoseDef>                        // ST2: the project's saved poses (stages/poses.json)
  posesRevision: number                                     // V28: the library's revision as read — a save names it (409 → reloaded)
  selectJoint: (j: string | null) => void
  selectFinger: (bone: string | null) => void
  /** CV2 (D243): the motion trail shown — a figure's end (`picked`: the end of the joint picked in pose mode, else the hips) or a camera's
   *  place — and how much of the scene it covers; null: none. */
  trail: Trail | null
  trailSpan: number                                         // how many frames from the playhead the trail stays bright (0: all of it)
  trailEvery: number                                        // a tick every n frames
  setTrail: (t: Trail | null) => void
  setTrailLook: (p: { span?: number; every?: number }) => void
  /** CV2: a trail's key dot dragged — the key at `frame` re-posed by the reach (`joints`: the limb's turns) or moved (`pos`: the object's or
   *  the camera's place), one undo step. */
  reachAtKey: (row: string, frame: number, change: { joints?: Record<string, number[]>; pos?: number[] }) => void
  /** CV3 (D244): a figure's key dragged on the Curves view — moved from `from` to `to` and one channel set to `value` (null: kept), one undo step. */
  editKeyChannel: (id: string, from: number, to: number, channel: string, value: number | null) => void
  /** CV3: a smooth key's tangent weight on one side (0 flat … 3; 1 the spline's own), or both reset (`weight` null). */
  setKeyTangent: (id: string, frame: number, side: 'in' | 'out' | 'both', weight: number | null) => void
  /** S3c (D318): how a figure goes from key to key, and whether the handles of its curves stop where its joints do (calm.ts). */
  setCurves: (id: string, change: Partial<Pick<JointCurves, 'calm' | 'stop'>>) => void
  /** S3c: how far one joint goes, its three curves from and to; null: as far as usual. */
  setLimits: (id: string, joint: string, three: Range[] | null) => void
  /** A pose edit; AP1b: the pinned hands and feet stay (`moved`: the limb the author turned or dragged, whose pin goes with it; undefined =
   *  read from the joints that changed). */
  setJoints: (id: string, joints: Record<string, number[]>, moved?: Chain | null) => void
  /** A preset (or a saved pose's joints) on a figure; AP1b: on a bound figure a preset its character has its own version of takes that. */
  applyPose: (id: string, preset: string | null, joints?: Record<string, number[]>) => void
  /** AP1b: one of the character's own poses (fitted to its body: as saved, its drop and pins with it). */
  applyCharacterPose: (id: string, name: string) => void
  /** AP1b (D141): pin hands or feet where they are now; unpin some (none named: all). */
  pinEnds: (id: string, ends: readonly End[], to?: Contact | null) => void
  unpinEnds: (id: string, ends?: readonly End[]) => void
  /** AP1b, the rest: a pinned end held to a thing or a joint from now on (null: in the figure's own space again), where it is now. */
  setContact: (id: string, end: End, to: Contact | null) => void
  /** AP1b, the rest: what the figure looks at (null: the pose's own head). */
  setGaze: (id: string, gaze: Gaze | null) => void
  /** AP1b: *Save for ‹character›* — the figure's pose into its character version's own library. */
  saveForCharacter: (id: string, name: string) => Promise<void>
  mirrorPose: (id: string) => void
  resetPose: (id: string) => void
  loadPoses: () => Promise<void>
  savePose: (name: string, id: string) => Promise<void>
  deletePose: (name: string) => Promise<void>
  templates: StageTemplate[]                                // D119 (SC2): the project's stage templates (stages/templates.json) — arrangements saved from the Library's panel
  loadTemplates: () => Promise<void>
  saveTemplate: (name: string) => Promise<void>             // the current stage's set, props, meshes, planes and lights under a name (not the figures, not the cameras)
  applyTemplate: (name: string) => void                     // its objects added to the current stage with new ids (parents inside the template kept)
  deleteTemplate: (name: string) => Promise<void>
  // ST3: the Shot tab — passes rendered by the viewport, uploaded as assets; the StageShot job; its results
  shot: ShotState
  shotPreview: DocumentPreview | null
  shotPreviewError: string | null
  rendering: boolean
  shots: Asset[]                                            // this stage's stage-shot results, newest first
  passRenderer: ((cam: StageCamera, w: number, h: number) => Promise<RenderedPasses>) | null   // headless.ts registers it, and the three below (D284)
  setShot: (patch: Partial<ShotState>) => void
  /** RS6j: the model the Still runs — the card's, else the method's measured default. */
  stillModel: () => string | null
  addShotRef: (assetId: string) => void
  removeShotRef: (assetId: string) => void
  refreshShotPreview: () => Promise<void>
  passesEntry: () => PassesEntry | null                     // the active camera's passes, if rendered
  passesStale: () => boolean                                // the document moved on since they were rendered (or a save is pending)
  shotSize: () => [number, number]                          // the recipe size: the tier's height at the project's aspect, snapped to 16
  renderPasses: () => Promise<boolean>
  /** D246 (KY1): a key of the open shot taken at the playhead (or `keyId` taken again at its own frame) — the scene's passes there through
   *  the shot's camera, kept on the shot's version with the clay's stamp. No GPU. */
  takeShotKey: (keyId?: string, opts?: { frame?: number; sketchLayer?: string }) => Promise<boolean>
  moveShotKey: (keyId: string, frame: number) => Promise<void>
  removeShotKeys: (keyIds: string[] | null) => Promise<void>
  /** D246 (KY2): keys drawn into pictures by the Still's model and run form — one GPU job each on the queue (none named: every key still
   *  clay). The picture lands on its key, not as the shot's still. */
  drawShotKeys: (keyIds: string[] | null) => Promise<number>
  /** KY2: a key opened in World's Edit (its picture, else its clay); Edit's *Use as the key's picture* brings the result back. */
  editShotKey: (keyId: string) => Promise<boolean>
  /** D250 (KY4b): a sketch layer's keys drawn through the shot's camera (only this layer shown) for a *Sketch keys* node. No GPU. */
  drawSketchKeys: (layerId: string) => Promise<number>
  /** D248: the seed every key of the open shot is drawn with (null: a new one on the next draw). */
  setKeySeed: (seed: number | null) => Promise<number | null>
  /** KY2: one of a key's pictures in use again (null: back to its clay). */
  useShotKeyPicture: (keyId: string, assetId: string | null) => Promise<void>
  generateShot: () => Promise<Job[] | null>
  loadShots: () => Promise<void>
  onAssetCreated: (a: Asset) => void
  onAssetDeleted: (id: string) => void
  // ST4: keyframes (the document's `keyframes` and `range`), the frame the viewport shows, the pass sequence and the clip
  frame: number
  playing: boolean
  guideKind: GuideKind
  clipMethod: ClipMethod
  shotStart: string | null                                  // the shot (a stage-shot image) the clip starts from
  rendered: { done: number; total: number } | null         // sequence progress
  sequenceRenderer: SequenceRenderer | null                 // headless.ts registers it (D284)
  depthRanger: DepthRanger | null                           // D167
  plateProjector: PlateProjector | null                     // D111 (PS5b): registered with the sequence renderer
  keys: () => Keyframes
  keyedFrames: () => number[]
  sampledDoc: () => StageDoc | null                         // the document at `frame` (what the viewport shows)
  setFrame: (f: number) => void
  setPlaying: (on: boolean) => void
  setRange: (start: number, end: number) => void
  setLength: (frames: number) => void                       // C3 (Q4): the scene's length in frames (never below its range, never past the cap)
  /** RS4 (D197, proto02 01 §5.3; P16): the shot's size and rate — the scene's, every render of the shot reads them. A new rate keeps the keys on
   *  their frames (the seconds change), the length kept under the cap. */
  setSize: (size: { w?: number; h?: number; fps?: number }) => void
  keyCamera: () => void
  keyObject: (id: string) => void
  /** CA1: the figure's level — Simple (null) or Detailed (the starter set's male / female mannequin follows its joints). */
  setDetail: (id: string, detail: 'male' | 'female') => void
  /** CA1: turns of the Detailed level's own bones (fingers, wrists, feet …) merged into the figure's pose. */
  /** S2 (D315): finger and wrist turns as the hand on screen has them (bone → its turn on its rest), kept under the joints' own names. */
  setBones: (id: string, extra: Record<string, number[]>, label?: string) => void
  /** CA1: a library clip's baked keys on a figure — the figure's keys in their frames replaced, the range grown to hold them (one undo step). */
  applyMotion: (id: string, keys: ObjectKey[], label: string) => void
  /** U5 (G8): a clip block on a figure's track (one undo step); its fields patched; removed. */
  addBlock: (objectId: string, block: MotionBlock) => void
  patchBlock: (objectId: string, blockId: string, patch: Partial<MotionBlock>) => void
  /** S4: a figure's motions changed together (rows, a copy, a bar made of keys), or the scene with them. */
  setBars: (objectId: string, edit: (bars: MotionBlock[], doc: StageDoc) => MotionBlock[] | StageDoc, label: string) => void
  removeBlock: (objectId: string, blockId: string) => void
  /** U5c: *Bake to keys* — the block goes and its keys join the figure's (one undo step). */
  bakeBlock: (objectId: string, blockId: string, keys: ObjectKey[]) => void
  /** CA1: a point clicked on the floor added to the figure's path; the path cleared. */
  addPathPoint: (id: string, p: [number, number]) => void
  clearPath: (id: string) => void
  /** K7c: the property the key commands act on (the key button or the label last pressed), and the timeline's view. */
  propTarget: { id: string; path: string } | null
  setPropTarget: (t: { id: string; path: string } | null) => void
  timelineView: 'lanes' | 'curves'
  setTimelineView: (v: 'lanes' | 'curves') => void
  /** K7c (proto03 17 §2.3): *Key it here* — the property's value as it shows at the playhead, keyed there. */
  keyProp: (id: string, path: string) => void
  /** K7c: *Clear key* — the property's key at the playhead taken away. */
  clearPropKey: (id: string, path: string) => void
  /** K7c: a keyable property set from its field — a keyed one writes its key at the playhead (its keys are what it is), else its value. */
  setProp: (id: string, path: string, value: PropValue) => void
  /** K7c: a property key's ease into it (linear, ease, hold). */
  setPropEase: (id: string, path: string, frame: number, ease: PropEase) => void
  /** K7c: a property key moved in time and, for a number, in value (the Curves view's drag). */
  movePropKey: (id: string, path: string, from: number, to: number, value?: PropValue) => void
  /** K7b (proto03 17 §2.2): a scatter added — its area a 4 × 3 m patch of floor around `at` (the viewport's centre), facing the camera. */
  addScatter: (at?: number[]) => string | null
  /** PW4 (D276): a scatter of these things (they leave the scene: each is one of what it scatters). */
  scatterThings: (ids: string[]) => string | null
  /** PW4 (D276): a ground at the scene's middle; a sky (one a scene: the one there is picked). */
  addGround: () => string | null
  addSky: () => string | null
  setGround: (id: string, patch: Partial<GroundSpec>, label?: string) => void
  /** PW4: the ground's path the Path tool draws on now; a new one started; one changed (null: taken away). */
  groundPath: string | null
  newGroundPath: (id: string) => void
  setGroundPath: (id: string, pathId: string, patch: Partial<GroundPath> | null) => void
  /** K7b: a scatter's settings changed (its entities, place, count, seed, actions, heading, spread, offset, speed). */
  setScatter: (id: string, patch: Partial<NonNullable<StageObject['scatter']>>) => void
  /** K7b: *Make them figures* — the scatter's instances written as real figures with their walks (unlocked, to move by hand); the scatter goes. */
  makeFigures: (id: string) => void
  /** C2 (P9): the path is an object — a point moved (dragged in the viewport, typed in the Inspector) or removed; the walk along it re-flows. */
  setPathPoint: (id: string, index: number, p: [number, number], path?: string) => void      // D285: `path` — which of a ground's
  insertPathPoint: (id: string, index: number, path?: string) => void
  removePathPoint: (id: string, index: number, path?: string) => void
  removeKeyAt: (frame: number) => void
  /** S2c (D315): what a key of a figure gets — the joints that were moved, their part of the body, or everything (the new version's choice). */
  keyHolds: KeyWay
  setKeyHolds: (way: KeyWay) => void
  /** S2c: those joints of a figure (or its place) keyed at the playhead as they are. */
  keyHeld: (id: string, what: Held[], way?: KeyWay, on?: StageDoc) => void
  /** S2c: the picked joint taken out of the key at a frame — by the same choice, its part, or the whole key. */
  removeHeld: (id: string, frame: number, joint: SkeletonJoint) => void
  /** CV1 (D242): how a camera's or an object's key is reached (`cam:<id>` / `obj:<id>` at `frame`): straight, eased, smooth or held. */
  setKeyEase: (row: string, frame: number, ease: Ease) => void
  /** CV1: *Key between* — a key at the playhead on `row`, its state the blend of the keys before and after at `share` (0..1); it is reached
   *  the way the gap's end is. */
  keyBetween: (row: string, share: number) => void
  /** CS3 (proto01_UIcast 06 §2.10, D136 U19): a skeleton key on a figure, replacing one at its frame — `body` null: the figure's own (its
   *  Cast version's) from there; a body: that one held. */
  setSkeletonKey: (id: string, key: SkeletonKey) => void
  /** CS3: a figure's skeleton keys replaced (one undo step; *Apply from a frame…*). */
  setSkeletonKeys: (id: string, keys: SkeletonKey[], label: string) => void
  /** D121 (AW2): one row's key moved on the timeline (`cam:<id>` / `obj:<id>`; CS3 `skl:<id>`) — the key's values kept, a key already there replaced. */
  moveKey: (row: string, from: number, to: number) => void
  /** S2d (D315, 19 §3): the same key once more at another moment — the camera's, somebody's, or one part of theirs. */
  copyKey: (row: string, from: number, to: number) => void
  /** D121 (AW2): one row's key removed (its right-click on the timeline). */
  removeRowKey: (row: string, frame: number) => void
  setGuideKind: (k: GuideKind) => void
  setClipMethod: (m: ClipMethod) => void
  /** RS6g (D197 G2, A38): the stage clip's preset, the guide's strength and the seed (kept on the shot with the clip's method, RS4c). */
  clipPreset: string; clipStrength: number; clipSeed: number
  setClipRun: (patch: Partial<{ clipPreset: string; clipStrength: number; clipSeed: number }>) => void
  /** The chosen method's capabilities (model, size, frame step, frames_max …), or null when this build has none. */
  clipCaps: () => ClipCaps | null
  /** Frames the next sequence covers: the range on the method's frame grid, capped at its window. */
  guideFrames: () => number
  /** RS0b (proto02 PG27): the frames the stage clip covers — the open shot's range on this stage, as the final and the animatic read it. */
  clipRange: () => { start: number; end: number } | null
  /** D111 (PS5a): wait for the pending save, so a render names the stage's saved revision. */
  flush: () => Promise<void>
  setShotStart: (id: string | null) => void
  guideEntry: () => GuideEntry | null
  guideStale: () => boolean                                 // D121: no sequence, or one from another range, length or revision
  guideSize: () => [number, number]                         // the clip model's grid at the project's aspect
  /** `ask` (proto05 4e): the sequence a clip asks for — its images, its rate and its size, whatever the scene's own clip panel holds; then a
   *  failure is thrown and nothing is said. */
  renderGuide: (ask?: GuideAsk) => Promise<boolean>
  clipAnchors: () => { frame: number; asset_id: string; strength: number }[]
  animateShot: () => Promise<Job[] | null>
  // P18 (D84): the project's mesh assets (GLB props) for the Library
  meshes: Asset[]
  loadMeshes: () => Promise<void>
  uploadMeshThumbnail: (assetId: string, view: Blob) => Promise<void>   // the viewport's fitted view replaces the engine's RenderMesh thumbnail, once
  load: () => Promise<void>
  create: (name: string) => Promise<StageDoc | null>
  open: (id: string | null) => Promise<void>
  /** The open stage read again after a change made on the server (a thing kept, renamed or removed, a set rebuilt): unlike open(), the
   *  selection, the frame and the shot's picks stay where what they name is still there; the undo history starts afresh (a step would undo the
   *  server's change). */
  reload: () => Promise<void>
  rename: (name: string) => Promise<void>
  destroy: () => Promise<void>
  /** Apply a document edit (undoable) and save. */
  apply: (fn: (doc: StageDoc) => StageDoc, label: string) => void
  edits: number                                             // how many edits were made (D304: a new one ends what a shot's Redo had)
  /** D304: something else changes the open scene on the server (its shot's times move its keys). It is saved first and then taken over as it is
   *  there; the undo steps stay, and an edit made meanwhile is made on it again. */
  changedBy: (change: () => Promise<void>) => Promise<void>
  /** D304: the scene as it was, saved, without a step of its own (a shot's Undo gives it back with its times). */
  putBack: (doc: StageDoc) => void
  /** D247: the timeline's lanes laid out (folded, hidden, added) — saved with the scene, not an undo step. */
  layoutLanes: (fn: (doc: StageDoc) => StageDoc) => void
  undoEdit: () => void
  redoEdit: () => void
  select: (id: string | null) => void
  /** PW1: a thing added to the pick (or taken out of it) — `selected` stays the one the editors show; nothing picked yet: it becomes it. */
  pickAlso: (id: string) => void
  /** PW1: the picked things moved to new positions as one edit (Align, Distribute). */
  placeAll: (pos: Record<string, number[]>, label: string) => void
  selectedCamera: string | null                             // D119 (SC1): a camera selected as an object (its row's editor, its body's gizmo); it is the active one too
  stageSelected: boolean                                    // D119 (SC1): the stage row selected (the frame, the ambient, rename / delete)
  selectCamera: (id: string | null) => void
  selectStage: () => void
  /** RS4b (D197 Q19): a line of the open shot selected on the Lines track — its editor in the Inspector (its index in the node's lines). */
  selectedLine: number | null
  selectLine: (index: number | null) => void
  moveCamera: (id: string, pos: number[]) => void           // D119 (SC1): the camera's body dragged — its target follows by the same move
  setTool: (t: Tool) => void
  // K5b (proto03 15): the sketch — the layer drawn on, the width a new stroke takes; each edit one undo step
  sketchLayer: string | null
  sketchWidth: number
  setSketchLayer: (id: string | null) => void
  setSketchWidth: (w: number) => void
  /** A stroke drawn at the playhead on the layer drawn on (a layer made when the scene has none). */
  addSketchStroke: (points: number[][]) => void
  /** Strokes erased from a layer's key (their indexes in it). */
  eraseSketchStrokes: (layer: string, frame: number, indexes: number[]) => void
  addSketchLayer: () => void
  patchSketchLayer: (id: string, patch: Partial<Pick<SketchLayer, 'name' | 'colour' | 'shown'>>) => void
  removeSketchLayer: (id: string) => void
  /** K5c: a key at the playhead on the layer drawn on — the drawing that shows there copied (`copy`), else blank (a layer made when none). */
  keySketch: (copy: boolean, layer?: string) => void
  setSnap: (on: boolean) => void
  setView: (v: View) => void
  setGuides: (on: boolean) => void
  setPip: (on: boolean) => void
  addObject: (kind: Kind, preset?: string | null, pos?: number[], assetId?: string | null, yaw?: number) => string | null   // C1: `yaw` — a figure added faces the camera
  /** CW7 (02 §9): a Cast place's set on the stage, bound (it follows Cast); selected when it is already there. */
  placePlace: (profileId: string) => string | null
  /** D180 (W60): a placed Cast set's things that move, each added as an object of its own (those not on the stage yet); how many. */
  addSetThings: (setId: string) => number
  /** CW7: *Make it a Cast place…* — a picture set's picture becomes a new Cast place's set picture, and its set is built from it. */
  setToPlace: (id: string) => Promise<void>
  setFromImage: (assetId: string) => Promise<void>            // SC3 (D120): a Catalogue image → MoGe's relief as a locked set with the picture's camera (a job; the stage reloads when it lands)
  makeImageSet: (assetId: string, body: { lens_deg: number | null; relief: string; decimation: number }) => Promise<void>   // RS9 (A18): the sheet's Make the set
  pendingSet: string | null                                   // SC3: the image → set job in flight for the open stage
  /** SC3b (D120): the picture set rebuilt in place with a corrected lens (MoGe's reading wobbles); the stage reloads when it lands. */
  rebuildImageSet: (setId: string, lensDeg: number) => Promise<void>
  updateObject: (id: string, patch: Partial<StageObject>) => void
  /** D129 (HP1): a prop put in a figure's hand (it moves with the hand; its transform is its place on the hand), or taken out where it stands. */
  hold: (id: string, figureId: string, hand: 'r_hand' | 'l_hand') => void
  letGo: (id: string) => void
  setParent: (id: string, parentId: string | null) => void
  /** S2 (D315): a figure's old turns read into the joints' names, by the hands it has on screen; null while nothing shows it or it has none. */
  namedOf: ((id: string) => Named | null) | null
  worldOf: ((id: string) => Transform | null) | null                    // D129: the mounted viewport registers it (an object's world transform now)
  /** D110 (PS4): the sky light's strength (null = the default: 0.85 under lights, 1.1 without). */
  setAmbient: (v: number | null) => void
  /** D110 (PS4): a light above and in front of a point (the viewport's centre), aimed at it — a sun from the upper front-left. */
  addLight: (at?: number[]) => string | null
  setTransform: (id: string, t: Transform) => void
  removeObject: (id: string) => void
  duplicateObject: (id: string) => void
  addCamera: () => void
  updateCamera: (id: string, patch: Partial<StageCamera>) => void
  removeCamera: (id: string) => void
  setActiveCamera: (id: string) => void
  frameView: (ids: string[] | null) => void                // frame the selection (or everything) in the viewport
  object: (id: string | null) => StageObject | undefined
  activeCamera: () => StageCamera | undefined
  /** D93 (C8): bind a figure to a Cast character (at a version — a costume; null = the current one), or unbind it (`null`). */
  bindFigure: (id: string, profileId: string | null, version?: string | null) => void
  /** D142: Clay opened for a Cast version — its bench stage (made once, kept); `back` is where *← Back* goes (Cast on the version). */
  openBench: (profileId: string, version?: string | null, layer?: Layer | false, back?: () => void) => Promise<boolean>   // D300 (3d): `false` — opened where one is, no way to go
  /** CW5: Clay opened on the line-up of these Cast versions and ideas (made again each time); `back` returns to the board it came from. */
  openLineup: (items: { profile_id?: string; version?: string | null; idea_id?: string }[], back?: () => void, layer?: Layer) => Promise<boolean>
  /** D142: *← Back* from a bench or the line-up. */
  backFromBench: () => void
  /** CW5: the line-up's things copied into a stage (`null`: a new one, named by the author) and that stage opened. */
  sendLineup: (target: string | null) => Promise<void>
  /** CW5: every figure on the stage takes a preset at once (the line-up's *Pose all ▸*). */
  poseAll: (preset: string) => void
  /** CW3 (02 §9): a Cast character's figure at a point — its figure selected when it is already here (one per character). */
  placeCharacter: (profileId: string, pos?: number[], yaw?: number) => void
  /** CW3 (06 §2.7): a bound figure or mesh copied beside it, free — its body and shell, or its model and height, as they are now. */
  freeCopy: (id: string) => void
  /** CW3 (06 §2.7): *Prototype ▸* on a free figure or mesh — a new idea in Cast, Clay's view of it as its picture, the object as its clay. */
  prototypeObject: (id: string) => Promise<void>
  /** CW4: a free mesh's height (metres; null: the model's own size). */
  setHeight: (id: string, h: number | null) => void
  /** D110 (PS3): a Cast prop's 3D model placed in the scene, bound to the prop (its version's model follows); null when it has no model yet. */
  placeProp: (profileId: string, pos?: number[]) => string | null
  /** D110: a mesh bound to a Cast prop and a pinned version (null = the current one), or unbound (it keeps the model it shows). */
  bindProp: (id: string, profileId: string | null, version?: string | null) => void
  /** D93 (C8): the figure mentions the Render tab sends — the visible bound figures at the active camera, left to right. */
  figureMentions: () => { profile_id: string; figure: string; version?: string }[]
  /** D93 (C8, UI4's Make frame ▸ in Stage): bind the speakers to the figures in screen order when the counts match — the number bound, or
   *  null when the counts differ (the author binds them). */
  /** D93 (C8): bind the speakers to the figures left to right; D93 follow-up: a newly bound figure wears the node's pin (`version`). */
  prebindSpeakers: (speakers: { id: string; version?: string | null }[]) => number | null
  /** CA0: bound figures take their Cast version's body (on open, and whenever the profiles change). */
  /** CA0: the bound figures take their Cast bodies; D110: the bound meshes their props' models. */
  syncBodies: () => void
}

let saveTimer: number | null = null
let benchBack: (() => void) | null = null                                     // D142: where *← Back* from a bench or the line-up goes (this session)
/** RS1 (D197): back from a bench — World's Clay on the entity version (its builder); from the line-up with no entity, World as it was. */
function libraryOf(profileId: string | null, version: string | null): void {
  void import('../../ui2/world/worldStore').then((m) => { if (profileId) m.useWorld.getState().openClay(profileId, version, 'build'); else m.useWorld.getState().setMode('make') })
}
let meanwhile: ((doc: StageDoc) => StageDoc)[] | null = null                    // D304: the edits made while something else changes the scene (`changedBy`)
let saveChain: Promise<void> = Promise.resolve()                              // V79: one PUT at a time — the next starts from the revision the last reply gave

/** The document's save, one after another: a save that starts while another is in flight waits for its reply and its revision, so the
 *  author's own edits never answer 409 to each other (the old sequence guard dropped the first reply's revision instead). */
function save(get: () => StageState, set: (p: Partial<StageState>) => void): Promise<void> {
  const run = saveChain.then(() => saveNow(get, set))
  saveChain = run.catch(() => undefined)
  return run
}

/** The bench asked for. The server moves a place's camera with its set (D270), a revision of its own: the bench that is open takes both at once, so
 *  the next save of an edit made meanwhile neither brings the old camera back nor is refused. */
async function askBench(get: () => StageState, set: (p: Partial<StageState>) => void, profileId: string, version: string | null) {
  const r = await unwrap(http.POST('/stages/bench', { body: { profile_id: profileId, version } }))
  const cur = get().current
  if (cur?.id === r.stage.id && cur.revision !== r.stage.revision) set({ current: { ...cur, revision: r.stage.revision, cameras: r.stage.cameras, active_camera: r.stage.active_camera } })
  return r
}

/** A stage read and made the open one (null: none) — the undo history, the selection and the shot's picks start afresh. review K93: no save
 *  waits here (open() flushes first; a save's own 409 reloads through this). */
async function openStage(get: () => StageState, set: (p: Partial<StageState>) => void, id: string | null): Promise<void> {
  if (!id) { set({ current: null, selected: null, selectedCamera: null, stageSelected: false, selectedLine: null, undo: [], redo: [] }); return }
  try {
    const st = await unwrap(http.GET('/stages/{st_id}', { params: { path: { st_id: id } } }))
    set({ current: st, selected: null, selectedCamera: null, stageSelected: false, selectedLine: null, posing: false, selectedJoint: null, selectedFinger: null, trail: null, undo: [], redo: [], stages: get().stages.some((s) => s.id === st.id) ? get().stages.map((s) => (s.id === st.id ? st : s)) : st.purpose === 'stage' ? [st, ...get().stages] : get().stages,   // D142: a bench stays out of the picker
      shot: { ...get().shot, refs: [], use_as_is: false }, shots: [], frame: st.range?.start ?? 0, playing: false, shotStart: null })
    void get().loadShots(); void get().refreshShotPreview()
    if (st.objects.some((o) => o.profile_id)) { profilesForMentions(); get().syncBodies() }        // CA0: the bound figures' bodies
  } catch (e) { useSession.getState().toast(`Open stage failed: ${(e as ApiError).detail ?? e}`, 'error') }
}

async function saveNow(get: () => StageState, set: (p: Partial<StageState>) => void): Promise<void> {
  const cur = get().current
  if (!cur) return
  set({ saving: true })
  try {
    const next = await unwrap(http.PUT('/stages/{st_id}', { params: { path: { st_id: cur.id } }, body: cur as never }))
    if (get().current?.id === cur.id) {
      set({ current: { ...get().current!, revision: next.revision, updated_at: next.updated_at }, stages: get().stages.map((s) => (s.id === next.id ? next : s)) })
    }
  } catch (e) {
    const err = e as ApiError
    if (err.status === 409) {
      const here = get().current?.id === cur.id                                       // review K93: another stage opened meanwhile stays open
      useSession.getState().toast(here ? 'The stage changed elsewhere — reloaded; your last change was not saved' : `${cur.name} changed elsewhere — your last change to it was not saved`, 'error')
      if (here) await openStage(get, set, cur.id)                                      // not open(): it would wait for this save
    } else useSession.getState().toast(`Stage not saved: ${err.detail ?? e}`, 'error')
  } finally { set({ saving: false }) }
}

/** A pose with what it holds to or looks at among `gone` let go: a hold becomes a plain pin where the end is now (read in the frames of `doc`,
 *  the document at the pose's frame), a look at it ends. */
function letGoOf<P extends StageObject['pose'] | ObjectKey['pose']>(pose: P, figureId: string, gone: ReadonlySet<string>, doc: StageDoc): P {
  if (!pose) return pose
  const contacts = (pose.contacts ?? {}) as Contacts
  const lost = (Object.keys(contacts) as End[]).filter((e) => { const c = contacts[e]; return !!c && gone.has(c.object_id) })
  const looks = !!pose.gaze?.object_id && gone.has(pose.gaze.object_id)
  if (!lost.length && !looks) return pose
  const own = lost.length ? resolvePins(pose.pins as Pins, contacts, docFrames(doc, figureId)) : {}
  const pins = { ...(pose.pins ?? {}) } as Record<string, number[]>, kept = { ...contacts } as Record<string, unknown>
  for (const e of lost) { if (own[e]) pins[e] = own[e]!; delete kept[e] }
  return { ...pose, pins, contacts: kept as never, ...(looks ? { gaze: null } : {}) }
}
/** review K63: the document without an object — its children with it (D129: a thing held in a hand let go where it stands), its keys, its
 *  skeleton keys and its clip blocks, and every other figure's hold on it (a pin where the end is now) and look at it, in its pose and in its
 *  keys. They named the removed object: a hand held to a deleted table swung to a wrong point, the transport kept its key marks. */
export function removedFrom(d: StageDoc, id: string, worldOf?: ((id: string) => Transform | null) | null): StageDoc {
  const gone = new Set<string>([id])
  let grew = true
  while (grew) { grew = false; for (const o of d.objects) if (o.parent && !o.parent_joint && gone.has(o.parent) && !gone.has(o.id)) { gone.add(o.id); grew = true } }
  if (!d.objects.some((o) => gone.has(o.id))) return d
  const k = keyframesOf(d)
  const keyed = Object.fromEntries(Object.entries(k.objects).filter(([oid]) => !gone.has(oid)).map(([oid, ks]) =>
    [oid, ks.map((key) => { const pose = letGoOf(key.pose, oid, gone, sampleDoc(d, key.frame)); return pose === key.pose ? key : { ...key, pose } })]))
  const objects = d.objects.filter((o) => !gone.has(o.id)).map((o) => {
    const held = o.parent_joint && o.parent && gone.has(o.parent)                                               // D129: a held thing is let go where it is
      ? { ...o, parent: null, parent_joint: null, transform: worldOf?.(o.id) ?? o.transform } : o
    const pose = held.kind === 'mannequin' ? letGoOf(held.pose, held.id, gone, d) : held.pose
    return pose === held.pose ? held : { ...held, pose }
  })
  const keep = <T,>(rec: Record<string, T> | undefined): Record<string, T> => Object.fromEntries(Object.entries(rec ?? {}).filter(([oid]) => !gone.has(oid)))
  return { ...d, objects, keyframes: { ...k, objects: keyed, skeleton: keep(k.skeleton), props: keep(k.props) }, tracks: keep(d.tracks) }   // K7c: its property keys go with it
}

/** U5 (G8): an object that moves — it has keys, or clip blocks on its track. An edit on it is a key at the playhead (over a block, a
 *  correction on its key layer), not a change of the pose the keys and the blocks hide. */
export function animated(doc: StageDoc | null | undefined, id: string): boolean {
  return !!doc && (!!keyframesOf(doc).objects[id]?.length || !!doc.tracks?.[id]?.length)
}

/** A pose edit (joints, a preset, the Detailed level's own bones): on a keyed figure it is a key at the playhead — the figure as sampled
 *  there, its pose changed — as a transform edit is (ST4); otherwise the figure's pose itself. Before CA1 a pose edit on a keyed figure
 *  changed only the unkeyed pose, which the keys hide: a preset or a hand after a library clip did nothing. */
/** review K56: a key's pose is the figure's whole pose as it stands — its holds and its gaze too (a key written by a move or Key object left
 *  them out: a figure holding a prop, moved, lost its gaze and read the prop-space pin as its own — the next pose edit bent the arm to a
 *  wrong point and saved it). */
export function keyedPose(p: StageObject['pose'] | null | undefined): ObjectKey['pose'] {
  return p ? { ...p, joints: { ...(p.joints ?? {}) }, extra: { ...(p.extra ?? {}) }, ground: p.ground ?? 0, pins: { ...(p.pins ?? {}) }, contacts: { ...(p.contacts ?? {}) }, gaze: p.gaze ?? null } : null
}
/** AP1b, the rest: a pose edit that leaves the contacts and the gaze as they are. */
const rest = (p: StageObject['pose']) => ({ contacts: p?.contacts ?? {}, gaze: p?.gaze ?? null })
/** `on` (S2): the scene the edit is made in when it is not the one open — the same with the figure told in the joints' names (jointTurns.ts). */
function editPose(get: () => StageState, id: string, fn: (p: StageObject['pose']) => NonNullable<StageObject['pose']>, label: string, on?: StageDoc, what?: Held[]): void {
  const cur = on ?? get().current
  if (!cur) return
  if (animated(cur, id)) {
    const o = sampleDoc(cur, get().frame).objects.find((x) => x.id === id)
    if (!o) return
    const pose = fn(o.pose)
    const frame = get().frame, layer = keyframesOf(cur).objects[id], runs = blockRuns(cur, id, layer)
    if (runs.some((r) => r.over)) { shareEdit(get, id, { transform: o.transform, pose }, what ?? touched(o, { transform: o.transform, pose }), keyWay(get), label, on); return }   // S4
    if (runs.some((r) => frame >= r.start && frame <= r.end)) {                              // C2 (P8): over a block the edit is a correction — the joints changed, on top of the block
      const raw = cur.objects.find((x) => x.id === id)!
      const base = sampleFigure(raw, (layer ?? []).filter((k) => !k.correction), runs, frame)
      const joints = diffJoints(effectiveJoints(base), { ...effectiveJoints(base), ...(pose.joints ?? {}) })
      const extra = diffJoints(base.pose?.extra ?? {}, pose.extra ?? {})
      get().apply((d) => withObjectKey(on ?? d, id, correctionKey(frame, base, joints, extra, (layer ?? []).find((k) => k.frame === frame), { pins: pose.pins, contacts: pose.contacts, gaze: pose.gaze })), `${label} · a correction`)
      return
    }
    const held = what ?? touched(o, { transform: o.transform, pose })
    if (!held.length && keyWay(get) !== 'all') return                                          // nothing moved: no key for it
    get().apply((d) => withObjectKey(on ?? d, id, partKey(keyWay(get), frame, NEW_KEY_WAY, { transform: o.transform, pose }, held, (layer ?? []).find((k) => k.frame === frame))), label)   // S2c: what was moved, its part, or everything
    return
  }
  get().apply((e) => { const d = on ?? e; return { ...d, objects: d.objects.map((x) => (x.id === id ? { ...x, pose: fn(x.pose) } : x)) } }, label)
}
/** S4 (D315, proto05/23): an edit of somebody while motions lie over them, shared out: into the motions that move those joints (rowEdit.ts), and
 *  the rest to the figure's own keys as it stands beneath them. One step for Undo. */
function shareEdit(get: () => StageState, id: string, want: Stand, held: Held[], way: KeyWay, label: string, on?: StageDoc, frame = get().frame): void {
  const cur = on ?? get().current, raw = cur?.objects.find((x) => x.id === id)
  if (!cur || !raw) return
  const layer = keyframesOf(cur).objects[id] ?? [], runs = blockRuns(cur, id, layer), s = sharedOut(raw, layer, runs, frame, want, held, way, get().selectedBar)
  for (const r of s.stuck) useSession.getState().toast(`${barOf(cur, id, r.id)?.source.clip || 'A motion'} moves ${raw.name} from the spot here. Take its spot out of what it moves, or pull the motion itself`, 'info')
  if (!s.bars.length && !s.base.held.length) return
  const state = s.base.state, there = layer.find((k) => k.frame === frame), whole = runs.some((r) => !r.over && frame >= r.start && frame <= r.end)
  get().apply((e) => {
    let d = on ?? e
    for (const b of s.bars) d = withBars(d, id, barsOf(d, id).map((x) => (x.id === b.id ? keyedIn(x, frame, NEW_KEY_WAY, b) : x)))
    if (!s.base.held.length) return d
    if (!whole || s.base.held.every((h) => h === PLACE)) return withObjectKey(d, id, partKey(way, frame, NEW_KEY_WAY, { transform: state.transform, pose: keyedPose(state.pose) as never }, s.base.held, there))
    const base = beneath(raw, layer.filter((k) => !k.correction), runs, frame)                          // over a motion of the whole figure: a correction, as ever
    return withObjectKey(d, id, correctionKey(frame, base, diffJoints(effectiveJoints(base), effectiveJoints(state)), diffJoints(base.pose?.extra ?? {}, state.pose?.extra ?? {}), there, { pins: state.pose?.pins, contacts: state.pose?.contacts, gaze: state.pose?.gaze }))
  }, s.bars.length ? `${label} · in a motion` : label)
}
/** S4: the motion that is picked on the timeline, of the figure that is picked. */
export const pickedBar = (s: Pick<StageState, 'current' | 'selected' | 'selectedBar'>): MotionBlock | null => (s.selected && s.selectedBar ? barOf(s.current, s.selected, s.selectedBar) : null)
/** The keys of a figure, or of a motion of its own (`bar:<figure>|<motion>`, motionBars.ts), changed. */
function withRowKeys(d: StageDoc, row: string, edit: (keys: ObjectKey[]) => ObjectKey[]): StageDoc {
  const bar = rowBar(row)
  if (bar) return withBars(d, bar[0], barsOf(d, bar[0]).map((b) => (b.id === bar[1] ? keysThrough(b, edit) : b)))
  const k = keyframesOf(d), id = row.startsWith('obj:') ? row.slice(4) : row, left = edit(k.objects[id] ?? []), objects = { ...k.objects, [id]: left }
  if (!left.length) delete objects[id]
  return { ...d, keyframes: { ...k, objects } }
}
/** S2c (D315): what the keys an edit writes hold — the new version's choice; today's keys hold everything. */
const keyWay = (get: () => StageState): KeyWay => (plainly() ? get().keyHolds : 'all')
/** What a preset pose turns: all of the body but its hands. */
const BODY: Held[] = SKELETON.filter((j) => !isFinger(j) && !/_wrist$/.test(j))
/** S2c: the picked joint of a figure, a finger's too. */
export const pickedJoint = (s: Pick<StageState, 'selectedJoint' | 'selectedFinger'>): SkeletonJoint | null => (s.selectedJoint && isJoint(s.selectedJoint) ? s.selectedJoint : s.selectedFinger ? jointOfOld(s.selectedFinger) : null)
/** S2: the open scene with a figure told in the joints' names, by the hands it has on screen. */
export const named = (get: () => StageState, id: string): StageDoc | undefined => { const d = get().current; return d ? namedFigure(d, id, get().namedOf?.(id)) : undefined }

/** V84: a render's reply (the passes, the album page, the revision) onto the document as it is *now* — an edit made during the render
 *  stays, and is saved on the new revision; before, the reply replaced the document wholesale and the edit was dropped silently. */
export function takeRendered(next: StageDoc, rendered: StageDoc, get: () => StageState, set: (p: Partial<StageState>) => void): void {
  const cur = get().current
  const edited = !!cur && cur.id === next.id && cur !== rendered
  const doc = edited ? { ...cur!, passes: next.passes, group_id: next.group_id, revision: next.revision, updated_at: next.updated_at } : next
  set({ current: doc, stages: get().stages.map((x) => (x.id === next.id ? next : x)) })
  if (edited) schedule(get, set)
}

/** proto05 4e: a sequence a clip asks for. */
export interface GuideAsk { kind: 'depth' | 'pose'; frames: number; fps: number; size: [number, number] }

/** CA0 / D110 / CW6: a bound thing as Cast has it now — a figure's body and shell, a mesh's model and height, a set's built set (V86: never
 *  an undo step). */
export function synced(o: StageObject): StageObject {
  return o.kind === 'mannequin' && o.profile_id ? withBody(o, castBody(o.profile_id, o.version)) : o.kind === 'set' ? withPlaceSet(o) : withModel(o)
}
/** 2f (D295): somebody or something of the cast alone, in a scene that is never saved — the figure standing, the prop's model, the place's set.
 *  Null: no clay of them yet. */
export function alone(p: Profile, version: string | null): StageDoc | null {
  const v = p.versions.find((x) => x.id === (version ?? p.current))
  if (!v) return null
  const doc = { schema_version: 1, id: 'alone', name: p.name, size: { w: 1024, h: 1024, fps: 24 }, objects: [], cameras: [], active_camera: null, keyframes: { camera: {}, objects: {} }, range: { start: 0, end: 0 }, passes: [], group_id: null, revision: 0, created_at: '', updated_at: '' } as unknown as StageDoc
  const cls = p.cls ?? 'character', there = cls === 'character' ? !!v.body || !!castShell(p.id, v.id) : cls === 'prop' ? !!v.model_asset_id : !!v.place_set || !!v.pieces?.length
  if (!there) return null
  const o = cls === 'character' ? newObject(doc, 'mannequin') : cls === 'prop' ? newObject(doc, 'mesh', null, undefined, v.model_asset_id) : newObject(doc, 'set', 'built')
  return { ...doc, objects: [synced({ ...o, id: 'alone', name: p.name, profile_id: p.id, version: v.id })] }
}
/** K5b: the scene's sketch layers (none before K5). */
export const sketchOf = (d: StageDoc): SketchLayer[] => ((d as { sketch?: SketchLayer[] }).sketch ?? [])

/** review K58: an undo (or redo) step's document with what no step owns carried from the document as it is now — the server's record of the
 *  renders (the passes and their guides, the album page) and the revision, and the bodies, shells, models and sets Cast gave the bound things
 *  (V86). The whole snapshot came back before: after a render, Ctrl+Z of an earlier edit wiped the passes record on the server. */
export function undoneTo(snap: StageDoc, cur: StageDoc): StageDoc {
  const objects = settledPaints(snap.objects.map(synced), useSession.getState().jobs)                    // PW2c: a face marked then, painted since
  return { ...snap, passes: cur.passes, group_id: cur.group_id, revision: cur.revision, updated_at: cur.updated_at, lanes: cur.lanes /* D247: an undo never re-shows or re-folds a lane */, objects: objects.every((o, i) => o === snap.objects[i]) ? snap.objects : objects }
}
/** review K108: the selection an undo or a redo leaves — a thing or a camera it took away is no longer selected (nor posed); the viewport
 *  dropped it and the Inspector kept it. */
function stillSelected(s: Pick<StageState, 'selected' | 'selectedCamera'>, doc: StageDoc): Partial<StageState> {
  const out: Partial<StageState> = {}
  if (s.selected && !doc.objects.some((o) => o.id === s.selected)) Object.assign(out, { selected: null, posing: false, selectedJoint: null, selectedFinger: null })
  if (s.selectedCamera && !doc.cameras.some((c) => c.id === s.selectedCamera)) out.selectedCamera = null
  return out
}

function schedule(get: () => StageState, set: (p: Partial<StageState>) => void): void {
  if (saveTimer) window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => { saveTimer = null; if (meanwhile) schedule(get, set); else void save(get, set) }, 300)   // D304: not while something else changes it
}

/** ST3: a pending or in-flight save completes before the passes are rendered, so they carry the document's real revision. */
async function flushSave(get: () => StageState, set: (p: Partial<StageState>) => void): Promise<void> {
  if (saveTimer) { window.clearTimeout(saveTimer); saveTimer = null; await save(get, set) }
  for (let i = 0; i < 100 && get().saving; i++) await new Promise((r) => window.setTimeout(r, 50))
}

let shotPreviewSeq = 0
const thumbed = new Set<string>()                                            // P18: mesh assets whose thumbnail this session already rendered

/** V28: the pose library saved with the revision it was read at; 409 (another window saved meanwhile) reloads it and says so, and the
 *  caller's change is not applied over it (the author makes it again on the library as it is now). */
async function putPoses(poses: Record<string, PoseDef>, set: (p: Partial<StageState>) => void, get: () => StageState): Promise<void> {
  try {
    const lib = await unwrap(http.PUT('/stages/poses', { body: { revision: get().posesRevision, poses: poses as never } }))
    set({ userPoses: lib.poses as unknown as Record<string, PoseDef>, posesRevision: lib.revision })
  } catch (e) {
    if ((e as ApiError).status !== 409) throw e
    await get().loadPoses()
    throw new ApiError(409, 'the poses changed meanwhile (another window saved) — reloaded; make the change again')
  }
}

export const useStage = create<StageState>()((set, get) => ({
  stages: [], current: null, selected: null, also: [], selectedCamera: null, stageSelected: false, selectedLine: null, posing: false, tool: 'select', snap: false, view: 'free', guides: true, pip: true, mode: 'build', menuAt: null, undo: [], redo: [], edits: 0, saving: false,
  frameRequest: { ids: null, n: 0 }, selectedJoint: null, selectedFinger: null, trail: null, trailSpan: 0, trailEvery: 1, userPoses: {}, posesRevision: 0, templates: [], pendingSet: null,
  shot: DEFAULT_SHOT, shotPreview: null, shotPreviewError: null, rendering: false, shots: [], passRenderer: null, worldOf: null, namedOf: null, keyHolds: heldWay(),
  sketchLayer: null, sketchWidth: SKETCH_WIDTH,
  frame: 0, playing: false, guideKind: 'depth', clipMethod: 'guided', clipPreset: 'draft', clipStrength: 1, clipSeed: 0, shotStart: null, rendered: null, sequenceRenderer: null, depthRanger: null, plateProjector: null,
  meshes: [],

  // ---- P18: mesh props ----
  loadMeshes: async () => {
    try { const r = await unwrap(http.GET('/assets', { params: { query: { kind: 'mesh', sort: 'created_desc', limit: 60 } } })); set({ meshes: r.items as Asset[] }) }
    catch { set({ meshes: [] }) }
  },
  uploadMeshThumbnail: async (assetId, view) => {
    const a = get().meshes.find((m) => m.id === assetId)
    if (!a || (a.params as { thumb_source?: string }).thumb_source === 'client' || thumbed.has(assetId)) return
    thumbed.add(assetId)
    try {
      const rec = (await api.putThumbnail(assetId, view)) as Asset
      set({ meshes: get().meshes.map((m) => (m.id === assetId ? rec : m)) })
    } catch { thumbed.delete(assetId) }
  },

  // ---- ST4: keyframes and the clip ----
  keys: () => { const cur = get().current; return cur ? keyframesOf(cur) : EMPTY_KEYS },
  keyedFrames: () => { const cur = get().current; return cur ? [...new Set([...keyedFramesOf(keyframesOf(cur), cur.active_camera), ...barFrames(cur)])].sort((a, b) => a - b) : [] },
  sampledDoc: () => { const cur = get().current; return cur ? sampleDoc(cur, get().frame) : null },
  setFrame: (f) => set({ frame: Math.max(0, Math.min(100000, Math.round(f))) }),
  setPlaying: (playing) => set({ playing }),
  setRange: (start, end) => {
    const cur = get().current
    const last = cur ? sceneLength(cur) - 1 : Number.POSITIVE_INFINITY                   // C3 (Q4, F37): the range lies inside the scene — the scene is lengthened first
    let s = Math.max(0, Math.round(start)), e = Math.max(s + 1, Math.round(end))
    if (e > last) { e = last; s = Math.min(s, Math.max(0, e - 1)); useSession.getState().toast(`The scene is ${sceneSeconds(cur!)} s long — lengthen it in the Inspector first`, 'info') }
    get().apply((d) => ({ ...d, range: { start: s, end: e } }), 'range')
  },
  setLength: (frames) => get().apply((d) => ({ ...d, length: clampLength(d, frames / Math.max(1, d.size.fps)) }), 'length'),
  setSize: (size) => get().apply((d) => {
    const next = { ...d, size: { ...d.size, ...Object.fromEntries(Object.entries(size).filter(([, x]) => typeof x === 'number' && x > 0).map(([k, x]) => [k, Math.round(x as number)])) } }
    if (next.size.fps === d.size.fps) return next
    const length = clampLength(next, sceneLength(d) / Math.max(1, next.size.fps))                  // the frames kept, under the cap at the new rate
    return { ...next, length, range: { start: Math.min(d.range.start, length - 2), end: Math.min(d.range.end, length - 1) } }
  }, 'size'),
  keyCamera: () => {
    const sd = get().sampledDoc(); const cam = sd?.cameras.find((c) => c.id === sd.active_camera)
    if (!sd || !cam) return
    get().apply((d) => withCameraKey(d, cam.id, { frame: get().frame, ease: NEW_KEY_WAY, pos: [...cam.pos], target: [...cam.target], focal_mm: cam.focal_mm }), 'key camera')
  },
  keyObject: (id) => {
    const cur = get().current, frame = get().frame, layer = cur ? keyframesOf(cur).objects[id] : undefined, runs = cur ? blockRuns(cur, id, layer) : []
    const raw = cur?.objects.find((x) => x.id === id), over = runs.some((r) => r.over), bar = over && get().selected === id ? pickedBar(get()) : null, at = pickedJoint(get())
    if (over && at && get().selected === id && keyWay(get) !== 'all') { get().keyHeld(id, [at], undefined, TWELVE.has(at) ? undefined : named(get, id)); return }   // S4: what is picked goes where its motion is
    if (bar && isOwn(bar) && frame >= bar.start && frame < bar.start + bar.length) { get().keyHeld(id, heldIn(bar), 'moved', named(get, id)); return }             // the picked motion: all it moves
    if (cur && runs.some((r) => !r.over && frame >= r.start && frame <= r.end)) {             // C2 (P8): over a block the key is a correction of what the figure shows now
      const shown = over && raw ? beneath(raw, layer, runs, frame) : get().sampledDoc()?.objects.find((x) => x.id === id)
      if (!shown || !raw) return
      const base = beneath(raw, (layer ?? []).filter((k) => !k.correction), runs, frame)
      get().apply((d) => withObjectKey(d, id, correctionKey(frame, base, diffJoints(effectiveJoints(base), effectiveJoints(shown)), diffJoints(base.pose?.extra ?? {}, shown.pose?.extra ?? {}), (layer ?? []).find((k) => k.frame === frame),
        { pins: shown.pose?.pins ?? {}, contacts: shown.pose?.contacts ?? {}, gaze: shown.pose?.gaze ?? null })), 'correction')   // review K56: the holds and the gaze it shows
      return
    }
    const o = over && raw ? beneath(raw, layer, runs, frame) : get().sampledDoc()?.objects.find((x) => x.id === id)
    if (!o) return
    const joint = pickedJoint(get()), part = o.kind === 'mannequin' && joint && get().selected === id && (layer ?? []).length ? joint : null     // S2c: a joint is picked — that one, or its part; the figure's first key has all of it
    if (part && keyWay(get) !== 'all') { const on = TWELVE.has(part) ? undefined : named(get, id); get().keyHeld(id, [part], undefined, on); return }
    get().apply((d) => withObjectKey(d, id, { frame: get().frame, ease: NEW_KEY_WAY, transform: { pos: [...o.transform.pos], rot: [...o.transform.rot], scale: [...o.transform.scale] }, pose: keyedPose(o.pose) }), 'key object')   // review K56
  },
  keyHeld: (id, what, way, on) => {
    const cur = on ?? get().current, frame = get().frame, o = cur && sampleDoc(cur, frame).objects.find((x) => x.id === id)
    if (!cur || o?.kind !== 'mannequin') return
    if (barsOf(cur, id).some(liesOver)) { shareEdit(get, id, { transform: o.transform, pose: keyedPose(o.pose) as never }, what, way ?? keyWay(get), 'key a part', on); return }   // S4
    get().apply((d) => withObjectKey(on ?? d, id, partKey(way ?? keyWay(get), frame, NEW_KEY_WAY, { transform: o.transform, pose: keyedPose(o.pose) as never }, what, (keyframesOf(cur).objects[id] ?? []).find((k) => k.frame === frame))), 'key a part')
  },
  setKeyHolds: (way) => { set({ keyHolds: way }); try { localStorage.setItem(HOLDS_KEY, way) } catch { /* kept for this session only */ } },
  removeHeld: (id, frame, joint) => get().apply((d) => {
    const bar = get().selected === id ? pickedBar({ ...get(), current: d }) : null, row = bar?.keys.some((k) => k.frame === frame - bar.start) ? `bar:${id}|${bar.id}` : `obj:${id}`   // S4: out of the picked motion when it has one here
    return withRowKeys(d, row, (ks) => (keyWay(get) === 'part' ? partRemoved(ks, partOf(joint), frame) : keyWay(get) === 'all' ? withoutKey(ks, frame) : jointRemoved(ks, joint, frame)))
  }, 'take a key out'),
  addPathPoint: (id, p) => get().apply((d) => ({ ...d, objects: d.objects.map((o) => {
    const q = [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]
    if (o.id !== id) return o
    if (o.ground) {                                                                        // PW4: on the ground, in its own frame
      const at = onGround(o, p[0], p[1]), on = o.ground.paths.find((x) => x.id === get().groundPath) ?? o.ground.paths[o.ground.paths.length - 1]
      return at && on ? { ...o, ground: { ...o.ground, paths: o.ground.paths.map((x) => (x === on ? { ...x, points: [...x.points, at.map((v) => +v.toFixed(3))] } : x)) } } : o
    }
    if (o.kind === 'scatter' && o.scatter) return { ...o, scatter: { ...o.scatter, points: [...o.scatter.points, q] } }   // K7b: its area or path drawn on the floor
    return { ...o, path: [...(o.path ?? []), q] }
  }) }), 'path point'),
  clearPath: (id) => get().apply((d) => ({ ...d, objects: d.objects.map((o) => (o.id !== id ? o : o.kind === 'scatter' && o.scatter ? { ...o, scatter: { ...o.scatter, points: [] } }   // K7b: drawn again
    : { ...o, path: null, shadow_proxy: null })) }), 'clear path'),
  propTarget: null, setPropTarget: (propTarget) => set({ propTarget }),
  timelineView: 'lanes', setTimelineView: (timelineView) => set({ timelineView }),
  keyProp: (id, path) => {
    const k = keyable(path), cur = get().current
    const o = cur ? sampleDoc(cur, get().frame).objects.find((x) => x.id === id) : undefined
    if (k && o) get().apply((d) => withPropKey(d, id, path, get().frame, k.get(o)), `key ${k.label}`)
  },
  clearPropKey: (id, path) => get().apply((d) => withoutPropKey(d, id, path, get().frame), 'clear key'),
  setProp: (id, path, value) => {
    const k = keyable(path), cur = get().current
    if (!k || !cur) return
    if (propKeysOf(cur)[id]?.[path]?.length) { get().apply((d) => withPropKey(d, id, path, get().frame, value), k.label); return }
    get().apply((d) => ({ ...d, objects: d.objects.map((o) => (o.id === id ? k.set(o, value) : o)) }), k.label)
  },
  setPropEase: (id, path, frame, ease) => get().apply((d) => withPropEase(d, id, path, frame, ease), 'key ease'),
  movePropKey: (id, path, from, to, value) => get().apply((d) => withPropKeyMoved(d, id, path, from, to, value), 'move key'),
  addScatter: (at) => {
    const cur = get().current
    if (!cur) return null
    const [x, , z] = at ?? [0, 0, -3]
    const o: StageObject = { ...newObject(cur, 'scatter', null, [0, 0, 0]), name: `Scatter ${cur.objects.filter((x) => x.kind === 'scatter').length + 1}`, pose: null, detail: null,
      scatter: { ...NEW_SCATTER, points: [[x - 2, z + 1.5], [x + 2, z + 1.5], [x + 2, z - 1.5], [x - 2, z - 1.5]] } }
    get().apply((d) => ({ ...d, objects: [...d.objects, o] }), 'add scatter')
    get().select(o.id)
    return o.id
  },
  scatterThings: (ids) => {
    const cur = get().current
    const things = (cur?.objects ?? []).filter((o) => ids.includes(o.id) && ['prop', 'mesh', 'plane'].includes(o.kind) && !o.ground && !o.parent_joint)
    if (!cur || !things.length) return null
    const [x, z] = [things.reduce((a, o) => a + o.transform.pos[0], 0) / things.length, things.reduce((a, o) => a + o.transform.pos[2], 0) / things.length]
    const gone = new Set(things.map((o) => o.id)), id = newId('scatter')
    const o: StageObject = { ...newObject(cur, 'scatter', null, [0, 0, 0]), id, name: `Scatter ${cur.objects.filter((q) => q.kind === 'scatter').length + 1}`, pose: null, detail: null,
      scatter: { ...NEW_SCATTER, points: [[x - 5, z + 5], [x + 5, z + 5], [x + 5, z - 5], [x - 5, z - 5]], what: 'things', count: 20, spread: 180, spacing: 1,
        things: things.map((t) => ({ ...t, parent: null, view_layer: null, repeat: null, piece_of: null, locked: false, transform: { ...t.transform, pos: [0, 0, 0] } })) } }
    get().apply((d) => ({ ...d, objects: [...d.objects.filter((q) => !gone.has(q.id)).map((q) => (q.parent && gone.has(q.parent) ? { ...q, parent: null } : q)), o] }), 'scatter them')
    get().select(id)
    return id
  },
  addGround: () => {
    const cur = get().current
    if (!cur) return null
    const o: StageObject = { ...newObject(cur, 'prop', 'ground', [0, 0, 0]), name: `Ground${cur.objects.some((q) => q.ground) ? ` ${cur.objects.filter((q) => q.ground).length + 1}` : ''}`, ground: { ...GROUND_START },
      transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [40, 1, 40] } }
    get().apply((d) => ({ ...d, objects: [...d.objects, o] }), 'add ground')
    get().select(o.id)
    return o.id
  },
  addSky: () => {
    const cur = get().current
    if (!cur) return null
    const here = cur.objects.find((q) => q.sky)
    if (here) { get().select(here.id); return here.id }
    const o: StageObject = { ...newObject(cur, 'set', 'sky', [0, 0, 0]), name: 'Sky', locked: true, sky: { ...SKY_START } }
    get().apply((d) => ({ ...d, objects: [...d.objects, o] }), 'add sky')
    get().select(o.id)
    return o.id
  },
  setGround: (id, patch, label = 'ground') => get().apply((d) => ({ ...d, objects: d.objects.map((o) => (o.id === id && o.ground ? { ...o, ground: { ...o.ground, ...patch } } : o)) }), label),
  groundPath: null,
  newGroundPath: (id) => {
    const g = get().object(id)?.ground
    if (!g) return
    const p: GroundPath = { id: newId('path'), name: `Path ${g.paths.length + 1}`, points: [], width: 1.5, smooth: true, lift: 0.02, surface: { ...SURFACE_START, colour: '#6b6b6b' }, visible: true }
    get().setGround(id, { paths: [...g.paths, p] }, 'a path')
    set({ groundPath: p.id })
    get().setTool('path')
  },
  setGroundPath: (id, pathId, patch) => {
    const g = get().object(id)?.ground
    if (!g) return
    get().setGround(id, { paths: patch ? g.paths.map((p) => (p.id === pathId ? { ...p, ...patch } : p)) : g.paths.filter((p) => p.id !== pathId) }, patch ? 'path' : 'remove path')
  },
  setScatter: (id, patch) => get().apply((d) => ({ ...d, objects: d.objects.map((o) => (o.id === id && o.scatter ? { ...o, scatter: { ...o.scatter, ...patch } } : o)) }), 'scatter'),
  makeFigures: (id) => {
    const cur = get().current
    const o = cur?.objects.find((x) => x.id === id)
    if (!cur || !o || o.kind !== 'scatter') return
    const made = instancesOf(o, cur)
    const ids = new Map(made.objects.map((f) => [f.id, newId(f.kind === 'mannequin' ? 'fig' : f.kind)]))
    const figs = made.objects.map((f) => ({ ...f, id: ids.get(f.id)!, locked: false }))
    const tracks = Object.fromEntries(Object.entries(made.tracks).map(([k, bs]) => [ids.get(k)!, bs.map((b) => ({ ...b, id: newId('blk') }))]))
    get().apply((d) => ({ ...d, objects: [...d.objects.filter((x) => x.id !== id), ...figs], tracks: { ...(d.tracks ?? {}), ...tracks } }), 'make them figures')
    get().select(figs[0]?.id ?? null)
  },
  setPathPoint: (id, index, p, path) => get().apply((d) => ({ ...d, objects: d.objects.map((o) => { const pts = o.id === id ? pointsOf(o, path) : null
    return pts && index < pts.length ? withPoints(o, path, pts.map((q, i) => (i === index ? p : q))) : o }) }), 'path point'),   // C2 (P9), D285
  insertPathPoint: (id, index, path) => get().apply((d) => ({ ...d, objects: d.objects.map((o) => (o.id === id ? inserted(o, path, index) : o)) }), 'path point added'),
  removePathPoint: (id, index, path) => get().apply((d) => ({ ...d, objects: d.objects.map((o) => { const pts = o.id === id ? pointsOf(o, path) : null; return pts ? withPoints(o, path, pts.filter((_q, i) => i !== index)) : o }) }), 'path point removed'),
  setDetail: (id, detail) => get().apply((d) => ({ ...d, objects: d.objects.map((o) => (o.id === id && o.kind === 'mannequin' ? { ...o, detail } : o)) }), detail === 'male' ? 'figure ♂' : 'figure ♀'),
  setBones: (id, extra, label = 'hand') => {
    const turns = get().namedOf?.(id)?.(extra, false)
    if (turns) editPose(get, id, (p) => ({ preset: p?.preset ?? 'stand', joints: inOrder({ ...(p?.joints ?? {}), ...turns }), extra: p?.extra ?? {}, ground: p?.ground ?? 0, pins: p?.pins ?? {}, ...rest(p) }), label, named(get, id))
  },
  applyMotion: (id, keys, label) => {
    if (!keys.length) return
    const o = get().sampledDoc()?.objects.find((x) => x.id === id) ?? get().object(id)                      // AP1b, the rest: the contacts and the gaze ride the clip
    const contacts = o?.pose?.contacts ?? {}, gaze = o?.pose?.gaze ?? null
    if (Object.keys(contacts).length || gaze) {
      const pins = Object.fromEntries(Object.entries(o?.pose?.pins ?? {}).filter(([k]) => k in contacts))
      keys = keys.map((k) => (k.pose ? { ...k, pose: { ...k.pose, pins: { ...pins }, contacts: { ...contacts }, gaze } } : k))
    }
    const first = keys[0].frame, last = keys[keys.length - 1].frame
    get().apply((d) => {
      const k = keyframesOf(d)
      const kept = (k.objects[id] ?? []).filter((x) => x.frame < first || x.frame > last)
      return { ...d, keyframes: { ...k, objects: { ...k.objects, [id]: [...kept, ...keys].sort((a, b) => a.frame - b.frame) } } }   // U5 (F37): the range never moves by itself
    }, label)
  },
  addBlock: (objectId, block) => get().apply((d0) => { const d = isOwn(block) ? startsCalm(d0, objectId, true) : d0; return withBars(d, objectId, plainly() || liesOver(block) || barsOf(d, objectId).some(liesOver) ? placed(barsOf(d, objectId), block) : [...barsOf(d, objectId), block]) }, `clip · ${block.source.clip || 'animation'}`),
  patchBlock: (objectId, blockId, patch) => get().apply((d) => withBar(d, objectId, blockId, patch), 'clip block'),
  setBars: (objectId, edit, label) => get().apply((d) => { const was = barsOf(d, objectId), next = edit(was, d); return Array.isArray(next) ? (next === was ? d : withBars(d, objectId, next)) : next }, label),
  removeBlock: (objectId, blockId) => get().apply((d) => {
    const rest = (d.tracks?.[objectId] ?? []).filter((b) => b.id !== blockId)
    const { [objectId]: _gone, ...others } = d.tracks ?? {}
    void _gone
    return { ...d, tracks: rest.length ? { ...others, [objectId]: rest } : others }
  }, 'remove clip block'),
  bakeBlock: (objectId, blockId, keys) => {
    if (!keys.length) return
    const first = keys[0].frame, last = keys[keys.length - 1].frame
    get().apply((d) => {
      const k = keyframesOf(d)
      const kept = (k.objects[objectId] ?? []).filter((x) => x.frame < first || x.frame > last)
      const rest = (d.tracks?.[objectId] ?? []).filter((b) => b.id !== blockId)
      const { [objectId]: _gone, ...others } = d.tracks ?? {}
      void _gone
      return { ...d, keyframes: { ...k, objects: { ...k.objects, [objectId]: [...kept, ...keys].sort((a, b) => a.frame - b.frame) } }, tracks: rest.length ? { ...others, [objectId]: rest } : others }
    }, 'bake clip to keys')
  },
  removeKeyAt: (frame) => get().apply((d) => {
    const k = keyframesOf(d)
    const camera = Object.fromEntries(Object.entries(k.camera).map(([id, ks]) => [id, d.active_camera === id ? withoutKey(ks, frame) : ks]).filter(([, ks]) => (ks as CameraKey[]).length))
    const objects = Object.fromEntries(Object.entries(k.objects).map(([id, ks]) => [id, withoutKey(ks, frame)]).filter(([, ks]) => (ks as ObjectKey[]).length))
    const skeleton = Object.fromEntries(Object.entries(k.skeleton ?? {}).map(([id, ks]) => [id, withoutKey(ks, frame)]).filter(([, ks]) => (ks as SkeletonKey[]).length))   // CS3
    const tracks = Object.fromEntries(Object.entries(d.tracks ?? {}).map(([id, bs]) => [id, bs.map((b) => (b.keys?.some((x) => x.frame === frame - b.start) ? { ...b, keys: b.keys.filter((x) => x.frame !== frame - b.start) } : b))]))   // S4: and those of the motions
    return withoutPropKeysAt({ ...d, tracks, keyframes: { ...k, camera, objects, skeleton } }, frame)   // K7c: the property keys at the frame too
  }, 'remove keys'),
  setSkeletonKey: (id, key) => get().apply((d) => { const k = keyframesOf(d); return { ...d, keyframes: { ...k, skeleton: { ...(k.skeleton ?? {}), [id]: withKey(k.skeleton?.[id], key) } } } }, 'skeleton key'),
  setSkeletonKeys: (id, keys, label) => get().apply((d) => { const k = keyframesOf(d); return { ...d, keyframes: { ...k, skeleton: { ...(k.skeleton ?? {}), [id]: [...keys].sort((a, b) => a.frame - b.frame) } } } }, label),
  moveKey: (row, from, to) => {
    const at = row.indexOf(':'), kind = row.slice(0, at), id = row.slice(at + 1)
    if (kind === 'bar' && from !== to && to >= 0) { get().apply((d) => withRowKeys(d, row, (ks) => { const key = ks.find((x) => x.frame === from); return key ? withKey(withoutKey(ks, from), { ...key, frame: to }) : ks }), 'move key'); return }   // S4
    if (kind === 'prt' && from !== to && to >= 0) {                                                  // S2c: one part of the body, the rest of the key stays
      const [oid, part] = id.split('|')
      get().apply((d) => { const k = keyframesOf(d); return { ...d, keyframes: { ...k, objects: { ...k.objects, [oid]: partMoved(k.objects[oid] ?? [], part as KeyPart, from, to) } } } }, 'move key'); return
    }
    if (from === to || to < 0 || (kind !== 'cam' && kind !== 'obj' && kind !== 'skl' && kind !== 'skt' && kind !== 'prp')) return
    if (kind === 'prp') { const [oid, path] = id.split('|'); get().apply((d) => withPropKeyMoved(d, oid, path, from, to), 'move key'); return }   // K7c
    if (kind === 'skt') { get().apply((d) => ({ ...d, sketch: withKeyMoved(sketchOf(d), id, from, to) } as StageDoc), 'move key'); return }   // K5c
    get().apply((d) => {
      const k = keyframesOf(d)
      if (kind === 'skl') { const ks = k.skeleton?.[id] ?? []; const key = ks.find((x) => x.frame === from); return key ? { ...d, keyframes: { ...k, skeleton: { ...k.skeleton, [id]: withKey(withoutKey(ks, from), { ...key, frame: to }) } } } : d }
      if (kind === 'cam') { const ks = k.camera[id] ?? []; const key = ks.find((x) => x.frame === from); return key ? { ...d, keyframes: { ...k, camera: { ...k.camera, [id]: withKey(withoutKey(ks, from), { ...key, frame: to }) } } } : d }
      const ks = k.objects[id] ?? []; const key = ks.find((x) => x.frame === from)
      return key ? { ...d, keyframes: { ...k, objects: { ...k.objects, [id]: withKey(withoutKey(ks, from), { ...key, frame: to }) } } } : d
    }, 'move key')
  },
  copyKey: (row, from, to) => {
    const at = row.indexOf(':'), kind = row.slice(0, at), [id, part] = row.slice(at + 1).split('|')
    if (from === to || to < 0 || !['cam', 'obj', 'prt', 'bar'].includes(kind)) return
    get().apply((d) => {
      const k = keyframesOf(d), again = <T extends { frame: number }>(ks: T[]) => { const key = ks.find((x) => x.frame === from); return key ? withKey(ks, JSON.parse(JSON.stringify({ ...key, frame: to })) as T) : ks }
      if (kind === 'cam') return { ...d, keyframes: { ...k, camera: { ...k.camera, [id]: again(k.camera[id] ?? []) } } }
      if (kind === 'bar') return withRowKeys(d, row, again)
      return { ...d, keyframes: { ...k, objects: { ...k.objects, [id]: kind === 'prt' ? partMoved(k.objects[id] ?? [], part as KeyPart, from, to, true) : again(k.objects[id] ?? []) } } }
    }, 'copy key')
  },
  setKeyEase: (row, frame, ease) => {
    const at = row.indexOf(':'), part = row.startsWith('prt:'), kind = part ? 'obj' : row.slice(0, at), id = part ? row.slice(4).split('|')[0] : row.slice(at + 1)   // S2c: a moment's key is reached one way, whatever it holds
    if (kind === 'bar') { get().apply((d) => withRowKeys(d, row, (ks) => ks.map((x) => (x.frame === frame ? { ...x, ease } : x))), WAY_LABEL[ease]); return }   // S4
    if (kind !== 'cam' && kind !== 'obj') return
    get().apply((d) => {
      const k = keyframesOf(d)
      const way = <T extends { frame: number; ease: Ease }>(ks: T[] | undefined) => (ks ?? []).map((x) => (x.frame === frame ? { ...x, ease } : x))
      return kind === 'cam' ? { ...d, keyframes: { ...k, camera: { ...k.camera, [id]: way(k.camera[id]) } } } : { ...d, keyframes: { ...k, objects: { ...k.objects, [id]: way(k.objects[id]) } } }
    }, WAY_LABEL[ease])
  },
  keyBetween: (row, share) => {
    const cur = get().current, frame = get().frame
    if (!cur) return
    const at = row.indexOf(':'), kind = row.slice(0, at), id = row.slice(at + 1), k = keyframesOf(cur)
    const w = Math.min(1, Math.max(0, share)), lab = `key between · ${Math.round(w * 100)} %`
    if (kind === 'cam') {
      const cam = cur.cameras.find((c) => c.id === id), pair = keysAround(k.camera[id], frame)
      if (!cam || !pair) return
      const [a, b] = pair.map((x) => sampleCamera(cam, k.camera[id], x.frame)), mix = (u: number[], v: number[]) => u.map((x, i) => x + ((v[i] ?? x) - x) * w)
      get().apply((d) => withCameraKey(d, id, { frame, ease: pair[1].ease, pos: mix(a.pos, b.pos), target: mix(a.target, b.target), focal_mm: a.focal_mm + (b.focal_mm - a.focal_mm) * w }), lab)
      return
    }
    const bar = rowBar(row), of = bar ? barOf(cur, ...bar) : null, oid = bar ? bar[0] : id
    const ks = of ? (of.keys as unknown as ObjectKey[]).map((x) => ({ ...x, frame: x.frame + of.start })) : k.objects[id]
    const raw = cur.objects.find((x) => x.id === oid), pair = keysAround(ks, frame)
    if ((kind !== 'obj' && !of) || !raw || !pair) return
    const runs = of ? [] : blockRuns(cur, oid, ks)
    const [a, b] = pair.map((x) => (of ? sampleObject(raw, ks, x.frame) : runs.some((r) => r.over) ? beneath(raw, ks, runs, x.frame) : sampleDoc(cur, x.frame).objects.find((o) => o.id === id)!))   // S4: between two keys of a motion, or beneath the motions
    const m = mixObjects(raw, a, b, w), held = pair.every((x) => x.holds) ? [PLACE, ...SKELETON].filter((h) => pair.some((x) => x.holds!.includes(h))) as Held[] : null   // S2c: between two keys for parts, one for those parts
    get().apply((d) => withRowKeys(d, of ? row : `obj:${id}`, (was) => withKey(was, (held ? (q: ObjectKey) => only(q, held) : (q: ObjectKey) => q)({ frame, ease: pair[1].ease, transform: { pos: [...m.transform.pos], rot: [...m.transform.rot], scale: [...m.transform.scale] }, pose: keyedPose(m.pose) }))), lab)
  },
  removeRowKey: (row, frame) => {
    const at = row.indexOf(':'), kind = row.slice(0, at), id = row.slice(at + 1)
    if (kind === 'bar') { get().apply((d) => withRowKeys(d, row, (ks) => withoutKey(ks, frame)), 'remove key'); return }   // S4
    if (kind === 'skt') { get().apply((d) => ({ ...d, sketch: withoutKeyAt(sketchOf(d), id, frame) } as StageDoc), 'remove key'); return }   // K5c
    if (kind === 'prp') { const [oid, path] = id.split('|'); get().apply((d) => withoutPropKey(d, oid, path, frame), 'remove key'); return }   // K7c
    if (kind === 'prt') {                                                                            // S2c: that part's share of the key
      const [oid, part] = id.split('|')
      get().apply((d) => { const k = keyframesOf(d), left = partRemoved(k.objects[oid] ?? [], part as KeyPart, frame), objects = { ...k.objects, [oid]: left }; if (!left.length) delete objects[oid]; return { ...d, keyframes: { ...k, objects } } }, 'remove key'); return
    }
    get().apply((d) => {
      const k = keyframesOf(d)
      const drop = <T extends { frame: number }>(rec: Record<string, T[]>) => { const ks = withoutKey(rec[id], frame); const out = { ...rec }; if (ks.length) out[id] = ks; else delete out[id]; return out }
      return kind === 'cam' ? { ...d, keyframes: { ...k, camera: drop(k.camera) } } : kind === 'obj' ? { ...d, keyframes: { ...k, objects: drop(k.objects) } }
        : kind === 'skl' ? { ...d, keyframes: { ...k, skeleton: drop(k.skeleton ?? {}) } } : d
    }, 'remove key')
  },
  setGuideKind: (guideKind) => set({ guideKind: get().clipMethod === 'animate' ? 'pose' : guideKind }),
  setClipMethod: (clipMethod) => set({ clipMethod, guideKind: clipMethod === 'animate' ? 'pose' : get().guideKind }),     // Animate performs the pose pass
  clipCaps: () => { const st = useSession.getState().capabilities?.stage; return ((get().clipMethod === 'animate' ? st?.animate : st?.clip) ?? null) as ClipCaps | null },
  flush: () => flushSave(get, set),
  clipRange: () => {
    const cur = get().current
    if (!cur) return null
    const v = useStory.getState().shotVersion()                                           // the open shot (Shots' or Clay's); its range when it looks at this stage
    const r = v && v.stage_id === cur.id ? v.range : null
    return r ? { start: r.start, end: r.end } : { start: cur.range.start, end: cur.range.end }
  },
  guideFrames: () => {
    const r = get().clipRange(), c = get().clipCaps()
    if (!r) return 0
    const step = c?.frame_step ?? 8
    const n = clipFrames(r.start, r.end, step)
    const max = (c as { frames_max?: number | null } | null)?.frames_max
    return max ? Math.min(n, Math.floor((max - 1) / step) * step + 1) : n                     // Animate: one window (E19: 77 frames)
  },
  setShotStart: (shotStart) => set({ shotStart }),
  setClipRun: (patch) => set(patch),
  guideEntry: () => { const e = get().passesEntry() as (PassesEntry & { guides?: Record<string, GuideEntry> }) | null; return e?.guides?.[get().guideKind] ?? null },
  guideStale: () => { const g = get().guideEntry(); const cur = get().current; const r = get().clipRange(); return !g || !cur || !r || g.range.start !== r.start || g.frames !== get().guideFrames() || cur.revision > g.revision + 1 },
  guideSize: () => {
    const cur = get().current
    const aspect = cur ? cur.size.w / Math.max(1, cur.size.h) : 16 / 9
    const base = get().clipCaps()?.size
    const h = base && base.length === 2 ? base[1] : 576
    const m = get().clipCaps()?.size_mult ?? 64                     // CA3: the guided clip's grid (LTX's IC-LoRA: 64 — its latent is halved)
    return get().clipMethod === 'animate' ? [snap16(h * aspect), snap16(h)] : [snapTo(h * aspect, m), snapTo(h, m)]   // Wan's grid is 16
  },
  renderGuide: async (ask) => {
    const s = useSession.getState()
    const cur = get().current, cam = get().activeCamera()
    const no = (why: string, plain: string) => { if (ask) throw new Error(plain); s.toast(why, 'error'); return false }
    if (!cur || !cam) return no('No camera to render the sequence from', 'the clay has no camera')
    if (!get().sequenceRenderer) (await import('./headless')).ensureHeadless()   // D95 (AN1): no viewport on screen — the headless engine
    const render = get().sequenceRenderer
    if (!render) return no('The stage is not ready to render', 'the clay is not ready yet')
    set({ rendering: true, rendered: { done: 0, total: 0 } })
    try {
      await flushSave(get, set)
      const doc = get().current
      if (!doc) return false
      await blocksReady(doc)                                                          // U5: every clip block evaluated before a frame is sampled
      const kind = ask?.kind ?? get().guideKind, fps = ask?.fps ?? doc.size.fps, step = doc.size.fps / fps      // 4e: at the clip's rate over the same time
      const { start } = (ask ? null : get().clipRange()) ?? doc.range                  // RS0b (PG27): the shot's frames, as the final and the animatic
      const n = ask?.frames ?? get().guideFrames()
      const frames = Array.from({ length: n }, (_, i) => { const d = sampleDoc(doc, start + i * step); return { cam: d.cameras.find((c) => c.id === cam.id) ?? cam, doc: d } })
      const [w, h] = ask?.size ?? get().guideSize()
      const depth = ask && kind === 'depth' ? (await get().depthRanger?.(frames, sampleDoc(doc, get().frame))) ?? null : null      // one range for all of it (D167): nothing changes its grey because somebody walks
      const out = await render(frames, w, h, kind, sampleDoc(doc, get().frame), (done, total) => set({ rendered: { done, total } }), depth)
      const shas: string[] = []
      for (const blob of out.blobs) {
        const sha = await sha256Hex(await blob.arrayBuffer())
        await api.putBlob(sha, blob)
        shas.push(sha)
      }
      const next = await unwrap(http.POST('/stages/{st_id}/guide', { params: { path: { st_id: doc.id } },
        body: { camera_id: cam.id, revision: doc.revision, kind, fps, size: { w, h }, range: { start, end: start + Math.round((n - 1) * step) }, frames: shas, keypoints: out.keypoints as never } }))
      takeRendered(next, doc, get, set)                                                   // V84: an edit made during the render stays
      if (!ask) s.toast(`${kind === 'depth' ? 'Depth' : 'Pose'} sequence rendered: ${n} frames at the draft size, ${w}×${h}, ${doc.size.fps} fps`, 'success')
      return true
    } catch (e) { if (ask) throw e; s.toast(`Render sequence failed: ${(e as ApiError).detail ?? e}`, 'error'); return false } finally { set({ rendering: false, rendered: null }) }
  },
  /** D184 (C5): the stage's stills rendered at other frames of the range than the start's — LTX keyframe beats at the clip's frame for each
   *  (a still's frame is on its recipe, D184; a still from before carries none and anchors nothing). */
  clipAnchors: () => {
    const cur = get().current, g = get().guideEntry(), start = get().shotStart, r = get().clipRange()
    if (!cur || !g || !r) return []
    const { start: a, end: b } = r
    const frameOf = (x: { params?: Record<string, unknown> | null }) => { const f = ((x.params?.recipe as { frame?: number } | undefined)?.frame); return typeof f === 'number' ? f : null }
    const startFrame = frameOf(get().shots.find((x) => x.id === start) ?? {}) ?? a
    const seen = new Set<number>()
    return get().shots.filter((x) => x.kind !== 'video' && x.id !== start).map((x) => ({ id: x.id, frame: frameOf(x) })).filter((x): x is { id: string; frame: number } => x.frame != null && x.frame > a && x.frame <= b && x.frame !== startFrame)
      .sort((x, y) => x.frame - y.frame).filter((x) => { const k = Math.round(((x.frame - a) / Math.max(1, b - a)) * (g.frames - 1)); if (seen.has(k) || k <= 0) return false; seen.add(k); return true })
      .map((x) => ({ frame: Math.round(((x.frame - a) / Math.max(1, b - a)) * (g.frames - 1)), asset_id: x.id, strength: 1.0 }))
  },
  animateShot: async () => {
    const s = useSession.getState()
    const cur = get().current, cam = get().activeCamera(), g = get().guideEntry(), start = get().shotStart
    const method = get().clipMethod
    const model = get().clipCaps()?.model_id
    if (!cur || !cam || !g || !start || !model) { s.toast(!g ? 'Render the sequence first' : !start ? (method === 'animate' ? 'Pick the character to perform it (click one of the results)' : 'Pick a frame to start from (click one of the results)') : 'No clip model in this build', 'error'); return null }
    const beats = method === 'guided' ? get().clipAnchors() : []                             // D184 (C5): the range's other stills hold the clip at their frames (E59 e)
    const recipe = { kind: 'i2v', model_id: model, start_asset: start, prompt_text: get().shot.prompt_text.trim(), frames: g.frames, fps: g.fps, width: g.size.w, height: g.size.h,
      preset: get().clipPreset, guide: { asset_id: g.asset_id, kind: get().guideKind, strength: get().clipStrength }, seeds: [get().clipSeed], ...(beats.length ? { beats } : {}) }   // RS6g: the form's
    try {
      const jobs = await unwrap(http.POST('/jobs', { body: { recipe: recipe as never, stage: false, origin: { suite: 'stage', surface: 'clip', ref: cur.id, payload: { camera_id: cam.id } } } }))
      s.toast(method === 'animate' ? `Queued ${cam.name} performed by the picked character: ${g.frames} frames (Animate)` : `Queued the clip of ${cam.name}: ${g.frames} frames on the ${get().guideKind} sequence`, 'success')
      return jobs.jobs
    } catch (e) { s.toast(`Render clip failed: ${(e as ApiError).detail ?? e}`, 'error'); return null }
  },

  // ---- ST3: the Shot tab ----
  stillModel: () => {
    const sh = get().shot
    const caps = useSession.getState().capabilities?.stage as { methods?: Record<string, { model_id?: string }> } | undefined
    return sh.model_id ?? caps?.methods?.[sh.method]?.model_id ?? null
  },
  setShot: (patch) => { set({ shot: { ...get().shot, ...(('method' in patch || 'model_id' in patch) && !('te_id' in patch) ? { te_id: null } : {}), ...patch } }); void get().refreshShotPreview() },   // RS6j: another model, its own encoder
  addShotRef: (assetId) => { const refs = get().shot.refs; if (refs.some((r) => r.asset_id === assetId)) return; get().setShot({ refs: [...refs, { asset_id: assetId, note: null }] }) },
  removeShotRef: (assetId) => get().setShot({ refs: get().shot.refs.filter((r) => r.asset_id !== assetId) }),
  passesEntry: () => { const cur = get().current; const cam = get().activeCamera(); if (!cur || !cam) return null; return ((cur.passes as unknown as PassesEntry[]).find((p) => p.camera_id === cam.id)) ?? null },
  passesStale: () => { const e = get().passesEntry(); const cur = get().current; if (!e || !cur) return true; return cur.revision > e.revision + 1 || saveTimer !== null || get().saving },
  shotSize: () => {
    const cur = get().current
    const aspect = cur ? cur.size.w / Math.max(1, cur.size.h) : 16 / 9
    const h = get().shot.tier === 'full' ? (cur?.size.h ?? 1080) : 720
    return [snap16(h * aspect), snap16(h)]
  },
  refreshShotPreview: async () => {
    const cur = get().current, cam = get().activeCamera()
    if (!cur || !cam) { set({ shotPreview: null, shotPreviewError: null }); return }
    const seq = ++shotPreviewSeq
    const sh = get().shot
    const entry = get().passesEntry()
    const [width, height] = get().shotSize()
    const recipe = { kind: 'stage_shot', frame: Math.round(get().frame), stage_id: cur.id, camera_id: cam.id, passes: entry?.assets ?? { clay: 'pending', pose: 'pending' }, method: sh.method, model_id: sh.model_id, te_id: stillTe(sh, get().stillModel()),
      prompt_text: sh.prompt_text.trim(), refs: sh.refs.map((r) => ({ asset_id: r.asset_id, note: r.note ?? null })), mentions: get().figureMentions(), seeds: [0], width, height }   // D93 (C8): the bound figures; D186: the card's model
    try {
      const pv = await unwrap(http.POST('/recipes/preview', { body: { recipe: recipe as never } }))
      if (seq === shotPreviewSeq) set({ shotPreview: isDocumentPreview(pv) ? pv : null, shotPreviewError: null })
    } catch (e) {
      if (seq === shotPreviewSeq) set({ shotPreview: null, shotPreviewError: (e as ApiError).detail ?? String(e) })
    }
  },
  renderPasses: async () => {
    const s = useSession.getState()
    const cur = get().current, base = get().activeCamera()
    if (!cur || !base) { s.toast('No camera to render the passes from', 'error'); return false }
    if (!get().passRenderer) (await import('./headless')).ensureHeadless()       // D95 (AN1): Image's From a stage — no viewport on screen
    const render = get().passRenderer
    if (!render) { s.toast('The stage is not ready to render', 'error'); return false }
    set({ rendering: true })
    try {
      await flushSave(get, set)
      const doc = get().current
      if (!doc) return false
      await blocksReady(doc)                                                          // U5: the figures' clip blocks evaluated
      const cam = sampleDoc(doc, get().frame).cameras.find((c) => c.id === base.id) ?? base   // V80 (T8): the camera as the viewport shows it at the playhead, its keys applied
      const [w, h] = get().shotSize()
      const out = await render(cam, w, h)
      const passes: Record<string, string> = {}
      for (const [name, blob] of Object.entries(out.blobs)) {
        const sha = await sha256Hex(await blob.arrayBuffer())
        await api.putBlob(sha, blob)
        passes[name] = sha
      }
      const next = await unwrap(http.POST('/stages/{st_id}/passes', { params: { path: { st_id: doc.id } },
        body: { camera_id: cam.id, revision: doc.revision, size: out.size, passes, keypoints: out.keypoints as never, legend: out.legend as never } }))
      takeRendered(next, doc, get, set)                                                   // V84: an edit made during the render stays
      s.toast(`Passes rendered for ${cam.name} at the draft size, ${w}×${h}`, 'success')   // proto04_UI WF25: the Draft tier (D18), not the shot's size
      void get().refreshShotPreview()
      return true
    } catch (e) { s.toast(`Render passes failed: ${(e as ApiError).detail ?? e}`, 'error'); return false } finally { set({ rendering: false }) }
  },
  takeShotKey: async (keyId, opts) => {
    const s = useSession.getState()
    const cur = get().current, base = get().activeCamera()
    const story = useStory.getState()
    const shot = cur ? shotOfStage(story.shots, story.shotId, cur.id, base?.id ?? null) : null
    const v = versionOf(shot)
    if (!cur || !base || !shot || !v) { s.toast('Open a shot in Clay to take its keys', 'error'); return false }
    const old = keyId ? v.keys.find((k) => k.id === keyId) : undefined
    if (keyId && !old) return false
    if (old && old.frame !== get().frame) { set({ playing: false }); get().setFrame(old.frame) }   // taken again at its own frame
    if (opts?.frame != null && opts.frame !== get().frame) { set({ playing: false }); get().setFrame(opts.frame) }
    const sketch = opts?.sketchLayer ?? (old?.source === 'sketch' ? old.sketch_layer ?? undefined : undefined)   // KQ5 (D246): a key drawn from a sketch
    if (!get().passRenderer) (await import('./headless')).ensureHeadless()
    const render = get().passRenderer
    if (!render) { s.toast('The scene is not ready to render', 'error'); return false }
    set({ rendering: true })
    try {
      await flushSave(get, set)
      const doc = get().current
      if (!doc) return false
      await blocksReady(doc)
      const frame = get().frame
      const cam = sampleDoc(doc, frame).cameras.find((c) => c.id === base.id) ?? base
      const [w, h] = get().shotSize()
      const out = await render(cam, w, h)
      if (sketch && !out.blobs.sketch) { s.toast(`No sketch drawn at frame ${frame} to take a key from`, 'error'); return false }
      const passes: Record<string, string> = {}
      for (const [name, blob] of Object.entries(out.blobs)) {
        const sha = await sha256Hex(await blob.arrayBuffer())
        await api.putBlob(sha, blob)
        passes[name] = sha
      }
      const next = await unwrap(http.POST('/story/shots/{sid}/versions/{vid}/keys', { params: { path: { sid: shot.id, vid: v.id } },
        body: { frame, camera_id: base.id, revision: doc.revision, size: out.size, passes, keypoints: out.keypoints as never, legend: out.legend as never,
          stamp: clayStamp(doc, frame, base.id), key_id: keyId ?? null, source: sketch ? 'sketch' : 'clay', sketch_layer: sketch ?? null } }))
      useStory.setState({ shots: useStory.getState().shots.map((x) => (x.id === next.id ? next : x)) })
      s.toast(old ? `Shot key at frame ${frame} taken again` : `Shot key taken at frame ${frame}`, 'success')
      return true
    } catch (e) { s.toast(`Take a shot key: ${(e as ApiError).detail ?? e}`, 'error'); return false } finally { set({ rendering: false }) }
  },
  moveShotKey: async (keyId, frame) => {
    const cur = get().current, story = useStory.getState()
    const shot = cur ? shotOfStage(story.shots, story.shotId, cur.id, get().activeCamera()?.id ?? null) : null
    const v = versionOf(shot)
    if (!shot || !v) return
    try {
      const next = await unwrap(http.PATCH('/story/shots/{sid}/versions/{vid}/keys/{kid}', { params: { path: { sid: shot.id, vid: v.id, kid: keyId } }, body: { frame: Math.max(0, Math.round(frame)) } }))
      useStory.setState({ shots: useStory.getState().shots.map((x) => (x.id === next.id ? next : x)) })
    } catch (e) { useSession.getState().toast(`Move the shot key: ${(e as ApiError).detail ?? e}`, 'error') }
  },
  drawShotKeys: async (keyIds) => {
    const s = useSession.getState()
    const cur = get().current, story = useStory.getState()
    const shot = cur ? shotOfStage(story.shots, story.shotId, cur.id, get().activeCamera()?.id ?? null) : null
    const v = versionOf(shot)
    if (!cur || !shot || !v) { s.toast('Open a shot in Clay to draw its keys', 'error'); return 0 }
    const keys = v.keys.filter((k) => (keyIds ? keyIds.includes(k.id) : !k.picture))
    if (!keys.length) { s.toast(keyIds ? 'No such key' : 'Every key is drawn — a key\'s right-click draws it again', 'info'); return 0 }
    const seed = v.key_seed ?? (await get().setKeySeed(1 + Math.floor(Math.random() * 2147483646)))   // D248: one seed for every key of the shot
    if (!seed) return 0
    const sh = get().shot
    const [width, height] = get().shotSize()
    let queued = 0
    for (const k of keys) {                                                       // one job per key: the queue runs them one at a time (D97)
      const passes = k.source === 'sketch' && k.passes.sketch ? { ...k.passes, clay: k.passes.sketch } : k.passes   // KQ5: drawn from the sketch, not the clay
      const recipe = { kind: 'stage_shot', frame: k.frame, stage_id: cur.id, camera_id: k.camera_id ?? get().activeCamera()?.id, passes, method: sh.method, model_id: sh.model_id,
        te_id: stillTe(sh, get().stillModel()), prompt_text: sh.prompt_text, refs: sh.refs.map((r) => ({ asset_id: r.asset_id, note: r.note ?? null })), mentions: get().figureMentions(), seeds: [seed], width, height }
      try {
        await unwrap(http.POST('/jobs', { body: { recipe: recipe as never, stage: false, origin: { suite: 'stage', surface: 'shot_key', ref: cur.id, payload: { shot_id: shot.id, version: v.id, key_id: k.id } } } }))
        queued++
      } catch (e) { s.toast(`Draw the key at frame ${k.frame}: ${(e as ApiError).detail ?? e}`, 'error'); break }
    }
    if (queued) s.toast(`Queued ${queued} key${queued > 1 ? 's' : ''} to draw`, 'success')
    return queued
  },
  editShotKey: async (keyId) => {
    const cur = get().current, story = useStory.getState()
    const shot = cur ? shotOfStage(story.shots, story.shotId, cur.id, get().activeCamera()?.id ?? null) : null
    const v = versionOf(shot), k = v?.keys.find((x) => x.id === keyId)
    if (!shot || !v || !k) return false
    try {
      const r = await unwrap(http.POST('/story/shots/{sid}/versions/{vid}/keys/{kid}/edit', { params: { path: { sid: shot.id, vid: v.id, kid: keyId } } }))
      const [{ useEditor }, { navigate }, { useWorld }] = await Promise.all([import('../edit/editorStore'), import('../../frame/router'), import('../../ui2/world/worldStore')])
      navigate({ suite: 'generate' })                                            // World's Edit, as a free edit (the Frames bench's way): the key is no entity's picture
      useWorld.getState().setRail('sketches')
      useWorld.setState({ mode: 'edit', free: { id: '', home: null, name: `${shot.name} · key at frame ${k.frame}` } })
      navigate({ suite: 'edit' })
      await useEditor.getState().openDocument(r.document_id)
      return true
    } catch (e) { useSession.getState().toast(`Edit the key: ${(e as ApiError).detail ?? e}`, 'error'); return false }
  },
  drawSketchKeys: async (layerId) => {
    const s = useSession.getState()
    const cur = get().current, base = get().activeCamera()
    const layer = cur ? sketchOf(cur).find((l) => l.id === layerId) : undefined
    if (!cur || !base || !layer) return 0
    const frames = layer.keys.filter((k) => k.strokes.length).map((k) => k.frame)
    if (!frames.length) { s.toast(`${layer.name} has no drawn keys`, 'info'); return 0 }
    if (!get().passRenderer) (await import('./headless')).ensureHeadless()
    const render = get().passRenderer
    if (!render) { s.toast('The scene is not ready to render', 'error'); return 0 }
    set({ rendering: true, playing: false })
    const back = get().frame
    try {
      await flushSave(get, set)
      const doc = get().current
      if (!doc) return 0
      const [w, h] = get().shotSize()
      const shas: Record<string, string> = {}
      for (const f of frames) {
        const only = { ...doc, sketch: sketchOf(doc).map((l) => ({ ...l, shown: l.id === layerId })) } as StageDoc
        set({ current: only }); get().setFrame(f)                                     // this layer alone at the key's frame; the document as it was after
        const cam = sampleDoc(only, f).cameras.find((c) => c.id === base.id) ?? base
        let out: Awaited<ReturnType<typeof render>>
        try { out = await render(cam, w, h) } finally { if (get().current === only) set({ current: doc }) }
        const blob = out.blobs.sketch
        if (!blob) continue
        const sha = await sha256Hex(await blob.arrayBuffer())
        await api.putBlob(sha, blob)
        shas[String(f)] = sha
      }
      if (!Object.keys(shas).length) { s.toast(`Nothing of ${layer.name} showed through ${base.name}`, 'error'); return 0 }
      const next = await unwrap(http.POST('/stages/{st_id}/sketch-keys', { params: { path: { st_id: doc.id } },
        body: { camera_id: base.id, revision: doc.revision, size: { w, h }, layer: layerId, frames: shas as never } }))
      takeRendered(next, doc, get, set)
      s.toast(`${layer.name}: ${Object.keys(shas).length} key${Object.keys(shas).length === 1 ? '' : 's'} drawn for the clip`, 'success')
      return Object.keys(shas).length
    } catch (e) { s.toast(`Draw the sketch keys: ${(e as ApiError).detail ?? e}`, 'error'); return 0 }
    finally { get().setFrame(back); set({ rendering: false }) }
  },
  setKeySeed: async (seed) => {
    const cur = get().current, story = useStory.getState()
    const shot = cur ? shotOfStage(story.shots, story.shotId, cur.id, get().activeCamera()?.id ?? null) : null
    const v = versionOf(shot)
    if (!shot || !v) return null
    try {
      const next = await unwrap(http.PUT('/story/shots/{sid}/versions/{vid}/keys/seed', { params: { path: { sid: shot.id, vid: v.id } }, body: { seed } }))
      useStory.setState({ shots: useStory.getState().shots.map((x) => (x.id === next.id ? next : x)) })
      return next.versions.find((x) => x.id === v.id)?.key_seed ?? null
    } catch (e) { useSession.getState().toast(`The keys' seed: ${(e as ApiError).detail ?? e}`, 'error'); return null }
  },
  useShotKeyPicture: async (keyId, assetId) => {
    const cur = get().current, story = useStory.getState()
    const shot = cur ? shotOfStage(story.shots, story.shotId, cur.id, get().activeCamera()?.id ?? null) : null
    const v = versionOf(shot)
    if (!shot || !v) return
    try {
      const next = await unwrap(http.POST('/story/shots/{sid}/versions/{vid}/keys/{kid}/picture', { params: { path: { sid: shot.id, vid: v.id, kid: keyId } }, body: { asset_id: assetId, edited: false } }))
      useStory.setState({ shots: useStory.getState().shots.map((x) => (x.id === next.id ? next : x)) })
    } catch (e) { useSession.getState().toast(`The key's picture: ${(e as ApiError).detail ?? e}`, 'error') }
  },
  removeShotKeys: async (keyIds) => {
    const cur = get().current, story = useStory.getState()
    const shot = cur ? shotOfStage(story.shots, story.shotId, cur.id, get().activeCamera()?.id ?? null) : null
    const v = versionOf(shot)
    if (!shot || !v) return
    try {
      const next = await unwrap(http.POST('/story/shots/{sid}/versions/{vid}/keys/remove', { params: { path: { sid: shot.id, vid: v.id } }, body: { ids: keyIds } }))
      useStory.setState({ shots: useStory.getState().shots.map((x) => (x.id === next.id ? next : x)) })
    } catch (e) { useSession.getState().toast(`Remove the shot key: ${(e as ApiError).detail ?? e}`, 'error') }
  },
  generateShot: async () => {
    const s = useSession.getState()
    const cur = get().current, cam = get().activeCamera()
    if (!cur || !cam) return null
    let entry = get().passesEntry()
    if (!entry || (get().passesStale() && !get().shot.use_as_is)) {
      if (!(await get().renderPasses())) return null
      entry = get().passesEntry()
    }
    if (!entry) return null
    const sh = get().shot
    const [width, height] = get().shotSize()
    const recipe = { kind: 'stage_shot', frame: Math.round(get().frame), stage_id: cur.id, camera_id: cam.id, passes: entry.assets, method: sh.method, model_id: sh.model_id, te_id: stillTe(sh, get().stillModel()), prompt_text: sh.prompt_text.trim(),
      refs: sh.refs.map((r) => ({ asset_id: r.asset_id, note: r.note ?? null })), mentions: get().figureMentions(), seeds: Array.from({ length: Math.max(1, Math.min(4, sh.count)) }, () => 0), width, height }   // D93 (C8); D186: the card's model
    try {
      const jobs = await unwrap(http.POST('/jobs', { body: { recipe: recipe as never, stage: false, origin: { suite: 'stage', surface: 'shot', ref: cur.id, payload: { camera_id: cam.id } } } }))
      s.toast(`Queued ${jobs.jobs.length} frame${jobs.jobs.length > 1 ? 's' : ''} of ${cam.name}`, 'success')
      return jobs.jobs
    } catch (e) { s.toast(`Render frame failed: ${(e as ApiError).detail ?? e}`, 'error'); return null }
  },
  loadShots: async () => {
    const cur = get().current
    if (!cur) { set({ shots: [] }); return }
    try {
      const r = await unwrap(http.GET('/assets', { params: { query: { suite: 'stage', sort: 'created_desc', limit: 60 } } }))
      set({ shots: (r.items as Asset[]).filter((a) => a.lineage_kind === 'stage-shot' && ofStage(a, cur.id)) })
    } catch { set({ shots: [] }) }
  },
  onAssetCreated: (a) => {
    if (a.kind === 'mesh' && !get().meshes.some((x) => x.id === a.id)) set({ meshes: [a, ...get().meshes] })       // P18: a new prop joins the Library
    const cur = get().current
    if (!cur || a.lineage_kind !== 'stage-shot' || !ofStage(a, cur.id) || get().shots.some((x) => x.id === a.id)) return
    set({ shots: [a, ...get().shots] })
  },
  onAssetDeleted: (id) => {                                                                                    // proto01_UIcast CB2: a trashed mesh or shot leaves the lists
    if (get().meshes.some((x) => x.id === id)) set({ meshes: get().meshes.filter((x) => x.id !== id) })
    if (get().shots.some((x) => x.id === id)) set({ shots: get().shots.filter((x) => x.id !== id) })
  },

  selectJoint: (j) => set(j ? { selectedJoint: j, selectedFinger: null, posing: true } : { selectedJoint: null }),
  selectFinger: (bone) => set(bone ? { selectedFinger: bone, selectedJoint: null, posing: true } : { selectedFinger: null }),   // D240
  setTrail: (trail) => set({ trail }),
  setTrailLook: (p) => set({ ...(p.span != null ? { trailSpan: Math.max(0, Math.round(p.span)) } : {}), ...(p.every != null ? { trailEvery: Math.max(1, Math.round(p.every)) } : {}) }),
  editKeyChannel: (id, from, to, channel, value) => get().apply((d0) => {
    const finger = isFinger(channel.split('.')[1] ?? ''), d = finger ? named(get, rowBar(id)?.[0] ?? id) ?? d0 : d0                // S2: a finger's curve is read in the joints' names, and written so
    return withRowKeys(d, id, (ks) => {                                                                                            // S4: `id` may be a motion's row
      const key = ks.find((x) => x.frame === from)
      if (!key || key.correction) return ks
      return withKey(withoutKey(ks, from), { ...(value == null ? key : withChannel(key, channel, Math.round(value * 1000) / 1000)), frame: Math.max(0, Math.round(to)) })
    })
  }, from !== to ? 'move key' : 'key value'),
  setCurves: (id, change) => get().apply((d0) => {
    const d = change.calm ? named(get, id) ?? d0 : d0                                           // a wrist or a finger kept under a bone's name has no curves of its own: by their joints' names from here on
    return { ...d, objects: d.objects.map((o) => (o.id === id ? { ...o, curves: { ...CALM, calm: false, ...(o.curves ?? {}), ...change } } : o)) }
  }, change.calm === undefined ? 'stop at the limits' : 'calm curves'),
  setLimits: (id, joint, three) => get().apply((d) => ({ ...d, objects: d.objects.map((o) => {
    if (o.id !== id) return o
    const { [joint]: _was, ...rest } = o.curves?.limits ?? {}, limits = three ? { ...rest, [joint]: three.map(([a, b]): Range => [Math.round(Math.min(a, b) * 10) / 10, Math.round(Math.max(a, b) * 10) / 10]) } : rest
    return { ...o, curves: { ...CALM, calm: false, ...(o.curves ?? {}), limits } }
  }) }), 'limits'),
  setKeyTangent: (id, frame, side, weight) => get().apply((d) => {
    const w = weight == null ? 1 : Math.min(3, Math.max(0, Math.round(weight * 100) / 100))
    return withRowKeys(d, id, (ks) => ks.map((x) => {
      if (x.frame !== frame) return x
      if (weight == null) { const { tangents: _t, ...rest } = x; return rest as ObjectKey }
      const t = { in: x.tangents?.in ?? 1, out: x.tangents?.out ?? 1 }
      return { ...x, tangents: side === 'both' ? { in: w, out: w } : { ...t, [side]: w } }
    }))
  }, weight == null ? 'reset tangents' : 'tangent'),
  reachAtKey: (row, frame, change) => {
    const at = row.indexOf(':'), kind = row.slice(0, at), id = row.slice(at + 1), now = get().current
    if (kind === 'obj' && barsOf(now, id).some(liesOver)) {                                        // S4: where several motions lie over one another it goes where a turn by hand goes
      const shown = sampleDoc(now!, frame).objects.find((x) => x.id === id)
      if (!shown) return
      const held = [...(change.pos ? [PLACE] : []), ...Object.keys(change.joints ?? {})] as Held[]
      shareEdit(get, id, { transform: change.pos ? { ...shown.transform, pos: change.pos.map((v) => Math.round(v * 1000) / 1000) } : shown.transform,
        pose: { ...shown.pose!, joints: { ...(shown.pose?.joints ?? {}), ...(change.joints ?? {}) } } }, held, 'moved', 'move along the trail', undefined, frame)
      return
    }
    get().apply((d) => {
      const k = keyframesOf(d)
      if (kind === 'cam') {
        const key = (k.camera[id] ?? []).find((x) => x.frame === frame)
        return key && change.pos ? withCameraKey(d, id, { ...key, pos: change.pos.map((v) => Math.round(v * 1000) / 1000) }) : d
      }
      const key = (k.objects[id] ?? []).find((x) => x.frame === frame)
      if (kind !== 'obj' || !key || key.correction) return d
      const pose = key.pose ? { ...key.pose, joints: { ...(key.pose.joints ?? {}), ...(change.joints ?? {}) } } : key.pose
      const transform = change.pos ? { ...key.transform, pos: change.pos.map((v) => Math.round(v * 1000) / 1000) } : key.transform
      if (key.holds) {                                                                              // S2c: dragged on its trail, the limb's joints are held from then on
        const add = [...(change.pos ? [PLACE] : []), ...Object.keys(change.joints ?? {})], shown = sampleDoc(d, frame).objects.find((x) => x.id === id)!
        return withObjectKey(d, id, partKey('moved', frame, key.ease, { transform, pose: { ...shown.pose!, joints: { ...(shown.pose?.joints ?? {}), ...(change.joints ?? {}) } } }, add as Held[], key))
      }
      return withObjectKey(d, id, { ...key, transform, pose })
    }, 'move along the trail')
  },   // D121: a joint picked by name enters pose mode
  setPosing: (on) => set(on && get().object(get().selected)?.kind === 'mannequin' ? { posing: true } : { posing: false, selectedJoint: null, selectedFinger: null }),
  setJoints: (id, joints, moved) => {
    const o = get().sampledDoc()?.objects.find((x) => x.id === id) ?? get().object(id)
    if (!o || JSON.stringify(effectiveJoints(o)) === JSON.stringify(inOrder(joints))) return        // a gizmo click without a turn commits nothing (no undo entry)
    // AP1b (D141): the pinned limbs bent back onto their pins; the one the author worked takes its pin along
    const pins = (o.pose?.pins ?? {}) as Pins, contacts = (o.pose?.contacts ?? {}) as Contacts
    const frames = Object.keys(contacts).length ? docFrames(get().sampledDoc() ?? get().current!, id) : null
    const which = moved === undefined ? movedChain(effectiveJoints(o), joints) : moved
    const held = Object.keys(pins).length ? pinPose(o.pose?.preset ?? 'stand', joints, o.pose?.ground ?? 0, resolvePins(pins, contacts, frames), o.body as never, which) : { joints, pins }
    for (const end of Object.keys(contacts) as End[]) {                       // a contact pin stays written in its frame: the worked limb's where its end now is, the rest as stored
      const c = contacts[end]
      if (!held.pins[end] || !c) continue
      held.pins[end] = (frames && toContact(held.pins[end]!, c, frames)) ?? pins[end] ?? held.pins[end]
    }
    const had = o.pose?.joints ?? {}, more = Object.entries(joints).some(([j, v]) => !TWELVE.has(j) && JSON.stringify(v) !== JSON.stringify(had[j]))   // S2: a joint beyond the twelve — the figure in the joints' names
    editPose(get, id, (p) => ({ preset: p?.preset ?? 'stand', joints: inOrder({ ...(p?.joints ?? {}), ...held.joints }), extra: p?.extra ?? {}, ground: p?.ground ?? 0, pins: held.pins, ...rest(p) }), 'pose', more ? named(get, id) : undefined)
  },
  applyPose: (id, preset, joints = {}) => {
    const name = preset ?? 'stand'
    if (!Object.keys(joints).length && castPoses(get().object(id))[name]) { get().applyCharacterPose(id, name); return }   // AP1b: the character's own
    // on a keyed figure the preset is keyed as every joint spelled out, so the keys around it interpolate into it (not a snap at halfway)
    const keyed = animated(get().current, id)
    const full = keyed ? { ...Object.fromEntries(JOINTS.map((j) => [j, [...(POSES[name]?.j[j] ?? [0, 0, 0])]])), ...joints } : joints
    // AP1 (D141): a pose on the ground stands on its feet on this figure's body — its lower foot on the floor, the other bent up where it
    // would go under (a run is in the air: as it is)
    const o = get().object(id)
    const on = name !== 'run' && o?.kind === 'mannequin' ? poseContact(name, full, o.body as never) : { ground: 0, joints: full }
    const joints2 = o?.kind === 'mannequin' && o.body ? clearArms(name, on.joints, on.ground, o.body as never) : on.joints   // AP1b, the rest: the arms clear of a broad torso
    editPose(get, id, (p) => ({ preset: name, joints: { ...joints2, ...handsOf(p?.joints) }, extra: p?.extra ?? {}, ground: on.ground, pins: {}, contacts: {}, gaze: p?.gaze ?? null }), 'pose preset', undefined, BODY); set({ selectedJoint: null })
  },
  applyCharacterPose: (id, name) => {
    const saved = castPoses(get().object(id))[name], turned = Object.keys(saved?.extra ?? {}).length ? get().namedOf?.(id) : null
    if (!saved) return
    const own = turned ? namedPose(saved, turned, false) : saved                 // S2: hands it was saved with, under the joints' names
    const keyed = animated(get().current, id)
    const preset = own.preset ?? 'stand'
    const joints = keyed ? { ...Object.fromEntries(JOINTS.map((j) => [j, [...(POSES[preset]?.j[j] ?? [0, 0, 0])]])), ...own.joints } : { ...own.joints }
    editPose(get, id, (p) => ({ preset, joints: { ...joints, ...(Object.keys(own.extra ?? {}).length ? {} : handsOf(p?.joints)), ...handsOf(own.joints) }, extra: { ...(p?.extra ?? {}), ...(own.extra ?? {}) }, ground: own.ground ?? 0, pins: { ...(own.pins ?? {}) }, contacts: { ...(own.contacts ?? {}) }, gaze: own.gaze ?? p?.gaze ?? null }), 'pose', turned ? named(get, id) : undefined, turned || Object.keys(handsOf(own.joints)).length ? [...SKELETON] : BODY); set({ selectedJoint: null })
  },
  pinEnds: (id, ends, to = null) => {
    const o = get().sampledDoc()?.objects.find((x) => x.id === id) ?? get().object(id)
    if (o?.kind !== 'mannequin') return
    const at = endsOf(o.pose?.preset ?? 'stand', effectiveJoints(o), o.pose?.ground ?? 0, o.body as never)
    const frames = to ? docFrames(get().sampledDoc() ?? get().current!, id) : null
    const point = (e: End) => (to && frames ? toContact(at[e], to, frames) : null) ?? at[e]
    editPose(get, id, (p) => ({ preset: p?.preset ?? 'stand', joints: p?.joints ?? {}, extra: p?.extra ?? {}, ground: p?.ground ?? 0, pins: { ...(p?.pins ?? {}), ...Object.fromEntries(ends.map((e) => [e, point(e)])) },
      contacts: { ...Object.fromEntries(Object.entries(p?.contacts ?? {}).filter(([k]) => !ends.includes(k as End))), ...(to && frames ? Object.fromEntries(ends.map((e) => [e, to])) : {}) }, gaze: p?.gaze ?? null }),
      ends.length > 1 ? 'pin' : `pin ${ends[0]?.replace('_', ' ')}`)
  },
  setContact: (id, end, to) => {
    const o = get().sampledDoc()?.objects.find((x) => x.id === id) ?? get().object(id)
    if (o?.kind !== 'mannequin' || !o.pose?.pins?.[end]) return
    const frames = docFrames(get().sampledDoc() ?? get().current!, id)
    const own = resolvePins(o.pose.pins as Pins, o.pose.contacts as Contacts, frames)[end]!                     // where the end is held now, in the figure's own space
    const point = (to && frames ? toContact(own, to, frames) : null) ?? own
    editPose(get, id, (p) => ({ preset: p?.preset ?? 'stand', joints: p?.joints ?? {}, extra: p?.extra ?? {}, ground: p?.ground ?? 0, pins: { ...(p?.pins ?? {}), [end]: point },
      contacts: { ...Object.fromEntries(Object.entries(p?.contacts ?? {}).filter(([k]) => k !== end)), ...(to && frames ? { [end]: to } : {}) }, gaze: p?.gaze ?? null }), to ? 'hold to' : 'release')
  },
  setGaze: (id, gaze) => editPose(get, id, (p) => ({ preset: p?.preset ?? 'stand', joints: p?.joints ?? {}, extra: p?.extra ?? {}, ground: p?.ground ?? 0, pins: p?.pins ?? {}, contacts: p?.contacts ?? {}, gaze }), gaze ? 'look at' : 'look away'),
  unpinEnds: (id, ends) => editPose(get, id, (p) => ({ preset: p?.preset ?? 'stand', joints: p?.joints ?? {}, extra: p?.extra ?? {}, ground: p?.ground ?? 0, pins: ends ? Object.fromEntries(Object.entries(p?.pins ?? {}).filter(([k]) => !ends.includes(k as End))) : {},
    contacts: ends ? Object.fromEntries(Object.entries(p?.contacts ?? {}).filter(([k]) => !ends.includes(k as End))) : {}, gaze: p?.gaze ?? null }), 'unpin'),
  saveForCharacter: async (id, name) => {
    const o = get().sampledDoc()?.objects.find((x) => x.id === id) ?? get().object(id)
    const p = o?.profile_id ? useStory.getState().profiles.find((x) => x.id === o.profile_id) : undefined
    if (!o || !p || !name.trim()) return
    const port = portable((o.pose?.pins ?? {}) as Pins, (o.pose?.contacts ?? {}) as Contacts, o.pose?.gaze as Gaze | null, o.id, docFrames(get().sampledDoc() ?? get().current!, o.id))
    const pose = { preset: o.pose?.preset ?? 'stand', joints: effectiveJoints(o), extra: { ...(o.pose?.extra ?? {}) }, ground: o.pose?.ground ?? 0, ...port }
    if (await useStory.getState().saveCharacterPose(p.id, o.version ?? p.current, name.trim(), pose)) useSession.getState().toast(`"${name.trim()}" saved for ${p.name}${POSES[name.trim()] ? ` — the ${name.trim()} preset takes it on ${p.name}'s figures` : ''}`, 'success')
  },
  // AP1b: the pins mirrored with the joints (not re-solved: the mirrored ends are where the mirrored pins are)
  mirrorPose: (id) => { const o = get().object(id), hands = Object.keys(o?.pose?.extra ?? {}).length || Object.keys(handsOf(o?.pose?.joints)).length; editPose(get, id, (p) => ({ preset: p?.preset ?? 'stand', joints: mirrorJoints(effectiveJoints({ pose: p } as StageObject)), extra: p?.extra ?? {}, ground: p?.ground ?? 0, pins: mirrorPins(p?.pins as Pins), contacts: mirrorContacts(p?.contacts as Contacts), gaze: p?.gaze ?? null }), 'mirror pose', hands ? named(get, id) : undefined) },     // S2: the hands swap sides with the arms
  resetPose: (id) => get().applyPose(id, 'stand', {}),
  loadPoses: async () => {
    try { const lib = await unwrap(http.GET('/stages/poses')); set({ userPoses: lib.poses as unknown as Record<string, PoseDef>, posesRevision: lib.revision }) }
    catch { set({ userPoses: {}, posesRevision: 0 }) }
  },
  loadTemplates: async () => { try { set({ templates: (await unwrap(http.GET('/project/stage-templates'))).templates }) } catch { set({ templates: [] }) } },
  saveTemplate: async (name) => {
    const cur = get().current
    if (!cur) return
    const objects = cur.objects.filter((o) => TEMPLATE_KINDS.has(o.kind)).map((o) => ({ ...o, parent: o.parent && cur.objects.some((x) => x.id === o.parent && TEMPLATE_KINDS.has(x.kind)) ? o.parent : null }))
    if (!objects.length) { useSession.getState().toast('Nothing to save: a template holds the set, the props, the planes and the lights — not the figures', 'info'); return }
    const next = [...get().templates.filter((t) => t.name !== name), { name, objects, saved_at: new Date().toISOString(), thumb_asset_id: null }]
    try {
      set({ templates: (await unwrap(http.PUT('/project/stage-templates', { body: { templates: next } as never }))).templates })
      useSession.getState().toast(`Template "${name}" saved: ${objects.length} object${objects.length === 1 ? '' : 's'}`, 'success')
    } catch (e) { useSession.getState().toast(`Save template failed: ${(e as ApiError).detail ?? e}`, 'error') }
  },
  applyTemplate: (name) => {
    const t = get().templates.find((x) => x.name === name), cur = get().current
    if (!t || !cur) return
    const ids = new Map<string, string>()
    const src = t.objects as unknown as StageObject[]
    for (const o of src) ids.set(o.id, newId(o.kind === 'mannequin' ? 'fig' : o.kind))
    const added = src.map((o, i) => ({ ...o, id: ids.get(o.id)!, parent: o.parent && ids.has(o.parent) ? ids.get(o.parent)! : null, colour_id: ((cur.objects.length + i) % 12) + 1 }))
    get().apply((d) => ({ ...d, objects: [...d.objects, ...added] }), 'template')
    set({ selected: added[added.length - 1]?.id ?? null, selectedCamera: null, stageSelected: false, selectedLine: null })
    useSession.getState().toast(`"${name}" added: ${added.length} object${added.length === 1 ? '' : 's'}`, 'success')
  },
  deleteTemplate: async (name) => {
    const next = get().templates.filter((t) => t.name !== name)
    try { set({ templates: (await unwrap(http.PUT('/project/stage-templates', { body: { templates: next } as never }))).templates }) }
    catch (e) { useSession.getState().toast(`Delete template failed: ${(e as ApiError).detail ?? e}`, 'error') }
  },
  savePose: async (name, id) => {
    const o = get().object(id)
    if (!o || !name.trim()) return
    const poses = { ...get().userPoses, [name.trim()]: { preset: o.pose?.preset ?? 'stand', joints: effectiveJoints(o) } }
    try { await putPoses(poses, set, get); useSession.getState().toast(`Pose "${name.trim()}" saved to the project`, 'success') }
    catch (e) { useSession.getState().toast(`Save pose failed: ${(e as ApiError).detail ?? e}`, 'error') }
  },
  deletePose: async (name) => {
    const poses = { ...get().userPoses }
    delete poses[name]
    try { await putPoses(poses, set, get) }
    catch (e) { useSession.getState().toast(`Delete pose failed: ${(e as ApiError).detail ?? e}`, 'error') }
  },

  load: async () => { try { set({ stages: (await unwrap(http.GET('/stages'))).items }) } catch { set({ stages: [] }) } },
  create: async (name) => {
    try {
      const st = await unwrap(http.POST('/stages', { body: { name } }))
      set({ stages: [st, ...get().stages] })
      await get().open(st.id)
      return st
    } catch (e) { useSession.getState().toast(`New stage failed: ${(e as ApiError).detail ?? e}`, 'error'); return null }
  },
  open: async (id) => {
    if (saveTimer) { window.clearTimeout(saveTimer); saveTimer = null; await save(get, set) }   // review K93: the pending edit is saved to its own stage first
    await openStage(get, set, id)
  },
  reload: async () => {
    const cur = get().current
    if (!cur) return
    await flushSave(get, set)
    try {
      const st = await unwrap(http.GET('/stages/{st_id}', { params: { path: { st_id: cur.id } } }))
      if (get().current?.id !== st.id) return                                     // another stage opened meanwhile
      set({ current: st, undo: [], redo: [], stages: get().stages.map((x) => (x.id === st.id ? st : x)), ...stillSelected(get(), st) })
      void get().refreshShotPreview()
      if (st.objects.some((o) => o.profile_id)) get().syncBodies()
    } catch (e) { useSession.getState().toast(`Reload the stage: ${(e as ApiError).detail ?? e}`, 'error') }
  },
  rename: async (name) => { const cur = get().current; if (!cur || !name.trim()) return; set({ current: { ...cur, name: name.trim() } }); await save(get, set) },
  destroy: async () => {
    const cur = get().current
    if (!cur) return
    if (saveTimer) { window.clearTimeout(saveTimer); saveTimer = null }              // review K93: no save of a stage being deleted
    try {
      const on = useStory.getState().shots.filter((x) => x.versions.some((v) => v.stage_id === cur.id))   // RS3 (D197 Q2): a shot is its scene
      for (const x of on) await unwrap(http.DELETE('/story/shots/{sid}', { params: { path: { sid: x.id } } }))   // its delete takes the scene with it
      if (!on.length) await unwrap(http.DELETE('/stages/{st_id}', { params: { path: { st_id: cur.id } } }))
      if (on.length) await useStory.getState().loadShots()
      set({ stages: get().stages.filter((s) => s.id !== cur.id) })
      await get().open(null)
    } catch (e) { useSession.getState().toast(`Delete failed: ${(e as ApiError).detail ?? e}`, 'error') }
  },

  apply: (fn, label) => {
    const cur = get().current
    if (!cur) return
    const next = fn(cur)
    if (next === cur) return
    meanwhile?.push(fn)
    set({ current: next, undo: [...get().undo.slice(-63), cur], redo: [], edits: get().edits + 1 })
    schedule(get, set)
    void label
  },
  changedBy: async (change) => {
    const id = get().current?.id
    await flushSave(get, set)
    meanwhile = []
    try {
      await change()
      const doc = id && get().current?.id === id ? (await unwrap(http.GET('/stages/{st_id}', { params: { path: { st_id: id } } }))) as StageDoc : null
      if (!doc || get().current?.id !== id) return
      const steps: StageDoc[] = []
      let now = doc
      for (const fn of meanwhile) { steps.push(now); now = fn(now) }
      set({ current: now, undo: steps.length ? [...get().undo.slice(0, -steps.length), ...steps] : get().undo, stages: get().stages.map((s) => (s.id === doc.id ? doc : s)), ...stillSelected(get(), now) })
    } finally { meanwhile = null }
  },
  putBack: (doc) => { const cur = get().current; if (cur?.id !== doc.id) return; const d = undoneTo(doc, cur); set({ current: d, ...stillSelected(get(), d) }); schedule(get, set) },
  layoutLanes: (fn) => {
    const cur = get().current
    if (!cur) return
    const next = fn(cur)
    if (next === cur) return
    set({ current: next })
    schedule(get, set)
  },
  undoEdit: () => { const u = get().undo; const cur = get().current; if (!u.length || !cur) return; const doc = undoneTo(u[u.length - 1], cur); set({ current: doc, undo: u.slice(0, -1), redo: [...get().redo, cur], ...stillSelected(get(), doc) }); schedule(get, set) },
  redoEdit: () => { const r = get().redo; const cur = get().current; if (!r.length || !cur) return; const doc = undoneTo(r[r.length - 1], cur); set({ current: doc, redo: r.slice(0, -1), undo: [...get().undo, cur], ...stillSelected(get(), doc) }); schedule(get, set) },
  selectedBar: null,
  pickBar: (oid, bid) => { get().select(oid); set({ selectedBar: bid }) },
  select: (raw) => { const id = raw && raw.includes('~') ? raw.split('~')[0] : raw   // K7b: a pick on a scatter's instance picks the scatter
    const same = !!id && id === get().selected                       // the same figure again keeps its joint and pose mode (the author, 2026-10-22)
    set({ selected: id, selectedBar: same ? get().selectedBar : null, also: [], selectedJoint: same ? get().selectedJoint : null, posing: same ? get().posing : false, selectedCamera: null, stageSelected: false, selectedLine: null }) },
  pickAlso: (raw) => { const id = raw.includes('~') ? raw.split('~')[0] : raw
    const s = get()
    if (!s.selected) { s.select(id); return }
    if (id === s.selected) { const [next, ...rest] = s.also; set({ selected: next ?? null, also: rest }); return }   // the main one out: the next takes its place
    set({ also: s.also.includes(id) ? s.also.filter((x) => x !== id) : [...s.also, id] }) },
  placeAll: (pos, label) => { if (!Object.keys(pos).length) return
    get().apply((d) => ({ ...d, objects: d.objects.map((o) => (pos[o.id] ? { ...o, transform: { ...o.transform, pos: pos[o.id] } } : o)) }), label) },   // the same figure again keeps its joint (the author, 2026-10-22)
  selectCamera: (id) => { set({ selected: null, also: [], selectedJoint: null, posing: false, selectedCamera: id, stageSelected: false, selectedLine: null }); if (id) get().setActiveCamera(id) },
  selectStage: () => set({ selected: null, also: [], selectedJoint: null, posing: false, selectedCamera: null, stageSelected: true, selectedLine: null }),
  selectLine: (index) => set({ selected: null, also: [], selectedJoint: null, posing: false, selectedCamera: null, stageSelected: false, selectedLine: index }),
  moveCamera: (id, pos) => {
    const c = get().current?.cameras.find((x) => x.id === id)
    if (!c) return
    const d = [pos[0] - c.pos[0], pos[1] - c.pos[1], pos[2] - c.pos[2]]
    get().updateCamera(id, { pos: pos.map((v) => +v.toFixed(4)), target: c.target.map((v, i) => +(v + d[i]).toFixed(4)) })
  },
  setTool: (tool) => set({ tool }),
  setSketchLayer: (sketchLayer) => set({ sketchLayer }),
  setSketchWidth: (w) => set({ sketchWidth: Math.max(0.5, Math.min(48, w)) }),
  addSketchStroke: (points) => {
    const cur = get().current
    if (!cur || points.length < 2) return
    let layers = sketchOf(cur)
    let id = get().sketchLayer && layers.some((l) => l.id === get().sketchLayer) ? get().sketchLayer! : layers[layers.length - 1]?.id
    if (!id) { layers = withLayer(layers); id = layers[layers.length - 1].id }
    const colour = layers.find((l) => l.id === id)!.colour
    const next = withStroke(layers, id, get().frame, { points, width: get().sketchWidth, colour })
    if (get().sketchLayer !== id) set({ sketchLayer: id })
    get().apply((d) => ({ ...d, sketch: next } as StageDoc), 'draw a stroke')
  },
  eraseSketchStrokes: (layer, frame, indexes) => {
    const cur = get().current
    if (!cur || !indexes.length) return
    get().apply((d) => ({ ...d, sketch: withoutStrokes(sketchOf(d), layer, frame, indexes) } as StageDoc), 'erase')
  },
  addSketchLayer: () => {
    const cur = get().current
    if (!cur) return
    const layers = withLayer(sketchOf(cur))
    get().apply((d) => ({ ...d, sketch: layers } as StageDoc), 'add a sketch layer')
    set({ sketchLayer: layers[layers.length - 1].id })
  },
  patchSketchLayer: (id, patch) => get().apply((d) => ({ ...d, sketch: layerPatched(sketchOf(d), id, patch) } as StageDoc), 'sketch layer'),
  keySketch: (copy, layer) => {
    const cur = get().current
    if (!cur) return
    let layers = sketchOf(cur)
    let id = layer ?? (get().sketchLayer && layers.some((l) => l.id === get().sketchLayer) ? get().sketchLayer! : layers[layers.length - 1]?.id)
    if (!id) { layers = withLayer(layers); id = layers[layers.length - 1].id }
    if (get().sketchLayer !== id) set({ sketchLayer: id })
    if (layers.find((l) => l.id === id)?.keys.some((k) => k.frame === get().frame)) return          // a key here already: nothing to make
    const next = withKeyHere(layers, id, get().frame, copy)
    get().apply((d) => ({ ...d, sketch: next } as StageDoc), copy ? 'key the drawing here' : 'blank key here')
  },
  removeSketchLayer: (id) => {
    get().apply((d) => ({ ...d, sketch: withoutLayer(sketchOf(d), id) } as StageDoc), 'remove a sketch layer')
    if (get().sketchLayer === id) set({ sketchLayer: null })
  },
  setSnap: (snap) => set({ snap }),
  setView: (view) => set(get().mode === 'record' ? { view: 'camera' } : { view }),   // C1: Record stays through the camera
  setGuides: (guides) => set({ guides }),
  setPip: (pip) => set({ pip }),
  setMode: (mode) => { if (mode === 'record') { set({ mode, view: 'camera', posing: false, selectedJoint: null, tool: 'select', selected: null, selectedCamera: null, stageSelected: false, selectedLine: null }); return } set({ mode }) },   // C1: Record is the camera's view, nothing picked

  addObject: (kind, preset = null, pos, assetId = null, yaw) => {
    const cur = get().current
    if (!cur) return null
    const o = newObject(cur, kind, preset, pos, assetId, yaw)
    get().apply((d) => ({ ...d, objects: [...d.objects, o] }), 'add')
    set({ selected: o.id })
    return o.id
  },
  placePlace: (profileId) => {
    const cur = get().current
    if (!cur) return null
    const here = cur.objects.find((o) => o.kind === 'set' && o.profile_id === profileId)
    if (here) { get().select(here.id); return here.id }
    const p = useStory.getState().profiles.find((x) => x.id === profileId)
    const pv = p?.versions.find((x) => x.id === p.current), ps = pv?.place_set ?? null
    if (!p || (!ps && !pv?.pieces?.length)) { useSession.getState().toast(`${p?.name ?? 'The place'} has no set yet — Build the set ▶ on its page in World (Clay › Set)`, 'info'); return null }
    const o = { ...newObject(cur, 'set', 'built'), name: p.name, locked: true, profile_id: profileId, version: null, place_set: ps, pieces: (pv?.pieces ?? []) as StageObject[], walls_open: plainly() }   // D308: the new version looks into a room from outside, from the start
    const things = (ps?.things ?? []).map((t, k) => { const f = thingFields(t, o); return { ...newObject(cur, f.kind, null, f.transform?.pos, f.asset_id), ...f, colour_id: ((cur.objects.length + 1 + k) % 12) + 1 } })   // D180: its parts that move, each its own
    get().apply((d) => ({ ...d, objects: [...d.objects, o, ...things] }), 'place a World set')
    set({ selected: o.id })
    return o.id
  },
  addSetThings: (setId) => {
    const cur = get().current
    const o = cur?.objects.find((x) => x.id === setId)
    const p = o?.profile_id ? useStory.getState().profiles.find((x) => x.id === o.profile_id) : undefined
    const ps = p?.versions.find((x) => x.id === (o?.version ?? p.current))?.place_set
    if (!cur || !o || !ps) return 0
    const have = new Set(cur.objects.filter((x) => x.kind === 'mesh' || x.kind === 'plane').map((x) => x.asset_id))
    const todo = (ps.things ?? []).filter((t) => !have.has(t.mesh_asset_id ?? t.card_asset_id))
    const objs = todo.map((t, k) => { const f = thingFields(t, o); return { ...newObject(cur, f.kind, null, f.transform?.pos, f.asset_id), ...f, colour_id: ((cur.objects.length + k) % 12) + 1 } })
    if (objs.length) get().apply((d) => ({ ...d, objects: [...d.objects, ...objs] }), "the set's things")
    return objs.length
  },
  setFromImage: async (assetId) => {
    const cur = get().current
    const s = useSession.getState()
    if (!cur) { s.toast('Open a stage first (the Shot section)', 'info'); return }
    // D123 (SC3c-1): the lens asked before the job — prefilled from what the picture knows; empty lets MoGe read it
    let guess = null
    try { guess = await lensGuess(await unwrap(http.GET('/assets/{asset_id}', { params: { path: { asset_id: assetId } } }))) } catch { /* no guess */ }
    useSetImage.getState().open(assetId, guess)                                 // RS9 (A18): the lens, the relief and the decimation — its run form first
  },
  makeImageSet: async (assetId, body) => {
    const cur = get().current
    const s = useSession.getState()
    if (!cur) { s.toast('Open a stage first (the Shot section)', 'info'); return }
    try {
      const r = await unwrap(http.POST('/stages/{st_id}/image-set', { params: { path: { st_id: cur.id } }, body: { asset_id: assetId, lens_deg: body.lens_deg, relief: body.relief as 'cut' | 'sheet', decimation: body.decimation } }))
      set({ pendingSet: r.job_id })
      s.toast(`Making a set from the picture${body.lens_deg ? ` at ${body.lens_deg}°` : ''} — a few seconds once MoGe is loaded; the stage reloads with it`, 'info')
    } catch (e) { s.toast(`Set from an image failed: ${(e as ApiError).detail ?? e}`, 'error') }
  },
  rebuildImageSet: async (setId, lensDeg) => {
    const cur = get().current
    const o = cur?.objects.find((x) => x.id === setId)
    if (!cur || !o?.plate_asset_id) return
    try {
      const r = await unwrap(http.POST('/stages/{st_id}/image-set', { params: { path: { st_id: cur.id } }, body: { asset_id: o.plate_asset_id, lens_deg: lensDeg, relief: null, replace_set_id: setId } }))
      set({ pendingSet: r.job_id })
      useSession.getState().toast(`Rebuilding ${o.name} at ${lensDeg}° — seconds once MoGe is loaded; the stage reloads with it`, 'info')
    } catch (e) { useSession.getState().toast(`Rebuild the set failed: ${(e as ApiError).detail ?? e}`, 'error') }
  },
  updateObject: (id, patch) => get().apply((d) => ({ ...d, objects: d.objects.map((o) => (o.id === id ? { ...o, ...patch } : o)) }), 'edit'),
  hold: (id, figureId, hand) => get().apply((d) => ({ ...d, objects: d.objects.map((o) => (o.id === id
    ? { ...o, parent: figureId, parent_joint: hand, transform: { pos: [0, -0.04, 0.03], rot: [0, 0, 0], scale: o.transform.scale } } : o)) }), 'hold'),
  letGo: (id) => {
    const world = get().worldOf?.(id) ?? null                                                       // where it stands now (the viewport's engine)
    get().apply((d) => ({ ...d, objects: d.objects.map((o) => (o.id === id ? { ...o, parent: null, parent_joint: null, ...(world ? { transform: world } : {}) } : o)) }), 'let go')
  },
  setParent: (id, parentId) => {                                     // proto01_UIcast CB4: it stays where it stands — its transform re-expressed in the new parent's frame
    const worldOf = get().worldOf
    const world = worldOf?.(id) ?? null, pw = parentId ? worldOf?.(parentId) ?? null : null
    const local = !world ? null : !parentId ? world : pw ? transformOf(matrixOf(pw).invert().multiply(matrixOf(world))) : null
    get().apply((d) => ({ ...d, objects: d.objects.map((o) => (o.id === id ? { ...o, parent: parentId, parent_joint: null, ...(local ? { transform: local } : {}) } : o)) }), parentId ? 'parent' : 'unparent')
  },
  setAmbient: (v) => get().apply((d) => ({ ...d, ambient: v }), 'ambient'),
  addLight: (at) => {
    const c = at ?? [0, 0, 0]
    const id = get().addObject('light', null, [c[0] - 2.5, 3, c[2] + 2])
    if (id) get().apply((d) => ({ ...d, objects: d.objects.map((o) => (o.id === id ? { ...o, light: { ...NEW_LIGHT, target: [c[0], 1, c[2]] } } : o)) }), 'aim light')
    return id
  },
  setTransform: (id, t) => {
    const cur = get().current
    if (cur && animated(cur, id)) {                   // ST4: a keyed object takes the edit as a key at this frame
      const o = get().sampledDoc()?.objects.find((x) => x.id === id)
      if (o && barsOf(cur, id).some(liesOver)) { shareEdit(get, id, { transform: t, pose: keyedPose(o.pose) as never }, [PLACE], keyWay(get), 'key object'); return }   // S4
      if (o?.kind === 'mannequin' && keyWay(get) !== 'all') {                                            // S2c: it was moved — its place alone
        get().apply((d) => withObjectKey(d, id, partKey(keyWay(get), get().frame, NEW_KEY_WAY, { transform: t, pose: keyedPose(o.pose) as never }, [PLACE], (keyframesOf(d).objects[id] ?? []).find((k) => k.frame === get().frame))), 'key object')
        return
      }
      get().apply((d) => withObjectKey(d, id, { frame: get().frame, ease: NEW_KEY_WAY, transform: t, pose: keyedPose(o?.pose) }), 'key object')   // review K56: its holds and gaze kept
      return
    }
    get().apply((d) => ({ ...d, objects: d.objects.map((o) => (o.id === id ? { ...o, transform: t } : o)) }), 'transform')
  },
  removeObject: (id) => {
    const worldOf = get().worldOf
    get().apply((d) => removedFrom(d, id, worldOf), 'remove')
    const sel = get().selected                                                            // V88: a selected child of the removed parent went with it
    if (sel && !get().current?.objects.some((o) => o.id === sel)) set({ selected: null })
  },
  duplicateObject: (id) => {
    const src = get().object(id)
    if (!src) return
    const nid = newId(src.kind === 'mannequin' ? 'fig' : src.kind)
    const copy: StageObject = { ...src, id: nid, name: `${src.name} copy`, transform: { ...src.transform, pos: [src.transform.pos[0] + 0.6, src.transform.pos[1], src.transform.pos[2]] }, locked: false,
      profile_id: null, version: null, body: null, detail: src.detail ?? null, path: null, shadow_proxy: null }                        // D93 (C8): one figure per character — the copy is unbound
    get().apply((d) => ({ ...d, objects: [...d.objects, copy] }), 'duplicate')
    set({ selected: nid })
  },
  addCamera: () => {
    const cur = get().current
    if (!cur) return
    const base = get().activeCamera()
    const id = newId('cam')
    const cam: StageCamera = { id, name: `Camera ${cur.cameras.length + 1}`, pos: base ? [...base.pos] : [0, 1.5, 4], target: base ? [...base.target] : [0, 1, 0], roll: 0, focal_mm: base?.focal_mm ?? 35, sensor_mm: 36 }
    get().apply((d) => ({ ...d, cameras: [...d.cameras, cam], active_camera: id }), 'add camera')
  },
  updateCamera: (id, patch) => {
    const cur = get().current
    const keyed = 'pos' in patch || 'target' in patch || 'focal_mm' in patch
    if (cur && keyed && keyframesOf(cur).camera[id]?.length) {           // ST4: a keyed camera takes a move as a key at this frame
      const cam = get().sampledDoc()?.cameras.find((c) => c.id === id)
      if (cam) { get().apply((d) => withCameraKey(d, id, { frame: get().frame, ease: NEW_KEY_WAY, pos: [...(patch.pos ?? cam.pos)], target: [...(patch.target ?? cam.target)], focal_mm: patch.focal_mm ?? cam.focal_mm }), 'key camera'); return }
    }
    get().apply((d) => ({ ...d, cameras: d.cameras.map((c) => (c.id === id ? { ...c, ...patch } : c)) }), 'camera')
  },
  removeCamera: (id) => get().apply((d) => {
    if (d.cameras.length <= 1) return d
    const cameras = d.cameras.filter((c) => c.id !== id)
    return { ...d, cameras, active_camera: d.active_camera === id ? cameras[0].id : d.active_camera }
  }, 'remove camera'),
  setActiveCamera: (id) => get().apply((d) => (d.active_camera === id ? d : { ...d, active_camera: id }), 'active camera'),
  frameView: (ids) => {                                                                     // review K108: in the camera view it moved the hidden free camera — the free view comes first
    if (get().mode === 'record') return                                                   // Record looks through the shot's camera: nothing to frame
    set({ ...(get().view === 'camera' ? { view: 'free' as View } : {}), frameRequest: { ids, n: get().frameRequest.n + 1 } })
  },
  object: (id) => (id ? get().current?.objects.find((o) => o.id === id) : undefined),
  activeCamera: () => { const c = get().current; return c?.cameras.find((x) => x.id === c.active_camera) ?? c?.cameras[0] },
  openBench: async (profileId, version = null, layer, back) => {
    try {
      await flushSave(get, set)                                                      // the open bench's own edits first …
      const ask = saveChain.then(() => askBench(get, set, profileId, version))       // … and none beside it: a save started meanwhile waits
      saveChain = ask.then(() => undefined, () => undefined)
      const r = await ask
      await get().open(r.stage.id)
      benchBack = back ?? (() => libraryOf(profileId, r.stage.bound?.version ?? version))              // C0 (D181): the Library's page
      if (layer !== false) navigate({ suite: 'stage', ...(layer ? { layer } : {}) })   // U3f: World's See in clay stays on the World layer
      return true
    } catch (e) { useSession.getState().toast(`${say('The bench', 'The 3D view')}: ${(e as ApiError).detail ?? e}`, 'error'); return false }
  },
  openLineup: async (items, back, layer) => {
    try {
      const st = await unwrap(http.POST('/stages/lineup', { body: { items: items.map((x) => ({ profile_id: x.profile_id ?? null, version: x.version ?? null, idea_id: x.idea_id ?? null, variant_id: null })) } }))
      await get().open(st.id)
      benchBack = back ?? null
      navigate({ suite: 'stage', ...(layer ? { layer } : {}) })                     // B2a: World's Line-up stays on the World layer
      const left = items.length - st.objects.filter((o) => o.kind !== 'set').length
      if (left > 0) useSession.getState().toast(`${left} left out: an idea needs its clay, a prop its 3D model; places come with their sets`, 'info')
      return true
    } catch (e) { useSession.getState().toast(`The line-up: ${(e as ApiError).detail ?? e}`, 'error'); return false }
  },
  backFromBench: () => {
    const cur = get().current
    const back = benchBack ?? (cur?.bound ? () => libraryOf(cur.bound!.profile_id, cur.bound!.version) : () => libraryOf(null, null))   // C0: Clay's Library
    benchBack = null
    back()
  },
  sendLineup: async (target) => {
    const cur = get().current
    if (!cur || cur.purpose !== 'lineup') return
    const things = cur.objects.filter((o) => !(o.kind === 'set' && o.preset === 'lineup'))
    let id = target
    if (!id) {
      const name = await useSession.getState().askText({ title: 'Send the line-up to a new stage', text: 'Its figures and props, where they stand; the new stage opens.', placeholder: 'stage name', initial: 'Line-up' })
      if (!name?.trim()) return
      try { id = (await unwrap(http.POST('/stages', { body: { name: name.trim() } }))).id } catch (e) { useSession.getState().toast(`New stage: ${(e as ApiError).detail ?? e}`, 'error'); return }
    }
    benchBack = null
    await get().open(id)
    const d = get().current
    if (!d || d.id !== id) return
    const bound = new Set(d.objects.filter((o) => o.kind === 'mannequin' && o.profile_id).map((o) => o.profile_id))
    const added = things.map((o, k) => ({ ...o, id: newId(o.kind === 'mannequin' ? 'fig' : o.kind), colour_id: ((d.objects.length + k) % 12) + 1,
      ...(o.kind === 'mannequin' && o.profile_id && bound.has(o.profile_id) ? { profile_id: null, version: null } : {}) }))   // one figure per character: a second stands free
    get().apply((doc) => ({ ...doc, objects: [...doc.objects, ...added] }), 'from the line-up')
    useSession.getState().toast(`${added.length} from the line-up in ${d.name}`, 'success')
  },
  poseAll: (preset) => { for (const o of get().current?.objects ?? []) if (o.kind === 'mannequin') get().applyPose(o.id, preset) },
  placeCharacter: (profileId, pos, yaw) => {
    const here = get().current?.objects.find((o) => o.kind === 'mannequin' && o.profile_id === profileId)
    if (here) { get().select(here.id); return }
    const id = get().addObject('mannequin', 'adult', pos, null, yaw)
    if (!id) return
    get().bindFigure(id, profileId)                                                       // M8: the character's name with it, not "Figure 3"
  },
  freeCopy: (id) => {
    const o = get().sampledDoc()?.objects.find((x) => x.id === id) ?? get().object(id)
    const set = o?.kind === 'set' && o.preset === 'built' && !!o.place_set
    if (!o || !o.profile_id || (o.kind !== 'mannequin' && o.kind !== 'mesh' && !set)) return
    const nid = newId(o.kind === 'mannequin' ? 'fig' : o.kind)
    const dx = set ? (o.place_set!.sizes.width ?? 5) + 1 : 0.8                             // CW7: a set's copy beside it, not inside it
    const copy: StageObject = { ...JSON.parse(JSON.stringify(o)) as StageObject, id: nid, name: `${o.name} (free)`, profile_id: null, version: null, parent: null, parent_joint: null,
      transform: { ...o.transform, pos: [o.transform.pos[0] + dx, o.transform.pos[1], o.transform.pos[2]] }, colour_id: ((get().current?.objects.length ?? 0) % 12) + 1 }
    get().apply((d) => ({ ...d, objects: [...d.objects, copy] }), 'free copy')
    get().select(nid)
  },
  prototypeObject: async (id) => {
    const o = get().sampledDoc()?.objects.find((x) => x.id === id) ?? get().object(id)
    const s = useSession.getState()
    if (!o || o.profile_id || (o.kind !== 'mannequin' && o.kind !== 'mesh')) return
    const { viewport } = await import('./stageCommands')
    const blob = await viewport.snapshot?.(id)
    if (!blob) { s.toast('Prototype: the viewport is not ready', 'error'); return }
    try {
      const sha = await sha256Hex(await blob.arrayBuffer())
      await api.putBlob(sha, blob)
      const fig = o.kind === 'mannequin'
      const idea = await unwrap(http.POST('/story/ideas/from-clay', { body: { cls: fig ? 'character' : 'prop', name: o.name.slice(0, 80) || (fig ? 'figure' : 'prop'), blob: sha,
        clay: fig ? { kind: 'figure', body: o.body as never, shell_asset_id: o.shadow_proxy ?? null, model_asset_id: null, height_m: null }
          : { kind: 'model', body: null, shell_asset_id: null, model_asset_id: o.asset_id ?? null, height_m: o.height_m ?? null } } }))
      {                                                                            // B2a (D157 Q7): no ideas board — a draft entity in World
        const folded = (await unwrap(http.POST('/story/ideas/fold'))).items.find((x) => x.idea_id === idea.id)
        if (folded) {
          const { useStory } = await import('../story/storyStore')
          await useStory.getState().loadProfiles()
          s.toast(`A draft ${folded.cls} “${folded.name}” in World`, 'success', { label: 'Open', run: () => { navigate({ suite: 'generate' }); void import('../../ui2/world/worldStore').then((m) => m.useWorld.getState().pick(folded.profile_id)) } })
          return
        }
      }
      s.toast(`Prototype: “${idea.name}” was kept but not made a World entity — World › Sketches › Bring the ideas in makes it one`, 'error')   // D255: no ideas board
    } catch (e) { s.toast(`Prototype: ${(e as ApiError).detail ?? e}`, 'error') }
  },
  setHeight: (id, h) => get().apply((d) => ({ ...d, objects: d.objects.map((o) => (o.id === id && o.kind === 'mesh' && !o.profile_id ? { ...o, height_m: h } : o)) }), 'height'),
  setToPlace: async (id) => {
    const o = get().object(id)
    const s = useSession.getState()
    if (!o || o.kind !== 'set' || o.preset !== 'image' || !o.plate_asset_id) return
    const name = await s.askText({ title: 'Make it a World place', text: "A World place with this set's picture as its set picture; Build the set ▶ fits a room, a corridor or a street to it (the camera at eye level). The picture set stays here.",
      initial: o.name, placeholder: 'the place\'s name', okLabel: 'Make the place' })
    if (!name?.trim()) return
    try {
      const p = await unwrap(http.POST('/story/profiles', { body: { name: name.trim(), cls: 'place', hero_asset_id: null, appearance: '' } }))
      await unwrap(http.PUT('/story/profiles/{pid}/versions/{vid}/anim-ref', { params: { path: { pid: p.id, vid: p.current } }, body: { side: 'front', asset_id: o.plate_asset_id } }))
      await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/set/fit', { params: { path: { pid: p.id, vid: p.current } }, body: { camera_height_m: 1.6 } }))
      void useStory.getState().loadProfiles()
      s.toast(`${p.name} is a World place — its set is being built from the picture`, 'success', { label: 'Open', run: () => void import('../../store/origin').then((m) => m.goToStory({ tab: 'cast', id: p.id })) })
    } catch (e) { s.toast(`Make it a World place: ${(e as ApiError).detail ?? e}`, 'error') }
  },
  bindFigure: (id, profileId, version = null) => {
    const o = get().object(id)
    if (!o || o.kind !== 'mannequin') return
    const name = (pid: string | null | undefined) => (pid ? useStory.getState().profiles.find((p) => p.id === pid)?.name : undefined)
    const n = (get().current?.objects.filter((x) => x.kind === 'mannequin').length ?? 0)
    get().apply((d) => ({ ...d, objects: d.objects.map((x) => (x.id === id ? { ...withBody(rebound(x, profileId, profileId ? version : null), castBody(profileId, version)), name: figureName(x, name(x.profile_id), name(profileId), n) }
      : profileId && x.profile_id === profileId ? { ...rebound(x, null, null), body: null, name: figureName(x, name(x.profile_id), null, n) } : x)) }), profileId ? 'bind figure' : 'unbind figure')   // one figure per character: it moves; M8: the name follows
    void get().refreshShotPreview()
  },
  placeProp: (profileId, pos) => {
    const p = useStory.getState().profiles.find((x) => x.id === profileId)
    const model = castModel(profileId, null)
    if (!p || p.cls !== 'prop' || !model) return null
    const id = get().addObject('mesh', null, pos, model)
    if (!id) return null
    get().apply((d) => ({ ...d, objects: d.objects.map((o) => (o.id === id ? { ...o, name: p.name, profile_id: profileId, version: null } : o)) }), 'place prop')
    return id
  },
  bindProp: (id, profileId, version = null) => {
    const o = get().current?.objects.find((x) => x.id === id)
    if (!o || o.kind !== 'mesh') return
    get().apply((d) => ({ ...d, objects: d.objects.map((x) => (x.id === id ? withModel({ ...x, profile_id: profileId, version: profileId ? version : null }) : x)) }), profileId ? 'bind prop' : 'unbind prop')
  },
  figureMentions: () => { const d = get().sampledDoc(); return d ? figureMentions(d.objects, d.cameras.find((c) => c.id === d.active_camera) ?? d.cameras[0]) : [] },
  prebindSpeakers: (speakers) => {
    const d = get().current
    if (!d) return null
    const map = prebindOf(d.objects, get().activeCamera(), speakers)
    if (!map) return null
    const pinOf = (pid: string) => speakers.find((s) => s.id === pid)?.version ?? null
    get().apply((doc) => ({ ...doc, objects: doc.objects.map((x) => { if (!(x.id in map)) return x; const ver = x.profile_id === map[x.id] ? x.version : pinOf(map[x.id]); return withBody(rebound(x, map[x.id], ver), castBody(map[x.id], ver)) }) }), 'bind the speakers')
    void get().refreshShotPreview()
    return Object.keys(map).length
  },
  syncBodies: () => {
    const d = get().current
    if (!d || !d.objects.some((o) => (o.kind === 'mannequin' || o.kind === 'mesh' || o.kind === 'set') && o.profile_id)) return
    const next = d.objects.map(synced)
    if (next.every((o, i) => o === d.objects[i])) return
    const doc = get().current                                                             // V86: an external Cast change is not the stage's undo step
    if (!doc) return
    set({ current: { ...doc, objects: doc.objects.map((o) => next.find((x) => x.id === o.id) ?? o) } })
    schedule(get, set)
  },
}))

// CS2: a character's shell binds in the stance of the reference it was made from
setShellPoints(versionPointsOfShell); setShellVersion(versionOfShell)   // D231: and its rig's version
// CA0: a Cast sheet's body edited (or the profiles loaded) — the open stage's bound figures follow
useStory.subscribe((s, prev) => { if (s.profiles !== prev.profiles) st().syncBodies() })
// PW2c (D273): a face's paint is over — the picture (or the face as it was) takes its marker's place on the page's own document: no
// reload, no undo step, the edits made meanwhile kept
useSession.subscribe((s, prev) => {
  if (s.jobs === prev.jobs) return
  const cur = useStage.getState().current
  if (!cur) return
  const objects = settledPaints(cur.objects, s.jobs)
  if (objects === cur.objects) return
  for (const o of cur.objects) for (const [face, f] of Object.entries(o.surfaces ?? {})) {
    const j = f.paint_job_id ? s.jobs[f.paint_job_id] : undefined
    if (j?.status === 'failed') s.toast(`${o.name}'s ${face} was not painted: ${j.error ?? 'the job failed'}`, 'error')
  }
  useStage.setState({ current: { ...cur, objects } })
  schedule(useStage.getState, useStage.setState)
})
// SC3 (D120): the image → set job landed (or failed) — the stage is reloaded with its relief and the picture's camera
useSession.subscribe((s, prev) => {
  if (s.jobs === prev.jobs) return
  const id = useStage.getState().pendingSet
  if (!id) return
  const j = s.jobs[id]
  if (!j || j.status === 'queued' || j.status === 'running') return
  useStage.setState({ pendingSet: null })
  const cur = useStage.getState().current
  if (j.status === 'done') {
    const r = j.result as { stage_id?: string; relief?: { fov_x?: number } | null } | null
    if (cur && r?.stage_id === cur.id) void useStage.getState().reload()             // the set stays selected
    const rebuilt = !!(j.recipe as { replace_set_id?: string | null }).replace_set_id                   // SC3b: a rebuild in place
    s.toast(rebuilt ? `The set is rebuilt${r?.relief?.fov_x ? ` — its lens ${r.relief.fov_x}°` : ''}` : r?.relief?.fov_x ? `The set is on the stage with its camera — the picture's lens reads ${r.relief.fov_x}°` : 'The set is on the stage with its camera', 'success')
  } else s.toast(`Set from an image ${j.status}: ${j.error ?? ''}`, 'error')
})

/** SC3 (D120): how far the active camera stands from the picture's camera against E30's budget — within ±0.25 m and ±5°, or an orbit
 *  of ±10° about the picture's depth (the camera moved under a metre, turned under 10°): the picture's edge stays under a tenth of the frame. */
export function imageSetBudget(doc: StageDoc, o: StageObject): { within: boolean; text: string } {
  const pc = doc.cameras.find((c) => c.id === o.plate_camera_id)
  const ac = doc.cameras.find((c) => c.id === doc.active_camera)
  if (!pc || !ac) return { within: true, text: 'the picture camera is gone' }
  const d = Math.hypot(ac.pos[0] - pc.pos[0], ac.pos[1] - pc.pos[1], ac.pos[2] - pc.pos[2])
  const dir = (c: StageCamera) => { const v = [c.target[0] - c.pos[0], c.target[1] - c.pos[1], c.target[2] - c.pos[2]]; const n = Math.hypot(v[0], v[1], v[2]) || 1; return v.map((x) => x / n) }
  const a = dir(ac), b = dir(pc)
  const ang = (Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180) / Math.PI
  const within = (d <= 0.25 && ang <= 5) || (d <= 0.75 && ang <= 10)
  const how = `${d.toFixed(2)} m, ${ang.toFixed(0)}° from the picture's camera`
  return { within, text: within ? `within the picture's budget (${how})` : `beyond the picture's budget (${how}): its edge will show` }
}

export const st = () => useStage.getState()

// D121 (AW2): the Clay level's transport — the scene's frame, its range as the work area, its keys as the marks (registered with the stage's code)
{
  const s = () => useStage.getState()
  registerTransport('stage', {
    ready: () => !!s().current, playing: () => s().playing, play: (on) => s().setPlaying(on ?? !s().playing),
    frame: () => s().frame, seek: (f) => s().setFrame(f), step: (d) => { s().setPlaying(false); s().setFrame(s().frame + d) },
    home: () => { s().setPlaying(false); s().setFrame(s().current?.range.start ?? 0) }, end: () => { s().setPlaying(false); s().setFrame(s().current?.range.end ?? 0) },
    setIn: () => { const f = s().frame; s().setRange(f, Math.max(f + 1, s().current!.range.end)) }, setOut: () => { const f = s().frame; s().setRange(Math.min(f - 1, s().current!.range.start), f) },
    marks: () => s().keyedFrames(),
  })
}

/** U1 (D157, 06 §5.3): the open stage per context (Shots: a shot's scene) — the stage a context had open is opened again on returning. */
export const stageContext = contextSlot<string | null>(() => useStage.getState().current?.id ?? null, (id) => { if (id && useStage.getState().current?.id !== id) void useStage.getState().open(id) })

/** K7b: a scatter's entity from a World character — its version, body and shell as a bound figure takes them (pinned version: the current). */
export function scatterEntity(profileId: string): NonNullable<StageObject['scatter']>['entities'][number] {
  return { profile_id: profileId, version: null, body: castBody(profileId, null) ?? null, shell: castShell(profileId, null) ?? null, detail: null }
}
