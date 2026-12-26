// D111 (PS5a, proto01_animate 16): *Make the final shot* — the finished scene split into layers. One layer per entity (the plate, each
// visible figure, each visible prop or 3D model, the shadows); Stage renders each layer's passes at the shot's rate through the active
// camera (the plate: the bare set's depth and lit clay; a figure alone with the set: its pose and depth; a prop alone with the set: its
// beauty and depth; the shadows: everything, lit) and uploads them (each frame once, by its hash) into a final record on the server.
// The later steps make each layer's own frames and the assembly from these.
import { isSceneryId } from './scatter'
import { blocksReady } from './blocks'
import { useEffect } from 'react'
import { create } from 'zustand'
import { api, http, sha256Hex, unwrap, type ApiError } from '../../api/client'
import type { BatchPlan, Composition, Final, FinalOwed, RenderSettings, StageDoc, StageObject } from '../../api/types'
import { useComposition } from '../animate/compositionStore'
import { askConfirm, askConfirmChoose, useSession } from '../../store/session'
import { adjustKey, ranOn } from '../../frame/adjustLast'
import type { Keypoint } from './passes'
import { forLabel, useMakeFor } from '../../store/origin'
import { useStory } from '../story/storyStore'
import { bodyHash, keyframesOf, sampleDoc, withKey, type SkeletonKey } from './anim'
import { sketchOf, st, stillTe, type SequenceRenderer } from './stageStore'
import { hasStrokes } from './sketch'
import { inMain, objectsOf, viewLayersOf } from './viewLayers'
import { expanded } from './scatter'
import { navigate } from '../../frame/router'
import type { components } from '../../api/schema'
export type PerformSettings = components['schemas']['PerformSettings-Output']
export type PlateRunSettings = components['schemas']['PlateRun-Output']

export type Rate = 16 | 24
export interface PlanLayer { id: string; kind: 'plate' | 'figure' | 'prop' | 'shadows' | 'view'; name: string; object_id: string | null; profile_id: string | null; version: string | null
  /** K7a: a view layer's objects (rendered alone). */
  objects?: string[] }
export interface FinalPlan { times: number[]; layers: PlanLayer[]; extras: PlanLayer[] }   // D184 (C5): the figures on the plate, not layers
/** D184 (C5): a figure that is not *exact* stays on the plate — drawn by the plate's own model from the clay, an extra. */
export const onPlate = (o: StageObject): boolean => o.kind === 'mannequin' && (o as { exact?: boolean }).exact === false

/** The Stage times (24 fps frames) a final samples: every frame at F24, every 1.5th at F16 (D102; finals.py frames_at). */
export function framesAt(start: number, end: number, rate: Rate): number[] {
  if (end < start) return []
  const step = 24 / rate
  const n = Math.floor((end - start) / step + 1e-6) + 1
  return Array.from({ length: n }, (_, i) => Math.round((start + i * step) * 1e4) / 1e4)
}

/** finals.py plan_batches: a performance's 77-frame batches, carrying 5 (72 new each after the first). */
export const batchCount = (n: number): number => (n <= 77 ? 1 : 1 + Math.ceil((n - 77) / 72))

/** D226 (RS8, Q22): a block is the scene's geometry — scenery like a set, in the plate's passes, never a layer; a block held in a hand
 *  (D129) moves with its figure and stays an actor. */
const actorKind = (o: StageObject) => o.kind === 'mannequin' || o.kind === 'mesh' || o.kind === 'plane' || (o.kind === 'prop' && !!o.parent_joint)

// ---- D239: groups — a thing parented to another moves with it (the stage's `parent`), and a group is drawn as one object --------------
/** The top of a thing's group: up its parents while they are not a figure (a figure is performed by its own model: what hangs on it — a held
 *  prop, D129, or anything parented to it — stays a layer of its own and moves with it). */
const byIdOf = new WeakMap<StageDoc['objects'], Map<string, StageObject>>()            // one index per scene sample (every pass asks per object)
const indexOf = (doc: StageDoc): Map<string, StageObject> => {
  let by = byIdOf.get(doc.objects)
  if (!by) { by = new Map(doc.objects.map((x) => [x.id, x])); byIdOf.set(doc.objects, by) }
  return by
}
export function groupRoot(doc: StageDoc, o: StageObject): StageObject {
  const by = indexOf(doc)
  let r = o.id.includes('~r') && !isSceneryId(o.id) ? by.get(o.id.split('~')[0]) ?? o : o                // D276: a Repeat's copy is drawn with the thing it copies
  for (let n = 0; n < 64; n++) {                                                                    // parents never cycle (stages.py); a bound
    const p = r.parent ? by.get(r.parent) : undefined
    if (!p || p.kind === 'mannequin') return r
    r = p
  }
  return r
}
/** D239: a group's own layer — its top is a figure, a 3D model, an image plane or a thing hanging on a figure; otherwise (its top a set or a
 *  block) the group is scenery and the plate draws it whole (D226). */
const ownsLayer = (doc: StageDoc, o: StageObject): boolean => {
  if (o.kind === 'mannequin') return true
  if (groupRoot(doc, o) !== o) return false
  const p = o.parent ? indexOf(doc).get(o.parent) : undefined
  return actorKind(o) || p?.kind === 'mannequin'
}
/** D239: the things drawn in a layer's passes — its top and everything of its group (lights aside: they light every layer). */
export function groupOf(doc: StageDoc, root: StageObject): string[] {
  if (root.kind === 'mannequin') return [root.id]
  return doc.objects.filter((x) => x.kind !== 'light' && x.kind !== 'mannequin' && groupRoot(doc, x).id === root.id).map((x) => x.id)
}
/** D239: how a thing is drawn in a final — its own layer, in a group's layer (its top's), or on the plate (scenery). */
export function inFinal(doc: StageDoc, o: StageObject): { how: 'layer' | 'group' | 'plate'; root: StageObject } {
  const root = groupRoot(doc, o)
  if (ownsLayer(doc, root)) return { how: root.id === o.id ? 'layer' : 'group', root }
  return { how: 'plate', root }
}
/** A thing drawn in some layer of its own group (not on the plate): out of the plate's passes and of every other layer's. */
const inLayer = (doc: StageDoc, o: StageObject): boolean => o.kind !== 'light' && !isSceneryId(o.id) && ownsLayer(doc, groupRoot(doc, o))
const isActor = (o: StageObject, doc: StageDoc) => o.visible && !isSceneryId(o.id) && ownsLayer(doc, o)   // PW3 (D275): a place's pieces are its background: on the plate
/** K7a: what a view layer renders — its visible objects but its lights (the lights light every layer). */
const rendersIn = (o: StageObject) => o.visible && o.kind !== 'light'
/** SC3e (D120): a stage with a visible picture set — its plate is that picture through the relief, not a Klein still (finals.py picture_plate). */
export const hasPictureSet = (doc: StageDoc): boolean => doc.objects.some((o) => o.kind === 'set' && o.preset === 'image' && o.visible && !!o.plate_asset_id)
/** CW7 (04 §5): a stage with a visible built set skinned from its picture — its plate is the set rendered (finals.py built_plate). */
export const hasBuiltSet = (doc: StageDoc): boolean => doc.objects.some((o) => o.kind === 'set' && o.preset === 'built' && o.visible && !!o.place_set?.faces.some((f) => f.texture_asset_id))
/** SC3e: the final's plate is a picture set's picture, or (CW7) a built set rendered — Stage renders it, no job (the server decided when
 *  the final was made). */
export const picturePlated = (f: Final): boolean => f.layers.some((l) => l.id === 'plate' && (l.method === 'picture' || l.method === 'set'))
export const builtPlated = (f: Final): boolean => f.layers.some((l) => l.id === 'plate' && l.method === 'set')

// ---- CA3 (D130): the plate's method by the camera's travel ----------------------------------------------------------------------
type V3 = number[]
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const norm = (v: V3) => Math.hypot(v[0], v[1], v[2])
const degrees = (a: V3, b: V3) => Math.acos(Math.min(1, Math.max(-1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / ((norm(a) * norm(b)) || 1)))) * 180 / Math.PI

export interface Travel { turn: number; orbit: number; widen: number }
/** How far the camera travels over the final's times against its first frame: the most its view turns (degrees), the most its place swings
 *  about the first frame's target (degrees: an orbit, a truck), and how much more it sees (its distance to the target over its focal length). */
