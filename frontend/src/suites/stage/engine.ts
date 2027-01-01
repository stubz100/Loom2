// P13 / ST1 (D81): the three.js engine behind the Stage viewport — its own WebGL2 renderer and canvas (separate from Pixi; Edit may
// be on WebGPU), a free camera with OrbitControls, the render camera built from the document's active camera (focal mm on a 36 mm
// sensor at the project aspect, letterboxed when looked through), TransformControls as the gizmo, raycast picking and placement,
// and `sync(doc)` that makes the scene follow the document (objects by id: create, update, remove). The engine never owns project
// data: edits go out through the hooks to the store, and the store's document comes back in through `sync`.
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { Line2 } from 'three/examples/jsm/lines/Line2.js'
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { api } from '../../api/client'
import type { StageCamera, StageDoc, StageObject } from '../../api/types'
import { applyPose, clay, JOINTS, mannequin, MORE_JOINTS, POSES, prop, set as buildSet, setMaterial, vfovFor, type Body, type Mannequin, type TreeJoint } from './builders'
import { keyframesOf } from './anim'
import { jointOfOld } from './jointNames'
import { inOrder, type Turns } from './jointTurns'
import { HAND_MARKER, heldWorld, onHand, ownTraverse, transformOf } from './held'
import { CHAINS, eulerDeg, figureChain, solveTwoBone, type Chain } from './ik'
import { aimHead, chainOf, holdPins, type Pins } from './motion/contact'
import { gazeTarget, resolvePins, type Contacts, type Frames, type Gaze } from './motion/contacts'
import { placeSet, setFaces, type PlaceSetDoc } from './placeSet'
import { groundGeometry, isGround, pathGeometry, type SkySpec } from './ground'
import { inScene, lineThrough, type P } from './points'
import { onPatches, triangles, worldGeometry } from './shapeParts'
import { BOX_FACES, boxFaceSize, castShown, surfaceMaterial, surfaceOf, type Surface } from './surface'
import { FINGER_LABEL, makeDetailed, type Detailed, type HandPreset } from './detailed'
import { modelHands } from './modelHands'
import type { HandShapes } from './clayHand'
import { measure } from './motion/path'
import { shellRigBind } from './shellRig'
import { bindProxy, FACE_LANDMARKS, FEET_LANDMARKS, shellPoints, shellStance, type FootShapes, type Landmark, type Proxy } from './proxy'
import { seenAt, turnedTo, type Box, type ClayLook, type Seen } from './around'
import { depthMaterial, depthRangeFor, drawPose, maskColour, paintPose, projectMarkers, projectPoints, toBlob, type Keypoint, type PassName, type WholeBody } from './passes'
import type { RenderedPasses, Tool, Transform, TrailEnd, View } from './stageStore'
import { sizedExtent } from './meshSize'
import { plainTurn, yawOf } from './turn'
import { distToLine, drawingAt, onPlane, rounded, simplify, type Pt, type SketchLayer } from './sketch'
import { freeSharedGlbs, sharedGlb } from './glbCache'
import { disposeObject } from './gpu'

/** D240: a finger joint's picker, metres in the world (a knuckle is ≈ 2 cm across). */
const FINGER_PICKER_M = 0.009

export interface EngineHooks {
  onPick: (id: string | null) => void
  onTransformed: (id: string, t: Transform) => void
  /** ST2: a joint was rotated or a hand / foot dragged — the figure's full joint map in degrees (YXZ). */
  onPosed: (id: string, joints: Record<string, number[]>, moved?: Chain | null) => void   // AP1b: the limb the author turned or dragged (null: the root, spine, neck or head)
  /** D240: a finger joint was turned — its bone's turn on its rest (Euler degrees YXZ), kept with the pose as the hand presets are. */
  onFingered?: (id: string, bone: string, turn: number[], label: string) => void
  onDetailError?: (id: string, message: string) => void          // CA1: the Detailed mannequin could not load (the figure stays Simple)
  onFreeCameraMoved?: () => void
  /** P18: a mesh asset's GLB arrived and a fitted view of it is ready — the store may make it the asset's thumbnail. */
  onMeshThumb?: (assetId: string, view: Blob) => void
  /** D119 (SC1): a camera's body was clicked in the free view, or dragged there (its new position; the store moves its target along). */
  onPickCamera?: (id: string) => void
  onCameraMoved?: (id: string, pos: number[]) => void
  onCameraTurned?: (id: string, target: number[], roll: number) => void     // the camera's body turned with the rotate tool: a new target at the old distance, the roll about it
}
const HANDLE_PX = 7                                                                  // D285: a point's handle, from its middle to its edge, on the screen
export interface Pick { id: string | null; joint?: TreeJoint; ik?: Chain; camera?: string; pathPoint?: number; path?: string; finger?: string; trailKey?: number }   // CV2 (D243): a trail's key dot (its frame)   // D240: a finger joint's bone   // C2 (P9): a point of the figure's floor path

interface Entry { holder: THREE.Group; body: THREE.Object3D; doc: StageObject; figure?: Mannequin; pickers?: THREE.Object3D[]; detailed?: Detailed; proxy?: Proxy; unmark?: () => void; pinKey?: string }

const deg = THREE.MathUtils.radToDeg, rad = THREE.MathUtils.degToRad
const TRAIL_CHAIN: Record<'r_hand' | 'l_hand' | 'r_foot' | 'l_foot', Chain> = { r_hand: 'r_arm', l_hand: 'l_arm', r_foot: 'r_leg', l_foot: 'l_leg' }   // CV2
/** PW4 (D276): a sky by direction — three colours, over them a dome (the whole sphere) or a band, a haze at the horizon. */
const SKY_VERT = 'varying vec3 dir; void main() { dir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }'
const SKY_FRAG = `uniform sampler2D map; uniform float kind, ready, yaw, span, high, horizon, edge, bright, haze; uniform vec3 top, hor, below, hazeC; varying vec3 dir;
void main() {
  const float PI = 3.14159265; vec3 d = normalize(dir); float el = asin(clamp(d.y, -1.0, 1.0)); float az = atan(d.x, -d.z) + yaw; az = mod(az + PI, 2.0 * PI) - PI;
  vec3 c = el >= 0.0 ? mix(hor, top, pow(el / (0.5 * PI), 0.6)) : mix(hor, below, smoothstep(0.0, 0.12, -el));
  if (ready > 0.5 && kind > 0.5) {
    if (kind < 1.5) c = texture2D(map, vec2(az / (2.0 * PI) + 0.5, el / PI + 0.5)).rgb;
    else { vec2 uv = vec2(az / span + 0.5, horizon + el / high); float in_ = min(min(uv.x, 1.0 - uv.x) * span, min(uv.y, 1.0 - uv.y) * high);
      if (span > 6.28) in_ = min(uv.y, 1.0 - uv.y) * high; c = mix(c, texture2D(map, clamp(uv, 0.0, 1.0)).rgb, smoothstep(0.0, edge, in_)); }
  }
  c *= bright; if (haze > 0.5) c = mix(c, hazeC, smoothstep(0.14, 0.0, abs(el)));
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`
/** The middle colour (each channel's median) of a model's picture at these places (uv pairs, glTF's way up); null when it cannot be read. */
function middleColour(map: THREE.Texture, uvs: number[]): THREE.Color | null {
  const img = map.image as (CanvasImageSource & { width: number; height: number }) | undefined
  if (!img || !uvs.length) return null
  const n = 512, c = document.createElement('canvas'), g = (c.width = c.height = n, c.getContext('2d', { willReadFrequently: true }))
  if (!g) return null
  g.drawImage(img, 0, 0, n, n)
  const px = g.getImageData(0, 0, n, n).data, ch: number[][] = [[], [], []]
  for (let i = 0; i + 1 < uvs.length; i += 2) {
    const at = (Math.min(n - 1, Math.max(0, Math.floor(uvs[i + 1] * n))) * n + Math.min(n - 1, Math.max(0, Math.floor(uvs[i] * n)))) * 4
    for (let k = 0; k < 3; k++) ch[k].push(px[at + k])
  }
  const [r, gr, b] = ch.map((v) => v.sort((x, y) => x - y)[v.length >> 1] / 255)
  return new THREE.Color().setRGB(r, gr, b, THREE.SRGBColorSpace)
}
const BEAUTY_ENV = 0.8                            // D109: the beauty pass's room-environment intensity (E28c: the models read near the plate's brightness)
const BACKDROP_MARGIN = 0.06                      // SC3e: the picture behind a set carried on past its edge, a share of its size each side

/** V78: every GPU resource under an object, freed (gpu.ts — the rigging benches use it too, review K61). */
export { disposeObject }

/** review K57: with a gaze the live neck and head are aimHead's turn, not the pose's — the pose's own (the preset's under its joints) go back
 *  into what a pose edit writes (the gaze's turn was saved as the pose's own joints: Stop looking left the head turned, Save pose stored it). */
export function withOwnHead(joints: Record<string, number[]>, pose: StageObject['pose'] | null | undefined): Record<string, number[]> {
  const preset = POSES[pose?.preset ?? 'stand'] ?? POSES.stand
  const own = (j: 'neck' | 'head') => [...(pose?.joints?.[j] ?? preset.j[j] ?? [0, 0, 0])]
  return { ...joints, neck: own('neck'), head: own('head') }
}

const STANDS_ON = 0.7                                                                // M10: a surface faces up enough to stand on
const OFF_WALL = 0.4                                                                 // M10: metres out from a wall a thing lands
const DOWN = new THREE.Vector3(0, -1, 0)
const NEAR_HIT = 0.3                                                                 // W37: metres from the camera a hit is not taken