export function cameraTravel(doc: StageDoc, camId: string, times: number[]): Travel {
  const cams = times.map((t) => sampleDoc(doc, t).cameras.find((c) => c.id === camId)).filter((c) => !!c)
  const c0 = cams[0]
  if (!c0) return { turn: 0, orbit: 0, widen: 1 }
  const view0 = sub(c0.target, c0.pos), arm0 = sub(c0.pos, c0.target)
  const seen0 = norm(view0) / Math.max(1, c0.focal_mm)
  let turn = 0, orbit = 0, widen = 1
  for (const c of cams) {
    turn = Math.max(turn, degrees(view0, sub(c.target, c.pos)))
    orbit = Math.max(orbit, degrees(arm0, sub(c.pos, c0.target)))
    widen = Math.max(widen, norm(sub(c.target, c.pos)) / Math.max(1, c.focal_mm) / (seen0 || 1))
  }
  return { turn, orbit, widen }
}

/** finals.py PLATE_PATH_MAX: LTX-2.3's longest clip — a longer plate is projected. */
export const PLATE_PATH_MAX = 257
/** D130: a camera that turns or swings more than this, or sees this much more, shows what the plate's still never saw. */
export const LARGE_MOVE = { degrees: 12, widen: 1.15 }
export type PlateMethod = 'projected' | 'filled' | 'generated'
export interface PlateChoice { method: PlateMethod; why: string }
/** D135 (PF1, D133's E35d): a large move's plate is projected and filled — the still projected along the path, what it never saw filled
 *  by Klein at keyframes Stage places (it stays on the set); a small move's is projected (cheap and exact). D130's generated plate
 *  (CA3) stays on the plate's row: it draws the unseen but drifts against the set. */
export function plateChoice(travel: Travel): PlateChoice {
  const turn = Math.round(Math.max(travel.turn, travel.orbit)), more = Math.round((travel.widen - 1) * 100)
  const large = turn > LARGE_MOVE.degrees || travel.widen > LARGE_MOVE.widen
  const move = turn > LARGE_MOVE.degrees ? `the camera turns ${turn}°` : travel.widen > LARGE_MOVE.widen ? `the camera sees ${more}% more` : 'the camera moves little'
  return large ? { method: 'filled', why: move } : { method: 'projected', why: move }
}


/** W40: the frames a final covers — its shot version's own range (the shot header's) when it has one, else the stage's. */
export function shotRange(doc: StageDoc, shot: { shot_id?: string | null; version?: string | null } | null | undefined): { start: number; end: number } {
  const s = shot?.shot_id ? useStory.getState().shots.find((x) => x.id === shot.shot_id) : null
  const v = s?.versions.find((x) => x.id === (shot?.version ?? s.current))
  const r = (v as { range?: { start: number; end: number } | null } | undefined)?.range
  return r ? { start: r.start, end: r.end } : { start: doc.range.start, end: doc.range.end }
}

/** The layers of a scene: the plate (the sets and the blocks, D226), each visible figure, each visible prop (a 3D model, a held block or an image plane), the shadows;
 *  K7a: Main's only — each other view layer with something visible is one layer of its own (its objects alone). */
export function planFinal(doc: StageDoc, rate: Rate, range: { start: number; end: number } = doc.range): FinalPlan {
  doc = expanded(doc)                                                                                // K7b: a scatter's instances are figures
  const sets = doc.objects.filter((o) => o.kind === 'set' && o.visible && inMain(o, doc))
  const layers: PlanLayer[] = [{ id: 'plate', kind: 'plate', name: sets.map((o) => o.name).join(' + ') || 'the set', object_id: null, profile_id: null, version: null }]
  const extras: PlanLayer[] = []
  for (const o of doc.objects.filter((x) => isActor(x, doc) && inMain(x, doc))) {
    const group = groupOf(doc, o).filter((id) => { const x = doc.objects.find((y) => y.id === id); return !!x?.visible && inMain(x, doc) })
    const l: PlanLayer = { id: o.id, kind: o.kind === 'mannequin' ? 'figure' : 'prop', name: o.name, object_id: o.id, profile_id: o.profile_id ?? null, version: o.version ?? null,
      ...(group.length > 1 ? { objects: group } : {}) }                                             // D239: drawn with its group, lit and shadowed as one
    if (onPlate(o)) extras.push(l); else layers.push(l)                                           // D184 (C5): an extra rides on the plate
  }
  for (const v of viewLayersOf(doc)) {                                                              // K7a: the view layers, each its objects alone
    const ids = objectsOf(doc, v.id).filter(rendersIn).map((o) => o.id)
    if (ids.length) layers.push({ id: `view_${v.id}`, kind: 'view', name: v.name, object_id: null, profile_id: null, version: null, objects: ids })
  }
  layers.push({ id: 'shadows', kind: 'shadows', name: 'Shadows', object_id: null, profile_id: null, version: null })
  return { times: framesAt(range.start, range.end, rate), layers, extras }
}

/** The scene with only these actors visible (the sets and the lights stay); K7a: Main's — another view layer's objects are left out. */
function only(d: StageDoc, keep: string[]): StageDoc {
  return { ...d, objects: d.objects.map((o) => ((inLayer(d, o) || (!inMain(o, d) && o.kind !== 'light')) && !keep.includes(o.id) ? { ...o, visible: false } : o)) }   // a light lights every layer; D239: a group's things with their layer
}
/** K7a: these objects alone (and the lights): a view layer's passes, on grey — no set, nothing of the other layers. */
function alone(d: StageDoc, keep: string[]): StageDoc {
  return { ...d, objects: d.objects.map((o) => (!keep.includes(o.id) && o.kind !== 'light' ? { ...o, visible: false } : o)) }
}

/** The renders each layer needs, in order (finals.py LAYER_PASSES); K5d: the plate's sketch too when the scene has strokes (a Scene pass
 *  node reads it as `sketch`). */
export function passesOf(l: PlanLayer, sketched = false): { name: string; kind: 'depth' | 'clay' | 'pose' | 'beauty' | 'sketch'; keep: 'none' | 'self' | 'all' | 'alone' }[] {
  if (l.kind === 'view') return [{ name: 'clay', kind: 'clay', keep: 'alone' }, { name: 'depth', kind: 'depth', keep: 'alone' }, { name: 'pose', kind: 'pose', keep: 'alone' }]   // K7a
  if (l.kind === 'plate') return [{ name: 'depth', kind: 'depth', keep: 'none' }, { name: 'clay', kind: 'clay', keep: 'none' }, ...(sketched ? [{ name: 'sketch', kind: 'sketch' as const, keep: 'none' as const }] : [])]
  if (l.kind === 'shadows') return [{ name: 'clay', kind: 'clay', keep: 'all' }]
  if (l.kind === 'figure') return [{ name: 'pose', kind: 'pose', keep: 'self' }, { name: 'depth', kind: 'depth', keep: 'self' }]
  return [{ name: 'beauty', kind: 'beauty', keep: 'self' }, { name: 'depth', kind: 'depth', keep: 'self' }]
}

export interface MakeOptions { rate: Rate; name: string; shotId?: string | null; shotVersion?: string | null; size?: [number, number]; plate?: PlateMethod | null; onProgress?: (done: number, total: number, what: string) => void
  /** PO1b (D204): the shot's layered build to make again in place (POST …/rebuild) — never a second final. */
  into?: string | null }

/** Render every layer's passes and make the final (no confirm: the command asks; the dev hook and the rig call this). */
export async function makeFinal(opts: MakeOptions): Promise<Final> {
  const s = st()
  if (!s.sequenceRenderer) (await import('./headless')).ensureHeadless()
  const render = st().sequenceRenderer as SequenceRenderer | null
  const cam = s.activeCamera()
  if (!render || !cam) throw new Error(!cam ? 'the stage has no camera' : 'the stage is not ready to render')
  await s.flush()
  const doc = st().current
  if (!doc) throw new Error('no stage open')
  const range = shotRange(doc, { shot_id: opts.shotId, version: opts.shotVersion })   // W40: the shot's frames, not the stage's
  const plan = planFinal(doc, opts.rate, range)
  const [w, h] = opts.size ?? finalSize()
  const plate = opts.plate ?? (plan.extras.length ? 'generated' : hasPictureSet(doc) || hasBuiltSet(doc) ? null : plateChoice(cameraTravel(doc, cam.id, plan.times)).method)   // D184: figures on the plate — generated from the clay, built set or not
  await blocksReady(doc)                                                          // U5: the figures' clip blocks evaluated before a frame is sampled
  const sampled = plan.times.map((t) => { const d = sampleDoc(doc, t); return { cam: d.cameras.find((c) => c.id === cam.id) ?? cam, doc: d, frame: t } })   // K5d: the sketch keyed at each frame
  const depth = (await st().depthRanger?.(sampled, sampleDoc(doc, st().frame))) ?? null   // D167: one range for every depth pass of the final
  const extras = plan.extras.map((l) => l.object_id!)                                               // D184 (C5): on the plate, in its passes and the shadows'
  const actors = [...plan.layers.filter((l) => l.object_id).flatMap((l) => l.objects ?? [l.object_id!]), ...extras]   // D239: a group's every thing
  const todo = plan.layers.flatMap((l) => passesOf(l, hasStrokes(sketchOf(doc))).map((p) => ({ l, p })))
  const uploaded = new Set<string>()
  const layers: Record<string, { passes: Record<string, string[]>; keypoints?: unknown[]; wholebody?: unknown[] }> = {}
  let done = 0
  const total = todo.length * plan.times.length
  const unseen = new Set<string>()                                                // W54: a figure never in the frame gets no layer
  for (const { l, p } of todo) {
    if (unseen.has(l.id)) { done += plan.times.length; continue }
    const keep = p.keep === 'alone' ? l.objects ?? [] : p.keep === 'all' ? actors : p.keep === 'self' ? l.objects ?? [l.object_id!] : l.kind === 'plate' ? extras : []   // D184: the plate carries its extras; K7a: a view layer's own
    const out = await renderPass(render, sampled, keep, w, h, p.kind, doc, uploaded, (n) => opts.onProgress?.(done + n, total, `${l.name} · ${p.name}`), depth, p.keep === 'alone')
    done += plan.times.length
    const entry = layers[l.id] ??= { passes: {} }
    entry.passes[p.name] = out.shas
    if (l.kind === 'figure' && p.kind === 'pose') { entry.keypoints = out.keypoints; entry.wholebody = out.wholebody }   // D163: the window's guide is drawn from them
    if (l.kind === 'figure' && p.kind === 'pose' && neverSeen(out.keypoints as Keypoint[][])) unseen.add(l.id)
  }
  if (unseen.size) useSession.getState().toast(`${plan.layers.filter((l) => unseen.has(l.id)).map((l) => l.name).join(', ')}: never in the frame — no layer`, 'info')
  const made = {
    name: opts.name, stage_id: doc.id, camera_id: cam.id, stage_revision: doc.revision, range, rate: opts.rate, depth,
    size: { w, h }, frames: plan.times.length, shot_id: opts.shotId ?? null, shot_version: opts.shotId ? opts.shotVersion ?? null : null,
    layers: plan.layers.filter((l) => !unseen.has(l.id)).map((l) => ({ id: l.id, kind: l.kind, name: l.name, object_id: l.object_id, profile_id: l.profile_id, version: l.version, method: l.kind === 'plate' ? plate : null,
      passes: layers[l.id].passes, keypoints: (layers[l.id].keypoints ?? null) as never, wholebody: (layers[l.id].wholebody ?? null) as never,
      ...(l.kind === 'plate' ? { extras: plan.extras.map((x) => ({ object_id: x.object_id, profile_id: x.profile_id, version: x.version, name: x.name })) } : {}),   // D184 (C5)
      ...(l.kind === 'figure' ? bodyStamp(doc, l.object_id!, plan.times) : {}) })) }
  if (opts.into) return (await unwrap(http.POST('/finals/{fid}/rebuild', { params: { path: { fid: opts.into } }, body: made }))).final
  return unwrap(http.POST('/finals', { body: made }))
}

/** W54: a figure's pose keypoints show it on no frame (no point in front of the camera and inside the frame). */
export const neverSeen = (frames: Keypoint[][]): boolean => frames.every((k) => !k.some((p) => p[2] > 0))

/** One pass of a layer over the final's frames — rendered with only `keep`'s actors, each frame uploaded once (by its hash). */
async function renderPass(render: SequenceRenderer, sampled: { cam: NonNullable<StageDoc['cameras'][number]>; doc: StageDoc }[], keep: string[], w: number, h: number,
                          kind: 'depth' | 'clay' | 'pose' | 'beauty' | 'sketch', doc: StageDoc, uploaded: Set<string>, onProgress?: (n: number) => void,
                          depth?: { near: number; far: number } | null, solo = false): Promise<{ shas: string[]; keypoints: unknown[]; wholebody: unknown[] }> {
  const frames = sampled.map((f) => ({ cam: f.cam, doc: solo ? alone(f.doc, keep) : only(f.doc, keep), ...(kind === 'sketch' ? { frame: (f as { frame?: number }).frame } : {}) }))   // K5d: the key that holds at each frame; K7a: a view layer alone
  const out = await render(frames, w, h, kind, sampleDoc(doc, st().frame), onProgress, depth)
  const shas: string[] = []
  for (const blob of out.blobs) {
    const sha = await sha256Hex(await blob.arrayBuffer())
    if (!uploaded.has(sha)) { await api.putBlob(sha, blob); uploaded.add(sha) }
    shas.push(sha)
  }
  return { shas, keypoints: out.keypoints.map((perFigure) => perFigure[0] ?? []), wholebody: (out.wholebody ?? []).map((perFigure) => perFigure[0] ?? null) }   // a figure alone: its own
}

// ---- CS3 (proto01_UIcast 06 §2.10, D136 U19): the skeleton changed under a rendered character ------------------------------------------
/** What a figure layer stamps: the figure's own body (Cast's) and, per frame of the final, the body its guide is drawn with (skeleton keys
 *  sampled) as a hash. */
export function bodyStamp(doc: StageDoc, objectId: string, times: number[]): { body: Record<string, unknown> | null; body_hashes: string[] } {
  const own = doc.objects.find((o) => o.id === objectId)?.body ?? null
  return { body: own as Record<string, unknown> | null, body_hashes: times.map((t) => bodyHash(sampleDoc(doc, t).objects.find((o) => o.id === objectId)?.body ?? null)) }
}

/** Whether a final's character layer was drawn with another skeleton than the stage's now: the first frame (its index and Stage time) whose
 *  body differs, and the batch it falls in (finals.py plan_batches: 77 frames, then 72 more each). Null when nothing changed or the layer
 *  stamped nothing (a final made before CS3). */
export function skeletonChange(f: Final, doc: StageDoc, lid: string): { index: number; frame: number; batch: number } | null {
  const l = f.layers.find((x) => x.id === lid)
  if (!l || l.kind !== 'figure' || !l.object_id || l.body_hashes.length !== f.frames || doc.id !== f.stage_id) return null
  const times = framesAt(f.range.start, f.range.end, f.rate as Rate)
  const now = bodyStamp(doc, l.object_id, times).body_hashes
  const index = now.findIndex((h, i) => h !== l.body_hashes[i])
  return index < 0 ? null : { index, frame: times[index], batch: batchOf(index) }
}
/** The batch a frame index of a performance falls in (finals.py plan_batches). */
export const batchOf = (index: number): number => (index < 77 ? 0 : 1 + Math.floor((index - 77) / 72))

/** What a run of a character layer says it queued — D163: performed in its own window (the figure that many times larger there). */
export function performedText(name: string, r: { batches: number; placed: boolean; window?: number | null }, how: string): string {
  const batches = `${r.batches} batch${r.batches === 1 ? '' : 'es'} of Wan Animate ${how}`
  if (r.window) return `${name}: ${batches} in a window of its own — the figure ${r.window < 10 ? r.window.toFixed(1) : Math.round(r.window)}× larger there, pasted back after its matte`
  return `${name}: ${batches}${r.placed ? ' — the reference stands where the figure starts' : ' — the figure is not whole at the start: the reference is centred'}`
}

const OWED_NAME: Record<string, string> = { plate: 'the plate', perform: 'performance', face: 'face pass', lipsync: 'lip-sync' }
/** D164: what an owed run queued, for its toast — "2 performances, 1 face pass after its matte · Tomas: refused, …". */
export function owedRunText(queued: { kind: string; job_id?: string | null }[], refused: { kind: string; layer: string; why: string }[]): string {
  const n = (k: string, after: boolean) => queued.filter((q) => q.kind === k && !q.job_id === after).length
  const parts = (['perform', 'face', 'lipsync'] as const).flatMap((k) => [[k, false], [k, true]] as const).filter(([k, a]) => n(k, a)).map(([k, a]) => {
    const c = n(k, a), word = k === 'perform' ? `performance${c === 1 ? '' : 's'}` : k === 'face' ? `face pass${c === 1 ? '' : 'es'}` : 'lip-sync'
    return `${c} ${word}${a ? ' after its matte' : ''}`
  })
  const refusedText = refused.map((r) => `${OWED_NAME[r.kind] ?? r.kind} of ${r.layer} refused: ${r.why}`)
  return [parts.length ? `Queued: ${parts.join(', ')}` : 'Nothing queued', ...refusedText].join(' · ')
}

/** D163: a character layer's matte against its figure (the server's matte_check) — a short line, or null when it holds. */
export function matteWarning(check: { frames: number; strays: number[] } | null | undefined): string | null {
  if (!check || !check.strays.length) return null
  const first = check.strays[0]
  return `the matte strays from the figure on ${check.strays.length} of ${check.frames} frames (first: ${first})`
}