export class StageEngine {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly free = new THREE.PerspectiveCamera(50, 1, 0.05, 500)
  readonly orbit: OrbitControls
  readonly gizmo: TransformControls
  private shot = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 500)   // the render camera (the document's active camera)
  private entries = new Map<string, Entry>()
  private camHelpers = new Map<string, THREE.Object3D>()
  private camTargets = new Map<string, number[]>()                   // each camera's target as last synced (the turn keeps its distance)
  private selection = new THREE.BoxHelper(new THREE.Object3D(), 0xf0b040)
  private floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
  private ray = new THREE.Raycaster()
  private view: View = 'free'
  private pip = false                                              // D121 (AW4): the active camera's picture in the free view's corner
  private aspect = 16 / 9
  private dirty = true
  private raf = 0
  private running = false
  private w = 1
  private h = 1
  private clayMat = clay()
  // K5b (proto03 15): the sketch — the strokes showing at the frame, the one being drawn
  private sketchGroup = new THREE.Group()
  private sketchLayers: SketchLayer[] = []
  private sketchSig = ''
  private drawing: { screen: Pt[]; world: number[][]; plane: { p: number[]; n: number[] }; width: number; colour: string; line: Line2 } | null = null
  /** D183 (C2c): a character's figure before its shell lands — the mannequin in x-ray, grey ("shell on its way"); the viewport only: the
   *  passes override or swap every material, and the shell takes over when it arrives (dressShell gives the hands clay back). */
  private ghostMat = new THREE.MeshLambertMaterial({ color: 0x9a9ca3, transparent: true, opacity: 0.38, depthWrite: false })
  /** D183: a figure bound to a character whose shell is not here yet. */
  /** D300: in a keyframe's arrangement somebody without a 3D body is a plain figure of clay, not see-through: the picture is drawn after it. */
  private solidCast = false
  private ghost(o: StageObject): boolean { return !this.solidCast && !!o.profile_id && !o.shadow_proxy && o.kind === 'mannequin' }
  private setMat = setMaterial()
  private texLoader = new THREE.TextureLoader()
  private disposed = false
  activeCam: StageCamera | null = null
  // ST2: posing — pickers show on the selected figure in pose mode; a joint takes the rotate gizmo, a hand / foot a translate proxy
  private poseMode = false
  private posing: { id: string; joint: TreeJoint } | null = null
  /** S2 (D315): every joint of the skeleton can be picked, not the twelve alone (the new version's clay). */
  allJoints = false
  private fingering: { id: string; bone: string } | null = null       // D240: a finger joint under the rotate rings
  private fingerMat = new THREE.MeshBasicMaterial({ color: 0x7fd8ff, depthTest: false, transparent: true, opacity: 0.95 })
  private ik: { id: string; chain: Chain; proxy: THREE.Object3D } | null = null
  private pickerMat = new THREE.MeshBasicMaterial({ color: 0xf0b040, depthTest: false, transparent: true, opacity: 0.9 })
  private ikMat = new THREE.MeshBasicMaterial({ color: 0x5ad0ff, depthTest: false, transparent: true, opacity: 0.95 })
  private pinMat = new THREE.MeshBasicMaterial({ color: 0xff5a6e, depthTest: false, transparent: true, opacity: 0.95, side: THREE.DoubleSide })   // AP1b: a pin's ring
  // P18: which mesh objects have their GLB in the scene (the smoke test and the rig ask)
  readonly meshesLoaded = new Set<string>()
  readonly meshesFailed = new Map<string, string>()
  // SC3e: the loads in flight (a model, a relief and the picture behind it, an image plane's picture, a proxy, a detailed mannequin) — a
  // render waits for them (`settled`), so a headless pass never catches a stand-in
  private loading = new Set<Promise<void>>()
  private viewFrame = 0                                                             // the viewport's frame (K5d: the sketch keyed there)
  // ST3: the pass materials and the helpers that stay out of the passes
  private grid: THREE.GridHelper
  private passClay = new THREE.MeshLambertMaterial({ color: 0xd8d8d8 })
  private hemi = new THREE.HemisphereLight(0xdde3ff, 0x44403a, 1.1)
  private key = new THREE.DirectionalLight(0xffffff, 1.6)
  private passDepth = depthMaterial()
  private passNormal = new THREE.MeshNormalMaterial()
  // D110 (PS4): the scene's lights — one sun per visible light object (the first three with shadows cast them), each with its aim line;
  // and the viewport's room environment, so a model's PBR material reads as itself (Pixal3D bakes metalness: black without one)
  private lights = new Map<string, { light: THREE.DirectionalLight; aim: THREE.Line }>()
  private aimMat = new THREE.LineDashedMaterial({ color: 0xffd060, dashSize: 0.15, gapSize: 0.1 })
  private viewEnv: THREE.Texture
  readonly canvas: HTMLCanvasElement
  private hooks: EngineHooks

  constructor(canvas: HTMLCanvasElement, hooks: EngineHooks) {
    this.canvas = canvas
    this.hooks = hooks
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true })
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    this.scene.background = new THREE.Color(0x1d1e22)
    this.scene.add(this.hemi)
    const pm = new THREE.PMREMGenerator(this.renderer)
    this.viewEnv = pm.fromScene(new RoomEnvironment(), 0.04).texture
    pm.dispose()
    this.scene.environment = this.viewEnv; this.scene.environmentIntensity = BEAUTY_ENV
    // E23c (D103): the key light — fixed above and to the front until the stage has a `light` object; then it shines from that light
    // towards the set's middle and casts shadows (the clay pass shows them: the white set's light, contact and shadows)
    this.key.position.set(4, 8, 6); this.scene.add(this.key, this.key.target)
    this.key.shadow.mapSize.set(2048, 2048)
    Object.assign(this.key.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 0.5, far: 40 })
    this.key.shadow.bias = -0.0004; this.key.shadow.normalBias = 0.02
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.grid = new THREE.GridHelper(40, 40, 0x555a66, 0x33363d); this.grid.position.y = 0.001; this.scene.add(this.grid)
    this.selection.visible = false
    this.scene.add(this.selection)
    this.sketchGroup.name = 'sketch'
    this.sketchGroup.renderOrder = 10
    this.scene.add(this.sketchGroup)
    this.free.position.set(5, 3.5, 7)
    this.orbit = new OrbitControls(this.free, canvas)
    this.orbit.target.set(0, 1, 0)
    this.orbit.enableDamping = false
    this.orbit.addEventListener('change', () => { this.dirty = true; this.hooks.onFreeCameraMoved?.() })
    this.gizmo = new TransformControls(this.free, canvas)
    this.gizmo.addEventListener('dragging-changed', (e) => { this.orbit.enabled = !(e as unknown as { value: boolean }).value && this.view === 'free'; this.dirty = true })   // viewport check: not the hidden free camera in the camera view
    this.gizmo.addEventListener('objectChange', () => { if (this.ik) this.solveIk(); else if (this.posing) this.holdPinned(); this.followAll(); this.dirty = true })
    this.gizmo.addEventListener('mouseDown', () => { this.gizmoStart = this.gizmoSnap() })
    this.gizmo.addEventListener('mouseUp', () => {                                       // viewport check: a click on a handle wrote a key / a save / an undo step
      const same = this.gizmoStart !== null && this.gizmoStart === this.gizmoSnap()
      this.gizmoStart = null
      if (!same) this.commitGizmo()
      queueMicrotask(() => this.refreshGizmo())                                         // after the control's own release (it fires this while still dragging)
    })
    this.scene.add(this.gizmo.getHelper())
    this.gizmo.enabled = false
  }

  // ---- lifecycle ----------------------------------------------------------------------------------------------------------------
  start(): void { if (!this.running) { this.running = true; this.tick() } }
  stop(): void { this.running = false; cancelAnimationFrame(this.raf) }
  private tick = (): void => {
    if (!this.running || this.disposed) return
    if (this.dirty) { this.dirty = false; this.renderNow() }
    this.raf = requestAnimationFrame(this.tick)
  }
  invalidate(): void { this.dirty = true }
  resize(w: number, h: number): void {
    this.w = Math.max(1, w); this.h = Math.max(1, h)
    this.renderer.setSize(this.w, this.h, false)
    this.sketchResolution()
    this.free.aspect = this.w / this.h
    this.free.updateProjectionMatrix()
    this.dirty = true
    this.syncGizmoViewport()
  }
  /** review K62: the renders in flight on this engine (passes, a sequence, the plate projected, a depth range, a snapshot) — unmounting the
   *  viewport freed the engine under a Record or a Render sequence: the shells never attached, the wrong frames uploaded. */
  private busy = 0
  private disposeAfter = false
  private turn: Promise<unknown> = Promise.resolve()
  /** One render at a time: two that shared the scene between their frames (a still asked for during a final) would draw each other's. */
  private async working<T>(run: () => Promise<T>): Promise<T> {
    const mine = this.busy++ ? this.turn.then(run) : (async () => run())()
    this.turn = mine.catch(() => undefined)
    try { return await mine } finally { this.busy--; if (!this.busy && this.disposeAfter) this.dispose() }
  }
  /** The engine's end — deferred while a render runs on it (review K62): the viewport stops drawing now, the GPU goes when the render ends. */
  dispose(): void {
    if (this.disposed) return
    if (this.busy) { this.disposeAfter = true; this.stop(); return }
    this.release()
  }
  private release(): void {
    this.disposed = true
    freeSharedGlbs(this)
    this.stop()
    this.gizmo.dispose(); this.orbit.dispose()
    for (const p of this.painted.values()) p.mat.dispose()
    disposeObject(this.scene)                                                            // V82: textures too, the shared materials with them
    for (const l of this.lights.values()) { l.light.shadow.map?.dispose(); l.aim.geometry.dispose() }
    this.viewEnv.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()                                                     // V82: the GL context goes now, not when the canvas is collected (D69's release)
  }
  /** The materials every object shares (V78: kept across rebuilds; freed with the engine). */
  private sharedMaterials(): Set<THREE.Material> {
    return new Set([this.clayMat, this.ghostMat, this.pickerMat, this.ikMat, this.pinMat, this.setMat, this.camMat, this.camActiveMat, this.catcherMat, this.pathMat, this.pathDot, this.whiteMat, this.aimMat, this.fingerMat, this.handleLine, this.handleDot].filter(Boolean) as THREE.Material[])
  }
  /** V78: an entry leaves the scene with its GPU resources (a rebuild, a removal). */
  private disposeEntry(e: Entry): void {
    e.holder.removeFromParent()
    e.proxy?.dispose()
    disposeObject(e.holder, this.sharedMaterials())
  }

  // ---- views and cameras ----------------------------------------------------------------------------------------------------------
  setView(view: View): void { this.view = view; this.gizmo.camera = view === 'camera' ? this.shot : this.free; this.orbit.enabled = view === 'free'; if (this.selectedCamId) this.selectCamera(this.selectedCamId); for (const l of this.lights.values()) l.aim.visible = view === 'free'; this.syncGizmoViewport(); this.dirty = true }
  setAspect(aspect: number): void { this.aspect = aspect; this.syncGizmoViewport(); this.dirty = true }
  /** viewport check: in the camera view the scene is drawn in the letterboxed frame — the gizmo's pointer region follows it (its handles
   *  answered 16–54 px from where they were drawn). Lower-left origin, CSS px (TransformControls#viewport). */
  private syncGizmoViewport(): void {
    const g = this.gizmo as unknown as { viewport: THREE.Vector4 | null }
    if (this.view === 'camera') { const f = this.frameRect(); g.viewport = new THREE.Vector4(f.x, this.h - f.y - f.h, f.w, f.h) } else g.viewport = null
  }
  /** The rectangle (canvas px) the render camera's frame occupies — the framing guides draw over it. */
  frameRect(): { x: number; y: number; w: number; h: number } {
    const cw = this.w, ch = this.h
    let w = cw, h = cw / this.aspect
    if (h > ch) { h = ch; w = ch * this.aspect }
    return { x: (cw - w) / 2, y: (ch - h) / 2, w, h }
  }
  private applyShot(cam: StageCamera | null): void {
    this.activeCam = cam
    if (!cam) return
    this.shot.fov = vfovFor(cam.focal_mm, cam.sensor_mm, this.aspect)
    this.shot.aspect = this.aspect
    this.shot.position.set(cam.pos[0], cam.pos[1], cam.pos[2])
    this.shot.up.set(0, 1, 0)
    this.shot.lookAt(cam.target[0], cam.target[1], cam.target[2])
    this.shot.rotateZ(rad(cam.roll))
    this.shot.updateProjectionMatrix()
  }
  /** The free view's pose, for "Set from view". */
  freePose(): { pos: number[]; target: number[] } {
    const p = this.free.position, t = this.orbit.target
    return { pos: [+p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3)], target: [+t.x.toFixed(3), +t.y.toFixed(3), +t.z.toFixed(3)] }
  }
  /** D300 (3e): the free view as a camera whose picture has the view's own shape: exactly what is in view. */
  freeView(): { pos: number[]; target: number[]; mm: number; aspect: number } {
    return { ...this.freePose(), mm: +(36 / this.free.aspect / (2 * Math.tan(rad(this.free.fov) / 2))).toFixed(3), aspect: this.free.aspect }
  }
  /** Move the free view onto a camera (Look through, then edit from there). */
  freeToCamera(cam: StageCamera): void {
    this.free.position.set(cam.pos[0], cam.pos[1], cam.pos[2])
    this.orbit.target.set(cam.target[0], cam.target[1], cam.target[2])
    this.orbit.update()
    this.dirty = true
  }
  /** D279: the free view stood at a point, turning about one just ahead of it (a place all round, looked at from its middle). */
  freeTo(pos: number[], target: number[]): void { this.freeToCamera({ pos, target } as StageCamera) }
  /** Fit the free view to objects (or everything). */
  /** PW3 (D275): a thing as it is drawn — a place's set with its pieces. */
  private partsOf(id: string): Entry[] {
    const own = this.entries.get(id)
    return [...(own ? [own] : []), ...[...this.entries.values()].filter((e) => e.doc.id.startsWith(`${id}~p`))]
  }
  /** (A dev hook's check) the ids drawn now. */
  drawn(): string[] { return [...this.entries.keys()] }
  /** The pick's box: round the thing — a place's round its set and every piece. */
  private outline(e: Entry): void {
    if (e.doc.kind === 'scatter' && e.doc.scatter?.points.length) { this.selection.visible = false; return }   // D285: its points show it, on the ground
    const parts = this.partsOf(e.doc.id)
    if (parts.length < 2) { this.selection.setFromObject(e.holder); return }
    const box = new THREE.Box3()
    for (const x of parts) { x.holder.updateMatrixWorld(true); box.expandByObject(x.holder) }
    if (box.isEmpty()) return
    const size = box.getSize(new THREE.Vector3()), stand = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z))
    box.getCenter(stand.position); stand.updateMatrixWorld(true)
    this.selection.setFromObject(stand)
    stand.geometry.dispose()
  }
  frame(ids: string[] | null): void {
    if (this.view === 'camera') return                                             // review K108: never the hidden free camera (the store goes to the free view first)
    const box = new THREE.Box3()
    const list = ids ? ids.flatMap((i) => this.partsOf(i).map((e) => e.holder)) : [...this.entries.values()].map((e) => e.holder)
    if (!list.length) { box.set(new THREE.Vector3(-3, 0, -3), new THREE.Vector3(3, 2, 3)) } else list.forEach((o) => box.expandByObject(o))
    const c = box.getCenter(new THREE.Vector3()), r = Math.max(0.5, box.getSize(new THREE.Vector3()).length() / 2)
    const dir = this.free.position.clone().sub(this.orbit.target).normalize()
    if (!dir.lengthSq()) dir.set(0.6, 0.5, 1).normalize()
    this.orbit.target.copy(c)
    this.free.position.copy(c).add(dir.multiplyScalar(r / Math.tan(rad(this.free.fov / 2)) * 1.1))
    this.orbit.update()
    this.dirty = true
  }

  // ---- tools --------------------------------------------------------------------------------------------------------------------
  private tool: Tool = 'select'
  private modeOf(): 'translate' | 'rotate' | 'scale' { return this.tool === 'rotate' ? 'rotate' : this.tool === 'scale' ? 'scale' : 'translate' }
  setTool(tool: Tool, snap: { move: number; turn: number; scale: number } | null): void {   // PW1 (D269): the steps are the author's
    this.tool = tool
    this.gizmo.setTranslationSnap(snap && snap.move > 0 ? snap.move : null)
    this.gizmo.setRotationSnap(snap && snap.turn > 0 ? rad(snap.turn) : null)
    this.gizmo.setScaleSnap(snap && snap.scale > 0 ? snap.scale : null)
    this.refreshGizmo()
  }
  private selectedId: string | null = null
  private selectedCamId: string | null = null
  select(id: string | null): void {
    if (this.selectedId !== id) this.endPosing()
    this.selectedId = id
    if (id) this.selectedCamId = null
    const e = id ? this.entries.get(id) : undefined
    this.selection.visible = !!e
    if (e) this.outline(e)
    this.showPickers()
    this.refreshGizmo()
    if (this.lastDoc) this.syncHandles(this.lastDoc)                                // D285
  }
  /** D119 (SC1): a camera as the selection — its body takes the translate gizmo in the free view and the selection box. */
  selectCamera(id: string | null): void {
    this.selectedCamId = id
    if (id) { this.endPosing(); this.selectedId = null; this.showPickers() }
    const h = id ? this.camHelpers.get(id) : undefined
    const sel = !id && this.selectedId ? this.entries.get(this.selectedId) : undefined   // viewport check: clearing the camera keeps the object's box
    this.selection.visible = h ? this.view === 'free' : !!sel
    if (h) this.selection.setFromObject(h); else if (sel) this.outline(sel)
    this.refreshGizmo()
  }
  /** C2 (P9): where a path point is on the canvas (client px) — the dev hook and the smoke test aim the mouse at it; null when there is none. */
  pathScreen(id: string, index: number, path?: string): { x: number; y: number } | null {
    const d = (path || !this.paths.has(id) ? this.handles.get(path ?? '')?.dots : this.paths.get(id)?.dots)?.[index]
    if (!d) return null
    const v = d.getWorldPosition(new THREE.Vector3()).project(this.camera())
    const r = this.canvas.getBoundingClientRect()
    const f = this.view === 'camera' ? this.frameRect() : { x: 0, y: 0, w: this.w, h: this.h }
    return { x: r.left + f.x + ((v.x + 1) / 2) * f.w, y: r.top + f.y + ((1 - v.y) / 2) * f.h }
  }
  /** D119 (SC1): where a camera's body is on the canvas (client px), for a click to land on it — null when it is off screen or hidden. */
  cameraScreen(id: string): { x: number; y: number } | null {
    const h = this.camHelpers.get(id)
    if (!h || !h.visible) return null
    const p = h.position.clone().project(this.camera())
    if (p.z > 1) return null
    const r = this.canvas.getBoundingClientRect()
    return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height }
  }
  /** viewport check (the author, 2026-11-06: "every time you make an adjustment on a pose in clay, the focus goes back to the clay shell";
   *  "when switching to rotation, you still get the move arrows"): the gizmo — what it holds, its mode, its space, whether it answers — is
   *  derived here from the tool, the selection, the joint being posed and the hand / foot handle, after every one of them changes. Six
   *  places wrote it before and left it disabled, or in the wrong mode, for the next selection. A joint keeps its rotate rings under every
   *  tool (the author, 2026-10-22); a hand / foot handle moves; an object takes the tool's mode, a camera's body moves or turns. */
  private refreshGizmo(): void {
    const g = this.gizmo
    if (g.dragging) return
    const show = (o: THREE.Object3D, mode: 'translate' | 'rotate' | 'scale', space: 'world' | 'local', ball: boolean) => {
      g.setMode(mode); g.setSpace(space); g.showXYZE = ball; g.enabled = true
      if (g.object !== o) g.attach(o)
    }
    const off = () => { g.detach(); g.enabled = false }
    const transformTool = this.tool !== 'select' && this.tool !== 'path'
    if (this.ik) show(this.ik.proxy, 'translate', 'world', true)
    else if (this.fingering) {                                                     // D240: a finger joint turns in its own space
      const b = this.entries.get(this.fingering.id)?.detailed?.fingerJoints.find((f) => f.name === this.fingering!.bone)?.bone
      if (b) show(b, 'rotate', 'local', false)
      else off()
    } else if (this.posing) {
      const j = this.entries.get(this.posing.id)?.figure?.joints[this.posing.joint]
      if (j) show(j, 'rotate', 'local', false)                                   // no free-rotate ball: it would cover the neighbouring pickers
      else off()
    } else if (transformTool && this.selectedId) {
      const e = this.entries.get(this.selectedId)
      if (e && !e.doc.locked) show(e.holder, this.modeOf(), 'world', true); else off()   // a locked object takes no gizmo
    } else if (transformTool && this.selectedCamId && this.view === 'free') {
      const h = this.camHelpers.get(this.selectedCamId)
      if (h) show(h, this.tool === 'rotate' ? 'rotate' : 'translate', 'world', true); else off()   // D119: a camera's body moves; turns under Rotate
    } else off()
    this.dirty = true
  }
  private gizmoStart: string | null = null
  private gizmoSnap(): string {
    const o = this.gizmo.object
    return o ? JSON.stringify([o.position.toArray(), o.quaternion.toArray(), o.scale.toArray()]) : ''
  }
  /** The hand / foot handle live, if any (the viewport turns it into its limb's joint under Rotate). */
  ikChain(): Chain | null { return this.ik?.chain ?? null }
  /** A click on nothing in pose mode: the joint or the handle goes, the figure stays selected. */
  dropHandle(): void { this.endPosing(); this.refreshGizmo() }
  /** viewport check: this press is for a picker under the gizmo's rings (the next joint, a hand / foot cube) — the gizmo lets it through;
   *  `regizmo()` gives the gizmo back after the press. */
  yieldPress(): void { this.gizmo.enabled = false; this.gizmo.axis = null }
  regizmo(): void { this.refreshGizmo() }
  /** The gizmo's mode now (the dev hook; the e2e reads it). */
  gizmoMode(): string { return this.gizmo.object ? this.gizmo.mode : 'none' }
  private commitGizmo(): void {
    if (this.fingering) { this.commitFinger(); return }
    if (this.posing || this.ik) { this.commitPose(); return }
    const o = this.gizmo.object as THREE.Group | undefined
    if (!o) return
    const camId = o.userData.cameraId as string | undefined
    if (camId) {                                                                                             // D119: a camera's body moved — or turned (the rotate tool)
      if (this.gizmo.mode === 'rotate') {
        const t = this.camTargets.get(camId) ?? [o.position.x, o.position.y, o.position.z - 1]
        const dist = Math.max(0.05, Math.hypot(t[0] - o.position.x, t[1] - o.position.y, t[2] - o.position.z))
        const target = new THREE.Vector3(0, 0, 1).applyQuaternion(o.quaternion).multiplyScalar(dist).add(o.position)
        const ref = new THREE.Object3D(); ref.position.copy(o.position); ref.lookAt(target)                 // what sync would set with roll 0
        const d = ref.quaternion.clone().invert().multiply(o.quaternion)                                   // what is left: a turn about the glyph's own +Z
        let roll = -deg(2 * Math.atan2(d.z, d.w))
        roll = ((roll + 540) % 360) - 180
        this.hooks.onCameraTurned?.(camId, [target.x, target.y, target.z].map((v) => +v.toFixed(4)), +roll.toFixed(2))
        return
      }
      this.hooks.onCameraMoved?.(camId, [o.position.x, o.position.y, o.position.z].map((v) => +v.toFixed(4)))
      return
    }
    const id = [...this.entries.entries()].find(([, e]) => e.holder === o)?.[0]
    if (!id) return
    const hand = this.handOf(this.entries.get(id)!.doc)
    if (hand) { o.updateMatrix(); this.hooks.onTransformed(id, onHand(hand, o.matrix)); return }        // D129: a held thing moves on its hand
    const r = o.rotation
    this.hooks.onTransformed(id, { pos: [o.position.x, o.position.y, o.position.z].map((v) => +v.toFixed(4)), rot: plainTurn([deg(r.x), deg(r.y), deg(r.z)]).map((v) => +v.toFixed(2)), scale: [o.scale.x, o.scale.y, o.scale.z].map((v) => +v.toFixed(4)) })
  }

  // ---- ST2: posing ----------------------------------------------------------------------------------------------------------------
  setPoseMode(on: boolean): void { this.poseMode = on; if (!on) this.endPosing(); this.showPickers(); this.refreshGizmo() }
  private showPickers(): void {
    const sel = this.allJoints && this.poseMode && this.selectedId ? this.entries.get(this.selectedId) : undefined
    if (sel?.figure && sel.pickers && !sel.pickers.some((p) => p.userData.more)) this.morePickers(sel.figure, sel.pickers)
    for (const [id, e] of this.entries) e.pickers?.forEach((p) => { p.visible = this.poseMode && id === this.selectedId && e.doc.visible })
  }
  /** S2: a smaller sphere on each joint beyond the twelve — a wrist's in the hand and an ankle's on the instep, beside the cube that drags them. */
  private morePickers(fig: Mannequin, into: THREE.Object3D[]): void {
    for (const j of MORE_JOINTS) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), this.pickerMat), at = j.endsWith('_wrist') ? [0, -0.1, 0] : j.endsWith('_ankle') ? [0, -0.03, 0.09] : [0, 0, 0]
      m.position.set(at[0], at[1], at[2]); m.userData.joint = j; m.userData.more = true; m.renderOrder = 10; m.visible = false
      fig.joints[j].add(m); into.push(m)
    }
  }
  /** The rotate gizmo on one joint (local space): dragging it is FK; the commit writes every joint back. */
  selectJoint(id: string, joint: TreeJoint | null): void {
    if (!joint && this.ik?.id === id) return                       // clearing the joint while a hand / foot handle is live keeps that handle
    this.endIk()
    const e = this.entries.get(id)
    if (e?.figure && joint && !(JOINTS as readonly string[]).includes(joint) && !e.doc.pose?.joints?.[joint]) {   // S2: one still kept under an old name is turned on from where it is
      const was = e.detailed?.named(e.doc.pose?.extra, false)[joint]
      if (was) e.figure.joints[joint].rotation.set(rad(was[0]), rad(was[1]), rad(was[2]), 'YXZ')
    }
    this.posing = e?.figure && joint ? { id, joint } : null        // C2: pose mode over — the figure's gizmo only under a transform tool (refreshGizmo)
    this.refreshGizmo()
  }
  /** D240: a finger joint of any figure's Detailed mannequin, by its bone's name (the pose tab's label). */
  fingerJoint(bone: string): { side: 'r' | 'l'; finger: 'thumb' | 'index' | 'middle' | 'ring' | 'pinky'; k: number } | null {
    for (const e of this.entries.values()) { const j = e.detailed?.fingerJoints.find((f) => f.name === bone); if (j) return j }
    return null
  }
  /** D240: the rotate rings on one finger joint of the figure's Detailed mannequin (null: none); the bone is held where the rings leave it. */
  selectFinger(id: string, bone: string | null): void {
    this.endPosing()
    const d = this.entries.get(id)?.detailed
    this.fingering = d && bone && d.fingerJoints.some((f) => f.name === bone) ? { id, bone } : null
    d?.hold(this.fingering?.bone ?? null)
    this.refreshGizmo()
  }
  private commitFinger(): void {
    const f = this.fingering
    const d = f ? this.entries.get(f.id)?.detailed : undefined
    const j = d?.fingerJoints.find((x) => x.name === f!.bone)
    const turn = f && d ? d.turnOf(f.bone) : null
    if (f && j && turn) this.hooks.onFingered?.(f.id, f.bone, turn, FINGER_LABEL(j))
  }
  /** A hand or a foot: a translate proxy at the end, the two bones follow while it moves. */
  startIk(id: string, chain: Chain): void {
    const e = this.entries.get(id)
    if (!e?.figure) return
    this.endPosing()
    const proxy = new THREE.Object3D()
    this.scene.add(proxy)
    this.ik = { id, chain, proxy }
    this.seatIk()
    this.refreshGizmo()
  }
  /** review K108: a press on a hand / foot cube grabs it — the handle is put on the cube before the press reaches the gizmo, which takes it
   *  as a drag (a press-drag orbited the view: the handle came only with a click, and the help says drag it). */
  grabIk(id: string, chain: Chain): void {
    this.startIk(id, chain)
    if (this.ik) this.gizmo.getHelper().updateMatrixWorld(true)                     // its pickers where the handle is now, for this press
  }
  /** The handle at the hand / foot the bones reach now (after a solve, a pose drawn from the document, a rebuild). */
  private seatIk(): void {
    const e = this.ik ? this.entries.get(this.ik.id) : undefined
    if (!this.ik || !e?.figure) return
    const c = figureChain(e.figure.limbs, this.ik.chain)
    const lower = e.figure.joints[c.lower]
    lower.updateWorldMatrix(true, false)
    this.ik.proxy.position.copy(lower.localToWorld(new THREE.Vector3(0, -c.b, 0)))
  }
  private solveIk(): void {
    if (!this.ik) return
    const e = this.entries.get(this.ik.id)
    if (!e?.figure) return
    const c = figureChain(e.figure.limbs, this.ik.chain)
    const upper = e.figure.joints[c.upper], lower = e.figure.joints[c.lower]
    const parent = upper.parent!
    parent.updateWorldMatrix(true, false)
    const target = parent.worldToLocal(this.ik.proxy.getWorldPosition(new THREE.Vector3()))
    const s = solveTwoBone(upper.position, target, c.a, c.b, new THREE.Vector3(...c.bend))
    upper.rotation.set(rad(s.upper[0]), rad(s.upper[1]), rad(s.upper[2]), 'YXZ')
    lower.rotation.set(rad(s.lower[0]), rad(s.lower[1]), rad(s.lower[2]), 'YXZ')
    this.selection.setFromObject(e.holder)
  }
  /** Every joint of the figure, degrees YXZ — what the document stores. */
  jointsOf(id: string): Record<string, number[]> | null {
    const e = this.entries.get(id)
    if (!e?.figure) return null
    const out: Record<string, number[]> = {}
    for (const j of JOINTS) out[j] = eulerDeg(e.figure.joints[j].quaternion)
    const was = e.doc.pose?.joints ?? {}
    for (const j of MORE_JOINTS) {                                                        // S2: one nobody turned keeps the angles it had, to the last digit
      const now = eulerDeg(e.figure.joints[j].quaternion), own = was[j]
      if (own ? now.every((v, i) => Math.abs(v - own[i]) < 0.011) : now.every((v) => !v)) { if (own) out[j] = own } else out[j] = now
    }
    for (const [j, v] of Object.entries(was)) out[j] ??= v                                // the fingers: their rings write them (commitFinger)
    return inOrder(out)
  }
  /** AP1b (D141): while a joint turns, the figure's pinned hands and feet stay on their pins (the turned joint's own limb aside). */
  private lastDoc: StageDoc | null = null
  private holdPinned(): void {
    const e = this.posing ? this.entries.get(this.posing.id) : undefined
    const pins = e?.doc.pose?.pins
    if (!e?.figure || !this.posing) return
    const f = this.framesOf(e, this.lastDoc)
    if (pins && Object.keys(pins).length) holdPins(e.figure, resolvePins(pins as Pins, e.doc.pose?.contacts as Contacts, f), chainOf(this.posing.joint))
    const look = gazeTarget(e.doc.pose?.gaze as Gaze | null, f)
    if (look) aimHead(e.figure, look, (e.doc.body ?? null) as never)
    this.selection.setFromObject(e.holder)
  }
  /** AP1b, the rest: the frames a figure's contacts and gaze are read in — the live scene's holders, joints and the active camera. */
  private framesOf(e: Entry, doc: StageDoc | null): Frames | null {
    e.holder.updateWorldMatrix(true, true)
    const own = e.holder.matrixWorld.clone()
    const entry = (id: string | null | undefined) => (!id || id === 'self' ? e : this.entries.get(id))
    return {
      own,
      frame: (c) => { const t = entry(c.object_id); if (!t) return null; if (c.joint) { const j = t.figure?.joints[c.joint]; if (!j) return null; j.updateWorldMatrix(true, false); return j.matrixWorld.clone() } t.holder.updateWorldMatrix(true, false); return t.holder.matrixWorld.clone() },
      gaze: (g) => {
        if (g.camera) { const c = doc?.cameras.find((x) => x.id === doc.active_camera) ?? doc?.cameras[0]; return c ? new THREE.Vector3(c.pos[0], c.pos[1], c.pos[2]) : null }
        const t = entry(g.object_id)
        if (!t) return null
        if (t.figure && (!g.joint || g.joint === 'head')) return t.figure.markers[0].getWorldPosition(new THREE.Vector3())
        if (t.figure && g.joint) return t.figure.joints[g.joint].getWorldPosition(new THREE.Vector3())
        return t.holder.getWorldPosition(new THREE.Vector3())
      },
    }
  }
  /** AP1b, the rest: on every sync, each figure's pinned ends with a contact bent onto the thing or the joint they are held to (read in its
   *  frame now — a prop dragged, another figure posed, a clip's frame), and its head turned to what it looks at; the rings follow. */
  private holdContacts(doc: StageDoc): void {
    this.lastDoc = doc
    for (const e of this.entries.values()) {
      const pose = e.doc.pose
      if (!e.figure || !pose) continue
      const contacts = (pose.contacts ?? {}) as Contacts, gaze = pose.gaze as Gaze | null | undefined
      if (!Object.keys(contacts).length && !(gaze && (gaze.camera || gaze.object_id))) continue
      const f = this.framesOf(e, doc)
      const held: Pins = {}
      const all = resolvePins(pose.pins as Pins, contacts, f)
      for (const end of Object.keys(contacts) as (keyof Pins)[]) if (all[end]) held[end] = all[end]
      if (Object.keys(held).length && !(this.ik && this.ik.id === e.doc.id)) holdPins(e.figure, held, this.posing?.id === e.doc.id ? chainOf(this.posing.joint) : null)
      const look = gazeTarget(gaze, f)
      if (look) aimHead(e.figure, look, (e.doc.body ?? null) as never)
      this.syncPins(e)                                                                   // the rings at the resolved points (keyed on them)
    }
  }
  /** AP1b: a ring at each pin of a figure (pose mode's, with its pickers: shown on the selected figure, never in a pass). */
  private syncPins(e: Entry): void {
    const pins = resolvePins(e.doc.pose?.pins as Pins, e.doc.pose?.contacts as Contacts, Object.keys(e.doc.pose?.contacts ?? {}).length ? this.framesOf(e, this.lastDoc) : null), key = JSON.stringify(pins)
    if (!e.figure || !e.pickers || e.pinKey === key) return
    e.pinKey = key
    for (const m of e.pickers.filter((p) => p.userData.pin)) { m.removeFromParent(); (m as THREE.Mesh).geometry.dispose() }
    e.pickers = e.pickers.filter((p) => !p.userData.pin)
    for (const [end, at] of Object.entries(pins)) {
      if (!at) continue
      const m = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.01, 6, 24), this.pinMat)
      m.rotation.x = Math.PI / 2; m.position.set(at[0], at[1], at[2]); m.userData.pin = end; m.renderOrder = 12
      m.raycast = () => {}                                                            // a marker: the hand's / foot's cube is the handle
      e.holder.add(m); e.pickers.push(m)                                             // the figure's own space (the pelvis is its child)
    }
    this.showPickers()
  }
  private commitPose(): void {
    const id = this.posing?.id ?? this.ik?.id
    if (!id) return
    const e = this.entries.get(id)
    let joints = this.jointsOf(id)
    if (joints && e && gazeTarget(e.doc.pose?.gaze as Gaze | null, this.framesOf(e, this.lastDoc))) joints = withOwnHead(joints, e.doc.pose)   // review K57: not the gaze's turn
    if (joints) this.hooks.onPosed(id, joints, this.ik ? this.ik.chain : chainOf(this.posing?.joint))
    this.seatIk()                                                  // viewport check: the handle stays on the hand for the next drag (it was removed after each)
  }
  private endIk(): void { if (this.ik) { this.scene.remove(this.ik.proxy); this.ik = null } }
  private endPosing(): void {
    this.endIk(); this.posing = null
    if (this.fingering) { this.entries.get(this.fingering.id)?.detailed?.hold(null); this.fingering = null }
  }

  // ---- picking and placement ----------------------------------------------------------------------------------------------------
  /** Client → NDC of the camera being looked through: the whole canvas in the free view, the letterboxed frame in the camera view. */
  private ndc(x: number, y: number): THREE.Vector2 {
    const r = this.canvas.getBoundingClientRect()
    const f = this.view === 'camera' ? this.frameRect() : { x: 0, y: 0, w: this.w, h: this.h }
    return new THREE.Vector2(((x - r.left - f.x) / f.w) * 2 - 1, -((y - r.top - f.y) / f.h) * 2 + 1)
  }
  /** Client-space position of a joint or an IK handle of the selected figure (the dev hook and the smoke test drive the mouse with it). */
  /** D240 (the e2e): where a finger joint's picker of the selected figure is on the screen. */
  fingerScreen(bone: string): { x: number; y: number } | null {
    const e = this.selectedId ? this.entries.get(this.selectedId) : undefined
    const f = e?.detailed?.fingerJoints.find((x) => x.name === bone)
    if (!e || !f) return null
    e.holder.updateWorldMatrix(true, true)
    const p = f.bone.getWorldPosition(new THREE.Vector3()).project(this.camera())
    const r = this.canvas.getBoundingClientRect()
    const fr = this.view === 'camera' ? this.frameRect() : { x: 0, y: 0, w: this.w, h: this.h }
    return { x: r.left + fr.x + ((p.x + 1) / 2) * fr.w, y: r.top + fr.y + ((1 - p.y) / 2) * fr.h }
  }
  /** D240 (the e2e): the finger joint under the rings turned by `deg` about its own X, as a drag of the rings would, and committed. */
  turnHeldFinger(deg: number): boolean {
    const f = this.fingering
    const b = f ? this.entries.get(f.id)?.detailed?.fingerJoints.find((x) => x.name === f.bone)?.bone : undefined
    if (!b) return false
    b.rotateX(THREE.MathUtils.degToRad(deg)); this.followAll(); this.commitFinger(); this.dirty = true
    return true
  }
  screenOf(at: TreeJoint | Chain): { x: number; y: number } | null {
    const e = this.selectedId ? this.entries.get(this.selectedId) : undefined
    if (!e?.figure) return null
    e.holder.updateWorldMatrix(true, true)
    const c = at in CHAINS ? figureChain(e.figure.limbs, at as Chain) : undefined
    const p = c ? e.figure.joints[c.lower].localToWorld(new THREE.Vector3(0, -c.b, 0)) : (e.pickers?.find((m) => m.userData.more && m.userData.joint === at) ?? e.figure.joints[at as TreeJoint]).getWorldPosition(new THREE.Vector3())
    p.project(this.camera())
    const r = this.canvas.getBoundingClientRect()
    const f = this.view === 'camera' ? this.frameRect() : { x: 0, y: 0, w: this.w, h: this.h }
    return { x: r.left + f.x + ((p.x + 1) / 2) * f.w, y: r.top + f.y + ((1 - p.y) / 2) * f.h }
  }
  private camera(): THREE.Camera { return this.view === 'camera' ? this.shot : this.free }
  /** What is under a client-space point: an object, a joint picker or an IK handle of the selected figure, or nothing. */
  pick(x: number, y: number): Pick {
    this.ray.setFromCamera(this.ndc(x, y), this.camera())
    // pose mode: the selected figure's pickers first — a joint sphere sits inside its limb, so the body would always win on distance; review
    // K108: before the path's points too (drawn over everything, a foot's cube lost to the path point under it)
    const sel = this.selectedId ? this.entries.get(this.selectedId) : undefined
    if (this.poseMode && sel?.pickers && sel.doc.visible) {
      const hit = this.ray.intersectObjects(sel.pickers.filter((p) => p.visible), false)[0]
      const fingers = sel.pickers.filter((p) => p.visible && p.userData.finger)          // D240: the small finger joints before the wrist's sphere around them
      const fh = fingers.length ? this.ray.intersectObjects(fingers, false)[0] : undefined
      if (fh) return { id: this.selectedId, finger: fh.object.userData.finger as string }
      if (hit) return hit.object.userData.joint ? { id: this.selectedId, joint: hit.object.userData.joint as TreeJoint } : { id: this.selectedId, ik: hit.object.userData.ik as Chain }
    }
    const tk = this.trail?.group.visible ? this.ray.intersectObjects(this.trail.dots, false)[0] : undefined   // CV2 (D243): a trail's key dot first — it is small
    if (tk && this.trail) return { id: this.trail.id, trailKey: tk.object.userData.trailKey as number }
    const dots = [...this.paths.values(), ...this.handles.values()].flatMap((p) => (p.obj.visible ? p.dots : []))   // C2 (P9): a path point before the things — it is small and lies on the floor
    const dot = dots.length ? this.ray.intersectObjects(dots, false)[0] : undefined
    if (dot) { const pp = dot.object.userData.pathPoint as { id: string; index: number; path?: string }; return { id: pp.id, pathPoint: pp.index, path: pp.path } }
    const shells = [...this.entries.values()].flatMap((e) => (e.doc.visible ? e.proxy?.meshes ?? [] : []))                // CS3: a figure is its shell
    // viewport check: a figure at body scale 1 is its Detailed mannequin alone (the Simple shapes hidden) — it was not pickable; skinned meshes
    // keep the bounding sphere of their first pick, so a shell that moved missed the clicks: recomputed from the bones now
    const detailed = [...this.entries.values()].flatMap((e) => (e.doc.visible && e.detailed ? [e.detailed.object] : []))
    for (const root of [...shells, ...detailed]) root.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh) (m as unknown as { boundingSphere: THREE.Sphere | null }).boundingSphere = null })
    const hits = this.ray.intersectObjects([...[...this.entries.values()].map((e) => e.body), ...shells, ...detailed, ...this.camHelpers.values()], true)   // D119: the cameras' bodies too
    for (const h of hits) {
      let hidden = false
      for (let p: THREE.Object3D | null = h.object; p; p = p.parent) if (!p.visible) { hidden = true; break }
      if (hidden || h.object.userData.joint || h.object.userData.ik || h.object.userData.finger) continue
      for (let o: THREE.Object3D | null = h.object; o; o = o.parent) {
        const id = o.userData.stageId as string | undefined
        if (id) return { id }
        const cam = o.userData.cameraId as string | undefined
        if (cam) return { id: null, camera: cam }
      }
    }
    return { id: null }
  }
  /** PW1 (D272): the bodies a thing can stand on — sets, blocks, meshes and props (not figures, lights, planes or cameras), hidden ones
   *  and `except` left out. */
  private surfaces(except?: string): THREE.Object3D[] {
    return [...this.entries.values()].filter((e) => e.doc.visible !== false && e.doc.id !== except && (e.doc.kind === 'set' || e.doc.kind === 'prop' || e.doc.kind === 'mesh'))
      .map((e) => e.body)
  }
  /** Where a client-space point lands: the first surface hit (a set, a table top, a shelf — PW1), else the floor; null when the ray misses
   *  the floor too. */
  place(x: number, y: number): number[] | null {
    this.ray.setFromCamera(this.ndc(x, y), this.camera())
    const sets = this.surfaces()
    const hits = this.ray.intersectObjects(sets, true).filter((h) => h.distance > NEAR_HIT)   // W37: a camera on or in a set's surface hit it at its own position
    if (hits.length) {
      const h = hits[0], p = h.point.clone()
      const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : null
      if (n && n.y < STANDS_ON) {                                                    // M10 (W34): a wall, a backdrop or a ceiling — not the air in front of it:
        if (n.dot(this.ray.ray.direction) > 0) n.negate()                            // the side the camera sees
        if (Math.abs(n.y) < STANDS_ON) p.addScaledVector(new THREE.Vector3(n.x, 0, n.z).normalize(), OFF_WALL)   // a step out from the wall,
        this.ray.set(p.clone().setY(p.y + 0.01), DOWN)                               // then down onto the floor below it
        const below = this.ray.intersectObjects(sets, true).find((d) => d.face && d.face.normal.clone().transformDirection(d.object.matrixWorld).y > STANDS_ON)
        p.y = below ? below.point.y : 0
      }
      return [+p.x.toFixed(3), +Math.max(0, p.y).toFixed(3), +p.z.toFixed(3)]
    }
    const p = new THREE.Vector3()
    if (this.ray.ray.intersectPlane(this.floor, p)) return [+p.x.toFixed(3), 0, +p.z.toFixed(3)]
    return null
  }
  /** PW1 (D272): the object stood on what is below it — the first upward-facing surface under its footprint's centre (another thing's top,
   *  a set's floor), else the floor at 0: its new position, its bottom on that surface; null for an unknown object. */
  dropToSurface(id: string): number[] | null {
    const e = this.entries.get(id)
    if (!e) return null
    e.holder.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(e.body)
    if (box.isEmpty()) return null
    const c = box.getCenter(new THREE.Vector3())
    this.ray.set(new THREE.Vector3(c.x, box.min.y - 0.001, c.z), DOWN)
    const hit = this.ray.intersectObjects(this.surfaces(id), true)
      .find((h) => h.face && h.face.normal.clone().transformDirection(h.object.matrixWorld).y > STANDS_ON)
    const ground = hit ? hit.point.y : 0
    const pos = e.doc.transform.pos
    return [pos[0], +(pos[1] + (ground - box.min.y)).toFixed(3), pos[2]]
  }
  /** The viewport's centre on the floor — where "Add" puts things. */
  centre(): number[] { const r = this.canvas.getBoundingClientRect(); return this.place(r.left + r.width / 2, r.top + r.height / 2) ?? [0, 0, 0] }

  // ---- K5b (proto03 15, D212): the sketch ------------------------------------------------------------------------------------------
  /** The scene's sketch as the document has it now; drawn when what shows at the frame changed. */
  setSketch(layers: readonly SketchLayer[] | null | undefined): void {
    this.sketchLayers = (layers ?? []) as SketchLayer[]
    this.renderSketch()
  }
  private lineOf(points: number[][], width: number, colour: string): Line2 {
    const g = new LineGeometry()
    g.setPositions(points.flat())
    const m = new LineMaterial({ color: new THREE.Color(colour).getHex(), linewidth: width, worldUnits: false, depthTest: false, transparent: true })
    m.resolution.set(this.w, this.h)
    const l = new Line2(g, m)
    l.computeLineDistances()
    l.renderOrder = 10
    return l
  }
  private sketchResolution(): void {
    this.sketchGroup.traverse((o) => { const m = (o as Line2).material as LineMaterial | undefined; if (m && 'resolution' in m) m.resolution.set(this.w, this.h) })
    if (this.drawing) (this.drawing.line.material as LineMaterial).resolution.set(this.w, this.h)
  }
  /** The strokes that show at the viewport's frame (each shown layer's holding key), drawn over everything as screen-wide lines. */
  private renderSketch(): void {
    const shown = drawingAt(this.sketchLayers, this.viewFrame)
    const sig = JSON.stringify(shown.map((x) => [x.layer.id, x.layer.colour, x.key.frame, x.key.strokes]))
    if (sig === this.sketchSig) return
    this.sketchSig = sig
    for (const c of [...this.sketchGroup.children]) { this.sketchGroup.remove(c); disposeObject(c) }
    for (const { layer, key } of shown) for (const st of key.strokes) this.sketchGroup.add(this.lineOf(st.points, st.width, st.colour || layer.colour))
    this.dirty = true
  }
  /** Where a stroke is laid: the plane facing the camera looked through, through the point it orbits (free view) or aims at (its camera). */
  private drawingPlane(): { p: number[]; n: number[] } {
    const cam = this.camera() as THREE.PerspectiveCamera
    const n = new THREE.Vector3()
    cam.getWorldDirection(n)
    let p: THREE.Vector3
    if (this.view === 'camera' && this.activeCam) p = new THREE.Vector3(...(this.activeCam.target as [number, number, number]))
    else p = this.orbit.target.clone()
    if (p.clone().sub(cam.position).dot(n) < 0.2) p = cam.position.clone().add(n.clone().multiplyScalar(5))   // the target behind: 5 m ahead
    return { p: [p.x, p.y, p.z], n: [-n.x, -n.y, -n.z] }
  }
  private onDrawingPlane(x: number, y: number, plane: { p: number[]; n: number[] }): number[] | null {
    this.ray.setFromCamera(this.ndc(x, y), this.camera())
    const o = this.ray.ray.origin, d = this.ray.ray.direction
    return onPlane([o.x, o.y, o.z], [d.x, d.y, d.z], plane.p, plane.n)
  }
  /** A stroke begins under the pointer (Draw): the orbit held while it is drawn. */
  beginStroke(x: number, y: number, width: number, colour: string): boolean {
    const plane = this.drawingPlane()
    const at = this.onDrawingPlane(x, y, plane)
    if (!at) return false
    const line = this.lineOf([at, at], width, colour)
    this.scene.add(line)
    this.drawing = { screen: [[x, y]], world: [at], plane, width, colour, line }
    this.orbit.enabled = false
    this.dirty = true
    return true
  }
  extendStroke(x: number, y: number): void {
    const d = this.drawing
    if (!d) return
    const last = d.screen[d.screen.length - 1]
    if (Math.hypot(x - last[0], y - last[1]) < 1.5) return
    const at = this.onDrawingPlane(x, y, d.plane)
    if (!at) return
    d.screen.push([x, y]); d.world.push(at)
    const g = new LineGeometry()
    g.setPositions(d.world.length > 1 ? d.world.flat() : [...at, ...at])
    d.line.geometry.dispose(); d.line.geometry = g
    d.line.computeLineDistances()
    this.dirty = true
  }
  /** The stroke ends: its points thinned as the screen saw them, in the scene (null when it is a click, not a line). */
  endStroke(): number[][] | null {
    const d = this.drawing
    this.drawing = null
    this.orbit.enabled = this.view === 'free'
    if (!d) return null
    this.scene.remove(d.line); disposeObject(d.line)
    this.dirty = true
    if (d.screen.length < 2) return null
    const kept = simplify(d.screen, 1.2)
    const idx = new Map(d.screen.map((p, i) => [p, i]))
    const world = kept.map((p) => d.world[idx.get(p)!])
    return world.length >= 2 ? rounded(world) : null
  }
  get isDrawing(): boolean { return !!this.drawing }
  /** The stroke under the pointer that shows now (within `tol` px of its line): its layer, its key's frame and its index there. */
  strokeAt(x: number, y: number, tol = 8): { layer: string; frame: number; index: number } | null {
    const cam = this.camera()
    const r = this.canvas.getBoundingClientRect()
    const f = this.view === 'camera' ? this.frameRect() : { x: 0, y: 0, w: this.w, h: this.h }
    const v = new THREE.Vector3()
    let best: { layer: string; frame: number; index: number } | null = null, bestD = tol
    for (const { layer, key } of drawingAt(this.sketchLayers, this.viewFrame)) {
      key.strokes.forEach((st, index) => {
        const line: Pt[] = st.points.map((p) => { v.set(p[0], p[1], p[2]).project(cam); return [r.left + f.x + ((v.x + 1) / 2) * f.w, r.top + f.y + ((1 - v.y) / 2) * f.h] })
        const dd = distToLine([x, y], line)
        if (dd <= bestD) { bestD = dd; best = { layer: layer.id, frame: key.frame, index } }
      })
    }
    return best
  }
  /** K5b (a dev hook's check): a stroke's points as the screen shows them now. */
  strokeOnScreen(layer: string, frame: number, index: number): Pt[] | null {
    const k = this.sketchLayers.find((l) => l.id === layer)?.keys.find((x) => x.frame === frame)
    const st = k?.strokes[index]
    if (!st) return null
    const cam = this.camera(), r = this.canvas.getBoundingClientRect(), v = new THREE.Vector3()
    const f = this.view === 'camera' ? this.frameRect() : { x: 0, y: 0, w: this.w, h: this.h }
    return st.points.map((p) => { v.set(p[0], p[1], p[2]).project(cam); return [r.left + f.x + ((v.x + 1) / 2) * f.w, r.top + f.y + ((1 - v.y) / 2) * f.h] as Pt })
  }

  // ---- the document → the scene ---------------------------------------------------------------------------------------------------
  sync(doc: StageDoc): void {
    this.setSketch((doc as { sketch?: SketchLayer[] }).sketch)                    // K5b: the strokes at the frame
    const seen = new Set<string>()
    let rebuilt = false
    const was = this.solidCast
    this.solidCast = doc.purpose === 'keyframe'
    for (const o of doc.objects) {
      seen.add(o.id)
      let e = this.entries.get(o.id)
      if (!e || (was !== this.solidCast && o.kind === 'mannequin' && !!o.profile_id && !o.shadow_proxy) || e.doc.kind !== o.kind || e.doc.preset !== o.preset || e.doc.asset_id !== o.asset_id || JSON.stringify((e.doc as { body?: unknown }).body ?? null) !== JSON.stringify((o as { body?: unknown }).body ?? null)
        || (e.doc.detail ?? null) !== (o.detail ?? null) || (e.doc.shadow_proxy ?? null) !== (o.shadow_proxy ?? null) || (e.doc.floor_y ?? null) !== (o.floor_y ?? null)
        || (e.doc.height_m ?? null) !== (o.height_m ?? null) || JSON.stringify(e.doc.place_set ?? null) !== JSON.stringify(o.place_set ?? null) || !!e.doc.walls_open !== !!o.walls_open
        || JSON.stringify(e.doc.surfaces ?? {}) !== JSON.stringify(o.surfaces ?? {})                        // PW2a: a block's faces
        || (e.doc.ground !== o.ground && JSON.stringify(e.doc.ground ?? null) !== JSON.stringify(o.ground ?? null)) || JSON.stringify(e.doc.sky ?? null) !== JSON.stringify(o.sky ?? null)   // PW4
        || (((o.kind === 'prop' && Object.keys(o.surfaces ?? {}).length > 0) || o.ground) && e.doc.transform.scale.join() !== o.transform.scale.join())) {   // its tiles follow its size
        if (e) this.disposeEntry(e)                                                  // V78: the old one's GPU resources go with it
        rebuilt = true
        e = this.build(o)
        this.entries.set(o.id, e)
        this.scene.add(e.holder)                                                     // placeChildren hangs it under its parent below
      }
      const t = o.transform
      if (!(this.gizmo.dragging && this.gizmo.object === e.holder)) {                // V83: not under the hand that drags it (a save's reply, playback)
        e.holder.position.set(t.pos[0], t.pos[1], t.pos[2])
        e.holder.rotation.set(rad(t.rot[0]), rad(t.rot[1]), rad(t.rot[2]))
        e.holder.scale.set(t.scale[0], t.scale[1], t.scale[2])
      }
      e.holder.visible = o.visible
      e.proxy?.meshes.forEach((m) => { m.visible = o.visible })                     // E23d: a hidden figure's proxy casts nothing
      const posedHere = this.gizmo.dragging && (this.ik?.id === o.id || this.posing?.id === o.id)   // viewport check: not under the hand that poses it
      if (e.figure && o.pose && !posedHere && (e.doc.pose?.preset !== o.pose.preset || JSON.stringify(e.doc.pose?.joints) !== JSON.stringify(o.pose.joints) || (e.doc.pose?.ground ?? 0) !== (o.pose.ground ?? 0)
        || JSON.stringify(e.doc.pose?.gaze ?? null) !== JSON.stringify(o.pose.gaze ?? null) || JSON.stringify(e.doc.pose?.contacts ?? {}) !== JSON.stringify(o.pose.contacts ?? {}))) {   // AP1b, the rest: a gaze or a hold let go gives the pose back
        applyPose(e.figure.joints, POSES[o.pose.preset ?? 'stand'] ?? POSES.stand, o.pose.joints, o.pose.ground ?? 0)
        if (this.ik?.id === o.id) this.seatIk()                                     // Mirror, a preset, undo: the handle follows the hand (they were lost)
      }
      e.doc = o
      this.syncPins(e)
    }
    for (const [id, e] of [...this.entries]) if (!seen.has(id)) { this.disposeEntry(e); this.entries.delete(id); if (this.selectedId === id) this.select(null) }
    const sky = doc.objects.find((o) => o.sky?.haze && o.visible)?.sky                          // PW4 (D276): the haze, by distance
    this.grid.visible = !doc.objects.some((o) => o.ground && o.visible)                         // the floor's guide pokes through a ground's dips
    this.scene.fog = sky ? new THREE.Fog(sky.haze_colour, sky.haze_from, sky.haze_to) : null
    if (rebuilt) { this.showPickers(); this.seatIk() }                                // review K108: an undo that rebuilt the posed figure keeps its pickers and its handle
    if (!this.gizmo.dragging) {                                                       // viewport check: a rebuilt entry (♀/♂, a body, a shell) or a lock
      const o = this.gizmo.object
      let inScene = false
      for (let q: THREE.Object3D | null = o ?? null; q; q = q.parent) if (q === this.scene) { inScene = true; break }
      const sel = this.selectedId ? this.entries.get(this.selectedId) : undefined
      if ((o && !inScene) || (sel && sel.doc.locked && o === sel.holder) || (sel && !o && !sel.doc.locked && this.tool !== 'select' && this.tool !== 'path')) this.refreshGizmo()
    }
    this.placeChildren()
    this.holdContacts(doc)
    this.syncLight(doc)
    this.followAll()
    this.placeHeld()
    this.syncPaths(doc)
    this.syncHandles(doc)
    // cameras: helpers for the inactive ones, the active one drives the render camera
    const cams = new Set(doc.cameras.map((c) => c.id))
    for (const [id, h] of [...this.camHelpers]) if (!cams.has(id)) { this.scene.remove(h); disposeObject(h, this.sharedMaterials()); this.camHelpers.delete(id) }   // review K93: its box and lens freed
    for (const c of doc.cameras) {
      let h = this.camHelpers.get(c.id)
      if (!h) { h = this.cameraGlyph(c.id); this.camHelpers.set(c.id, h); this.scene.add(h) }
      this.camTargets.set(c.id, c.target)
      if (!(this.gizmo.dragging && this.gizmo.object === h)) {                                              // D119: not under the hand that drags or turns it
        h.position.set(c.pos[0], c.pos[1], c.pos[2])
        h.lookAt(c.target[0], c.target[1], c.target[2])
        h.rotateZ(rad(-c.roll))                                                                            // the glyph looks down +Z, the camera down −Z: the roll turns the other way
      }
      h.visible = this.view === 'free' && !this.alone
      ;(h.children[0] as THREE.Mesh).material = c.id === doc.active_camera ? this.camActiveMat : this.camMat
    }
    if (this.selectedCamId && !cams.has(this.selectedCamId)) this.selectCamera(null)
    else if (this.selectedCamId) { const h = this.camHelpers.get(this.selectedCamId); if (h) this.selection.setFromObject(h); this.selection.visible = this.view === 'free' }
    this.applyShot(doc.cameras.find((c) => c.id === doc.active_camera) ?? doc.cameras[0] ?? null)
    if (this.selectedId && this.entries.has(this.selectedId)) this.outline(this.entries.get(this.selectedId)!)
    this.dirty = true
  }
  /** E23c, D110 (PS4): each visible `light` object is a sun from its position towards its aim, with its strength, colour and shadow (the
   *  first three that cast one; its softness the shadow map's blur radius); a light without settings shines as E23c's key (2.3, white,
   *  hard, a metre above the origin). The sky (hemisphere) is the stage's ambient level — 0.85 under lights, 1.1 without. With no light,
   *  the fixed key of before, without shadows. */
  private syncLight(doc: StageDoc): void {
    const on = doc.objects.filter((o) => o.kind === 'light' && o.visible)
    for (const [id, l] of [...this.lights]) if (!on.some((o) => o.id === id)) { this.scene.remove(l.light, l.light.target, l.aim); l.light.shadow.map?.dispose(); l.aim.geometry.dispose(); this.lights.delete(id) }
    let shadows = 0
    for (const o of on) {
      let l = this.lights.get(o.id)
      if (!l) {
        const light = new THREE.DirectionalLight(0xffffff, 2.3)
        light.shadow.mapSize.set(2048, 2048)
        Object.assign(light.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 0.5, far: 40 })
        light.shadow.bias = -0.0004; light.shadow.normalBias = 0.02
        const aim = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), this.aimMat)
        aim.userData.helper = true
        l = { light, aim }
        this.lights.set(o.id, l)
        this.scene.add(light, light.target, aim)
      }
      const s = o.light ?? { intensity: 2.3, colour: '#ffffff', softness: 0, shadows: true, target: [0, 1, 0] }
      const p = o.transform.pos, t = s.target
      l.light.position.set(p[0], p[1], p[2]); l.light.target.position.set(t[0], t[1], t[2]); l.light.target.updateMatrixWorld()
      l.light.intensity = s.intensity; l.light.color.set(s.colour)
      l.light.castShadow = s.shadows && shadows < 3
      if (l.light.castShadow) shadows++
      l.light.shadow.radius = 1 + s.softness * 7
      l.aim.geometry.setFromPoints([new THREE.Vector3(p[0], p[1], p[2]), new THREE.Vector3(t[0], t[1], t[2])]); l.aim.computeLineDistances()
      l.aim.visible = this.view === 'free'
    }
    this.key.visible = !on.length; this.key.castShadow = false
    this.key.position.set(4, 8, 6); this.key.target.position.set(0, 0, 0); this.key.intensity = 1.6; this.key.target.updateMatrixWorld()
    this.hemi.intensity = doc.ambient ?? (on.length ? 0.85 : 1.1)
  }
  private camMat = new THREE.MeshBasicMaterial({ color: 0x8899bb, wireframe: true })
  private camActiveMat = new THREE.MeshBasicMaterial({ color: 0xf0b040, wireframe: true })
  private cameraGlyph(id: string): THREE.Object3D {
    const g = new THREE.Group()
    g.userData.cameraId = id                                           // D119 (SC1): picked and dragged like an object
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.3), this.camMat); g.add(body)
    const lens = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.2, 4, 1, true), this.camMat); lens.rotation.x = -Math.PI / 2; lens.position.z = 0.25; g.add(lens)
    return g
  }
  private build(o: StageObject): Entry {
    const holder = new THREE.Group()
    holder.userData.stageId = o.id
    let body: THREE.Object3D
    let figure: Mannequin | undefined
    let pickers: THREE.Object3D[] | undefined
    if (o.kind === 'mannequin') {
      figure = mannequin(this.ghost(o) ? this.ghostMat : this.clayMat, POSES[o.pose?.preset ?? 'stand'] ?? POSES.stand, o.pose?.joints, (o as { body?: Body | null }).body, o.pose?.ground ?? 0)   // CA0: the bound character's body; D183: a ghost until its shell
      body = figure.root
      // ST2: a picker sphere on every joint (FK) and a handle at each hand and foot (IK), hidden until pose mode
      pickers = []
      for (const j of JOINTS) {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), this.pickerMat)
        m.userData.joint = j; m.renderOrder = 10; m.visible = false
        figure.joints[j].add(m); pickers.push(m)
      }
      for (const [chain, c] of Object.entries(CHAINS)) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.07), this.ikMat)
        m.position.set(0, -figureChain(figure.limbs, chain as Chain).b, 0); m.userData.ik = chain; m.renderOrder = 11; m.visible = false
        figure.joints[c.lower].add(m); pickers.push(m)
      }
    } else if (o.sky) body = this.buildSky(o.sky)                                           // PW4 (D276): before the sets
    else if (o.kind === 'set' && o.preset === 'image' && o.asset_id) body = this.buildImageSet(o)
    else if (o.kind === 'set' && o.preset === 'built' && o.place_set) body = this.buildPlaceSet(o.place_set, !!o.walls_open)   // CW6: a place's set
    else if (o.kind === 'set' && o.preset === 'built') body = new THREE.Group() as THREE.Object3D                      // PW3 (D275): a place of pieces alone — they stand beside it (pieces.ts)
    else if (o.kind === 'set') body = buildSet(o.preset ?? '', this.setMat)                         // the line-up's wall (RS8: the preset sets retired)
    else if (o.ground) body = this.buildGround(o)                                                   // PW4 (D276)
    else if (o.kind === 'prop' && Object.keys(o.surfaces ?? {}).length) body = this.buildSurfacedBlock(o)   // PW2a (D273)
    else if (o.kind === 'prop') body = prop(o.preset ?? 'block', this.clayMat)
    else if (o.kind === 'mesh' && o.asset_id) {
      // P18 (D84): a GLB prop from the Catalogue — a placeholder box until the file arrives, then the model stood on the floor at its own size
      const group = new THREE.Group()
      const stub = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshBasicMaterial({ color: 0x8899bb, wireframe: true }))
      stub.position.y = 0.25
      group.add(stub)
      const id = o.id
      this.track(this.glb(o.asset_id).then((model) => {                             // PW4: parsed once, however many copies
        const e = this.entries.get(id)
        if (!e || e.body !== group || this.disposed) return
        const box = new THREE.Box3().setFromObject(model, true)                 // SC3d: its vertices, not its boxes turned (D109's upright turn inflates those)
        const c = box.getCenter(new THREE.Vector3())
        const size = box.getSize(new THREE.Vector3())
        const s = o.height_m ? o.height_m / Math.max(1e-6, sizedExtent(size.x, size.y, size.z)) : 1   // CW4: at its height (an image → 3D model is unit-sized); W38: a flat thing by its longest side
        model.scale.multiplyScalar(s)
        model.position.sub(new THREE.Vector3(c.x, box.min.y, c.z).multiplyScalar(s))   // centred on its footprint, standing on the floor
        model.traverse((m) => { m.userData.stageId = id; const mm = m as THREE.Mesh; if (mm.isMesh) { mm.castShadow = true; mm.receiveShadow = true } })   // D109: the model arrives after build() set the body's shadow flags
        const cast = castShown(o)                                                // D283: a picture cast onto it, over its own texture
        if (cast) this.showCast(model, cast)
        group.remove(stub)
        group.add(model)
        group.userData.model = model
        this.meshesLoaded.add(id)
        if (this.selectedId && this.selectedId === id.split('~p')[0]) this.outline(this.entries.get(this.selectedId) ?? e)
        this.dirty = true
        if (this.hooks.onMeshThumb && o.asset_id && !cast) { const aid = o.asset_id; void this.thumbnailOf(model).then((b) => this.hooks.onMeshThumb?.(aid, b)).catch(() => {}) }
      }).catch((err: unknown) => { this.meshesFailed.set(id, String(err)); this.dirty = true }))
      body = group
    }
    else if (o.kind === 'plane' && o.asset_id) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, transparent: true })
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.9), mat)
      mesh.position.y = 0.9
      this.track(this.texLoader.loadAsync(api.assetUrl(o.asset_id)).then((tex) => {
        tex.colorSpace = THREE.SRGBColorSpace
        mat.map = tex; mat.needsUpdate = true
        const img = tex.image as { width?: number; height?: number }
        if (img?.width && img?.height) { mesh.scale.set(1, (img.height / img.width) / (0.9 / 1.6), 1) }
        this.dirty = true
      }))
      body = mesh
    } else if (o.kind === 'light') {
      const g = new THREE.Group()
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffd060 }))
      bulb.userData.helper = true; g.add(bulb)
      body = g
    } else if (o.kind === 'scatter') {
      // K7b (proto03 17): a scatter draws only where it places — its area outlined on the floor, or its path — a helper (no pass shows it);
      // its instances are figures of their own (scatter.ts expands them wherever the scene is read)
      const g = new THREE.Group()
      const pts = (o.scatter?.points ?? []).map((p) => new THREE.Vector3(p[0] - o.transform.pos[0], 0.02, p[1] - o.transform.pos[2]))
      if (pts.length >= 2) {
        const geo = new THREE.BufferGeometry().setFromPoints(pts)
        const mat = new THREE.LineBasicMaterial({ color: 0x7ec8e3 })
        const line = o.scatter?.where === 'area' ? new THREE.LineLoop(geo, mat) : new THREE.Line(geo, mat)
        line.userData.helper = true
        g.add(line)
      }
      body = g
    } else body = prop('block', this.clayMat)
    body.traverse((c) => { c.userData.stageId = o.id; const m = c as THREE.Mesh; if (m.isMesh && !c.userData.helper && o.kind !== 'plane' && !c.userData.unlit) { m.castShadow = true; m.receiveShadow = true } })
    holder.add(body)
    const entry: Entry = { holder, body, doc: o, figure, pickers }
    if (figure?.own) { entry.detailed = modelHands(figure, null); this.fingerPickers(entry) }   // S3 (D316): its fingers are joints of its tree, with or without a mannequin
    if (figure && o.detail) this.attachDetailed(entry, o.detail)
    if (figure && o.shadow_proxy) this.attachProxy(entry, o.shadow_proxy)
    return entry
  }
  /** SC3 (D120): a picture of a place as its relief (E30) — the GLB in the picture camera's frame (that camera at the origin looking down
   *  −Z), raised so the relief's floor meets the stage floor; unlit, since the picture is already lit (it is the plate); it casts no shadow
   *  (a shell around everything would darken the whole set). SC3b: it catches the figures' shadows — in the lit passes (the clay takes the
   *  relief's shape) and, through a shadow-only copy of the relief over the picture, in the viewport and the beauty pass; and the picture
   *  itself stands as a backdrop at the far depth, so what MoGe masked (the sky) and the seams a move opens show the picture, not the dark
   *  (D120: the masked pixels as a backdrop). A wire floor stands in until it loads. */
  private buildImageSet(o: StageObject): THREE.Object3D {
    const group = new THREE.Group()
    const lift = -(o.floor_y ?? -1)
    const stub = new THREE.Mesh(new THREE.BoxGeometry(4, 0.02, 4), new THREE.MeshBasicMaterial({ color: 0x8899bb, wireframe: true }))
    stub.position.set(0, 0.01, -3)
    group.add(stub)
    const id = o.id
    this.track(this.glb(o.asset_id!).then((model) => {
      const e = this.entries.get(id)
      if (!e || e.body !== group || this.disposed) return
      model.position.y = lift
      const surfaces: THREE.Mesh[] = []
      model.traverse((m) => {
        m.userData.stageId = id
        const mm = m as THREE.Mesh
        if (!mm.isMesh) return
        const was = mm.material as THREE.MeshStandardMaterial
        mm.material = new THREE.MeshBasicMaterial({ map: was.map ?? null, color: was.map ? 0xffffff : 0x9a9a9a, side: THREE.DoubleSide })
        mm.castShadow = false; mm.receiveShadow = true; mm.userData.unlit = true      // SC3b: the lit passes' override material shows the shadows
        surfaces.push(mm)
      })
      for (const mm of surfaces) {                                                    // SC3b: the shadow-only copy over the picture
        const c = new THREE.Mesh(mm.geometry, this.catcherMat)
        c.position.copy(mm.position); c.quaternion.copy(mm.quaternion); c.scale.copy(mm.scale)
        c.receiveShadow = true; c.castShadow = false; c.renderOrder = 1
        Object.assign(c.userData, { stageId: id, unlit: true, catcher: true })
        mm.parent?.add(c)
      }
      group.remove(stub)
      group.add(model)
      if (o.plate_asset_id) this.attachBackdrop(id, group, model, o.plate_asset_id, o.lens_deg ?? 60, lift)
      this.meshesLoaded.add(id)
      if (this.selectedId && this.selectedId === id.split('~p')[0]) this.outline(this.entries.get(this.selectedId) ?? e)
      this.dirty = true
    }).catch((err: unknown) => { this.meshesFailed.set(id, String(err)); this.dirty = true }))
    return group
  }
  /** SC3b: shadows only, over a picture set's relief (transparent elsewhere); drawn just in front of the relief it copies. */
  private catcherMat = new THREE.ShadowMaterial({ opacity: 0.42, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, depthWrite: false })
  /** SC3b (D120): the picture as a backdrop just behind the relief's farthest point, filling the picture camera's view at that depth (the
   *  lens and the picture's aspect) — what MoGe masked (the sky) and a seam a move opens show the picture. Out of the set's bounds and
   *  picking (an empty bounding box), unlit, no shadows; the clay, depth, normal and mask passes leave it out (hideBackdrops). */
  private attachBackdrop(id: string, group: THREE.Group, model: THREE.Object3D, plateId: string, lensDeg: number, lift: number): void {
    this.track(new THREE.TextureLoader().loadAsync(api.assetUrl(plateId)).then((tex) => {
      const e = this.entries.get(id)
      if (!e || e.body !== group || this.disposed) { tex.dispose(); return }
      tex.colorSpace = THREE.SRGBColorSpace
      const img = tex.image as { width: number; height: number }
      const box = new THREE.Box3().setFromObject(model)                              // the relief in the set's own frame (the picture camera at y = lift)
      const far = Math.max(2, -box.min.z) * 1.02
      const hfov = rad(Math.min(150, Math.max(20, lensDeg)))
      const w = 2 * far * Math.tan(hfov / 2), h = w * (img.height / Math.max(1, img.width))
      // SC3e: a margin past the picture's edge repeating its edge pixels (the texture clamps) — a frame a little taller or wider than the
      // picture (the final's 832×480 against a 16:9 picture) shows the picture's edge carried on, not a black band
      const geo = new THREE.PlaneGeometry(w * (1 + 2 * BACKDROP_MARGIN), h * (1 + 2 * BACKDROP_MARGIN))
      const uv = geo.getAttribute('uv') as THREE.BufferAttribute
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) - 0.5) * (1 + 2 * BACKDROP_MARGIN) + 0.5, (uv.getY(i) - 0.5) * (1 + 2 * BACKDROP_MARGIN) + 0.5)
      geo.boundingBox = new THREE.Box3()                                              // empty: never in the set's box, the framing or a pick
      const backdrop = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex }))
      backdrop.position.set(0, lift, -far)
      Object.assign(backdrop.userData, { stageId: id, unlit: true, backdrop: true })
      group.add(backdrop)
      this.dirty = true
    }).catch((err: unknown) => this.hooks.onDetailError?.(id, `the picture behind the set: ${err instanceof Error ? err.message : String(err)}`)))
  }
  /** SC3b: the picture sets' backdrops out of a pass (they belong to the viewport and the beauty pass); returns the undo. */
  private hideBackdrops(): () => void {
    const hidden: THREE.Object3D[] = []
    for (const e of this.entries.values()) e.body.traverse((c) => { if (c.userData.backdrop && c.visible) { c.visible = false; hidden.push(c) } })
    const fog = this.scene.fog; this.scene.fog = null                                    // PW4: nor a sky's haze
    return () => { this.scene.fog = fog; for (const c of hidden) c.visible = true }
  }
  /** SC3b, for the tests: what a picture set's relief carries (its surfaces, their shadow copies, the backdrop and its size). */
  imageSetLayers(id: string): { surfaces: number; catchers: number; backdrop: { w: number; h: number; z: number } | null } | null {
    const e = this.entries.get(id)
    if (!e || e.doc.preset !== 'image') return null
    let surfaces = 0, catchers = 0
    let backdrop: { w: number; h: number; z: number } | null = null
    e.body.traverse((c) => {
      const m = c as THREE.Mesh
      if (!m.isMesh) return
      if (c.userData.catcher) catchers++
      else if (c.userData.backdrop) { const g = m.geometry as THREE.PlaneGeometry; backdrop = { w: +g.parameters.width.toFixed(3), h: +g.parameters.height.toFixed(3), z: +c.position.z.toFixed(3) } }
      else if (c.userData.unlit && m.material instanceof THREE.MeshBasicMaterial && (m.material as THREE.MeshBasicMaterial).wireframe !== true) surfaces++
    })
    return { surfaces, catchers, backdrop }
  }
  /** E23d (D105): the figure's shadow proxy — a mesh asset bound to its joints; the dummy then casts nothing. CS3 (proto01_UIcast 06 §2.5,
   *  D136 U6/U8): it is the character's shell, so it is the figure — drawn in clay in the viewport and in every pass (clay, depth, the
   *  masks), bound in its reference's stance by bone heat, its own hands on (D296), and the pose pass's
   *  face and feet points landmarks on it (dressShell). */
  private attachProxy(e: Entry, assetId: string): void {
    const id = e.doc.id
    this.track(new GLTFLoader().loadAsync(api.assetUrl(assetId)).then(async (gltf) => {
      if (this.disposed || this.entries.get(id) !== e || !e.figure) { disposeObject(gltf.scene); return }   // V78
      const fb = (e.doc as { body?: { foot_shape?: FootShapes | null; feet?: number } | null }).body
      const rig = await shellRigBind(assetId, (e.doc.body ?? null) as never, shellPoints(assetId), e.holder)   // D231: its version's rig (the hybrid by default)
      if (this.disposed || this.entries.get(id) !== e || !e.figure) { disposeObject(gltf.scene); return }
      e.holder.updateMatrixWorld(true)
      const px = bindProxy(gltf.scene, e.figure.joints, e.figure.limbs, e.holder, e.doc.pose ?? null, { stance: shellStance(assetId), visible: true, hands: true, points: shellPoints(assetId), markers: e.figure.markers,
        feet: fb?.foot_shape ? { shape: fb.foot_shape, size: fb.feet } : null, ...rig })   // D140: placed by its picture   // CS2: in its reference's stance   // RG2b: its own feet
      for (const m of px.meshes) { m.material = this.clayMat; m.userData.stageId = id; m.visible = e.doc.visible; this.scene.add(m) }
      e.proxy = px
      ownTraverse(e.holder, id, (c) => { const m = c as THREE.Mesh; if (m.isMesh) m.castShadow = false })
      this.dressShell(e)
      this.followAll()
      this.dirty = true
    }).catch((err) => this.hooks.onDetailError?.(id, `shadow proxy: ${err instanceof Error ? err.message : String(err)}`)))
  }
  /** CS3: a figure drawn as its shell — the Detailed mannequin cut to its hands (they cast their shadows), the face's and (once the
   *  mannequin is there) the feet's pose-pass points moved onto the shell's surface. Run when either of the two arrives. */
  private dressShell(e: Entry): void {
    if (!e.proxy || !e.figure) return
    e.unmark?.()
    const fig = e.figure
    const list: Landmark[] = FACE_LANDMARKS.map(([k, ray]) => ({ m: fig.markers[k], ray }))
    e.detailed?.wholebody?.feet.forEach((m, i) => list.push({ m, ray: FEET_LANDMARKS[i] }))
    const d = e.detailed
    e.unmark = e.proxy.landmark(list, e.doc.pose ?? null, d ? () => d.follow(fig.joints, e.doc.pose?.extra, e.doc.pose?.joints) : undefined)
    if (d) { d.handsOnly(true, e.proxy.stub ?? 0, e.proxy.stub === null); d.object.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh) { m.castShadow = true; if (m.material === this.ghostMat) m.material = this.clayMat } }) }   // D183: the shell is here — the hands in clay
  }
  /** CA1: the Detailed level — the starter set's mannequin, loaded once and cloned, follows the figure's joints; the Simple shapes hide
   *  (the joints, pickers and markers stay: they drive the pose and carry the pose pass). Until it loads, or without it, the figure is Simple. */
  private attachDetailed(e: Entry, kind: 'male' | 'female'): void {
    const id = e.doc.id
    this.track(import('./motion/mannequins').then((m) => m.mannequinClone(kind, this.ghost(e.doc) ? this.ghostMat : this.clayMat)).then(({ root, rig }) => {   // D183: a ghost until its shell
      if (this.disposed || this.entries.get(id) !== e || !e.figure) return
      e.holder.updateMatrixWorld(true)
      const b = e.doc.body
      const d = makeDetailed(root, rig, e.figure.joints.root.parent!, e.figure.joints, e.figure.limbs, { hands: b?.hands, feet: b?.feet, head: b?.head, sole: b?.sole, handRest: b?.hand_rest ?? null, feetOut: b?.feet_out ?? 0,
        handShape: (b?.hand_shape as HandShapes | null | undefined) ?? null })   // CS1 (S1, S2); CS2; RG2 (D187): its own hands
      d.object.traverse((c) => { c.userData.stageId = id; const m = c as THREE.Mesh; if (m.isMesh) { m.castShadow = !e.proxy; m.receiveShadow = true } })
      const inside = (o: THREE.Object3D) => { for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === d.object) return true; return false }
      e.figure.root.traverse((c) => { const mesh = c as THREE.Mesh; if (mesh.isMesh && !mesh.userData.joint && !mesh.userData.ik && !mesh.userData.pin && !inside(mesh)) mesh.visible = false })
      e.detailed = e.figure.own ? modelHands(e.figure, d) : d
      if (this.fingering?.id === id) e.detailed.hold(this.fingering.bone)
      e.detailed.follow(e.figure.joints, e.doc.pose?.extra, e.doc.pose?.joints)
      if (!e.figure.own) this.fingerPickers(e)
      this.showPickers()
      if (e.proxy) this.dressShell(e)                                                 // CS3: the shell arrived first
      this.dirty = true
    }).catch((err) => this.hooks.onDetailError?.(id, err instanceof Error ? err.message : String(err))))
  }
  /** D240: a small picker on every finger joint (pose mode, the selected figure), its size the same in the world whatever the rig's scale. */
  private fingerPickers(e: Entry): void {
    const d = e.detailed!, ws = new THREE.Vector3()
    e.holder.updateMatrixWorld(true)
    for (const f of d.fingerJoints) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), this.fingerMat)   // freed with the mannequin
      f.bone.getWorldScale(ws)
      m.scale.setScalar(FINGER_PICKER_M / Math.max(1e-6, ws.x))
      m.userData.finger = f.name; m.renderOrder = 12; m.visible = false
      f.bone.add(m); (e.pickers ??= []).push(m)
    }
  }
  /** S2 (D315): a figure's old turns under the joints' own names (Detailed.named); null while it is Simple or its mannequin still loads — and
   *  (S3) while a figure of its model's own joints has turns under a mannequin's names and no mannequin yet to say what they mean. */
  namedTurns(id: string): ((extra?: Record<string, number[]> | null, all?: boolean) => Turns) | null {
    const e = this.entries.get(id), d = e?.detailed
    if (!e || !d) return null
    const old = (p: { extra?: Record<string, number[]> | null } | null | undefined) => Object.keys(p?.extra ?? {}).some((n) => jointOfOld(n))
    if (e.figure?.own && !d.bones.size && (old(e.doc.pose) || (this.lastDoc ? keyframesOf(this.lastDoc).objects[id] ?? [] : []).some((k) => old(k.pose)))) return null
    return d.named
  }
  /** S2: the bone that is a finger joint of the figure — what the rotate rings go on. */
  boneOf(id: string, joint: string): string | null { return this.entries.get(id)?.detailed?.fingerJoints.find((f) => jointOfOld(f.name) === joint)?.name ?? null }
  /** CA1: a hand preset as the figure's `extra` bone turns — null while the figure is Simple (or its mannequin is still loading). */
  handPreset(id: string, side: 'r' | 'l', preset: HandPreset): Record<string, number[]> | null {
    return this.entries.get(id)?.detailed?.handPreset(side, preset) ?? null
  }
  // CA1: each figure's floor path, smoothed as a clip walks it, with its clicked points — a viewport guide, never in the passes
  private paths = new Map<string, { key: string; obj: THREE.Object3D; line: THREE.Line; dots: THREE.Mesh[] }>()
  private pathMat = new THREE.LineBasicMaterial({ color: 0x5ad0ff })
  private pathDot = new THREE.MeshBasicMaterial({ color: 0x5ad0ff })
  private pathLine(pts: number[][]): THREE.Vector3[] { return measure(pts.map((p) => [p[0], p[1]] as [number, number])).points.map(([x, z]) => new THREE.Vector3(x, 0.01, z)) }
  /** C2 (P9): a path point grabbed in the viewport — the orbit is held while it is dragged; the point and its line follow the floor under
   *  the pointer (movePathPointTo), and the viewport writes the point on release. */
  beginPathDrag(): void { this.orbit.enabled = false }

  // ---- CV2 (D243, proto04_keys 06 §2): the motion trail ---------------------------------------------------------------------------
  private trail: { id: string; group: THREE.Group; line: THREE.Line; ticks: THREE.Points; dots: THREE.Mesh[]; frames: number[]; every: number; span: number } | null = null
  private trailDotMat = new THREE.MeshBasicMaterial({ color: 0xffc24d, depthTest: false, transparent: true })
  private trailDrag: { frame: number; plane: THREE.Plane } | null = null
  /** The end of a figure as it stands at another frame: the entry posed to `at` (its place, its parents', its pose and its held contacts —
   *  the other things as they are now), the end's world point read; `restoreTrail` puts the figure back after a batch. */
  private endAt(id: string, end: Exclude<TrailEnd, 'picked'>, at: StageDoc): THREE.Vector3 | null {
    const e = this.entries.get(id), o = at.objects.find((x) => x.id === id)
    if (!e?.figure || !o) return null
    for (let a: StageObject | undefined = o; a; a = a.parent && !a.parent_joint ? at.objects.find((x) => x.id === a!.parent) : undefined) {
      const h = this.entries.get(a.id)?.holder
      if (h) { h.position.set(a.transform.pos[0], a.transform.pos[1], a.transform.pos[2]); h.rotation.set(rad(a.transform.rot[0]), rad(a.transform.rot[1]), rad(a.transform.rot[2])); h.scale.set(a.transform.scale[0], a.transform.scale[1], a.transform.scale[2]) }
    }
    if (o.pose) applyPose(e.figure.joints, POSES[o.pose.preset ?? 'stand'] ?? POSES.stand, o.pose.joints, o.pose.ground ?? 0)
    e.holder.updateWorldMatrix(true, true)
    const contacts = (o.pose?.contacts ?? {}) as Contacts
    if (o.pose && Object.keys(contacts).length) {                                     // its held hands and feet, as holdContacts holds them
      const all = resolvePins(o.pose.pins as Pins, contacts, this.framesOf(e, at)), held: Pins = {}
      for (const k of Object.keys(contacts) as (keyof Pins)[]) if (all[k]) held[k] = all[k]
      if (Object.keys(held).length) holdPins(e.figure, held, null)
    }
    if (end === 'head') return e.figure.markers[0].getWorldPosition(new THREE.Vector3())
    if (end === 'hips') return e.figure.joints.root.getWorldPosition(new THREE.Vector3())
    const c = figureChain(e.figure.limbs, TRAIL_CHAIN[end]), lower = e.figure.joints[c.lower]
    lower.updateWorldMatrix(true, false)
    return lower.localToWorld(new THREE.Vector3(0, -c.b, 0))
  }
  /** After a batch of `endAt`: the figure and its parents as the document now says (sync's own steps for them). */
  private restoreTrail(id: string): void {
    for (let e = this.entries.get(id); e; e = e.doc.parent && !e.doc.parent_joint ? this.entries.get(e.doc.parent) : undefined) {
      const t = e.doc.transform
      e.holder.position.set(t.pos[0], t.pos[1], t.pos[2]); e.holder.rotation.set(rad(t.rot[0]), rad(t.rot[1]), rad(t.rot[2])); e.holder.scale.set(t.scale[0], t.scale[1], t.scale[2])
      if (e.figure && e.doc.pose) applyPose(e.figure.joints, POSES[e.doc.pose.preset ?? 'stand'] ?? POSES.stand, e.doc.pose.joints, e.doc.pose.ground ?? 0)
    }
    if (this.lastDoc) this.holdContacts(this.lastDoc)
    this.followAll(); this.placeHeld(); this.seatIk()
    this.dirty = true
  }
  /** The trail drawn (null: none): a figure's end read at each sample (`samples`: the document at those frames), or a camera's `points`;
   *  `keys` the keyed frames (a dot each, dragged to re-pose the key), a tick every `every` frames, fading `span` frames from the playhead
   *  (0: none). Never in a pass. */
  setTrail(spec: { id: string; end?: Exclude<TrailEnd, 'picked'>; samples?: { frame: number; doc: StageDoc }[]; points?: { frame: number; at: number[] }[];
    keys: number[]; frame: number; every: number; span: number } | null): void {
    if (this.trail) { this.scene.remove(this.trail.group); disposeObject(this.trail.group, new Set([this.trailDotMat])); this.trail = null }
    if (!spec) { this.dirty = true; return }
    let pts: { frame: number; at: THREE.Vector3 }[] = []
    if (spec.points) pts = spec.points.map((p) => ({ frame: p.frame, at: new THREE.Vector3(p.at[0], p.at[1], p.at[2]) }))
    else if (spec.samples && spec.end) {
      for (const smp of spec.samples) { const v = this.endAt(spec.id, spec.end, smp.doc); if (v) pts.push({ frame: smp.frame, at: v }) }
      this.restoreTrail(spec.id)
    }
    if (pts.length < 2) { this.dirty = true; return }
    const group = new THREE.Group(); group.userData.helper = 'trail'; group.renderOrder = 13
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map((p) => p.at)), new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true }))
    line.renderOrder = 13
    const tickAt = pts.filter((p) => p.frame % spec.every === 0)
    const ticks = new THREE.Points(new THREE.BufferGeometry().setFromPoints(tickAt.map((p) => p.at)), new THREE.PointsMaterial({ size: 4, sizeAttenuation: false, vertexColors: true, depthTest: false, transparent: true }))
    ticks.renderOrder = 13
    const keyed = new Set(spec.keys)
    const dots = pts.filter((p) => keyed.has(p.frame)).map((p) => {
      const d = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 10), this.trailDotMat)
      d.position.copy(p.at); d.renderOrder = 14; d.userData.trailKey = p.frame; group.add(d); return d
    })
    group.add(line, ticks)
    this.scene.add(group)
    this.trail = { id: spec.id, group, line, ticks, dots, frames: pts.map((p) => p.frame), every: spec.every, span: spec.span }
    ;(ticks.userData as { frames: number[] }).frames = tickAt.map((p) => p.frame)
    this.setTrailFrame(spec.frame)
  }
  /** The trail's shading at the playhead: bright near it, fading `span` frames away (the whole trail bright with span 0). */
  setTrailFrame(frame: number): void {
    const t = this.trail
    if (!t) return
    const near = new THREE.Color(0xffc24d), far = new THREE.Color(0x5b5446)
    const shade = (frames: number[], geo: THREE.BufferGeometry) => {
      const c = new Float32Array(frames.length * 3)
      frames.forEach((f, i) => { const k = t.span > 0 ? Math.min(1, Math.abs(f - frame) / t.span) : 0; const col = near.clone().lerp(far, k); c.set([col.r, col.g, col.b], i * 3) })
      geo.setAttribute('color', new THREE.BufferAttribute(c, 3))
    }
    shade(t.frames, t.line.geometry)
    shade((t.ticks.userData as { frames: number[] }).frames, t.ticks.geometry)
    this.dirty = true
  }
  /** A trail's key dot grabbed: it follows the pointer on the plane facing the view through where it was. */
  beginTrailDrag(frame: number): void {
    const d = this.trail?.dots.find((x) => x.userData.trailKey === frame)
    if (!d) return
    const n = this.camera().getWorldDirection(new THREE.Vector3())
    this.trailDrag = { frame, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(n, d.position) }
    this.orbit.enabled = false
  }
  moveTrailDot(x: number, y: number): THREE.Vector3 | null {
    const t = this.trailDrag, d = this.trail?.dots.find((m) => m.userData.trailKey === t?.frame)
    if (!t || !d) return null
    const r = this.canvas.getBoundingClientRect()
    this.ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.camera())
    const hit = this.ray.ray.intersectPlane(t.plane, new THREE.Vector3())
    if (hit) { d.position.copy(hit); this.dirty = true }
    return hit
  }
  endTrailDrag(): { frame: number; at: THREE.Vector3 } | null {
    const t = this.trailDrag, d = this.trail?.dots.find((m) => m.userData.trailKey === t?.frame)
    this.trailDrag = null; this.orbit.enabled = this.view === 'free'
    return t && d ? { frame: t.frame, at: d.position.clone() } : null
  }
  /** CV2: what reaching `target` with a figure's end at another frame comes to — a hand or a foot: its limb's two turns by the pose
   *  editor's reach; the hips: the figure's place moved by as much; the head: nothing (it has no reach). */
  reachFor(id: string, end: Exclude<TrailEnd, 'picked'>, at: StageDoc, target: THREE.Vector3): { joints?: Record<string, number[]>; pos?: number[] } | null {
    const e = this.entries.get(id), o = at.objects.find((x) => x.id === id)
    if (!e?.figure || !o || end === 'head') return null
    const now = this.endAt(id, end, at)
    let out: { joints?: Record<string, number[]>; pos?: number[] } | null = null
    if (now && end === 'hips') {
      e.holder.updateWorldMatrix(true, false)
      const w = e.holder.getWorldPosition(new THREE.Vector3()).add(target.clone().sub(now))
      const local = e.holder.parent ? e.holder.parent.worldToLocal(w) : w
      out = { pos: [local.x, local.y, local.z] }
    } else if (now) {
      const c = figureChain(e.figure.limbs, TRAIL_CHAIN[end as keyof typeof TRAIL_CHAIN])
      const upper = e.figure.joints[c.upper], parent = upper.parent!
      parent.updateWorldMatrix(true, false)
      const sol = solveTwoBone(upper.position, parent.worldToLocal(target.clone()), c.a, c.b, new THREE.Vector3(...c.bend))
      out = { joints: { [c.upper]: sol.upper, [c.lower]: sol.lower } }
    }
    this.restoreTrail(id)
    return out
  }
  /** A dev hook's check: a trail key dot's place on the screen. */
  trailDotScreen(frame: number): [number, number] | null {
    const d = this.trail?.dots.find((m) => m.userData.trailKey === frame)
    if (!d) return null
    const r = this.canvas.getBoundingClientRect(), v = d.position.clone().project(this.camera())
    return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height]
  }
  trailPoints(): number { return this.trail?.frames.length ?? 0 }
  movePathPointTo(id: string, index: number, x: number, z: number): void {
    const p = this.paths.get(id), dot = p?.dots[index]
    if (!p || !dot) return
    dot.position.set(x, 0.03, z)
    p.line.geometry.dispose(); p.line.geometry = new THREE.BufferGeometry().setFromPoints(this.pathLine(p.dots.map((m) => [m.position.x, m.position.z])))
    this.dirty = true
  }
  // ---- D285: the handles of the picked ground's paths and the picked scatter's place ----------------------------------------------
  /** Per path ('' a scatter's): its line and points lying on the ground, seen through it, their size the same on the screen — a guide, in no pass. */
  private handles = new Map<string, { of: StageObject; grounds: StageObject[]; obj: THREE.Group; line: THREE.Line; dots: THREE.Mesh[]; pts: P[] }>()
  private handleLine = new THREE.LineBasicMaterial({ color: 0x5ad0ff, depthTest: false, transparent: true })
  private handleDot = new THREE.MeshBasicMaterial({ color: 0x5ad0ff, depthTest: false, transparent: true })
  private syncHandles(doc: StageDoc): void {
    const o = this.selectedId ? doc.objects.find((x) => x.id === this.selectedId) : undefined
    const sets: [string, P[]][] = !o || o.visible === false ? [] : o.ground ? o.ground.paths.map((p) => [p.id, p.points as P[]]) : o.kind === 'scatter' && o.scatter ? [['', o.scatter.points as P[]]] : []
    const grounds = o?.kind === 'scatter' && sets.length ? doc.objects.filter(isGround) : []
    const same = (a: StageObject, b: StageObject) => a.ground === b.ground && a.scatter === b.scatter && a.transform.pos.join() === b.transform.pos.join() && a.transform.rot.join() === b.transform.rot.join() && a.transform.scale.join() === b.transform.scale.join()
    for (const [k, h] of [...this.handles]) {
      if (o && sets.some(([id]) => id === k) && h.of.id === o.id && same(h.of, o) && h.grounds.length === grounds.length && h.grounds.every((g, i) => same(g, grounds[i]))) continue
      this.scene.remove(h.obj); disposeObject(h.obj, this.sharedMaterials()); this.handles.delete(k); this.dirty = true
    }
    for (const e of this.entries.values()) if (e.doc.kind === 'scatter') e.body.visible = !(e.doc.id === o?.id && sets.some(([, p]) => p.length))   // its own flat outline gives way
    if (!o) return
    for (const [k, pts] of sets) {
      if (this.handles.has(k) || !pts.length) continue
      const obj = new THREE.Group(); obj.userData.helper = 'path'
      const line = new THREE.Line(new THREE.BufferGeometry(), this.handleLine)
      line.renderOrder = 13; line.frustumCulled = false; obj.add(line)
      const dots = pts.map((_, index) => { const d = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), this.handleDot); d.renderOrder = 14; d.userData.pathPoint = { id: o.id, index, path: k || undefined }; obj.add(d); return d })
      const h = { of: o, grounds, obj, line, dots, pts: pts.map((p) => [p[0], p[1]] as P) }
      this.layHandles(k, h)
      this.scene.add(obj); this.handles.set(k, h); this.dirty = true
    }
  }
  private layHandles(k: string, h: { of: StageObject; grounds: StageObject[]; line: THREE.Line; dots: THREE.Mesh[]; pts: P[] }): void {
    const at = (p: P) => new THREE.Vector3(...inScene(h.of, p, h.grounds)).add(new THREE.Vector3(0, 0.03, 0))
    h.dots.forEach((d, i) => d.position.copy(at(h.pts[i])))
    h.line.geometry.dispose()
    h.line.geometry = new THREE.BufferGeometry().setFromPoints(h.pts.length > 1 ? lineThrough(h.of, k, h.pts).map(at) : [])
  }
  /** The points as large on the screen wherever they lie: a ground is 2 m or 200 m wide. */
  private sizeHandles(camera: THREE.PerspectiveCamera): void {
    const px = (2 * Math.tan(rad(camera.fov) / 2)) / Math.max(1, this.view === 'camera' ? this.frameRect().h : this.h)
    for (const h of this.handles.values()) for (const d of h.dots) d.scale.setScalar(Math.max(1e-4, HANDLE_PX * px * d.position.distanceTo(camera.position)))
  }
  /** The floor point (x, z in the scene) under the pointer for a point of `id`: on its own ground, or for a scatter on any ground, else the
   *  floor — never on what stands there, which a dragged point passed under. Null over the sky. */
  groundPoint(id: string, x: number, y: number): [number, number] | null {
    const own = this.entries.get(id)
    if (!own) return null
    this.ray.setFromCamera(this.ndc(x, y), this.camera())
    const on = own.doc.ground ? [own] : [...this.entries.values()].filter((e) => isGround(e.doc))
    const hit = this.ray.intersectObjects(on.flatMap((e) => e.body.children.filter((c) => !c.userData.pathId)), false)[0]
    const p = hit?.point ?? this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), own.doc.ground ? -own.doc.transform.pos[1] : 0), new THREE.Vector3())
    return p ? [p.x, p.z] : null
  }
  /** A point of the picked ground's path or scatter held at a place of its own frame: its line, and a path's strip, go with it. */
  moveHandleTo(path: string | undefined, index: number, p: P): void {
    const k = path ?? '', h = this.handles.get(k)
    if (!h?.dots[index]) return
    h.pts[index] = p
    this.layHandles(k, h)
    const e = this.entries.get(h.of.id), gp = h.of.ground?.paths.find((q) => q.id === k)
    if (e && gp) {
      const m = e.body.children.find((c) => c.userData.pathId === k) as THREE.Mesh | undefined, [w, s, d] = h.of.transform.scale
      const strip = m && pathGeometry(h.of.ground!, { ...gp, points: h.pts }, w, s, d)
      if (m && strip) { m.geometry.dispose(); m.geometry = strip.geometry }
    }
    this.dirty = true
  }
  endPathDrag(): void { this.orbit.enabled = this.view === 'free' }
  /** review K108: a press on a joint or a cube is not an orbit — the view holds until the press ends (anywhere: released off the canvas too). */
  holdOrbit(): void {
    this.orbit.enabled = false
    window.addEventListener('pointerup', () => { if (!this.gizmo.dragging) this.orbit.enabled = this.view === 'free' }, { once: true, capture: true })
  }
  private syncPaths(doc: StageDoc): void {
    const seen = new Set<string>()
    for (const o of doc.objects) {
      const pts = (o.path ?? []) as number[][]
      if (o.kind !== 'mannequin' || !pts.length || o.id.includes('~')) continue          // K7b: a scatter's figures walk generated paths — no guides, no handles
      seen.add(o.id)
      const key = JSON.stringify(pts)
      if (this.paths.get(o.id)?.key === key) continue
      const old = this.paths.get(o.id)
      if (old) { this.scene.remove(old.obj); disposeObject(old.obj, this.sharedMaterials()) }   // review K93: the line and the dots freed (the materials are shared)
      const g = new THREE.Group(); g.userData.helper = 'path'
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(this.pathLine(pts)), this.pathMat)
      g.add(line)
      const dots = pts.map(([x, z], index) => { const d = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), this.pathDot); d.position.set(x, 0.03, z); d.userData.pathPoint = { id: o.id, index }; g.add(d); return d })   // C2 (P9): a point is a handle
      this.scene.add(g)
      this.paths.set(o.id, { key, obj: g, line, dots })
    }
    for (const [id, p] of [...this.paths]) if (!seen.has(id)) { this.scene.remove(p.obj); disposeObject(p.obj, this.sharedMaterials()); this.paths.delete(id) }
  }
  /** CA1: every Detailed figure after its joints (a key, a gizmo drag, the IK, a sampled frame). */
  /** D129 (HP1): a held thing follows its figure's hand — its transform is local to the wrist marker, re-placed after every pose. */
  /** proto01_UIcast CB4: an object with a parent (and no hand) hangs under its parent's holder, so its transform is local to the parent and
   *  it moves with it; a held thing, an orphan or a loop stays at the scene's root. Run on every sync, so a rebuilt parent takes its
   *  children back. */
  private placeChildren(): void {
    for (const e of this.entries.values()) {
      const p = !e.doc.parent_joint && e.doc.parent ? this.entries.get(e.doc.parent) : undefined
      let loop = false
      for (let a = p?.doc; a && !loop; a = a.parent && !a.parent_joint ? this.entries.get(a.parent)?.doc : undefined) loop = a.id === e.doc.id
      const target = p && !loop ? p.holder : this.scene
      if (e.holder.parent !== target) target.add(e.holder)
    }
  }
  private placeHeld(): void {
    for (const e of this.entries.values()) {
      const hand = this.handOf(e.doc)
      if (hand) heldWorld(hand, e.doc.transform).decompose(e.holder.position, e.holder.quaternion, e.holder.scale)
    }
  }
  private handOf(o: StageObject): THREE.Object3D | null {
    if (!o.parent_joint || !o.parent) return null
    const fig = this.entries.get(o.parent)?.figure
    return fig ? fig.markers[HAND_MARKER[o.parent_joint]] ?? null : null
  }
  /** CW6 (04 §2): a built set — a plane a face, a baked face its texture unlit (the picture carries its light, as the relief's does). Each
   *  face is drawn from inside only (its normal looks in); its blocks' other sides are grey (K8c), so a camera outside sees solid walls — or,
   *  with `open`, into the set over the walls between, as into a doll's house. */
  private buildPlaceSet(ps: NonNullable<StageObject['place_set']>, open: boolean): THREE.Object3D {
    const tex = new Map(ps.faces.filter((f) => f.texture_asset_id && (f.filled || f.seen !== 0)).map((f) => [f.id, f.texture_asset_id!]))   // D300: a face with nothing on it is clay — its texture is clear, and was drawn black
    const grey = this.setMat.clone()
    grey.side = THREE.FrontSide
    const surfaces = ps.surfaces ?? {}
    const sized = Object.keys(surfaces).length ? new Map(setFaces(ps as PlaceSetDoc).map((f) => [f.id, [f.w, f.h] as const])) : null
    const g = placeSet(ps as PlaceSetDoc, grey, (id) => {
      const s = surfaces[id], wh = sized?.get(id)                                    // PW2a (D273): the author's colour or tiled picture over the bake
      if (s && wh) return surfaceMaterial(s, wh[0], wh[1], this.picture)
      const aid = tex.get(id)
      if (!aid) return null
      const t = this.picture(aid)
      t.colorSpace = THREE.SRGBColorSpace
      return new THREE.MeshBasicMaterial({ map: t, side: THREE.FrontSide })
    }, open)
    return g
  }
  /** PW4 (D276): a 3D model of the Bin, parsed once for every engine (glbCache.ts) — each thing that shows it gets a clone sharing its
   *  geometry and materials (a Repeat's copies, a scatter's trees). */
  private glb(assetId: string): Promise<THREE.Object3D> { return sharedGlb(this, assetId) }
  /** PW4 (D276): a ground — its shape (ground.ts) in what its surface shows, and its paths lying on it, each in its own. */
  private buildGround(o: StageObject): THREE.Object3D {
    const g = new THREE.Group(), s = o.ground!, [w, k, d] = o.transform.scale
    const top = surfaceOf(o.surfaces, 'top')
    g.add(new THREE.Mesh(groundGeometry(s, w, d), top ? surfaceMaterial(top, w, d, this.picture, THREE.DoubleSide) : this.clayMat))
    for (const p of s.paths) {
      const strip = p.visible ? pathGeometry(s, p, w, k, d) : null
      if (!strip) continue
      const m = new THREE.Mesh(strip.geometry, surfaceMaterial(p.surface, p.width, strip.length, this.picture, THREE.DoubleSide))
      m.userData.pathId = p.id                                                       // D285: it follows a point that is dragged
      g.add(m)
    }
    return g
  }
  /** PW4 (D276): a sky — drawn by direction, behind everything, whatever the camera's place; its turn is the object's. A backdrop: in the
   *  viewport and the beauty pass only, never picked nor measured. */
  private buildSky(s: SkySpec): THREE.Object3D {
    const c = (v: string) => ({ value: new THREE.Color(v) }), rad1 = (v: number) => ({ value: rad(v) })
    const u = { map: { value: null as THREE.Texture | null }, kind: { value: s.kind === 'colours' || !s.asset_id ? 0 : s.kind === 'dome' ? 1 : 2 }, ready: { value: 0 }, top: c(s.top), hor: c(s.horizon_colour), below: c(s.below),
      yaw: { value: 0 }, span: rad1(s.span_deg), high: rad1(s.span_deg), horizon: { value: 1 - s.horizon }, edge: rad1(Math.max(0.01, s.blend_deg)), bright: { value: s.brightness }, haze: { value: s.haze ? 1 : 0 }, hazeC: c(s.haze_colour) }
    const mat = new THREE.ShaderMaterial({ uniforms: u, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG })
    const geo = new THREE.SphereGeometry(1, 48, 24)
    geo.boundingBox = new THREE.Box3(); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1)
    const m = new THREE.Mesh(geo, mat)
    m.frustumCulled = false; m.renderOrder = -1000; m.raycast = () => undefined; m.userData.backdrop = true
    m.onBeforeRender = () => { u.yaw.value = yawOf(m.matrixWorld) }
    if (u.kind.value) this.track(this.texLoader.loadAsync(api.assetUrl(s.asset_id!)).then((t) => {
      t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter
      if (s.kind === 'dome') t.wrapS = THREE.RepeatWrapping
      const img = t.image as { width: number; height: number }
      u.map.value = t; u.high.value = rad(s.span_deg) * (img.height / Math.max(1, img.width)); u.ready.value = 1
      this.dirty = true
    }))
    return m
  }
  /** PW4 (D276): the heights (metres; null where nothing is) of what stands on a ground's place, `n` × `n` from its back row — the highest
   *  surface there, or the lowest (a photograph's relief: the ground under what stands on it). Drawn once from above or below, not cast ray
   *  by ray (a relief has a million faces). */
  heightsUnder(id: string, n: number, which: 'highest' | 'lowest'): (number | null)[] | null {
    const e = this.entries.get(id)
    if (!e) return null
    const t = e.doc.transform, a = rad(t.rot[1]), up = new THREE.Vector3(-Math.sin(a), 0, -Math.cos(a)), hide: THREE.Object3D[] = [], keep = new Set(this.surfaces(id))
    for (const x of this.entries.values()) if (x.holder.visible && (!keep.has(x.body) || x.doc.ground)) { x.holder.visible = false; hide.push(x.holder) }
    const helpers = this.hideHelpers(this.shot), backs = this.hideBackdrops()
    const [w, , d] = t.scale, cam = new THREE.OrthographicCamera(-w / 2, w / 2, d / 2, -d / 2, 0.1, 4000), sign = which === 'highest' ? 1 : -1
    cam.position.set(t.pos[0], sign * 2000, t.pos[2]); cam.up.copy(up); cam.lookAt(t.pos[0], 0, t.pos[2]); cam.updateMatrixWorld()
    const target = new THREE.WebGLRenderTarget(n, n, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
    const mat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, vertexShader: 'varying float y; void main() { vec4 p = modelMatrix * vec4(position, 1.0); y = p.y; gl_Position = projectionMatrix * viewMatrix * p; }',
      fragmentShader: 'varying float y; void main() { gl_FragColor = vec4(y, 1.0, 0.0, 1.0); }' })
    const buf = new Float32Array(n * n * 4), clear = new THREE.Color(), alpha = this.renderer.getClearAlpha(), bg = this.scene.background
    this.renderer.getClearColor(clear)
    try {
      this.scene.background = null; this.scene.overrideMaterial = mat
      this.renderer.setRenderTarget(target); this.renderer.setClearColor(0x000000, 0); this.renderer.clear(); this.renderer.render(this.scene, cam)
      this.renderer.readRenderTargetPixels(target, 0, 0, n, n, buf)
    } finally {
      this.renderer.setRenderTarget(null); this.renderer.setClearColor(clear, alpha); this.scene.background = bg
      backs(); helpers(); for (const h of hide) h.visible = true
      target.dispose(); mat.dispose(); this.dirty = true
    }
    return Array.from({ length: n * n }, (_, i) => {                                       // rows from the back; from below the picture is mirrored
      const r = n - 1 - Math.floor(i / n), c = sign > 0 ? i % n : n - 1 - (i % n), q = (r * n + c) * 4
      return buf[q + 1] > 0.5 ? buf[q] : null
    })
  }
  /** PW2a (D273): a block whose faces have surfaces — the unit box with a material a face (its own surface, else 'all''s, else clay),
   *  the tiles laid at the block's size (its scale). */
  private buildSurfacedBlock(o: StageObject): THREE.Object3D {
    const g = new THREE.Group()
    const mats = BOX_FACES.map((f) => {
      const s = surfaceOf(o.surfaces, f)
      if (!s) return this.clayMat
      const [w, h] = boxFaceSize(f, o.transform.scale)
      return surfaceMaterial(s, w, h, this.picture)
    })
    const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mats); m.position.y = 0.5; g.add(m)
    return g
  }
  /** D283: a model's bake in place of its texture — on the layout it was baked on: the model's own, or a patch a triangle (the same patches,
   *  made again from the same triangles). One material for the whole model: the bake holds every part of it. */
  private showCast(model: THREE.Object3D, s: Surface): void {
    const mat = surfaceMaterial(s, 1, 1, this.picture, THREE.DoubleSide), meshes: THREE.Mesh[] = []
    model.traverse((x) => { if ((x as THREE.Mesh).isMesh) meshes.push(x as THREE.Mesh) })
    const total = meshes.reduce((n, m) => n + triangles(m.geometry), 0)
    let first = 0
    for (const m of meshes) {
      const n = triangles(m.geometry)
      if (s.layout === 'triangles') m.geometry = onPatches(m.geometry, first, total)
      m.material = mat
      first += n
    }
  }
  /** D283: a 3D model as it is drawn — each mesh with its place in the thing's own frame; null while it loads. */
  drawnModel(id: string): { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[] | null {
    const e = this.entries.get(id), model = e?.body.userData.model as THREE.Object3D | undefined
    if (!e || !model) return null
    e.holder.updateWorldMatrix(true, true)
    const back = e.holder.matrixWorld.clone().invert(), out: { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[] = []
    model.traverse((x) => { const m = x as THREE.Mesh; if (m.isMesh) out.push({ mesh: m, matrix: back.clone().multiply(m.matrixWorld) }) })
    return out
  }
  /** D300 (3e): a document stood up, and what is read from it before anything else is. */
  standing<T>(doc: StageDoc, read: () => Promise<T> | T): Promise<T> { return this.working(async () => { this.sync(doc); await this.settled(); return read() }) }
  /** D300 (3e): what stands solid in the scene as it is drawn now, in the world — what may hide a part from a camera at `from`. A set's planes
   *  are drawn from one side, so those that turn away hide nothing; a sky, a picture behind a relief and the shadows' copies never do. */
  solidsFrom(from: number[]): THREE.BufferGeometry[] {
    this.scene.updateMatrixWorld(true)
    const at = new THREE.Vector3(...from as [number, number, number]), out: THREE.BufferGeometry[] = []
    for (const e of this.entries.values()) {
      if (!e.doc.visible || e.doc.sky || !['set', 'prop', 'mesh', 'plane'].includes(e.doc.kind)) continue
      e.body.traverse((x) => {
        const m = x as THREE.Mesh, u = m.userData
        if (!m.isMesh || !m.visible || u.catcher || u.backdrop) return
        if (u.face || u.block) { const n = new THREE.Vector3(0, 0, 1).transformDirection(m.matrixWorld); if (n.dot(at.clone().sub(m.getWorldPosition(new THREE.Vector3()))) <= 0) return }
        out.push(worldGeometry(m, m.matrixWorld))
      })
    }
    return out
  }
  /** PW2a: the block face (or a built set's face) under the pointer — for a picture dropped on it; null over anything else. */
  faceAt(x: number, y: number): { id: string; kind: 'block' | 'set'; face: string } | null {
    this.ray.setFromCamera(this.ndc(x, y), this.camera())
    const hits = this.ray.intersectObjects(this.surfaces(), true).filter((h) => h.distance > NEAR_HIT)
    for (const h of hits) {
      let n: THREE.Object3D | null = h.object, id: string | undefined
      while (n && !(id = n.userData.stageId as string | undefined)) n = n.parent
      if (!id) continue
      if (id.includes('~p')) return null                                               // PW3: a place's piece — its faces are its place's
      id = id.split('~')[0]                                                            // a Repeat's copy: the thing itself
      const e = this.entries.get(id)
      if (!e || e.doc.visible === false) continue
      if (e.doc.ground) return { id, kind: 'block', face: 'top' }                          // PW4: a ground has one
      if (e.doc.kind === 'prop' && h.face) return { id, kind: 'block', face: BOX_FACES[h.face.materialIndex] ?? 'front' }
      if (e.doc.kind === 'set' && e.doc.place_set && typeof h.object.userData.face === 'string') return { id, kind: 'set', face: h.object.userData.face }
      return null
    }
    return null
  }
  /** The viewport's frame — the sketch keyed there follows it (K5c). */
  setFrame(frame: number): void {
    this.viewFrame = frame
    this.renderSketch()
  }
  /** CW4 (a dev hook's check): an object's height as drawn, in metres (its box in the world); null before it is built. */
  heightOf(id: string): number | null {
    const e = this.entries.get(id)
    if (!e) return null
    e.holder.updateMatrixWorld(true)
    const b = new THREE.Box3().setFromObject(e.holder)
    return b.isEmpty() ? null : +(b.max.y - b.min.y).toFixed(4)
  }
  /** D129: an object's world transform as it stands now (a held thing let go stays where it is). */
  worldOf(id: string): StageObject['transform'] | null {
    const e = this.entries.get(id)
    if (!e) return null
    e.holder.updateMatrixWorld(true)
    return transformOf(e.holder.matrixWorld)
  }
  followAll(): void {
    for (const e of this.entries.values()) {
      if (!e.figure || (!e.detailed && !e.proxy)) continue
      e.holder.updateMatrixWorld(true)
      e.detailed?.follow(e.figure.joints, e.doc.pose?.extra, e.doc.pose?.joints)
      e.proxy?.back()                                                             // S2: a bend in the waist or the chest
      e.proxy?.feet(e.doc.pose?.extra, e.doc.pose?.joints)                                           // RG2b: the shell's shoe turns at its ankle and ball
    }
  }

  // ---- ST3: the passes ------------------------------------------------------------------------------------------------------------
  /** The five passes of a camera at a size (16 §7), rendered off the viewport in a renderer of their own: clay (everything in grey
   *  Lambert — image planes become grey cards, D81), depth (linear disparity around the subject), normals, the object-ID masks (a flat
   *  colour per object, the legend returned) and the pose (every figure's COCO-18 in OpenPose colours). Helpers, pickers and the gizmo
   *  stay out; hidden objects too. The viewport's own renderer and state are untouched. */
  renderPasses(cam: StageCamera, w: number, h: number, doc: StageDoc, frame: number): Promise<RenderedPasses> { return this.working(() => { this.sync(doc); return this.passesNow(cam, w, h, frame) }) }   // review K62
  private async passesNow(cam: StageCamera, w: number, h: number, frame: number): Promise<RenderedPasses> {
    await this.settled()                                                            // SC3e: no stand-in in a pass
    const r = this.passRenderer(w, h)
    const camera = this.shotCamera(cam, w / h)
    const restore = this.hideHelpers(camera)
    const showBackdrops = this.hideBackdrops()                                       // SC3b: the picture behind a set is the viewport's and the beauty's
    const swapped: [THREE.Mesh, THREE.Material | THREE.Material[]][] = []
    try {
      this.scene.updateMatrixWorld(true)
      const blobs: Partial<Record<PassName, Blob>> = {}
      blobs.clay = await this.shotWith(r, camera, this.passClay, 0xb8b8b8)
      blobs.depth = await this.shotWith(r, camera, this.depthFor(cam, camera), 0x000000)
      blobs.normal = await this.shotWith(r, camera, this.passNormal, 0x8080ff)
      // masks: one flat colour per object, swapped in by hand (an override material cannot differ per object)
      const legend: Record<string, string> = {}
      let i = 0
      for (const e of this.entries.values()) {
        if (!e.doc.visible) continue
        const hex = maskColour(i++); legend[hex] = e.doc.id
        const m = new THREE.MeshBasicMaterial({ color: hex })
        ownTraverse(e.holder, e.doc.id, (o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh && !mesh.userData.joint && !mesh.userData.ik && !mesh.userData.pin) { swapped.push([mesh, mesh.material]); mesh.material = m } })   // CA1: the holder, so a Detailed mannequin is in its mask (its children keep their own colour)
        for (const mesh of e.proxy?.meshes ?? []) { swapped.push([mesh, mesh.material]); mesh.material = m }                      // CS3: the shell is the figure
      }
      blobs.mask = await this.shotWith(r, camera, null, 0x000000)
      for (const [mesh, mat] of swapped) mesh.material = mat
      swapped.length = 0
      const keypoints = this.keypoints(camera, w, h)
      blobs.pose = await toBlob(drawPose(keypoints, w, h, this.wholebody(camera, w, h)))   // D101: a Detailed figure's hands and feet
      const sketch = drawingAt(this.sketchLayers, frame).filter((x) => x.key.strokes.length)       // K5d: the sketch, when strokes show at the frame
      if (sketch.length) blobs.sketch = await this.sketchShot(r, camera, w, h, this.sketchLayers, frame)
      return { size: { w, h }, blobs: blobs as Record<PassName, Blob>, keypoints, legend }
    } finally {
      for (const [mesh, mat] of swapped) mesh.material = mat
      restore(); showBackdrops()
      r.dispose(); r.forceContextLoss()
      this.dirty = true
    }
  }
  /** SC3e: a load joins the ones a render waits for (its success or failure both end the wait). */
  private track(p: Promise<unknown>): void {
    const q: Promise<void> = p.then(() => undefined, () => undefined).then(() => { this.loading.delete(q) })
    this.loading.add(q)
  }
  /** D283: a surface's or a baked face's picture, waited for as a model is — a frame drawn before it landed showed it black. */
  private picture = (assetId: string): THREE.Texture => {
    let t!: THREE.Texture
    this.track(new Promise<void>((ok, no) => { t = this.texLoader.load(api.assetUrl(assetId), () => { this.dirty = true; ok() }, undefined, no) }))
    return t
  }
  /** SC3e: every load in flight has landed or failed — a load that starts another (a relief, then the picture behind it) is waited for
   *  too; at most `ms`. */
  async settled(ms = 30_000): Promise<void> {
    const until = Date.now() + ms
    while (this.loading.size && Date.now() < until) {
      await Promise.race([Promise.allSettled([...this.loading]), new Promise((r) => setTimeout(r, Math.max(0, until - Date.now())))])
    }
  }
  /** ST4 (16 §8): one pass per frame of an animated range — the scene synced to each frame's sampled document and camera (anim.ts),
   *  the depth (the IC-LoRA guide, D76) or the pose sequence, with every frame's COCO-18 keypoints for the rig's scoring. The scene
   *  is left at `restoreDoc` (the frame the viewport shows). */
  /** 2f (D295): a document in its own colours through a camera, for the image models — on a plain ground, or with what stands behind it — and
   *  whom the camera sees, from left to right. `cam`: a camera, or one worked out once everything is there (somebody's clay alone). */
  clayShot(doc: StageDoc, cam: StageCamera | ((e: StageEngine) => StageCamera), w: number, h: number, look: ClayLook): Promise<{ blob: Blob; seen: Seen[] }> {
    return this.working(async () => {
      this.sync(doc); await this.settled()
      const c = typeof cam === 'function' ? cam(this) : cam
      const { blobs } = await this.sequenceNow([{ cam: c, doc, frame: look.frame ?? 0 }], w, h, look.shows === 'lines' ? 'sketch' : look.shows === 'depth' || look.shows === 'pose' ? look.shows : 'colour', doc, undefined, null, look)
      return { blob: blobs[0], seen: look.shows === 'lines' ? [] : this.seenBy(c, w, h) }
    })
  }
  /** Who and what of the cast stands in a camera's picture, from left to right, and which side of a figure it sees. */
  seenBy(cam: StageCamera, w: number, h: number): Seen[] {
    const camera = this.shotCamera(cam, w / h), out: (Seen & { x: number })[] = [], inside = (p: Keypoint) => p[2] > 0
    this.scene.updateMatrixWorld(true)
    for (const e of this.entries.values()) {
      if (!e.doc.visible || !e.holder.visible) continue
      if (e.figure) {
        const ps = e.figure.markers.map((m) => m.getWorldPosition(new THREE.Vector3())), on = projectPoints([ps], camera, w, h)[0].filter(inside)
        if (on.length) out.push({ id: e.doc.id, x: on.reduce((a, p) => a + p[0], 0) / on.length, turned: turnedTo(ps[5].toArray(), ps[2].toArray(), cam.pos), ...seenAt(ps[5].toArray(), ps[2].toArray(), (Math.min(...ps.map((p) => p.y)) + Math.max(...ps.map((p) => p.y))) / 2, cam.pos) })
      } else if (e.doc.kind === 'mesh') {
        const b = new THREE.Box3().setFromObject(e.body)
        if (b.isEmpty()) continue
        const c = b.getCenter(new THREE.Vector3()), ps = [c, ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z))]
        const on = projectPoints([ps], camera, w, h)[0]
        if (on.some(inside)) out.push({ id: e.doc.id, x: on[0][0], turned: null })
      }
    }
    return out.sort((a, b) => a.x - b.x).map(({ x: _x, ...o }) => o)
  }
  /** The box round a thing as it is drawn, for a camera that goes round it. */
  boxOf(id: string): Box | null {
    this.scene.updateMatrixWorld(true)
    const b = new THREE.Box3()
    for (const e of this.partsOf(id)) b.union(this.sizeBox(e))
    return b.isEmpty() ? null : { min: b.min.toArray(), max: b.max.toArray() }
  }
  /** A figure's own box is its mannequin's and its shell's; the pickers and markers are no part of it. */
  private sizeBox(e: Entry): THREE.Box3 {
    const b = new THREE.Box3()
    e.holder.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh || !m.visible || m.userData.backdrop || e.pickers?.includes(m)) return
      const s = m as THREE.SkinnedMesh
      if (s.isSkinnedMesh) { s.computeBoundingBox(); b.union(s.boundingBox!.clone().applyMatrix4(s.matrixWorld)) } else b.union(new THREE.Box3().setFromObject(m)) })
    return b
  }
  /** The view is a member's clay alone: in its own colours on this ground, nothing of the workshop round it (null: Clay's view). */
  private plain: string | null = null
  showPlain(ground: string | null): void { this.plain = ground; this.dirty = true }
  /** The free view on a camera of the document, with its lens. */
  freeThrough(cam: StageCamera): void { this.free.fov = vfovFor(cam.focal_mm, cam.sensor_mm, this.free.aspect); this.free.updateProjectionMatrix(); this.freeToCamera(cam) }
  renderSequence(frames: { cam: StageCamera; doc: StageDoc; frame?: number }[], w: number, h: number, kind: 'depth' | 'pose' | 'clay' | 'proxy' | 'proxymask' | 'beauty' | 'colour' | 'sketch', restoreDoc: StageDoc,
                 onProgress?: (done: number, total: number) => void, depth?: { near: number; far: number } | null): Promise<{ blobs: Blob[]; keypoints: Keypoint[][][]; wholebody: (WholeBody | null)[][] }> {
    return this.working(() => this.sequenceNow(frames, w, h, kind, restoreDoc, onProgress, depth))                                  // review K62
  }
  private async sequenceNow(frames: { cam: StageCamera; doc: StageDoc; frame?: number }[], w: number, h: number, kind: 'depth' | 'pose' | 'clay' | 'proxy' | 'proxymask' | 'beauty' | 'colour' | 'sketch', restoreDoc: StageDoc,
                            onProgress?: (done: number, total: number) => void, depth?: { near: number; far: number } | null, look?: ClayLook): Promise<{ blobs: Blob[]; keypoints: Keypoint[][][]; wholebody: (WholeBody | null)[][] }> {
    if (frames.length) { this.sync(frames[0].doc); await this.settled() }          // SC3e: what the frames show, loaded
    this.depthShared = depth ?? null                                                 // D167: the final's one range, every layer's depth alike
    const r = this.passRenderer(w, h)
    let restore = () => {}
    // D109: a mesh prop's PBR material (Pixal3D bakes metalness) reflects its surroundings — without an environment it renders near
    // black. The beauty pass lights them with three's neutral room (PMREM, made per pass renderer; Lambert clay ignores it)
    let env: THREE.Texture | null = null
    if (kind === 'beauty' || kind === 'colour') { const pm = new THREE.PMREMGenerator(r); env = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose() }
    try {
      const blobs: Blob[] = []
      const keypoints: Keypoint[][][] = []
      const wholebody: (WholeBody | null)[][] = []                                   // CA1b: the hands and feet the pose pass draws, for measuring
      for (let i = 0; i < frames.length; i++) {
        const { cam, doc, frame } = frames[i]
        if (kind === 'sketch') {                                                     // K5d: the strokes alone at the frame — no scene to sync
          blobs.push(await this.sketchShot(r, this.shotCamera(cam, w / h), w, h, (doc as { sketch?: SketchLayer[] }).sketch ?? [], frame ?? this.viewFrame))
          keypoints.push([]); wholebody.push([])
          onProgress?.(i + 1, frames.length); continue
        }
        this.sync(doc)
        if (this.loading.size) await this.settled()                                 // CS3: a skeleton key rebuilt a figure (its mannequin and shell load again)
        const camera = this.shotCamera(cam, w / h)
        restore(); restore = this.hideHelpers(camera)
        if (kind !== 'beauty' && !look?.behind) { const helpers = restore, back = this.hideBackdrops(); restore = () => { back(); helpers() } }   // SC3b
        this.scene.updateMatrixWorld(true)
        const kp = this.keypoints(camera, w, h)
        keypoints.push(kp)
        const wb = this.wholebody(camera, w, h)
        wholebody.push(wb)
        if (kind === 'proxymask') { blobs.push(await this.proxyMask(r, camera)); onProgress?.(i + 1, frames.length); continue }   // E23e: the proxies' silhouette
        if (kind === 'colour') {                                                     // T2: the clay in its own colours — the bodies' pictures on them, on the clay's light ground
          const back = this.ownColours(), lines = look?.shows === 'both' ? this.linesOver((doc as { sketch?: SketchLayer[] }).sketch ?? [], frame ?? 0, w, h) : null
          try { blobs.push(await this.shotWith(r, camera, null, look?.ground ?? 0xb8b8b8, false, env)) } finally { back(); lines?.() }
          onProgress?.(i + 1, frames.length); continue
        }
        if (kind === 'beauty') {                                                     // D109: every object in its own material (a mesh prop textured), lit, on black
          blobs.push(await this.shotWith(r, camera, null, 0x000000, false, env))
          onProgress?.(i + 1, frames.length); continue
        }
        blobs.push(kind === 'depth' ? await this.shotWith(r, camera, this.depthFor(cam, camera), 0x000000) : kind === 'clay' || kind === 'proxy' ? await this.shotWith(r, camera, this.passClay, 0xb8b8b8, kind === 'proxy')   // E23c: the lit clay (the light object's shadows)
          : await toBlob(drawPose(kp, w, h, wb)))
        onProgress?.(i + 1, frames.length)
      }
      return { blobs, keypoints, wholebody }
    } finally {
      this.depthShared = null
      restore()
      env?.dispose()
      r.dispose(); r.forceContextLoss()
      this.sync(restoreDoc)
      this.dirty = true
    }
  }
  /** D111 (PS5b): the plate projected along the camera path — the still (a Stage shot of the bare set at the first frame) cast from that
   *  frame's camera onto the set's surfaces and a far backdrop (so a part of the picture no surface of the set holds stays on the plate),
   *  rendered through each frame's camera: a camera move gives the plate's parallax, a still camera the still. The frames' documents
   *  show the set alone (the caller hides the actors). D132 / D133 (E35c–d): `coverage` renders how the still saw each pixel instead —
   *  inside its frustum, the cosine between the surface's normal and the way to the still's camera as grey (white head-on, black at a
   *  grazing angle or outside, where the colour pass clamps: the smear); the caller picks its threshold. */
  renderProjected(frames: { cam: StageCamera; doc: StageDoc }[], w: number, h: number, plate: TexImageSource, proj: StageCamera, projAspect: number,
                  restoreDoc: StageDoc, onProgress?: (done: number, total: number) => void, coverage = false): Promise<Blob[]> {
    return this.working(() => this.projectedNow(frames, w, h, plate, proj, projAspect, restoreDoc, onProgress, coverage))           // review K62
  }
  private async projectedNow(frames: { cam: StageCamera; doc: StageDoc }[], w: number, h: number, plate: TexImageSource, proj: StageCamera, projAspect: number,
                             restoreDoc: StageDoc, onProgress?: (done: number, total: number) => void, coverage = false): Promise<Blob[]> {
    if (frames.length) { this.sync(frames[0].doc); await this.settled() }          // SC3e: the set loaded
    const r = this.passRenderer(w, h)
    const tex = new THREE.Texture(plate as HTMLImageElement)
    tex.colorSpace = THREE.NoColorSpace; tex.needsUpdate = true                    // the plate's own sRGB values, written as they are
    const pc = this.shotCamera(proj, projAspect)
    const projVP = new THREE.Matrix4().multiplyMatrices(pc.projectionMatrix, pc.matrixWorldInverse)
    const mat = new THREE.ShaderMaterial({
      uniforms: { plate: { value: tex }, projVP: { value: projVP }, projPos: { value: new THREE.Vector3(...proj.pos) }, coverage: { value: coverage ? 1 : 0 } }, side: THREE.DoubleSide,
      vertexShader: 'varying vec4 vWorld; varying vec3 vNormal; void main() { vWorld = modelMatrix * vec4(position, 1.0); vNormal = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * vWorld; }',
      fragmentShader: 'uniform sampler2D plate; uniform mat4 projVP; uniform vec3 projPos; uniform float coverage; varying vec4 vWorld; varying vec3 vNormal; void main() { vec4 c = projVP * vWorld; ' +
        'if (c.w <= 0.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; } vec2 p = c.xy / c.w * 0.5 + 0.5; ' +
        'if (coverage > 0.0) { float inside = step(0.0, p.x) * step(p.x, 1.0) * step(0.0, p.y) * step(p.y, 1.0); ' +
        'float facing = abs(dot(normalize(vNormal), normalize(projPos - vWorld.xyz))); gl_FragColor = vec4(vec3(inside * facing), 1.0); return; } ' +
        'gl_FragColor = texture2D(plate, clamp(p, 0.0, 1.0)); }',
    })
    const backdrop = new THREE.Mesh(new THREE.SphereGeometry(80, 48, 24), mat)
    backdrop.position.set(proj.pos[0], proj.pos[1], proj.pos[2])
    this.scene.add(backdrop)
    let restore = () => {}
    try {
      const blobs: Blob[] = []
      for (let i = 0; i < frames.length; i++) {
        const { cam, doc } = frames[i]
        this.sync(doc)
        const camera = this.shotCamera(cam, w / h)
        restore(); restore = this.hideHelpers(camera)
        { const helpers = restore, back = this.hideBackdrops(); restore = () => { back(); helpers() } }   // SC3b: PS5b's own backdrop sphere holds the far
        this.scene.updateMatrixWorld(true)
        blobs.push(await this.shotWith(r, camera, mat, 0x000000))
        onProgress?.(i + 1, frames.length)
      }
      return blobs
    } finally {
      restore()
      this.scene.remove(backdrop); backdrop.geometry.dispose(); mat.dispose(); tex.dispose()
      r.dispose(); r.forceContextLoss()
      this.sync(restoreDoc)
      this.dirty = true
    }
  }
  /** P18: a lit three-quarter view of a model with the camera fitted to its bounding sphere (the E14 renderer's framing) — the thumbnail the
   *  engine's RenderMesh cannot make (its camera sits inside some props). */
  /** CW3: one object alone as Clay draws it (its shell with a figure), a lit three-quarter view framing it — the picture *Prototype ▸* gives
   *  its idea. The live scene, everything else hidden for the moment (a skinned figure does not clone). */
  snapshotOf(id: string, size = 512): Promise<Blob | null> { return this.working(() => this.snapshotNow(id, size)) }   // review K62
  private async snapshotNow(id: string, size: number): Promise<Blob | null> {
    const e = this.entries.get(id)
    if (!e) return null
    const r = this.passRenderer(size, size)
    const hidden: THREE.Object3D[] = []
    const hide = (o: THREE.Object3D | undefined) => { if (o && o.visible) { o.visible = false; hidden.push(o) } }
    for (const [k, x] of this.entries) if (k !== id) { hide(x.holder); x.proxy?.meshes.forEach(hide) }
    hide(this.grid); hide(this.selection); hide(this.gizmo.getHelper()); hide(this.sketchGroup); e.pickers?.forEach(hide)
    for (const h of this.camHelpers.values()) hide(h)
    for (const p of [...this.paths.values(), ...this.handles.values()]) hide(p.obj)
    if (this.trail) hide(this.trail.group)                                             // CV2: the motion trail is a guide
    const bg = this.scene.background
    this.scene.background = new THREE.Color(0x2a2a2e)
    try {
      this.scene.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(e.holder)
      e.proxy?.meshes.forEach((m) => box.expandByObject(m))
      const centre = box.getCenter(new THREE.Vector3()), radius = Math.max(1e-3, box.getSize(new THREE.Vector3()).length() / 2)
      const fov = 35, dist = (radius / Math.tan(THREE.MathUtils.degToRad(fov / 2))) * 1.1
      const yaw = THREE.MathUtils.degToRad(25), pitch = THREE.MathUtils.degToRad(10)
      const cam = new THREE.PerspectiveCamera(fov, 1, radius / 100, radius * 100)
      cam.position.set(centre.x + dist * Math.sin(yaw) * Math.cos(pitch), centre.y + dist * Math.sin(pitch), centre.z + dist * Math.cos(yaw) * Math.cos(pitch))
      cam.lookAt(centre); cam.updateProjectionMatrix(); cam.updateMatrixWorld()
      r.render(this.scene, cam)
      return await toBlob(r.domElement)
    } finally {
      this.scene.background = bg
      for (const o of hidden) o.visible = true
      r.dispose(); r.forceContextLoss()
      this.dirty = true
    }
  }
  async thumbnailOf(model: THREE.Object3D, size = 512): Promise<Blob> {
    const r = this.passRenderer(size, size)
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x2a2a2e)
    const clone = model.clone()
    const box = new THREE.Box3().setFromObject(clone)
    const centre = box.getCenter(new THREE.Vector3())
    const radius = Math.max(1e-3, box.getSize(new THREE.Vector3()).length() / 2)
    scene.add(clone, new THREE.HemisphereLight(0xffffff, 0x777777, 1.4))
    const key = new THREE.DirectionalLight(0xffffff, 2.0); key.position.set(centre.x + radius, centre.y + 2 * radius, centre.z + 3 * radius); scene.add(key)
    const fill = new THREE.DirectionalLight(0xffffff, 0.7); fill.position.set(centre.x - 2 * radius, centre.y + radius, centre.z - radius); scene.add(fill)
    const fov = 35
    const cam = new THREE.PerspectiveCamera(fov, 1, radius / 100, radius * 100)
    const dist = (radius / Math.tan(THREE.MathUtils.degToRad(fov / 2))) * 1.15
    const yaw = THREE.MathUtils.degToRad(35), pitch = THREE.MathUtils.degToRad(20)
    cam.position.set(centre.x + dist * Math.sin(yaw) * Math.cos(pitch), centre.y + dist * Math.sin(pitch), centre.z + dist * Math.cos(yaw) * Math.cos(pitch))
    cam.lookAt(centre); cam.updateProjectionMatrix(); cam.updateMatrixWorld()
    try {
      r.render(scene, cam)
      return await toBlob(r.domElement)
    } finally { r.dispose(); r.forceContextLoss() }
  }
  private passRenderer(w: number, h: number): THREE.WebGLRenderer {
    const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    r.setPixelRatio(1); r.setSize(w, h, false)
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap                      // E23c: the light object's shadows in the clay pass
    return r
  }
  /** The render camera of a document camera at an aspect (36 mm sensor, roll), as applyShot builds the viewport's. */
  private shotCamera(cam: StageCamera, aspect: number): THREE.PerspectiveCamera {
    const camera = new THREE.PerspectiveCamera(vfovFor(cam.focal_mm, cam.sensor_mm, aspect), aspect, 0.05, 500)
    camera.position.set(cam.pos[0], cam.pos[1], cam.pos[2]); camera.up.set(0, 1, 0); camera.lookAt(cam.target[0], cam.target[1], cam.target[2])
    camera.rotateZ(rad(cam.roll)); camera.updateProjectionMatrix(); camera.updateMatrixWorld()
    return camera
  }
  /** Helpers, pickers and the gizmo out of the picture (hidden objects stay out), billboards faced; returns the undo. */
  private hideHelpers(camera: THREE.Camera): () => void {
    const hidden: THREE.Object3D[] = []
    const hide = (o: THREE.Object3D | undefined) => { if (o && o.visible) { o.visible = false; hidden.push(o) } }
    hide(this.grid); hide(this.selection); hide(this.gizmo.getHelper()); hide(this.sketchGroup)
    for (const e of this.entries.values()) if (e.doc.kind === 'light' || e.doc.kind === 'scatter') hide(e.body)   // E23c: a light's marker is a guide; K7b: a scatter's outline too
    for (const p of [...this.paths.values(), ...this.handles.values()]) hide(p.obj)
    if (this.trail) hide(this.trail.group)                                             // CV2: the motion trail is a guide                                  // CA1: the floor paths are a guide
    for (const l of this.lights.values()) hide(l.aim)                                 // D110: a light's aim line is a guide
    for (const hlp of this.camHelpers.values()) hide(hlp)
    for (const e of this.entries.values()) { e.pickers?.forEach(hide); if (e.doc.visible && e.doc.kind === 'plane' && e.doc.billboard) e.body.lookAt(camera.position) }
    const prevBg = this.scene.background, prevOverride = this.scene.overrideMaterial
    return () => { this.scene.overrideMaterial = prevOverride; this.scene.background = prevBg; for (const o of hidden) o.visible = true }
  }
  /** E23e: the shadow proxies' silhouette, white on black (everything else hidden) — the character mask a Replace layer fills. */
  private proxyMask(r: THREE.WebGLRenderer, camera: THREE.Camera): Promise<Blob> {
    const hidden: THREE.Object3D[] = []
    for (const e of this.entries.values()) {
      if (!e.holder.visible) continue
      const hands = e.proxy && e.detailed ? e.detailed.object : null                 // CS3: a shell figure's hands are the hand rig's
      if (!hands) { e.holder.visible = false; hidden.push(e.holder); continue }
      ownTraverse(e.holder, e.doc.id, (o) => {
        let mine = false
        for (let q: THREE.Object3D | null = o; q; q = q.parent) if (q === hands) { mine = true; break }
        if ((o as THREE.Mesh).isMesh && o.visible && !mine) { o.visible = false; hidden.push(o) }
      })
    }
    const keyShadow = r.shadowMap.enabled
    r.shadowMap.enabled = false
    this.scene.overrideMaterial = this.whiteMat; this.scene.background = new THREE.Color(0x000000)
    r.render(this.scene, camera)
    r.shadowMap.enabled = keyShadow
    for (const o of hidden) o.visible = true
    return toBlob(r.domElement)
  }
  private whiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff })
  /** K5d (proto03 15): the sketch pass — the strokes that show at `frame` (each shown layer's holding key) alone, black on white, through the
   *  camera at the pass's size; a stroke's width is in the pass's pixels. A scene of its own: nothing else of the stage is in it. */
  private sketchShot(r: THREE.WebGLRenderer, camera: THREE.Camera, w: number, h: number, layers: readonly SketchLayer[], frame: number): Promise<Blob> {
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0xffffff)
    for (const { key } of drawingAt(layers, frame)) for (const st of key.strokes) {
      const line = this.lineOf(st.points, st.width, '#000000')
      ;(line.material as LineMaterial).resolution.set(w, h)
      scene.add(line)
    }
    try {
      r.render(scene, camera)
      return toBlob(r.domElement)
    } finally { for (const c of [...scene.children]) disposeObject(c) }
  }
  /** 4e: the strokes that show at a frame over the picture that is drawn next, in their own colours; the undo takes them away. */
  private linesOver(layers: readonly SketchLayer[], frame: number, w: number, h: number): () => void {
    const g = new THREE.Group()
    for (const { layer, key } of drawingAt(layers, frame)) for (const st of key.strokes) {
      const line = this.lineOf(st.points, st.width, st.colour || layer.colour)
      ;(line.material as LineMaterial).resolution.set(w, h)
      g.add(line)
    }
    this.scene.add(g)
    return () => { this.scene.remove(g); for (const c of [...g.children]) disposeObject(c) }
  }
  private shotWith(r: THREE.WebGLRenderer, camera: THREE.Camera, material: THREE.Material | null, bg: THREE.ColorRepresentation, showProxies = false, env: THREE.Texture | null = null): Promise<Blob> {
    this.scene.overrideMaterial = material; this.scene.background = new THREE.Color(bg)
    // D110: the viewport's environment lives in the viewport's GL context; a pass renderer gets its own (the beauty pass) or none
    const viewEnv = this.scene.environment
    this.scene.environment = env
    // E23d: the shadow proxies cast but are never seen. An override material would draw them, so the shadow map is made with them and
    // the picture without them (the map kept); `showProxies` draws them (the fit check)
    const proxies = showProxies ? [] : [...this.entries.values()].flatMap((e) => e.proxy?.meshes ?? []).filter((m) => m.visible && m.userData.proxy)   // CS3: a shell is seen
    if (proxies.length && r.shadowMap.enabled) {
      r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = true
      r.render(this.scene, camera)
      for (const m of proxies) m.visible = false
      r.render(this.scene, camera)
      for (const m of proxies) m.visible = true
      r.shadowMap.autoUpdate = true
    } else r.render(this.scene, camera)
    this.scene.environment = viewEnv
    return toBlob(r.domElement)
  }
  /** T2 (proto05 09): every body in the material its file has — its picture on it — where it carries one, the hand rig's hands in the colour
   *  its own hands had there; one without stays grey. The undo puts the grey back. */
  private ownColours(): () => void {
    const back: [THREE.Mesh, THREE.Material | THREE.Material[]][] = [], seen = new Set<THREE.Mesh>()
    // a mesh keeps its coloured material between two pictures: a view that draws them all the time would compile one for every frame
    const put = (m: THREE.Mesh, of: unknown, make: () => THREE.Material) => {
      let p = this.painted.get(m)
      if (!p || p.of !== of) { p?.mat.dispose(); p = { of, mat: make() }; this.painted.set(m, p) }
      seen.add(m); back.push([m, m.material]); m.material = p.mat
    }
    for (const e of this.entries.values()) {
      const px = e.proxy
      if (!px) continue
      // its picture alone, lit as the clay is: the file's metal map leaves dark patches on cloth
      px.meshes.forEach((m, i) => { const o = px.own[m.userData.mesh as number ?? i] as THREE.MeshStandardMaterial | null; if (!o) return
        put(m, o, () => new THREE.MeshLambertMaterial({ map: o.map, vertexColors: !o.map, side: THREE.DoubleSide })) })
      const map = (px.own.find((o) => o) as THREE.MeshStandardMaterial | undefined)?.map
      if (map && !this.handColour.has(map)) this.handColour.set(map, middleColour(map, px.handUvs))
      const hand = map ? this.handColour.get(map) : null
      if (hand && e.detailed) e.detailed.object.traverse((c) => { const m = c as THREE.Mesh; if (m.isMesh && m.material === this.clayMat) put(m, map, () => new THREE.MeshLambertMaterial({ color: hand })) })
    }
    for (const [m, p] of this.painted) if (!seen.has(m)) { p.mat.dispose(); this.painted.delete(m) }
    return () => { for (const [m, mat] of back) m.material = mat }
  }
  private painted = new Map<THREE.Mesh, { of: unknown; mat: THREE.Material }>()
  private handColour = new WeakMap<THREE.Texture, ReturnType<typeof middleColour>>()
  /** D167: the range a sequence was given (the final's, shared by all its layers), else the figures in this frame (Clay's passes). */
  private depthShared: { near: number; far: number } | null = null
  private depthFor(cam: StageCamera, camera: THREE.Camera): THREE.ShaderMaterial {
    const dr = this.depthShared ?? depthRangeFor(Math.hypot(cam.pos[0] - cam.target[0], cam.pos[1] - cam.target[1], cam.pos[2] - cam.target[2]), this.figureDistances(camera, true))
    this.passDepth.uniforms.near.value = dr.near; this.passDepth.uniforms.far.value = dr.far
    return this.passDepth
  }
  /** D167: how far each figure stands along the camera's view (its neck, its hips and its feet), in front of the camera; `visibleOnly` skips
   *  a hidden one (Clay's passes), a final's measure counts them all. */
  private figureDistances(camera: THREE.Camera, visibleOnly: boolean): number[] {
    const at = new THREE.Vector3(), fwd = new THREE.Vector3()
    camera.getWorldPosition(at); camera.getWorldDirection(fwd)
    const out: number[] = []
    for (const e of this.entries.values()) {
      if (!e.figure || (visibleOnly && !e.doc.visible)) continue
      for (const i of [1, 8, 11, 10, 13]) {
        const m = e.figure.markers[i]
        if (!m) continue
        const d = m.getWorldPosition(new THREE.Vector3()).sub(at).dot(fwd)
        if (d > 0.05) out.push(d)
      }
    }
    return out
  }
  /** D167: a final's depth range — every figure (hidden or not) over all its frames, measured once before any pass is rendered. */
  depthRangeOf(frames: { cam: StageCamera; doc: StageDoc }[], restoreDoc: StageDoc): Promise<{ near: number; far: number }> { return this.working(() => this.depthRangeNow(frames, restoreDoc)) }   // review K62
  private async depthRangeNow(frames: { cam: StageCamera; doc: StageDoc }[], restoreDoc: StageDoc): Promise<{ near: number; far: number }> {
    const dists: number[] = []
    try {
      for (const { cam, doc } of frames) {
        this.sync(doc)
        if (this.loading.size) await this.settled()
        this.scene.updateMatrixWorld(true)
        dists.push(...this.figureDistances(this.shotCamera(cam, 16 / 9), false))
      }
    } finally { this.sync(restoreDoc); this.dirty = true }
    const c = frames[0]?.cam
    return depthRangeFor(c ? Math.hypot(c.pos[0] - c.target[0], c.pos[1] - c.target[1], c.pos[2] - c.target[2]) : 3, dists)
  }
  private keypoints(camera: THREE.Camera, w: number, h: number): Keypoint[][] {
    const figures = [...this.entries.values()].filter((e) => e.figure && e.doc.visible).map((e) => e.figure!.markers)
    return projectMarkers(figures, camera, w, h)
  }
  /** D101: per figure (the order of `keypoints`), the Detailed figure's hands and feet, projected; null for a Simple figure. */
  private wholebody(camera: THREE.Camera, w: number, h: number): (WholeBody | null)[] {
    return [...this.entries.values()].filter((e) => e.figure && e.doc.visible).map((e) => {
      const wb = e.detailed?.wholebody
      if (!wb) return null
      const [feet, left, right] = projectMarkers([wb.feet, wb.left, wb.right], camera, w, h)
      return { feet, left, right }
    })
  }

  // ---- the openpose over the view (S1, D315) --------------------------------------------------------------------------------------
  private poses: { canvas: HTMLCanvasElement; alone: boolean } | null = null
  /** Everybody's openpose on this canvas, drawn again with every picture of the view; `alone`: on black, as a model gets it. Null: none. */
  setPoses(canvas: HTMLCanvasElement | null, alone = false): void { this.poses = canvas ? { canvas, alone } : null; this.dirty = true }
  /** Through the camera it lies where its picture lies; freely, over the whole view. */
  private drawPoses(): void {
    if (!this.poses) return
    const { canvas, alone } = this.poses, through = this.view === 'camera' && !!this.activeCam, f = through ? this.frameRect() : { x: 0, y: 0, w: this.w, h: this.h }
    const k = this.renderer.getPixelRatio(), w = Math.max(1, Math.round(f.w * k)), h = Math.max(1, Math.round(f.h * k)), g = canvas.getContext('2d')
    if (!g) return
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h } else g.clearRect(0, 0, w, h)
    Object.assign(canvas.style, { left: `${f.x}px`, top: `${f.y}px`, width: `${f.w}px`, height: `${f.h}px` })
    if (alone) { g.fillStyle = '#000'; g.fillRect(0, 0, w, h) }
    const cam = through ? this.shot : this.free
    paintPose(g, this.keypoints(cam, w, h), w, h, this.wholebody(cam, w, h))
  }

  // ---- render ---------------------------------------------------------------------------------------------------------------------
  private renderNow(): void { this.pictureNow(); this.drawPoses() }
  private pictureNow(): void {
    const r = this.renderer
    if (this.plain) {                                                                 // 2f: as the picture taken from it will be
      const undo = this.hideHelpers(this.free), backs = this.hideBackdrops(), grey = this.ownColours()
      this.scene.background = new THREE.Color(this.plain)
      r.setViewport(0, 0, this.w, this.h); r.render(this.scene, this.free)
      grey(); backs(); undo(); return
    }
    if (this.handles.size) this.sizeHandles(this.view === 'camera' && this.activeCam ? this.shot : this.free)   // D285
    for (const e of this.entries.values()) if (e.doc.kind === 'plane' && e.doc.billboard) e.body.lookAt(this.camera().position)
    if (this.view === 'camera' && this.activeCam) {
      const f = this.frameRect()
      r.setScissorTest(false); r.setViewport(0, 0, this.w, this.h); r.setClearColor(0x0a0a0c, 1); r.clear()
      r.setViewport(f.x, this.h - f.y - f.h, f.w, f.h); r.setScissor(f.x, this.h - f.y - f.h, f.w, f.h); r.setScissorTest(true)
      r.setClearColor(0x1d1e22, 1)
      for (const h of this.camHelpers.values()) h.visible = false
      r.render(this.scene, this.shot)
      r.setScissorTest(false)
    } else {
      r.setViewport(0, 0, this.w, this.h); r.setClearColor(0x1d1e22, 1)
      for (const h of this.camHelpers.values()) h.visible = !this.alone
      r.render(this.scene, this.free)
      this.renderPip()
    }
  }

  /** D300 (3d): one member of the cast by itself — no camera's body, no box around what is picked, no small picture. */
  private alone = false
  setAlone(on: boolean): void { this.alone = on; (this.selection.material as THREE.Material).visible = !on; for (const h of this.camHelpers.values()) h.visible = this.view === 'free' && !on; if (on) this.pip = false; this.dirty = true }
  // ---- D121 (AW4): the picture-in-picture of the active camera -------------------------------------------------------------------
  setPip(on: boolean): void { this.pip = on && !this.alone; this.dirty = true }
  /** Where the PiP sits (CSS px from the viewport's top left): the bottom right of the free view, at most 320 px wide at the shot's aspect. */
  pipRect(): { x: number; y: number; w: number; h: number } | null {
    if (!this.pip || this.view !== 'free' || !this.activeCam) return null
    const w = Math.round(Math.min(320, this.w * 0.3)), h = Math.round(w / this.aspect)
    if (w < 80 || h + 24 > this.h) return null
    return { x: this.w - w - 12, y: this.h - h - 12, w, h }
  }
  /** The shot camera's view into the PiP's corner, as the camera view draws it (helpers, glyphs, gizmo and light aims out, billboards facing
   *  it) — reusing the frame's shadow map, so the second picture costs its draw calls, not another shadow pass. */
  private renderPip(): void {
    const p = this.pipRect()
    if (!p) return
    const r = this.renderer
    const hidden: THREE.Object3D[] = []
    const hide = (o: THREE.Object3D | undefined) => { if (o && o.visible) { o.visible = false; hidden.push(o) } }
    hide(this.selection); hide(this.gizmo.getHelper())
    for (const h of this.camHelpers.values()) hide(h)
    for (const l of this.lights.values()) hide(l.aim)
    for (const e of this.entries.values()) { e.pickers?.forEach(hide); if (e.doc.kind === 'scatter') hide(e.body) }   // pose mode's joint pickers and handles; a scatter's outline
    for (const g of [...this.paths.values(), ...this.handles.values()]) hide(g.obj)                      // D285: drawn over everything, they covered the shot
    if (this.ik) hide(this.ik.proxy)
    for (const e of this.entries.values()) if (e.doc.kind === 'plane' && e.doc.billboard) { e.body.lookAt(this.shot.position); e.body.updateMatrixWorld() }
    const y = this.h - p.y - p.h
    r.setViewport(p.x, y, p.w, p.h); r.setScissor(p.x, y, p.w, p.h); r.setScissorTest(true)
    r.setClearColor(0x1d1e22, 1); r.clear()
    const auto = r.shadowMap.autoUpdate, mats = this.scene.matrixWorldAutoUpdate
    r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = false
    this.scene.matrixWorldAutoUpdate = false                         // the frame's render brought every matrix up to date (the billboards just above)
    r.render(this.scene, this.shot)
    this.scene.matrixWorldAutoUpdate = mats
    r.shadowMap.autoUpdate = auto
    r.setScissorTest(false); r.setViewport(0, 0, this.w, this.h)
    for (const o of hidden) o.visible = true
    for (const e of this.entries.values()) if (e.doc.kind === 'plane' && e.doc.billboard) e.body.lookAt(this.free.position)
  }
  /** AW4's measurement: the viewport's frame time in ms (CPU and GPU — a one-pixel read-back after each render waits for the frame;
   *  gl.finish returned at once in Edge), the PiP as set: five batches of `n` frames, the median batch over `n` (the browser's clock
   *  steps by 0.1 ms, too coarse for one frame). */
  measureFrame(n = 60): number {
    const gl = this.renderer.getContext()
    const px = new Uint8Array(4)
    const batches: number[] = []
    for (let b = 0; b < 5; b++) {
      const t0 = performance.now()
      for (let i = 0; i < n; i++) { this.renderNow(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px) }
      batches.push((performance.now() - t0) / n)
    }
    batches.sort((a, b) => a - b)
    return batches[2]
  }
}