/** CS3: a character layer's passes drawn again from the stage as it is now (its pose and depth, the figure alone with the set) and sent with
 *  the body they were drawn with; the server encodes a performed layer's guide again. */
async function redrawLayer(f: Final, lid: string): Promise<Final> {
  if (!st().sequenceRenderer) (await import('./headless')).ensureHeadless()
  const render = st().sequenceRenderer as SequenceRenderer | null
  await st().flush()
  const doc = st().current, l = f.layers.find((x) => x.id === lid)
  const cam = doc?.cameras.find((c) => c.id === f.camera_id)
  if (!render || !doc || doc.id !== f.stage_id || !l?.object_id || !cam) throw new Error("open the final's stage to draw its guide again")
  const times = framesAt(f.range.start, f.range.end, f.rate as Rate)
  await blocksReady(doc)                                                          // U5: the figures' clip blocks evaluated before a frame is sampled
  const sampled = times.map((t) => { const d = sampleDoc(doc, t); return { cam: d.cameras.find((c) => c.id === cam.id) ?? cam, doc: d, frame: t } })
  const uploaded = new Set<string>(), passes: Record<string, string[]> = {}
  let keypoints: unknown[] = [], wholebody: unknown[] = []
  for (const p of passesOf({ id: lid, kind: 'figure', name: l.name, object_id: l.object_id, profile_id: l.profile_id, version: l.version })) {
    const out = await renderPass(render, sampled, [l.object_id], f.size.w, f.size.h, p.kind, doc, uploaded, undefined, (f as { depth?: { near: number; far: number } | null }).depth ?? null)   // D167: the final's own range
    passes[p.name] = out.shas
    if (p.kind === 'pose') { keypoints = out.keypoints; wholebody = out.wholebody }
  }
  return unwrap(http.PUT('/finals/{fid}/layers/{lid}/passes', { params: { path: { fid: f.id, lid } }, body: { passes, keypoints: keypoints as never, wholebody: wholebody as never, ...bodyStamp(doc, l.object_id, times) } }))
}

/** *Apply from a frame…*: the skeleton keys that keep every frame before `frame` as the layer was drawn — the figure's keys that took
 *  Cast's body before it now hold the old one (the layer's), and a key at the range's start holds it where none did — and from `frame` on
 *  Cast's skeleton. */
export function keysFrom(doc: StageDoc, objectId: string, old: StageObject['body'], frame: number): SkeletonKey[] {
  const ks = keyframesOf(doc).skeleton?.[objectId] ?? []
  let out: SkeletonKey[] = ks.map((x) => (x.frame < frame && x.body === null ? { ...x, body: old } : x))
  if (!out.some((x) => x.frame <= doc.range.start)) out = withKey(out, { frame: doc.range.start, transition: 0, body: old })
  return withKey(out, { frame, transition: 0, body: null })                    // replaces a key already at the frame
}

// ---- PS5b: the plate --------------------------------------------------------------------------------------------------------------
/** Queue the plate's still: the bare set's lit clay at the first frame through a Klein Stage shot, with the Shot tab's prompt and references
 *  (O4: in a scene, the scene's first plate leads them — `scene_plate`). */
export async function makePlate(f: Final): Promise<{ scene_plate?: string | null }> {
  const shot = st().shot
  return unwrap(http.POST('/finals/{fid}/plate', { params: { path: { fid: f.id } }, body: { prompt_text: shot.prompt_text, refs: shot.refs.map((r) => ({ asset_id: r.asset_id, note: r.note ?? null })) as never, seed: 0,
    model_id: shot.model_id, te_id: stillTe(shot, st().stillModel()) ?? null } }))   // D186: the Still's card — the plate is a still of the scene; RS6j its encoder
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('the plate still did not load'))
    img.src = url
  })
}

/** Project the plate's still along the final's camera path (Stage: the still cast from the first frame's camera onto the set) and store the
 *  frames as the plate layer's own. The stage must be the final's, open. */
export async function projectPlate(f: Final, onProgress?: (done: number, total: number) => void): Promise<Final> {
  const plate = f.layers.find((l) => l.id === 'plate')
  const doc = st().current
  if (!plate?.still_asset_id) throw new Error('the plate has no still yet')
  if (!doc || doc.id !== f.stage_id) throw new Error('open the final\'s stage to project its plate')
  if (!st().plateProjector) (await import('./headless')).ensureHeadless()
  const project = st().plateProjector
  if (!project) throw new Error('the stage is not ready to render')
  const img = await loadImage(api.assetUrl(plate.still_asset_id))
  const times = framesAt(f.range.start, f.range.end, f.rate as Rate)
  const camOf = (d: StageDoc) => d.cameras.find((c) => c.id === f.camera_id) ?? d.cameras[0]
  await blocksReady(doc)                                                          // U5: the figures' clip blocks evaluated before a frame is sampled
  const frames = times.map((t) => { const d = sampleDoc(doc, t); return { cam: camOf(d), doc: only(d, []) } })
  const blobs = await project(frames, f.size.w, f.size.h, img, frames[0].cam, img.naturalWidth / img.naturalHeight, sampleDoc(doc, st().frame), onProgress)
  return storePlate(f, blobs)
}

/** SC3e (D120): the plate from the picture — the picture set's relief, textured with its (clean) picture and the picture behind it,
 *  through each frame's camera with every actor hidden (Stage's beauty pass): the place itself, moving as the camera moves. No Klein
 *  still, no GPU job; the server stamps the set's picture as the plate's still. The stage must be the final's, open. */
export async function picturePlate(f: Final, onProgress?: (done: number, total: number) => void): Promise<Final> {
  const doc = st().current
  if (!doc || doc.id !== f.stage_id) throw new Error('open the final\'s stage to render its plate')
  if (!hasPictureSet(doc) && !hasBuiltSet(doc)) throw new Error('the stage has no picture set or built set any more')
  if (!st().sequenceRenderer) (await import('./headless')).ensureHeadless()
  const render = st().sequenceRenderer
  if (!render) throw new Error('the stage is not ready to render')
  const times = framesAt(f.range.start, f.range.end, f.rate as Rate)
  const camOf = (d: StageDoc) => d.cameras.find((c) => c.id === f.camera_id) ?? d.cameras[0]
  await blocksReady(doc)                                                          // U5: the figures' clip blocks evaluated before a frame is sampled
  const frames = times.map((t) => { const d = sampleDoc(doc, t); return { cam: camOf(d), doc: only(d, []), frame: t } })
  const out = await render(frames, f.size.w, f.size.h, 'beauty', sampleDoc(doc, st().frame), onProgress)
  return storePlate(f, out.blobs)
}

/** The plate's frames uploaded (each once, by its hash) and stored as the layer's own; the layer is done. */
async function storePlate(f: Final, blobs: Blob[]): Promise<Final> {
  const shas: string[] = []
  const uploaded = new Set<string>()
  for (const blob of blobs) {
    const sha = await sha256Hex(await blob.arrayBuffer())
    if (!uploaded.has(sha)) { await api.putBlob(sha, blob); uploaded.add(sha) }
    shas.push(sha)
  }
  return unwrap(http.PUT('/finals/{fid}/layers/{lid}/frames', { params: { path: { fid: f.id, lid: 'plate' } }, body: { frames: shas } }))
}

/** The layers' size: the pose-driven model's short side on the model's grid at the project's aspect (Draft first, D18), else the clip
 *  size. V81: it was the model's own 832×480 whatever the project — a 9:16 project's final came out landscape, and 16:9 showed ≈ 2.5 %
 *  more picture than the viewport, the Stage shot and the guide (which follow the project); 848×480 ran on the CN rig (2026-10-15),
 *  480×848 on the V81 rig (2026-10-27). */
export function finalSize(): [number, number] {
  const a = useSession.getState().capabilities?.stage?.animate
  if (!a?.size?.length) return st().guideSize() as [number, number]
  const [mw, mh] = a.size as [number, number]
  const cur = st().current
  const aspect = cur ? cur.size.w / Math.max(1, cur.size.h) : mw / mh
  const short = Math.min(mw, mh)
  const snap = (v: number) => Math.max(16, Math.round(v / 16) * 16)
  return aspect >= 1 ? [snap(short * aspect), short] : [short, snap(short / aspect)]
}

// ---- the finals of the open stage -------------------------------------------------------------------------------------------------
interface FinalsState {
  finals: Final[]
  making: { done: number; total: number; what: string } | null
  projecting: string | null                                  // PS5b: the final whose plate Stage is projecting (SC3e: or rendering from the picture)
  awaiting: Record<string, { was: string | null; since: number; field: 'assembled_at' | 'clip_id' }>   // PS5e / AE1: a job's result awaited: the field's value before (the poll runs till it moves)
  compositions: Record<string, Composition | null>                     // AE1: per assembled final, its composition (null: none yet)
  load: () => Promise<void>
  /** AE1: write the composition from the layers and the assembly (again: the edits dropped, after a confirm). */
  compose: (id: string) => Promise<void>
  /** RS6a (D197, PG12): a final made from the shot version's take (a One pass, image-to-video or Speaking clip), its composition made and
   *  opened — every shot reaches Final, not only a Layered one. */
  fromTake: (shotId: string, version: string) => Promise<void>
  /** RS6h (A28 · A29): the plate's path and Fills settings, kept on the plate layer (the next generated plate and Fill run them). */
  setPlateRun: (id: string, run: PlateRunSettings) => Promise<void>
  /** AE5: the finished shot's render settings and output modules (the next render uses them). */
  setRender: (id: string, patch: Partial<RenderSettings>) => Promise<void>
  /** AP1: the composition at Animate's Final level. */
  openFinal: (id: string) => void
  /** AE1: render the composition into the finished shot (effectcraft-cli on the CPU) — the final's clip. */
  render: (id: string) => Promise<void>
  make: (rate?: Rate) => Promise<Final | null>
  remove: (id: string) => Promise<void>
  plate: (id: string) => Promise<void>
  project: (id: string) => Promise<void>
  /** CA3 (D130) / PF1 (D135): the plate projected, projected and filled, or generated along the path (a still already made is kept). */
  setPlateMethod: (id: string, method: PlateMethod) => Promise<void>
  /** PF1 (Q29): the filled plate's in-between heal on or off. */
  setPlateHeal: (id: string, heal: boolean) => Promise<void>
  /** PF1: the final whose plate Stage is filling, and what it is doing. */
  filling: { id: string; what: string } | null
  /** PF1: one step of filling the plate (the poll drives it). */
  fill: (id: string) => Promise<void>
  /** PS5c: perform a character layer (Wan Animate in chained batches); a seed given is a re-take. */
  /** RS6d (A31): a character layer's performance form, its draft until the run sends it (keyed fid:layer). */
  performDraft: Record<string, { settings: PerformSettings; seed: number | null }>
  setPerformDraft: (id: string, layer: string, d: { settings: PerformSettings; seed: number | null }) => void
  perform: (id: string, layer: string, seed?: number, opts?: { fromBatch?: number; stage?: boolean }) => Promise<void>
  /** CS3 (proto01_UIcast 06 §2.10): *the skeleton changed* — the layer's guide drawn again with the stage's skeleton now, then the whole
   *  layer performed again (its seed kept). */
  skeletonRerender: (id: string, layer: string) => Promise<void>
  /** CS3: *Apply from a frame…* — skeleton keys keep every frame before `frame` as the layer was drawn and take Cast's skeleton from it; the
   *  guide drawn again; the layer performed again from the batch the first changed frame falls in (the batches before it kept). */
  skeletonFrom: (id: string, layer: string, frame: number) => Promise<void>
  /** CA4: each final's batch plan (its states and costs), loaded with the finals. */
  plans: Record<string, BatchPlan>
  /** D164: each final's owed work (GET /finals/{fid}/owed) — the plate, the performances and the face work, with their costs. */
  owed: Record<string, FinalOwed>
  loadOwed: (id: string) => Promise<FinalOwed | null>
  /** D164: *Perform the owed layers ▶* — the plate first (Stage renders a picture plate here), then the server queues the rest in turn. */
  performOwed: (id: string) => Promise<void>
  loadPlan: (id: string) => Promise<void>
  /** CA4: every character layer not performed yet, staged in the queue (Run staged releases them — an overnight start). */
  stagePerformances: (id: string) => Promise<void>
  /** PS5d: matte a performed character layer again (SAM 3 on its frames; it runs by itself after the last batch). */
  matte: (id: string, layer: string, settings?: { text?: string; threshold?: number; stray_cover?: number; stray_ratio?: number }) => Promise<void>
  /** PS5e: composite the layers into the shot (a CPU job) — the clip lands on the final. */
  assemble: (id: string) => Promise<void>
  /** PS5e: the assembled shot in Animate's player. */
  play: (id: string) => void
  /** Watch the finals with work under way: reload them, and project a plate whose still has landed (once). */
  tick: () => Promise<void>
}

const busy = (f: Final) => f.layers.some((l) => l.status === 'queued' || l.status === 'running') || assembling(f.id) || rendering(f.id)
/** AE1: the final's render job (comp_render) is queued or running. */
export const rendering = (fid: string): boolean => Object.values(useSession.getState().jobs).some((j) => j.kind === 'comp_render' && j.origin?.ref === fid && (j.status === 'queued' || j.status === 'running'))
/** PS5e: the final's assembly job is queued or running (the session's jobs, by their origin). */
export const assembling = (fid: string): boolean => Object.values(useSession.getState().jobs).some((j) => j.kind === 'assemble_final' && j.origin?.ref === fid && (j.status === 'queued' || j.status === 'running'))
/** PS5e: every layer made — the plate projected, each character performed and matted. */
export const readyToAssemble = (f: Final): boolean => f.layers.every((l) => (l.kind === 'plate' || l.kind === 'figure' ? l.status === 'done' && l.frames_done === f.frames : true))
const replace = (list: Final[], f: Final) => list.map((x) => (x.id === f.id ? f : x))
/** U0 (F41): a stage's newest final, by its creation time — the list is newest first from the server and a new final is prepended, so
 *  `.at(-1)` was the oldest (the walkthrough's foot performed and assembled Final 1 while Final 2 was the one being made). */
export function newestFinal(finals: Final[], stageId: string | null | undefined, shotId?: string | null): Final | undefined {
  let best: Final | undefined
  for (const f of finals) if (f.stage_id === stageId && ofShot(f, shotId) && (!best || f.created_at > best.created_at)) best = f
  return best
}
/** PO1c (D205): the shot's Post and its older finals — the Post is the newest final made for the version in use (or for none) that has a
 *  composition, else the newest such final; every other final of the shot (made before PO1 kept one per shot, or for a retired version)
 *  is *older*, newest first. */
export function postOf<F extends Pick<Final, 'id' | 'shot_id' | 'shot_version' | 'created_at'>>(finals: F[], compositions: Record<string, unknown>, shotId: string, versionId: string | null | undefined): { post: F | null; older: F[] } {
  const mine = finals.filter((f) => f.shot_id === shotId).sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0))
  const here = mine.filter((f) => !f.shot_version || f.shot_version === versionId)
  const post = here.find((f) => !!compositions[f.id]) ?? here[0] ?? null
  return { post, older: mine.filter((f) => f !== post) }
}
/** W53: a final of the open shot — in a shared scene (coverage) a stage holds every shot's finals; one made for no shot counts for each. */
export const ofShot = (f: Pick<Final, 'shot_id'>, shotId?: string | null): boolean => !shotId || !f.shot_id || f.shot_id === shotId
/** W53: the shot Shots has open (Performance and Final work for it), else null. */
export const openShotId = (): string | null => useStory.getState().shotId

export const useFinals = create<FinalsState>((set, get) => ({
  finals: [], making: null, projecting: null, filling: null, awaiting: {}, compositions: {},
  setRender: async (id, patch) => {
    const f = get().finals.find((x) => x.id === id)
    if (!f) return
    const body = { ...f.render, ...patch }
    set({ finals: get().finals.map((x) => (x.id === id ? { ...x, render: body } : x)) })                // at once; the server's answer follows
    try {
      const next = await unwrap(http.PUT('/finals/{fid}/render', { params: { path: { fid: id } }, body }))
      set({ finals: get().finals.map((x) => (x.id === id ? next : x)) })
    } catch (e) { useSession.getState().toast(`Render settings: ${String((e as ApiError).detail ?? e)}`) }
  },
  compose: async (id) => {
    const f = get().finals.find((x) => x.id === id)
    if (!f) return
    const have = get().compositions[id]
    if (have) {
      const ok = await askConfirm({ title: 'Make the composition again?', okLabel: 'Make it again',
        text: `${f.name}: the composition is written afresh from the layers and the assembly — its ${have.revision} edit${have.revision === 1 ? '' : 's'} ${have.revision === 1 ? 'is' : 'are'} dropped.` })
      if (!ok) return
    }
    try {
      const c = await unwrap(http.POST('/finals/{fid}/composition', { params: { path: { fid: id } } }))
      set({ compositions: { ...get().compositions, [id]: c } })
      const inFinal = useSession.getState().ui.suite === 'final'                       // W48: in Final it opens there; elsewhere the toast leads to it
      if (inFinal || useComposition.getState().finalId === id) void (useComposition.getState().finalId === id ? useComposition.getState().reload() : useComposition.getState().open(id))
      useSession.getState().toast(`${f.name}: the composition is ready (${c.layers.length} layers)${inFinal ? '' : ' — Open in Post to finish it'}`, 'success',
        inFinal ? undefined : { label: 'Open in Post ▸', run: () => get().openFinal(id) })
    } catch (e) { useSession.getState().toast(`Make the composition: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error') }
  },
  openFinal: (id) => {                                                       // D121 → PO0 (D204): the final suite is the Post layer, on the final's shot
    void useComposition.getState().open(id)
    const shot = get().finals.find((f) => f.id === id)?.shot_id
    if (shot) void import('../../ui2/post/postStore').then((m) => m.openPost(shot)); else navigate({ suite: 'final' })
  },
  setPlateRun: async (id, run) => {
    try { const f = await unwrap(http.PUT('/finals/{fid}/plate/run', { params: { path: { fid: id } }, body: run })); set({ finals: replace(get().finals, f) }) }
    catch (e) { useSession.getState().toast(`The plate's settings: ${(e as ApiError).detail ?? e}`, 'error') }
  },
  fromTake: async (shotId, version) => {
    try {
      const f = await unwrap(http.POST('/finals/from-take', { body: { shot_id: shotId, version } }))
      set({ finals: [f, ...get().finals.filter((x) => x.id !== f.id)] })
      const c = await unwrap(http.POST('/finals/{fid}/composition', { params: { path: { fid: f.id } } }))
      set({ compositions: { ...get().compositions, [f.id]: c } })
      await useComposition.getState().open(f.id)
      useSession.getState().toast(`${f.name}: the take is the composition's footage`, 'success')
    } catch (e) { useSession.getState().toast(`Compose the take: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error') }
  },
  render: async (id) => {
    const f = get().finals.find((x) => x.id === id)
    if (!f) return
    try {
      // AE4e: a processing layer whose layers below changed since it was rendered would freeze the old picture into the shot — ask first
      let stale: string[] = []
      try {
        const c = await unwrap(http.GET('/finals/{fid}/composition', { params: { path: { fid: id } } }))
        stale = Object.entries((c as { processing_stale?: Record<string, boolean> } | null)?.processing_stale ?? {}).filter(([, v]) => v).map(([k]) => k)
      } catch { stale = [] }
      if (stale.length) {
        const ok = await askConfirm({ title: `${f.name}: ${stale.length} processing layer${stale.length === 1 ? ' is' : 's are'} stale — render anyway?`,
          text: 'A layer below changed since it was rendered. Process it again first (its row in Final · Passes), or render the shot as it is.', okLabel: 'Render anyway' })
        if (!ok) return
      }
      await unwrap(http.POST('/finals/{fid}/composition/render', { params: { path: { fid: id } } }))
      set({ awaiting: { ...get().awaiting, [id]: { was: f.clip_id ?? null, since: Date.now(), field: 'clip_id' } } })
      useSession.getState().toast(`${f.name}: rendering the finished shot (effectcraft-cli on the CPU; the Dock shows the frames) — it becomes the final's clip`, 'info')
    } catch (e) { useSession.getState().toast(`Render the finished shot: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error') }
  },
  plate: async (id) => {
    const f = get().finals.find((x) => x.id === id)
    if (!f) return
    if (picturePlated(f)) {                                                    // SC3e: Stage renders it here, in seconds
      if (get().projecting) return
      set({ projecting: id })
      try {
        const next = await picturePlate(f)
        set({ finals: replace(get().finals, next) })
        useSession.getState().toast(`${f.name}: ${builtPlated(f) ? `the plate is the built set — ${next.frames} frames through its faces` : `the plate is the picture — ${next.frames} frames through its relief`}`, 'success')
      } catch (e) { useSession.getState().toast(`Render the plate: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error') }
      finally { set({ projecting: null }) }
      return
    }
    try {
      const r = await makePlate(f)
      useSession.getState().toast(`${f.name}: the plate is queued (a Klein Stage shot of the bare set${r.scene_plate ? ", the scene's first plate leading its references" : ''}) — ${f.layers.some((l) => l.id === 'plate' && l.method === 'generated')
        ? 'then generated along the camera path from it (LTX-2.3 on the bare set\'s depth)' : 'Stage projects it along the camera path when it lands'}`, 'info')
      await get().load()
    } catch (e) { useSession.getState().toast(`Make the plate: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error') }
  },
  skeletonRerender: async (id, layer) => {
    const f = get().finals.find((x) => x.id === id), l = f?.layers.find((x) => x.id === layer)
    if (!f || !l) return
    try {
      const f2 = await redrawLayer(f, layer)
      set({ finals: replace(get().finals, f2) })
      if (l.batches.length) await get().perform(id, layer, l.seed)
      else useSession.getState().toast(`${l.name}: the guide drawn again with the new skeleton — Perform when ready`, 'info')
    } catch (e) { useSession.getState().toast(`${l.name}: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error') }
  },
  skeletonFrom: async (id, layer, frame) => {
    const f = get().finals.find((x) => x.id === id), l = f?.layers.find((x) => x.id === layer)
    const doc = st().current
    if (!f || !l?.object_id || !doc) return
    try {
      st().setSkeletonKeys(l.object_id, keysFrom(doc, l.object_id, (l.body ?? null) as StageObject['body'], frame), 'apply the skeleton from a frame')
      const f2 = await redrawLayer(f, layer)
      set({ finals: replace(get().finals, f2) })
      const after = f2.layers.find((x) => x.id === layer)!.body_hashes
      const first = after.findIndex((h, i) => h !== l.body_hashes[i])
      if (first < 0) { useSession.getState().toast(`${l.name}: the frames are as they were — nothing to perform again`, 'info'); return }
      const k = batchOf(first)
      if (!l.batches.length) useSession.getState().toast(`${l.name}: the guide drawn again from frame ${frame} — Perform when ready`, 'info')
      else await get().perform(id, layer, l.seed, k ? { fromBatch: k } : undefined)
    } catch (e) { useSession.getState().toast(`${l.name}: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error') }
  },
  performDraft: {},
  setPerformDraft: (id, layer, d) => set({ performDraft: { ...get().performDraft, [`${id}:${layer}`]: d } }),
  perform: async (id, layer, seed, opts) => {
    const f = get().finals.find((x) => x.id === id)
    const l = f?.layers.find((x) => x.id === layer)
    if (!f || !l) return
    const draft = get().performDraft[`${id}:${layer}`]                                // RS6d (A31): the form's settings, kept on the layer as it runs
    try {
      const r = await unwrap(http.POST('/finals/{fid}/layers/{lid}/run', { params: { path: { fid: id, lid: layer } },
        body: { seed: seed ?? draft?.seed ?? null, from_batch: opts?.fromBatch ?? 0, stage: !!opts?.stage, ...(draft ? { settings: draft.settings } : {}) } }))
      if (draft) { const { [`${id}:${layer}`]: _gone, ...rest } = get().performDraft; set({ performDraft: rest }) }
      const how = opts?.stage ? 'staged' : 'queued'
      useSession.getState().toast(opts?.fromBatch ? `${l.name}: from batch ${opts.fromBatch + 1} of ${r.batches} again with a new seed — ${how}` : performedText(l.name, r, how), 'info')
      ranOn(adjustKey.perform(id, layer))                                             // JF4 (review J13): remembered once it ran, not by the click
      await get().load()
      void get().loadPlan(id)
    } catch (e) { useSession.getState().toast(`Perform ${l.name}: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error') }
  },
  plans: {},
  owed: {},
  loadOwed: async (id) => {
    try { const o = await unwrap(http.GET('/finals/{fid}/owed', { params: { path: { fid: id } } })); set({ owed: { ...get().owed, [id]: o } }); return o } catch { return null }   // advice
  },
  performOwed: async (id) => {
    const o = get().owed[id] ?? await get().loadOwed(id)
    if (!o) return
    if (o.items.some((x) => x.kind === 'plate' && x.queue)) await get().plate(id)
    try {
      const r = await unwrap(http.POST('/finals/{fid}/owed', { params: { path: { fid: id } } }))
      set({ owed: { ...get().owed, [id]: r.owed } })
      if (r.queued.length || r.refused.length) useSession.getState().toast(owedRunText(r.queued, r.refused), r.refused.length ? 'error' : 'info')
      await get().load()
      void get().loadPlan(id)
    } catch (e) { useSession.getState().toast(`Perform the owed layers: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error') }
  },
  loadPlan: async (id) => {
    try { const p = await unwrap(http.GET('/finals/{fid}/plan', { params: { path: { fid: id } } })); set({ plans: { ...get().plans, [id]: p } }) } catch { /* a plan is advice */ }
  },
  stagePerformances: async (id) => {
    const f = get().finals.find((x) => x.id === id)
    if (!f) return
    const todo = f.layers.filter((l) => l.kind === 'figure' && !l.batches.length)
    for (const l of todo) await get().perform(id, l.id, undefined, { stage: true })
    if (todo.length) useSession.getState().toast(`${todo.length} performance${todo.length === 1 ? '' : 's'} staged — the queue's Run staged starts them`, 'info')
  },
  matte: async (id, layer, settings) => {
    try { await unwrap(http.POST('/finals/{fid}/layers/{lid}/matte', { params: { path: { fid: id, lid: layer } }, body: settings ?? {} })); await get().load() }   // RS6g: the form's, else the layer's
    catch (e) { useSession.getState().toast(`Matte: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error') }
  },
  assemble: async (id) => {
    const f = get().finals.find((x) => x.id === id)
    if (!f) return
    try {
      await unwrap(http.POST('/finals/{fid}/assemble', { params: { path: { fid: id } } }))
      set({ awaiting: { ...get().awaiting, [id]: { was: f.assembled_at ?? null, since: Date.now(), field: 'assembled_at' } } })
      useSession.getState().toast(`${f.name}: assembling the layers into the shot (the CPU; the Dock shows the frames)`, 'info')
    } catch (e) { useSession.getState().toast(`Assemble: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error') }
  },
  play: (id) => {
    const clip = get().finals.find((x) => x.id === id)?.clip_id
    if (!clip) return
    void import('../animate/animateStore').then(async (m) => {
      navigate({ suite: 'animate' })
      const an = m.useAnimate.getState()
      await an.loadClips(); an.select(clip)
    })
  },
  setPlateMethod: async (id, method) => {
    const f = get().finals.find((x) => x.id === id)
    if (!f) return
    try {
      const next = await unwrap(http.PUT('/finals/{fid}/layers/plate/method', { params: { path: { fid: id } }, body: { method, prompt_text: st().shot.prompt_text } }))
      set({ finals: replace(get().finals, next) })
      const p = next.layers.find((l) => l.id === 'plate')
      useSession.getState().toast(method === 'generated'
        ? `${f.name}: the plate is generated along the path${p?.status === 'queued' ? ' — its clip is queued (LTX-2.3 from the still on the bare set\'s depth)' : ' — Make the plate starts it'}`
        : method === 'filled' ? `${f.name}: the plate is projected and filled${p?.still_asset_id ? ' — Stage places its keyframes and Klein fills what the still never saw' : ' — Make the plate starts it'}`
        : `${f.name}: the plate is projected${p?.still_asset_id ? ' — Stage projects the still along the camera path' : ''}`, 'info')
    } catch (e) { useSession.getState().toast(`The plate's method: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error') }
  },
  setPlateHeal: async (id, heal) => {
    try {
      const next = await unwrap(http.PUT('/finals/{fid}/layers/plate/heal', { params: { path: { fid: id } }, body: { heal } }))
      set({ finals: replace(get().finals, next) })
      useSession.getState().toast(heal ? 'The frames between keyframes are healed the next time the plate is filled (a few small Fills more)' : 'No heal: the frames between keyframes as projected', 'info')
    } catch (e) { useSession.getState().toast(`Heal: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error') }
  },
  fill: async (id) => {
    const f = get().finals.find((x) => x.id === id)
    const doc = st().current
    if (!f || !doc || doc.id !== f.stage_id || get().projecting || get().filling) return
    set({ filling: { id, what: 'starting' } })
    try {
      if (!st().plateProjector) (await import('./headless')).ensureHeadless()
      const camOf = (d: StageDoc) => d.cameras.find((c) => c.id === f.camera_id) ?? d.cameras[0]
      await blocksReady(doc)                                                          // U5: the figures' clip blocks evaluated before a frame is sampled
      const frames = framesAt(f.range.start, f.range.end, f.rate as Rate).map((t) => { const d = sampleDoc(doc, t); return { cam: camOf(d), doc: only(d, []) } })
      const { fillStep } = await import('./fillPlate')
      const r = await fillStep(f, frames, sampleDoc(doc, st().frame), (what) => set({ filling: { id, what } }))
      if (r.step === 'done') {
        set({ finals: replace(get().finals, r.final) })
        useSession.getState().toast(`${f.name}: the plate is projected and filled — ${r.final.frames} frames`, 'success')
      } else if (r.step === 'key') await get().load()
    } catch (e) {
      useSession.getState().toast(`Fill the plate: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error')
    } finally { set({ filling: null }) }
  },
  project: async (id) => {
    const f = get().finals.find((x) => x.id === id)
    if (!f || get().projecting) return
    set({ projecting: id })
    try { const next = await projectPlate(f); set({ finals: replace(get().finals, next) }) }
    catch (e) { useSession.getState().toast(`Project the plate: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error') }
    finally { set({ projecting: null }) }
  },
  tick: async () => {
    if (!get().finals.some(busy) && !Object.keys(get().awaiting).length) return
    await get().load()
    const waiting = Object.fromEntries(Object.entries(get().awaiting).filter(([id, a]) => {   // till the result moves; a failed job stops it after 15 s
      const f = get().finals.find((x) => x.id === id)
      return !!f && (f[a.field] ?? null) === a.was && (assembling(id) || rendering(id) || Date.now() - a.since < 15_000)
    }))
    if (Object.keys(waiting).length !== Object.keys(get().awaiting).length) set({ awaiting: waiting })
    const doc = st().current
    const ready = get().finals.find((f) => f.stage_id === doc?.id && f.layers.some((l) => l.id === 'plate' && l.method === 'projected' && l.status === 'running' && l.still_asset_id && !l.frames_done))
    if (ready && !get().projecting) await get().project(ready.id)
    const filled = get().finals.find((f) => f.stage_id === doc?.id && f.layers.some((l) => l.id === 'plate' && l.method === 'filled' && l.status === 'running' && l.still_asset_id && !l.frames_done))
    if (filled && !get().projecting && !get().filling) await get().fill(filled.id)       // PF1: the next step (or waiting on a keyframe's Fill)
  },
  load: async () => {
    const doc = st().current
    if (!doc) { set({ finals: [] }); return }
    try {
      const finals = (await unwrap(http.GET('/finals', { params: { query: { stage_id: doc.id } } }))).items
      const pairs = await Promise.all(finals.filter((f) => f.assembled_at).map(async (f): Promise<[string, Composition | null]> => {
        try { return [f.id, await unwrap(http.GET('/finals/{fid}/composition', { params: { path: { fid: f.id } } }))] } catch { return [f.id, null] }   // 404: none yet
      }))
      set({ finals, compositions: Object.fromEntries(pairs) })
    } catch { /* the panel shows none */ }
  },
  make: async (rate = 16) => {
    const s = useSession.getState()
    const doc = st().current
    if (!doc || get().making) return null
    const forShot = useMakeFor.getState().animate           // D125 (A1, WB1): made for the For chip's shot version, its takes land there
    const mine = forShot ? get().finals.filter((f) => f.shot_id === forShot.shot_id && (!f.shot_version || f.shot_version === forShot.version) && !f.from_clip)
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0] : undefined     // PO1b (D204): the shot's one layered build — made again in place
    const range = shotRange(doc, forShot)                    // W40: the shot's own frames
    const plan = planFinal(doc, rate, range)
    const figures = plan.layers.filter((l) => l.kind === 'figure').length, props = plan.layers.filter((l) => l.kind === 'prop').length
    const [w, h] = finalSize()
    const picture = hasPictureSet(doc), built = !picture && hasBuiltSet(doc)               // SC3e; CW7: a built set's plate is the set
    const cam = st().activeCamera()
    const extras = plan.extras.length
    const auto = extras ? { method: 'generated' as const, why: `${extras} figure${extras === 1 ? '' : 's'} ride on it` } : picture || built || !cam ? null : plateChoice(cameraTravel(doc, cam.id, plan.times))   // D184
    // RS6e (D197 G2, B43 · A30): the plate's way and the working rate are the author's — preset to the automatic choice, its reason said
    const clipOk = !!s.capabilities?.stage?.clip && s.capabilities.stage.clip.health !== 'missing'
    const ways: { value: string; label: string; hint?: string }[] = auto && !extras ? [
      { value: 'projected', label: `projected${auto.method === 'projected' ? ` · chosen: ${auto.why}` : ''}`, hint: 'The still cast along the camera path by Stage, no GPU job — exact for a small move, smeared where a large one shows what the still never saw (D130: 12°, 15% more)' },
      { value: 'filled', label: `projected and filled${auto.method === 'filled' ? ` · chosen: ${auto.why}` : ''}`, hint: 'D135: projected, and what it never saw filled by Klein at keyframes Stage places — it stays on the set (a few minutes on the GPU)' },
      ...(clipOk && plan.times.length <= PLATE_PATH_MAX ? [{ value: 'generated', label: 'generated along the path', hint: 'CA3: LTX-2.3 from the still on the bare set\'s depth — draws what comes into view, but drifts against the set' }] : []),
    ] : []
    const picks = await askConfirmChoose({ title: mine ? `Make ${mine.name}'s layers again?` : 'Make the final shot?', okLabel: mine ? 'Make them again in place' : 'Split into layers',
      choices: [
        { key: 'rate', label: 'made at', value: String(rate), options: [{ value: '16', label: 'F16', hint: "Wan Animate's own rate — RIFE conforms the finished shot to the shot's rate (D102)" },
          { value: '24', label: 'F24', hint: 'Every frame at 24 — no conform; the performances take half as long again' }] },
        ...(ways.length ? [{ key: 'plate', label: 'the plate', options: ways,
          value: ways.some((w) => w.value === mine?.layers.find((l) => l.id === 'plate')?.method) ? mine!.layers.find((l) => l.id === 'plate')!.method : auto!.method }] : []),   // PO1b: the plate as it was made
      ],
      text: `The scene through ${st().activeCamera()?.name ?? 'the camera'}, frames ${range.start}–${range.end}: ${plan.times.length} frames (at F16) at ${w}×${h}. ` +
        `${plan.layers.length} layers — the plate${plan.extras.length ? ` with ${plan.extras.length} figure${plan.extras.length === 1 ? '' : 's'} on it` : ''}, ${figures} exact figure${figures === 1 ? '' : 's'}, ${props} prop${props === 1 ? '' : 's'} and the shadows. Stage renders their passes here (a minute or two)` +
        (extras ? ', and the plate generated along the path from the clay with the figures on it — Klein stills at every five seconds and the last frame as its anchors, LTX on the depth; the other layers are made next.' : picture ? ', and the plate from the picture set\'s picture; the other layers are made next.' : built ? ', and the plate from the built set (its baked and filled faces, no drift on any move); the other layers are made next.' : '; the layers are made from them next.') +
        (forShot ? ` The finished shot becomes a take of ${forLabel(forShot)}.` : ' Its clips become takes of the shots that use this camera.') +
        (mine ? ` In place: the layers whose part of the scene did not change keep what they were made with; the others are made again. Post keeps its edits and brings the new build in once it is assembled.` : '') })
    if (!picks) return null
    const madeAt = (Number(picks.rate) === 24 ? 24 : 16) as Rate
    const plate = auto ? (picks.plate ? { method: picks.plate as PlateMethod, why: auto.why } : auto) : null

    set({ making: { done: 0, total: 1, what: 'starting' } })
    try {
      const n = get().finals.filter((f) => f.stage_id === doc.id).length + 1
      const into = mine ? mine.id : null
      let f = await makeFinal({ rate: madeAt, name: mine?.name ?? `Final ${n}`, shotId: forShot?.shot_id ?? null, shotVersion: forShot?.version ?? null, into,
        plate: plate?.method ?? (mine?.layers.find((l) => l.id === 'plate')?.method as PlateMethod | undefined) ?? null,
        onProgress: (done, total, what) => set({ making: { done, total, what } }) })
      set({ finals: into ? replace(get().finals, f) : [f, ...get().finals] })
      if (into) {
        const redo = f.layers.filter((l) => l.status === 'passes')
        s.toast(`${f.name}: made again in place — ${redo.length ? `${redo.map((l) => l.name).join(', ')} to make again` : 'every layer kept'}, then Assemble; Post brings it in with its edits`, 'success')
        if (!picturePlated(f) || !redo.some((l) => l.id === 'plate')) return f
      }
      if (picturePlated(f)) {                                                  // SC3e: the plate is the picture — rendered now, no job to wait for
        set({ making: { done: 0, total: f.frames, what: 'the plate from the picture' } })
        try { f = await picturePlate(f, (done, total) => set({ making: { done, total, what: 'the plate from the picture' } })); set({ finals: replace(get().finals, f) }) }
        catch (e) { s.toast(`${f.name}: the plate from the picture: ${(e as ApiError).detail ?? (e as Error).message ?? e} — Render the plate on its row`, 'error'); return f }
      }
      s.toast(`${f.name}: ${f.layers.length} layers, ${f.frames} frames each — their passes are on disk${builtPlated(f) ? ', the plate is the built set' : picturePlated(f) ? ', the plate is the picture' : ''}`, 'success')
      return f
    } catch (e) { s.toast(`Make the final shot: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error'); return null } finally { set({ making: null }) }
  },
  remove: async (id) => {
    try { await unwrap(http.DELETE('/finals/{fid}', { params: { path: { fid: id } } })); set({ finals: get().finals.filter((f) => f.id !== id) }) }
    catch (e) { useSession.getState().toast(`Delete the final: ${(e as ApiError).detail ?? e}`, 'error') }
  },
}))

// ---- D121: the final shot's next step (Performance › Final shot's foot, `stage.final.next`) ----------------------------------------------
export interface FinalStep { label: string; run: (() => void) | null; why?: string }
/** The next thing the stage's newest final needs, in the pipeline's order: make it, the plate, each character performed (the matte follows by
 *  itself), the assembly, the composition, then the Final level. A step that waits on the queue has no `run` and says why. */
export function nextFinalStep(stageId: string | null): FinalStep {
  const fs = useFinals.getState()
  if (fs.making) return { label: 'Splitting…', run: null, why: `${fs.making.what} · ${fs.making.done} / ${fs.making.total}` }
  const f = stageId ? newestFinal(fs.finals, stageId, openShotId()) : undefined   // W53: this shot's, not another shot's of the scene
  if (!f) {
    const s = st()
    const why = !stageId || !s.current ? 'open a stage in Clay' : !s.activeCamera() ? 'the stage has no camera' : s.rendering ? 'rendering…' : undefined
    return { label: 'Make the final shot… ▶', run: why ? null : () => void fs.make(16), why }
  }
  const plate = f.layers.find((l) => l.kind === 'plate' && (l.status === 'passes' || l.status === 'failed'))
  if (plate) return fs.projecting === f.id ? { label: 'Rendering the plate…', run: null, why: 'the picture through its relief' }
    : { label: plate.method === 'picture' || plate.method === 'set' ? 'Render the plate ▶' : 'Make the plate ▶', run: () => void fs.plate(f.id) }
  const fig = f.layers.find((l) => l.kind === 'figure' && (l.status === 'passes' || l.status === 'failed'))
  if (fig) return { label: `Perform ${fig.name} ▶`, run: () => void fs.perform(f.id, fig.id) }
  const working = f.layers.find((l) => l.status === 'queued' || l.status === 'running')
  if (working) return { label: 'Working…', run: null, why: `${working.name}: ${working.status === 'queued' ? 'in the queue' : 'running'}` }
  if (assembling(f.id)) return { label: 'Assembling…', run: null, why: `${f.name}: the layers into the shot` }
  if (!f.assembled_at) return readyToAssemble(f) ? { label: 'Assemble ▶', run: () => void fs.assemble(f.id) } : { label: 'Assemble ▶', run: null, why: 'a layer is not made yet' }
  if (!fs.compositions[f.id]) return { label: 'Make the composition ▶', run: () => void fs.compose(f.id) }
  return { label: 'Open in Post ▸', run: () => fs.openFinal(f.id) }
}

// ---- D121 (AW3): one poll for every mounted view of the finals -------------------------------------------------------------------------
let polls = 0
let pollTimer: number | null = null
/** The stage's finals loaded (again when the stage changes) and polled every 3 s while any view of them is mounted — the Final shot card, the
 *  Final level's Shot section, the stepper — one timer for all of them (a tick reloads only while a layer, an assembly or a render moves). */
export function useFinalsPoll(stageId: string | null | undefined): void {
  useEffect(() => { void useFinals.getState().load() }, [stageId])
  useEffect(() => {
    polls++
    if (pollTimer === null) pollTimer = window.setInterval(() => void useFinals.getState().tick(), 3000)
    return () => { polls--; if (!polls && pollTimer !== null) { window.clearInterval(pollTimer); pollTimer = null } }
  }, [])
}

/** RS6e (D197 P16, A43): the rate the finished shot is delivered at — the Output's when named, else its scene's (the shot's), else 24. */
export function deliveryRate(f: Pick<import('../../api/types').Final, 'render' | 'stage_id'>, scene: { id: string; size: { fps?: number } } | null): number {
  const r = (f.render as { rate?: number | null }).rate
  if (r) return r
  return scene && scene.id === f.stage_id && scene.size.fps ? scene.size.fps : 24
}
