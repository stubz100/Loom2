// CA1 (proto01_animate 01 §9a, the author's answer 1): the **Detailed** level of a figure — the starter set's skinned mannequin (65 bones:
// spine ×3, clavicles, fingers, feet) that *follows* the figure's 12-joint tree. The 12 joints stay the driver: picking, the gizmo, IK,
// keys, library clips and the pose pass's markers work on them unchanged (the Simple level blocks; Detailed refines). Each frame the
// mannequin's mapped bones are set so that each points along its figure limb — the inverse of the retargeter (motion/retarget.ts) — the
// pelvis sits at the figure's root, the segment lengths follow the figure's body, and the bones the figure does not have (fingers, wrists,
// feet, clavicles, the spine between) take their own rotations (`extra`, keyed like the joints: hand presets, a wrist turn).
// proto01_UIcast CS1 (S1, CB5): one body — the mannequin follows the whole fit (torso, shoulders, hips, neck, head, forearms, shins), so the
// hand and foot points it carries start at the figure's wrist and ankle points; (S2) its fingers rest as the character's hands do.
import * as THREE from 'three'
import { limbsOf } from './body'
import { pivotAt, type Joint, type Limbs, type TreeJoint } from './builders'
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js'
import { buildClayHand, fingerPoints, PALM_DEPTH, shapeOf, shownFingers, type HandShapes, type PalmFrame } from './clayHand'
import { jointOfOld, type SkeletonJoint } from './jointNames'
import { THUMB_ACROSS, THUMB_UP } from './modelSkeleton'
import { LINKS, RIGS, norm, type Part, type RigName } from './motion/retarget'

export interface Detailed {
  object: THREE.Object3D                              // the mannequin, placed beside the figure's joint tree (the same parent)
  bones: Map<string, THREE.Object3D>                  // by normalised name
  /** Pose the mannequin after the figure's joints (world transforms read from them); `extra`: bone name → Euler degrees YXZ on its rest. */
  /** S2 (D315): `joints` — the pose's named joints, for the fingers: the others are turned in `J` itself. A named joint wins over `extra`. */
  follow: (J: Record<Joint, THREE.Object3D>, extra?: Record<string, number[]> | null, joints?: Record<string, number[]> | null) => void
  /** S2 (D315): what the joints this rig has as bones of its own (collars, wrists, fingers, feet) are turned to by `extra`, under their names
   *  and in the skeleton's axes — a finger's bend, roll and spread; what `extra` does not name stands at rest (the fingers in the hand's own
   *  resting curl). With `all` off only what `extra` names. */
  named: (extra?: Record<string, number[]> | null, all?: boolean) => Partial<Record<SkeletonJoint, number[]>>
  /** A hand preset as `extra` turns of that hand's finger bones (by the rig's own bone names); `curl` scales it (S2's rest hand), `spread`
   *  fans the fingers at their knuckles and `thumb` opens the thumb from the palm, in degrees (CS2). */
  handPreset: (side: 'r' | 'l', preset: HandPreset, curl?: number, spread?: number, thumb?: number) => Record<string, number[]>
  /** D229: a hand posed freely, as `extra` — the wrist bone turned on its rest about the hand's own axes (`roll` about the wrist-to-knuckles
   *  line, `flex` toward the palm, `dev` toward the thumb, degrees) and each finger curled by its share of the fist (0 flat … 1 a fist), the
   *  fingers fanned by `spread` and the thumb opened by `thumb` (degrees, as handPreset). Fitted to the A-pose's hands (stanceHands.ts). */
  handPose: (side: 'r' | 'l', pose: HandPose) => Record<string, number[]>
  /** D240: every finger joint the rig has (three per finger, the thumb's too), for the pose editor to pick and turn. */
  fingerJoints: FingerJoint[]
  /** D240: a bone's turn on its rest now, as `extra` keeps it (Euler degrees YXZ, rounded) — what the rotate rings left it at. */
  turnOf: (name: string) => number[] | null
  /** D240: the bone being turned by hand is left as the rings hold it (follow does not put it back to `extra`); null lets go. */
  hold: (name: string | null) => void
  /** D101: markers on the mannequin's hands and feet for the pose pass (null when the rig has no fingers): COCO-WholeBody's feet (left big
   *  toe, small toe, heel, then the right's), OpenPose's 21 points per hand. */
  wholebody: { feet: THREE.Object3D[]; left: THREE.Object3D[]; right: THREE.Object3D[] } | null
  /** CS3 (proto01_UIcast 06 §2.5): drawn as its hands only — the character's shell is its body, and Pixal3D's hands are mittens, so the
   *  hand rig keeps its fingers. Each skinned mesh keeps the triangles whose three corners are weighted mostly (≥ 0.5) to a hand's bones;
   *  false gives the whole mannequin back. A cut of the geometry, so every pass (an override material) draws the hands alone too. RG2
   *  (D187 R3): a character with its own hands (`handShape`) is drawn with its clay hands instead — the mannequin then shows nothing. `up`:
   *  so many metres of the forearm stay with the hand, to go up into the shell's sleeve (D295 2f: the hand began in a jagged edge below it). `none`:
   *  no hands either, the shell keeps its own. */
  handsOnly: (on: boolean, up?: number, none?: boolean) => void
  /** D230: the mannequin's skinned meshes and, for any of its bones, the figure's joint whose segment carries it — its nearest ancestor among
   *  the mapped parts: the pelvis the root, the spine chain (and the clavicles) the spine, the hands the forearms', the feet the shins'
   *  (as the shell's segments are). For the weights a shell borrows from it (shellWeights.transferWeights). */
  skinJoints: () => { meshes: THREE.SkinnedMesh[]; jointOf: (bone: THREE.Object3D) => Joint | null }
  /** RG2: the clay hands built from the character's hand shape (empty without one). */
  clayHands: THREE.Mesh[]
}

export const HAND_PRESETS = ['open', 'relaxed', 'fist', 'point', 'grip', 'pinch'] as const
export type HandPreset = (typeof HAND_PRESETS)[number]
const FINGER_NAMES = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const
/** D191: a thumb curls toward the palm's side, and for each unit of it this much across the palm (toward the pinky) and toward the fingers — a
 *  fist's thumb lies over the fingers, a pinch's meets the index (char01: 0.52 palms apart, was 1.37). modelSkeleton.ts has the two numbers. */
type Finger = (typeof FINGER_NAMES)[number]
/** Curl in degrees per finger joint (knuckle, middle, tip) for each preset; the thumb's three joints too. */
export const HAND_CURL: Record<HandPreset, Record<Finger, [number, number, number]>> = {
  open: { thumb: [0, 0, 0], index: [0, 0, 0], middle: [0, 0, 0], ring: [0, 0, 0], pinky: [0, 0, 0] },
  relaxed: { thumb: [10, 15, 10], index: [22, 35, 15], middle: [26, 40, 18], ring: [30, 42, 20], pinky: [32, 45, 20] },   // CS1 (S2): a hand at rest, curled as people hold it (was 12–25°: near flat)
  fist: { thumb: [30, 40, 40], index: [85, 95, 60], middle: [85, 95, 60], ring: [85, 95, 60], pinky: [85, 95, 60] },
  point: { thumb: [30, 40, 30], index: [0, 0, 0], middle: [85, 95, 60], ring: [85, 95, 60], pinky: [85, 95, 60] },
  grip: { thumb: [25, 30, 20], index: [55, 65, 35], middle: [55, 65, 35], ring: [55, 65, 35], pinky: [55, 65, 35] },
  pinch: { thumb: [35, 30, 25], index: [40, 45, 25], middle: [15, 20, 10], ring: [18, 22, 12], pinky: [20, 25, 12] },
}

/** D240: a finger joint of the rig, as the pose editor picks it (k = 1 the knuckle … 3 the tip joint). */
export interface FingerJoint { name: string; side: 'r' | 'l'; finger: Finger; k: number; bone: THREE.Object3D }
export const FINGER_LABEL = (j: Pick<FingerJoint, 'side' | 'finger' | 'k'>): string =>
  `${j.side === 'r' ? 'right' : 'left'} ${j.finger} · ${j.k === 1 ? 'knuckle' : j.k === 2 ? 'middle joint' : 'tip joint'}`

/** D229: a hand's free pose (Detailed.handPose). */
export interface HandPose { roll: number; flex: number; dev: number; spread: number; thumb: number; curl: Record<(typeof FINGER_NAMES)[number], number> }

/** The rig's own name of a finger joint (k = 1 knuckle … 3 tip joint). */
export function fingerBone(rig: RigName, side: 'r' | 'l', finger: Finger, k: number): string {
  if (rig === 'unreal') return k === 4 ? `${finger}_04_leaf_${side}` : `${finger}_0${k}_${side}`
  if (rig === 'rigify') return finger === 'thumb' ? `DEF-thumb.0${k}.${side.toUpperCase()}` : `DEF-f_${finger}.0${k}.${side.toUpperCase()}`
  const S = side === 'r' ? 'Right' : 'Left'
  return `mixamorig:${S}Hand${finger[0].toUpperCase()}${finger.slice(1)}${k}`
}

const rad = THREE.MathUtils.degToRad
/** The default dummy's leg (hip joint → ankle, builders.ts at ×1): the size the starter mannequin's head is drawn for. */
const DEFAULT_LEG = 0.87
/** What a figure's body gives its Detailed mannequin beyond the limb lengths (body.ts; none: the default adult, relaxed hands). */
export interface DetailedBody { hands?: number; feet?: number; head?: number; sole?: number;   // D196: the foot dropped to the floor under a lifted ankle
  handRest?: { preset: HandPreset; curl: number; spread?: number; thumb?: number } | null; feetOut?: number
  handShape?: HandShapes | null }                                         // RG2 (D187): the character's own hands (body.hand_shape)

function bonesOf(root: THREE.Object3D): Map<string, THREE.Object3D> {
  const m = new Map<string, THREE.Object3D>()
  root.traverse((o) => { if (o.name) { const k = norm(o.name); if (!m.has(k)) m.set(k, o) } })
  return m
}

/**
 * A follower around a loaded mannequin (a clone of the starter set's scene: its SkinnedMesh and bones). `parent` is the object the
 * figure's joint tree hangs from (the figure's own frame); `limbs` are the figure's limb lengths (builders.mannequin), so the
 * mannequin's segments are scaled to the figure's body.
 */
export function makeDetailed(mannequin: THREE.Object3D, rig: RigName, parent: THREE.Object3D, J: Record<Joint, THREE.Object3D>, limbs: Limbs,
                             size: DetailedBody = {}): Detailed {
  const bones = bonesOf(mannequin)
  const part = (p: Part) => bones.get(norm(RIGS[rig][p]))!
  for (const p of Object.keys(RIGS[rig]) as Part[]) if (!part(p)) throw new Error(`the mannequin has no bone for ${p} (${RIGS[rig][p]})`)
  const object = new THREE.Group()
  object.name = 'detailed'
  object.add(mannequin)
  parent.add(object)
  // rest, in the mannequin's own space: its facing (right shoulder at −X, as the figure) and its hip height against the figure's
  mannequin.updateMatrixWorld(true)
  const pos = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3()).applyMatrix4(new THREE.Matrix4().copy(mannequin.matrixWorld).invert())
  const right = pos(part('r_upper')).sub(pos(part('l_upper'))).setY(0)
  object.quaternion.setFromUnitVectors(right.lengthSq() > 1e-8 ? right.normalize() : new THREE.Vector3(-1, 0, 0), new THREE.Vector3(-1, 0, 0))
  parent.updateMatrixWorld(true)
  const inFig = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3()).applyMatrix4(new THREE.Matrix4().copy(parent.matrixWorld).invert())
  const ankle = new THREE.Vector3(0, -limbs.shin, 0).applyMatrix4(J.r_knee.matrixWorld).applyMatrix4(new THREE.Matrix4().copy(parent.matrixWorld).invert())
  const figLeg = inFig(J.r_hip).distanceTo(inFig(J.r_knee)) + inFig(J.r_knee).distanceTo(ankle)
  const srcLeg = pos(part('r_thigh')).distanceTo(pos(part('r_calf'))) + pos(part('r_calf')).distanceTo(pos(part('r_foot')))
  object.scale.setScalar(srcLeg > 1e-6 ? figLeg / srcLeg : 1)
  object.updateMatrixWorld(true)
  // segment lengths onto the figure's: each mapped bone's child moved along its own offset
  const seg: [Part, Part, Joint, Joint | null][] = [['r_upper', 'r_lower', 'r_shoulder', 'r_elbow'], ['l_upper', 'l_lower', 'l_shoulder', 'l_elbow'],
    ['r_thigh', 'r_calf', 'r_hip', 'r_knee'], ['l_thigh', 'l_calf', 'l_hip', 'l_knee']]
  for (const [a, b, ja, jb] of seg) {
    const want = inFig(J[ja]).distanceTo(inFig(J[jb!]))
    const have = inFig(part(a)).distanceTo(inFig(part(b)))
    if (have > 1e-6) part(b).position.multiplyScalar(want / have)
  }
  object.updateMatrixWorld(true)
  // S1: the rest of the body onto the figure's — its joint offsets (`J[…].position`) do not change with the pose (the pose turns the joints)
  const off = (j: Joint) => J[j].position
  const put = (b: THREE.Object3D, figPoint: THREE.Vector3) => {
    b.parent!.updateWorldMatrix(true, false)
    b.position.copy(b.parent!.worldToLocal(figPoint.clone().applyMatrix4(parent.matrixWorld)))
    object.updateMatrixWorld(true)
  }
  // S3 (D316): a figure built from the joints of its own model leans as the model does, and its two sides are each their own — the back's and the
  // neck's rest then run to the joint above, and what hangs from the back is put where the back's own way takes it
  const read = !!J.root.userData.own, restOf = (j: Joint, r: [number, number, number]) => (read && j === 'spine' ? off('neck').clone().normalize() : read && j === 'neck' ? off('head').clone().normalize() : new THREE.Vector3(...r))
  const H = inFig(part('hips'))
  const torsoHave = inFig(part('neck')).distanceTo(H), torsoWant = off('spine').length() + off('neck').length()   // the pelvis → the neck joint
  if (read) {
    put(part('spineBase'), off('spine').clone().add(H))
    const k = off('neck').length() / Math.max(1e-6, inFig(part('neck')).distanceTo(inFig(part('spineBase'))))
    for (let b: THREE.Object3D | null = part('neck'); b && b !== part('spineBase'); b = b.parent) b.position.multiplyScalar(k)
    object.updateMatrixWorld(true)
  } else if (torsoHave > 1e-6) {                                                   // the spine chain's offsets scaled: the chest and neck rise or sink
    for (let b: THREE.Object3D | null = part('neck'); b && b !== part('hips'); b = b.parent) b.position.multiplyScalar(torsoWant / torsoHave)
    object.updateMatrixWorld(true)
  }
  const N = inFig(part('neck'))
  const back = new THREE.Quaternion().setFromUnitVectors(restOf('spine', [0, 1, 0]), N.clone().sub(inFig(part('spineBase'))).normalize())
  for (const [p, j] of [['r_upper', 'r_shoulder'], ['l_upper', 'l_shoulder']] as const) {   // the shoulders: each joint's place against the neck joint
    if (read) { put(part(p), off(j).clone().sub(off('neck')).applyQuaternion(back).add(N)); continue }
    const d = off(j).clone().sub(off('neck'))                               // in the spine's frame: (±half the shoulders' width, −0.04·torso, 0)
    put(part(p), new THREE.Vector3(N.x + d.x, N.y + d.y, inFig(part(p)).z))
  }
  for (const [p, j] of [['r_thigh', 'r_hip'], ['l_thigh', 'l_hip']] as const) {             // the hips: each joint's place against the pelvis
    put(part(p), new THREE.Vector3(H.x + off(j).x, H.y + off(j).y, read ? H.z + off(j).z : inFig(part(p)).z))
  }
  const headHave = inFig(part('head')).distanceTo(N)                        // the neck: the head's pivot a neck's length above it (S3: 0.12 · neck)
  if (headHave > 1e-6) { part('head').position.multiplyScalar(off('head').length() / headHave); object.updateMatrixWorld(true) }
  const sole = size.sole ?? 0                                                // D196: in a shoe the skeleton's ankle stands over the foot's; the foot
  //                                                                          (hidden on a shell, its markers kept) goes down to the floor
  const R = limbsOf(limbs, 'r'), Lf = limbsOf(limbs, 'l'), drop = read ? 0 : sole
  const ends: [Part, Part, number][] = [['r_lower', 'r_hand', R.forearm], ['l_lower', 'l_hand', Lf.forearm], ['r_calf', 'r_foot', R.shin + drop], ['l_calf', 'l_foot', Lf.shin + drop]]
  for (const [a, b, len] of ends) {                                         // the forearms and shins: the hand at the wrist point, the foot at the ankle
    const have = inFig(part(a)).distanceTo(inFig(part(b)))
    if (have > 1e-6) part(b).position.multiplyScalar(len / have)
  }
  part('head').scale.multiplyScalar((size.head ?? 1) * (DEFAULT_LEG / Math.max(1e-6, figLeg)))   // the head at the character's size, not its legs'
  // CA1b (D104): the hands and feet at the character's size (the body's factors; the markers below ride on these bones)
  for (const p of ['r_hand', 'l_hand'] as Part[]) part(p).scale.multiplyScalar(size.hands ?? 1)
  for (const p of ['r_foot', 'l_foot'] as Part[]) part(p).scale.multiplyScalar(size.feet ?? 1)
  object.updateMatrixWorld(true)
  // RG2 (D187 R2, R5): the character's own hands — each finger's bones moved to its knuckle, its direction and its lengths, in palm lengths
  // of the rig's palm at the character's size (`hands`, fitted from the A-pose's palm); the curl axes, the presets and the guide's markers
  // below are then the character's. A finger keeps the rig's own lift off the palm (a thumb stands off it) and its knuckle's depth.
  type Chain = { bones: THREE.Object3D[]; points: THREE.Vector3[] }
  const shaped: Partial<Record<'r' | 'l', { pf: PalmFrame; chains: Partial<Record<Finger, Chain>> }>> = {}
  if (size.handShape) for (const side of ['r', 'l'] as const) {
    const hand = part(side === 'r' ? 'r_hand' : 'l_hand')
    const fb = (f: Finger, k: number) => bones.get(norm(fingerBone(rig, side, f, k)))
    const m1 = fb('middle', 1), i1 = fb('index', 1), p1 = fb('pinky', 1), t2 = fb('thumb', 2) ?? fb('thumb', 1)
    if (!m1 || !i1 || !p1 || !t2) continue
    const W = inFig(hand), L = W.distanceTo(inFig(m1))
    if (L < 1e-6) continue
    const ey = inFig(m1).sub(W).normalize()
    const ex = inFig(i1).sub(inFig(p1))
    ex.addScaledVector(ey, -ex.dot(ey)).normalize()
    if (inFig(t2).sub(W).dot(ex) < 0) ex.negate()                            // +x toward the thumb, as the shape is read (hands.py)
    const pf: PalmFrame = { wrist: W, ex, ey, n: ex.clone().cross(ey).normalize(), L }
    const shape = shapeOf(size.handShape, side)
    const chains: Partial<Record<Finger, Chain>> = {}
    for (const f of FINGER_NAMES) {
      const fs = shape.fingers[f], js = [1, 2, 3].map((k) => fb(f, k))
      if (!fs || js.some((b) => !b)) continue
      const k0 = inFig(js[0]!), lift = inFig(js[1]!).sub(k0).normalize().dot(pf.n), depth = k0.clone().sub(W).dot(pf.n)
      const pts = fingerPoints(fs, pf, lift, depth)
      js.forEach((b, k) => put(b!, pts[k]))
      const leaf = fb(f, 4)
      if (leaf) put(leaf, pts[3])
      chains[f] = { bones: js as THREE.Object3D[], points: pts }
    }
    shaped[side] = { pf, chains }
  }
  // rest rotations and directions in the figure's frame
  const figInv = new THREE.Quaternion()
  const restRot = new Map<string, THREE.Quaternion>()
  const restLocal = new Map<string, THREE.Quaternion>()
  mannequin.traverse((o) => { restLocal.set(o.uuid, o.quaternion.clone()) })
  const rotIn = (o: THREE.Object3D) => { parent.getWorldQuaternion(figInv).invert(); return figInv.clone().multiply(o.getWorldQuaternion(new THREE.Quaternion())) }
  for (const p of Object.keys(RIGS[rig]) as Part[]) restRot.set(p, rotIn(part(p)))
  // the spine chain, base to chest: the figure's spine is one straight segment, so every bone of the chain takes the same turn
  const spineChain: THREE.Object3D[] = []
  for (let b: THREE.Object3D | null = part('chest'); b; b = b.parent) { spineChain.unshift(b); if (b === part('spineBase')) break }
  const spineRest = new Map(spineChain.map((b) => [b.uuid, rotIn(b)]))
  const align = new Map<Joint, THREE.Quaternion>()
  for (const l of LINKS) {
    const dir = l.to === l.bone ? new THREE.Vector3(0, 1, 0).applyQuaternion(restRot.get(l.bone)!) : inFig(part(l.to)).sub(inFig(part(l.from ?? l.bone)))
    align.set(l.joint, dir.lengthSq() > 1e-10 ? new THREE.Quaternion().setFromUnitVectors(restOf(l.joint, l.rest), dir.normalize()) : new THREE.Quaternion())
  }
  align.set('head', align.get('neck')!.clone())
  const alignInv = new Map([...align].map(([k, q]) => [k, q.clone().invert()]))
  const linked = new Set(LINKS.map((l) => norm(RIGS[rig][l.bone])).concat(norm(RIGS[rig].hips), spineChain.map((b) => norm(b.name))))
  const parentWorldQ = new THREE.Quaternion(), figQ = new THREE.Quaternion(), tmp = new THREE.Quaternion()
  const restHand: Record<string, number[]> = {}                             // S2: filled once the curl axes are known (below)
  // RG2b (D188 F3, F5): each foot's turn at the ankle and the ball (a pose's extra r_ankle, r_ball, l_ankle, l_ball — the clips' foot turns,
  // rig-independent): about the foot's own side-to-side axis, toes down + at the ankle, toes up + at the ball; filled below, read by follow
  const footAxes: Partial<Record<'r' | 'l', { foot: THREE.Object3D; ankle: THREE.Vector3; ball: THREE.Object3D | null; toe: THREE.Vector3 | null }>> = {}

  /** Set a bone's world rotation (given in the figure's frame) through its parent's current world rotation. */
  const setWorld = (b: THREE.Object3D, inFigRot: THREE.Quaternion) => {
    parent.getWorldQuaternion(figQ)
    b.parent!.updateWorldMatrix(true, false)
    b.parent!.getWorldQuaternion(parentWorldQ)
    b.quaternion.copy(parentWorldQ.invert().multiply(figQ.clone().multiply(inFigRot)))
    b.updateMatrixWorld(true)
  }

  // S2 (D315): the joints of the skeleton that are bones of this rig's own: `to` turns a turn on the bone's rest into the axes the joint's angles
  // are kept in (the tree's for collar, wrist and foot; across, along and off the finger for a finger), filled below; `rest`: what the bone rests in
  const jointBones = new Map<string, { joint: SkeletonJoint; to: THREE.Quaternion; from: THREE.Quaternion; rest: THREE.Quaternion }>()
  const byId = new Map<string, THREE.Object3D>(); mannequin.traverse((o) => { byId.set(o.uuid, o) })
  const ONE = new THREE.Quaternion(), still = (q: THREE.Quaternion) => Math.abs(q.x) + Math.abs(q.y) + Math.abs(q.z) < 1e-12
  const quat = (e: number[]) => new THREE.Quaternion().setFromEuler(new THREE.Euler(rad(e[0]), rad(e[1]), rad(e[2]), 'YXZ'))
  const SPINE: TreeJoint[] = ['spine', 'waist', 'chest']
  const spineOf = (i: number) => (spineChain.length < 2 ? 'chest' : SPINE[Math.round((i * 2) / (spineChain.length - 1))])

  let held: string | null = null                                                   // D240: the finger bone under the rotate rings
  const follow = (Jt: Record<Joint, THREE.Object3D>, extra?: Record<string, number[]> | null, joints?: Record<string, number[]> | null) => {
    const tree = Jt as Partial<Record<SkeletonJoint, THREE.Object3D>>
    const turned = new Set<string>()                                                // the joints that have their own turn: `extra` has no say there
    // the bones of their own first (they sit between and below the mapped ones): rest, or rest × the keyed turn
    mannequin.traverse((o) => {
      const k = norm(o.name)
      if (!o.name || linked.has(k)) return
      const r = restLocal.get(o.uuid)
      if (!r) return
      if (held === o.name) return                                            // D240: under the rotate rings
      const own = jointBones.get(o.uuid)
      if (own) {
        const e = joints?.[own.joint], t = tree[own.joint]
        if (t ? !!e || !still(t.quaternion) : !!e) {
          turned.add(own.joint)
          o.quaternion.copy(r).multiply(own.rest).multiply(own.from).multiply(t ? t.quaternion : quat(e!)).multiply(own.to)
          return
        }
      }
      const e = extra?.[o.name] ?? extra?.[k] ?? restHand[o.name]
      o.quaternion.copy(r)
      if (e) o.quaternion.multiply(tmp.setFromEuler(new THREE.Euler(rad(e[0]), rad(e[1]), rad(e[2]), 'YXZ')))
    })
    for (const side of ['r', 'l'] as const) {                               // RG2b: the feet's own turns, on their rest (and their turn out)
      const fa = footAxes[side]
      if (!fa) continue
      const a = turned.has(`${side}_ankle`) ? 0 : extra?.[`${side}_ankle`]?.[0], b = turned.has(`${side}_ball`) ? 0 : extra?.[`${side}_ball`]?.[0]
      if (a) fa.foot.quaternion.multiply(tmp.setFromAxisAngle(fa.ankle, rad(a)))
      if (b && fa.ball && fa.toe) fa.ball.quaternion.multiply(tmp.setFromAxisAngle(fa.toe, rad(b)))
    }
    parent.updateMatrixWorld(true)
    // the pelvis: the figure root's turn and place
    const hips = part('hips')
    setWorld(hips, rotIn(Jt.root).multiply(restRot.get('hips')!))
    const rootW = Jt.root.getWorldPosition(new THREE.Vector3())
    hips.parent!.updateWorldMatrix(true, false)
    hips.position.copy(hips.parent!.worldToLocal(rootW))
    hips.updateMatrixWorld(true)
    // each mapped bone along its figure limb, parents first
    spineChain.forEach((b, i) => setWorld(b, rotIn(tree[spineOf(i)] ?? Jt.spine).multiply(alignInv.get('spine')!).multiply(spineRest.get(b.uuid)!)))
    for (const l of LINKS) if (l.joint !== 'spine') setWorld(part(l.bone), rotIn(Jt[l.joint]).multiply(alignInv.get(l.joint)!).multiply(restRot.get(l.bone)!))
  }
  // the curl axis of each finger joint, in its own rest frame: across the finger, square to the palm's side (the palm's normal, turned per
  // side so that a positive curl closes the hand). D191: the palm's one normal for every finger — it was index → pinky × the finger's own
  // way, which for a thumb read spread wide (char01's 61°) lies along the palm and curled the thumb back toward the wrist; the thumb now
  // curls toward the palm, across it and toward the fingers (THUMB_ACROSS, THUMB_UP)
  const curlAxis = new Map<string, THREE.Vector3>()
  const along = new Map<string, THREE.Vector3>()                            // S2: the way the finger points from that joint, in its rest frame
  const fanAxis = new Map<string, THREE.Vector3>()                          // CS2: the palm's normal in each knuckle's rest frame (the fingers' spread)
  for (const side of ['r', 'l'] as const) {
    const hand = part(side === 'r' ? 'r_hand' : 'l_hand')
    const b = (f: Finger, k: number) => bones.get(norm(fingerBone(rig, side, f, k)))
    const i1 = b('index', 1), p1 = b('pinky', 1), m1 = b('middle', 1)
    if (!i1 || !p1) continue
    const across = inFig(i1).sub(inFig(p1))
    const up = (m1 ? inFig(m1) : inFig(i1).lerp(inFig(p1), 0.5)).sub(inFig(hand)).normalize()            // the wrist to the knuckles
    const normal = (side === 'r' ? across.clone().cross(up) : up.clone().cross(across)).normalize()     // the palm's side
    const toPinky = across.clone().addScaledVector(up, -across.dot(up)).normalize().negate()
    for (const f of FINGER_NAMES) for (const k of [1, 2, 3]) {
      const bone = b(f, k), next = b(f, k + 1) ?? bone?.children[0]
      if (!bone) continue
      const d = (next ? inFig(next) : inFig(bone).add(inFig(bone).sub(inFig(b(f, k - 1) ?? hand)))).sub(inFig(bone)).normalize()
      const toward = f === 'thumb' ? normal.clone().addScaledVector(toPinky, THUMB_ACROSS).addScaledVector(up, THUMB_UP) : normal.clone()
      const palm = toward.addScaledVector(d, -toward.dot(d))
      if (palm.lengthSq() < 1e-8) continue                                    // a finger along the palm's normal: no curl to give it
      const axisFig = d.clone().cross(palm.normalize()).normalize()
      const restQ = rotIn(bone)
      curlAxis.set(bone.name, axisFig.applyQuaternion(restQ.clone().invert()))
      along.set(bone.name, d.clone().applyQuaternion(restQ.clone().invert()))
      if (k === 1) fanAxis.set(bone.name, normal.clone().addScaledVector(d, -normal.dot(d)).normalize().applyQuaternion(restQ.clone().invert()))   // spread about the palm's normal
    }
  }
  const FAN: Record<Finger, number> = { thumb: 0, index: 1, middle: 0, ring: -1, pinky: -2 }   // CS2: each finger's share of the spread
  const handPreset = (side: 'r' | 'l', preset: HandPreset, curl = 1, spread = 0, thumb = 0) => {
    const out: Record<string, number[]> = {}
    for (const f of FINGER_NAMES) for (const k of [1, 2, 3]) {
      const name = fingerBone(rig, side, f, k)
      const bone = bones.get(norm(name))
      const axis = bone && curlAxis.get(bone.name)
      if (!bone || !axis) continue
      const fan = k === 1 ? fanAxis.get(bone.name) : undefined
      const open = f === 'thumb' ? thumb : (FAN[f] * spread) / 2
      const q = new THREE.Quaternion().setFromAxisAngle(axis, rad(HAND_CURL[preset][f][k - 1] * curl))
      if (fan && open) q.premultiply(new THREE.Quaternion().setFromAxisAngle(fan, rad(side === 'r' ? -open : open)))
      const e = new THREE.Euler().setFromQuaternion(q, 'YXZ')
      out[bone.name] = [e.x, e.y, e.z].map((v) => Math.round(THREE.MathUtils.radToDeg(v) * 100) / 100 || 0)   // no −0
    }
    return out
  }
  // D229: the wrist's own axes in the hand bone's rest frame — along the hand (the wrist to the knuckles), across it (toward the thumb) and
  // the palm's normal — for a hand posed freely
  const wristAxes = new Map<'r' | 'l', { bone: THREE.Object3D; along: THREE.Vector3; across: THREE.Vector3; normal: THREE.Vector3 }>()
  for (const side of ['r', 'l'] as const) {
    const hand = part(side === 'r' ? 'r_hand' : 'l_hand')
    const b = (f: Finger, k: number) => bones.get(norm(fingerBone(rig, side, f, k)))
    const i1 = b('index', 1), p1 = b('pinky', 1), m1 = b('middle', 1), t1 = b('thumb', 1)
    if (!i1 || !p1) continue
    const along = (m1 ? inFig(m1) : inFig(i1).lerp(inFig(p1), 0.5)).sub(inFig(hand)).normalize()
    const across = inFig(i1).sub(inFig(p1)); across.addScaledVector(along, -across.dot(along)).normalize()
    if (t1 && inFig(t1).sub(inFig(hand)).dot(across) < 0) across.negate()
    const normal = (side === 'r' ? across.clone().cross(along) : along.clone().cross(across)).normalize()
    const inv = rotIn(hand).invert()
    wristAxes.set(side, { bone: hand, along: along.applyQuaternion(inv), across: across.applyQuaternion(inv), normal: normal.applyQuaternion(inv) })
  }
  const handPose = (side: 'r' | 'l', pose: HandPose) => {
    const out: Record<string, number[]> = {}
    for (const f of FINGER_NAMES) for (const k of [1, 2, 3]) {
      const bone = bones.get(norm(fingerBone(rig, side, f, k)))
      const axis = bone && curlAxis.get(bone.name)
      if (!bone || !axis) continue
      const fan = k === 1 ? fanAxis.get(bone.name) : undefined
      const open = f === 'thumb' ? pose.thumb : (FAN[f] * pose.spread) / 2
      const q = new THREE.Quaternion().setFromAxisAngle(axis, rad(HAND_CURL.fist[f][k - 1] * (pose.curl[f] ?? 0)))
      if (fan && open) q.premultiply(new THREE.Quaternion().setFromAxisAngle(fan, rad(side === 'r' ? -open : open)))
      const e = new THREE.Euler().setFromQuaternion(q, 'YXZ')
      out[bone.name] = [e.x, e.y, e.z].map((v) => Math.round(THREE.MathUtils.radToDeg(v) * 100) / 100 || 0)
    }
    const w = wristAxes.get(side)
    if (w && (pose.roll || pose.flex || pose.dev)) {
      const q = new THREE.Quaternion().setFromAxisAngle(w.along, rad(pose.roll))
        .multiply(new THREE.Quaternion().setFromAxisAngle(w.across, rad(pose.flex)))
        .multiply(new THREE.Quaternion().setFromAxisAngle(w.normal, rad(pose.dev)))
      const e = new THREE.Euler().setFromQuaternion(q, 'YXZ')
      out[w.bone.name] = [e.x, e.y, e.z].map((v) => Math.round(THREE.MathUtils.radToDeg(v) * 100) / 100 || 0)
    }
    return out
  }
  // S2: the hands at rest — the character's (relaxed unless its body says), never the GLB's flat, fanned hand; a key's finger turns win
  const rest = size.handRest ?? { preset: 'relaxed' as HandPreset, curl: 1 }
  Object.assign(restHand, handPreset('r', rest.preset, rest.curl, rest.spread ?? 0, rest.thumb ?? 0), handPreset('l', rest.preset, rest.curl, rest.spread ?? 0, rest.thumb ?? 0))
  if (size.feetOut) for (const side of ['r', 'l'] as const) {               // CS2: the feet turned out at rest, about the figure's up
    const foot = part(side === 'r' ? 'r_foot' : 'l_foot')
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(rotIn(foot).invert())
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromAxisAngle(up, rad(side === 'r' ? -size.feetOut : size.feetOut)), 'YXZ')
    restHand[foot.name] = [e.x, e.y, e.z].map((v) => Math.round(THREE.MathUtils.radToDeg(v) * 100) / 100 || 0)
  }
  // D101: hand and foot markers, placed at their rest places and carried by their bones
  const markerAt = (bone: THREE.Object3D, figPoint: THREE.Vector3) => {
    const m = new THREE.Object3D()
    bone.updateMatrixWorld(true)
    m.position.copy(bone.worldToLocal(figPoint.clone().applyMatrix4(parent.matrixWorld)))
    bone.add(m)
    return m
  }
  const toeBones: Record<RigName, (s: 'r' | 'l') => [string, string | null]> = {
    unreal: (s) => [`ball_${s}`, `ball_leaf_${s}`], rigify: (s) => [`DEF-toe.${s.toUpperCase()}`, null],
    mixamo: (s) => [`mixamorig:${s === 'r' ? 'Right' : 'Left'}ToeBase`, `mixamorig:${s === 'r' ? 'Right' : 'Left'}Toe_End`],
  }
  for (const side of ['r', 'l'] as const) {                                 // RG2b: the side-to-side axes, in each bone's rest frame
    const foot = part(side === 'r' ? 'r_foot' : 'l_foot')
    const ball = bones.get(norm(toeBones[rig](side)[0])) ?? null
    const fwd = (ball ? inFig(ball) : inFig(foot).add(new THREE.Vector3(0, 0, 0.1))).sub(inFig(foot)).setY(0)
    if (fwd.lengthSq() < 1e-10) fwd.set(0, 0, 1)
    const across = fwd.normalize().clone().cross(new THREE.Vector3(0, -1, 0)).normalize()   // turning about it takes the forward down
    footAxes[side] = { foot, ankle: across.clone().applyQuaternion(rotIn(foot).invert()), ball, toe: ball ? across.clone().negate().applyQuaternion(rotIn(ball).invert()) : null }
  }
  // S2 (D315): the skeleton's joints that are bones of this rig, with the axes their angles are kept in. Collars, wrists and feet turn in the
  // figure's own axes as every joint of the tree does (so a turn of the tree's joint is the bone's); a finger's are its own: x bends it to the
  // palm, y rolls it, z spreads it, the same on any hand. The tree's waist, chest and collars turn where this rig's bones do.
  const own = (joint: SkeletonJoint, bone: THREE.Object3D, to: THREE.Quaternion, rest = ONE) => { jointBones.set(bone.uuid, { joint, to, from: to.clone().invert(), rest }) }
  const tree = J as Partial<Record<SkeletonJoint, THREE.Object3D>>, top = inFig(part('neck'))
  const upright = (o: THREE.Object3D) => inFig(o).sub(top).applyQuaternion(alignInv.get('spine')!).add(off('neck'))   // a bone of the back as the figure's straight spine has it, measured from the neck, where the two meet
  for (const j of ['waist', 'chest'] as const) { const b = spineChain.find((_, i) => spineOf(i) === j), o = tree[j]; if (!read && b && o && b !== spineChain[0]) pivotAt(o, upright(b)) }
  for (const side of ['r', 'l'] as const) {
    const upper = part(side === 'r' ? 'r_upper' : 'l_upper'), hand = part(side === 'r' ? 'r_hand' : 'l_hand'), fa = footAxes[side]!, foot = fa.foot
    const clav = upper.parent && jointOfOld(upper.parent.name) === `${side}_collar` ? upper.parent : null, collar = tree[`${side}_collar`]
    if (clav) own(`${side}_collar`, clav, alignInv.get('spine')!.clone().multiply(rotIn(clav)))
    if (!read && clav && collar) pivotAt(collar, inFig(clav).sub(inFig(upper)).applyQuaternion(alignInv.get('spine')!).add(J[`${side}_shoulder`].position))
    own(`${side}_wrist`, hand, alignInv.get(`${side}_elbow`)!.clone().multiply(rotIn(hand)))
    const out = restHand[foot.name] ? quat(restHand[foot.name]) : ONE, toFoot = alignInv.get(`${side}_knee`)!.clone().multiply(rotIn(foot)).multiply(out)
    own(`${side}_ankle`, foot, toFoot, out)
    if (fa.ball) own(`${side}_ball`, fa.ball, toFoot.clone().multiply(rotIn(foot).invert()).multiply(rotIn(fa.ball)))
    for (const f of FINGER_NAMES) for (const k of [1, 2, 3] as const) {
      const bone = bones.get(norm(fingerBone(rig, side, f, k))), x = bone && curlAxis.get(bone.name), y = bone && along.get(bone.name)
      if (bone && x && y) own(`${side}_${f}${k}`, bone, new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y))).invert())
    }
  }
  const named: Detailed['named'] = (extra, all = true) => {
    const out: Partial<Record<SkeletonJoint, number[]>> = {}
    for (const [uuid, w] of jointBones) {
      const bone = byId.get(uuid)!, side = w.joint[0] as 'r' | 'l', fa = footAxes[side], foot = w.joint.endsWith('_ankle') ? fa?.ankle : w.joint.endsWith('_ball') ? fa?.toe : null
      if (w.joint.endsWith('_collar')) { if (all) out[w.joint] = [0, 0, 0]; continue }                  // nothing ever kept a collar: its arm did not hang from it
      const e = extra?.[bone.name] ?? extra?.[norm(bone.name)], a = foot ? extra?.[w.joint]?.[0] : undefined
      if (!all && !e && !a) continue
      const on = e ?? restHand[bone.name], q = w.rest.clone().invert().multiply(on ? quat(on) : ONE)
      if (foot && a) q.multiply(new THREE.Quaternion().setFromAxisAngle(foot, rad(a)))
      const t = new THREE.Euler().setFromQuaternion(w.to.clone().multiply(q).multiply(w.from), 'YXZ')
      // the same turn in two ways; the one that says least of roll and spread, so a finger bent past a right angle is a bend of 95, and is gone through
      const e1 = [t.x, t.y, t.z].map(THREE.MathUtils.radToDeg), turnOver = (v: number) => (v > 0 ? v - 180 : v + 180), e2 = [turnOver(-e1[0]), turnOver(e1[1]), turnOver(e1[2])]
      out[w.joint] = (Math.abs(e2[1]) + Math.abs(e2[2]) < Math.abs(e1[1]) + Math.abs(e1[2]) ? e2 : e1).map((v) => Math.round(v * 1e6) / 1e6 || 0)
    }
    return out
  }
  let wholebody: Detailed['wholebody'] = null
  const hasFingers = (['r', 'l'] as const).every((s) => FINGER_NAMES.every((f) => bones.get(norm(fingerBone(rig, s, f, 3)))))
  if (hasFingers) {
    const hands = { r: [] as THREE.Object3D[], l: [] as THREE.Object3D[] }
    for (const side of ['r', 'l'] as const) {
      const hand = part(side === 'r' ? 'r_hand' : 'l_hand')
      hands[side].push(markerAt(hand, inFig(hand)))
      for (const f of FINGER_NAMES) {
        const js = [1, 2, 3].map((k) => bones.get(norm(fingerBone(rig, side, f, k)))!)
        for (const j of js) hands[side].push(markerAt(j, inFig(j)))
        const leaf = bones.get(norm(fingerBone(rig, side, f, 4)))
        const tip = shaped[side]?.chains[f]?.points[3] ?? (leaf ? inFig(leaf) : inFig(js[2]).add(inFig(js[2]).sub(inFig(js[1])).multiplyScalar(0.8)))
        hands[side].push(markerAt(js[2], tip))
        if (size.handShape && !shownFingers(shapeOf(size.handShape, side)).includes(f)) for (const m of hands[side].slice(-4)) m.userData.hidden = true   // Q4: the guide leaves it out
      }
    }
    const feet: THREE.Object3D[] = []
    const mid = inFig(part('hips'))
    const fs = (size.feet ?? 1) * (figLeg / DEFAULT_LEG)                   // CS1: the toes' and heel's offsets at the foot's size, as the bones are
    for (const side of ['l', 'r'] as const) {
      const foot = part(side === 'r' ? 'r_foot' : 'l_foot')
      const [ballName, leafName] = toeBones[rig](side)
      const ball = bones.get(norm(ballName)) ?? foot
      const leaf = leafName ? bones.get(norm(leafName)) : undefined
      const fwd = inFig(ball).sub(inFig(foot)).setY(0)
      if (fwd.lengthSq() < 1e-8) fwd.set(0, 0, 1)
      fwd.normalize()
      const tipPoint = leaf ? inFig(leaf) : inFig(ball).add(fwd.clone().multiplyScalar(0.05 * fs))
      const medial = new THREE.Vector3(Math.sign(mid.x - inFig(foot).x) || (side === 'l' ? -1 : 1), 0, 0)
      const ground = Math.min(inFig(ball).y, tipPoint.y)
      feet.push(markerAt(leaf ?? ball, tipPoint.clone().add(medial.clone().multiplyScalar(0.02 * fs))))                     // big toe
      feet.push(markerAt(ball, inFig(ball).lerp(tipPoint, 0.6).add(medial.clone().multiplyScalar(-0.03 * fs))))            // small toe
      feet.push(markerAt(foot, inFig(foot).setY(ground).add(fwd.clone().multiplyScalar(-0.05 * fs))))                       // heel
    }
    wholebody = { feet, left: hands.l, right: hands.r }
  }
  // RG2 (D187 R3): the clay hands on the shaped bones, hidden until the figure is drawn as its shell (handsOnly)
  const clayMat = ((): THREE.Material => { let mat: THREE.Material | null = null; mannequin.traverse((o) => { const m = o as THREE.Mesh; if (!mat && m.isMesh) mat = Array.isArray(m.material) ? m.material[0] : m.material }); return mat ?? new THREE.MeshLambertMaterial({ color: 0xb4b4b8 }) })()
  const figScale = parent.getWorldScale(new THREE.Vector3()).x
  const toLocal = (bone: THREE.Object3D, figPoint: THREE.Vector3) => { bone.updateWorldMatrix(true, false); return bone.worldToLocal(figPoint.clone().applyMatrix4(parent.matrixWorld)) }
  const scaleOf = (bone: THREE.Object3D) => figScale / Math.max(1e-9, bone.getWorldScale(new THREE.Vector3()).x)
  const clayHands: THREE.Mesh[] = []
  for (const side of ['r', 'l'] as const) {
    const sh = shaped[side]
    if (size.handShape && sh) clayHands.push(...buildClayHand(shapeOf(size.handShape, side), sh.pf, part(side === 'r' ? 'r_hand' : 'l_hand'), sh.chains, toLocal, scaleOf, clayMat))
  }
  for (const m of clayHands) { m.visible = false; m.castShadow = true; m.receiveShadow = true }
  const handBones = new Set<THREE.Object3D>()
  for (const h of [part('r_hand'), part('l_hand')]) h.traverse((b) => { handBones.add(b) })
  const whole = new Map<THREE.BufferGeometry, THREE.BufferAttribute | null>()
  const owned = new WeakSet<THREE.Mesh>()
  const stubs: THREE.Mesh[] = []                                             // the clay hands' own piece of forearm, made for the length asked
  const clayStubs = (up: number) => {
    for (const m of stubs.splice(0)) { m.removeFromParent(); m.geometry.dispose() }
    for (const side of ['r', 'l'] as const) {
      const pf = shaped[side]?.pf, lower = part(side === 'r' ? 'r_lower' : 'l_lower')
      if (!(up > 0) || !size.handShape || !pf) continue
      const shape = shapeOf(size.handShape, side), back = inFig(lower).sub(pf.wrist).normalize().multiplyScalar(up / figScale), pts: THREE.Vector3[] = []
      for (const a of [1, -1]) for (const b of [1, -1]) { const p = pf.wrist.clone().addScaledVector(pf.ex, a * 0.4 * shape.palm_width * pf.L).addScaledVector(pf.n, (b * PALM_DEPTH * pf.L) / 2); pts.push(toLocal(lower, p), toLocal(lower, p.clone().add(back))) }
      const m = new THREE.Mesh(new ConvexGeometry(pts), clayHands[0]?.material ?? clayMat); m.userData.clayHand = true; m.castShadow = true; m.receiveShadow = true
      lower.add(m); stubs.push(m)
    }
  }
  /** How far up the forearm a point of the mannequin's mesh is, in metres (its bind pose, at the figure's length): none on the hand's side. */
  const upArm = (m: THREE.SkinnedMesh, side: 'r' | 'l') => {
    const at = (p: Part) => { const k = m.skeleton.bones.indexOf(part(p) as THREE.Bone); return k < 0 ? null : new THREE.Vector3().setFromMatrixPosition(m.skeleton.boneInverses[k].clone().invert()) }
    const w = at(side === 'r' ? 'r_hand' : 'l_hand'), e = at(side === 'r' ? 'r_lower' : 'l_lower')
    if (!w || !e) return null
    const d = e.clone().sub(w), L = d.length(), real = part(side === 'r' ? 'r_lower' : 'l_lower').getWorldPosition(new THREE.Vector3()).distanceTo(part(side === 'r' ? 'r_hand' : 'l_hand').getWorldPosition(new THREE.Vector3())), v = new THREE.Vector3()
    return (i: number) => (v.fromBufferAttribute(m.geometry.attributes.position, i).applyMatrix4(m.bindMatrix).sub(w).dot(d) / (L * L)) * real
  }
  const handsOnly = (on: boolean, up = 0, none = false) => {
    object.traverse((o) => {
      const m = o as THREE.SkinnedMesh
      if (!m.isSkinnedMesh) return
      if (!owned.has(m)) {                                                     // RG2: the clones share one geometry (SkeletonUtils) — this figure's
        const src = m.geometry, own = new THREE.BufferGeometry()               // cut must not cut the others': its own index over the shared attributes
        for (const k of Object.keys(src.attributes)) own.setAttribute(k, src.attributes[k])
        own.setIndex(src.index); for (const gr of src.groups) own.addGroup(gr.start, gr.count, gr.materialIndex)
        own.boundingBox = src.boundingBox?.clone() ?? null; own.boundingSphere = src.boundingSphere?.clone() ?? null
        m.geometry = own; owned.add(m)
      }
      const g = m.geometry
      if (!whole.has(g)) whole.set(g, g.index)
      const full = whole.get(g) ?? null
      if (!on) { g.setIndex(full); return }
      if (none || clayHands.length) { g.setIndex([]); return }                     // RG2: its own clay hands stand in for the mannequin's
      const si = g.attributes.skinIndex, sw = g.attributes.skinWeight, n = g.attributes.position.count
      const hand = m.skeleton.bones.map((b) => handBones.has(b))
      const weight = new Float32Array(n)
      for (let v = 0; v < n; v++) for (let k = 0; k < 4; k++) if (hand[si.getComponent(v, k)]) weight[v] += sw.getComponent(v, k)
      for (const side of ['r', 'l'] as const) {                              // … and so much of the forearm, for the sleeve
        const arm = up > 0 ? upArm(m, side) : null, below = new Set<THREE.Object3D>()
        if (!arm) continue
        part(side === 'r' ? 'r_lower' : 'l_lower').traverse((b) => { below.add(b) })
        const mine = m.skeleton.bones.map((b) => below.has(b))
        for (let v = 0; v < n; v++) { let w = 0; for (let k = 0; k < 4; k++) if (mine[si.getComponent(v, k)]) w += sw.getComponent(v, k); if (w >= 0.5 && arm(v) <= up) weight[v] = 1 }
      }
      const tri = full ? Array.from(full.array as ArrayLike<number>) : Array.from({ length: n }, (_, i) => i)
      const kept: number[] = []
      for (let t = 0; t + 2 < tri.length; t += 3) if (weight[tri[t]] >= 0.5 && weight[tri[t + 1]] >= 0.5 && weight[tri[t + 2]] >= 0.5) kept.push(tri[t], tri[t + 1], tri[t + 2])
      g.setIndex(kept)
    })
    for (const m of clayHands) m.visible = on && !none
    if (clayHands.length) clayStubs(on && !none ? up : 0)
  }
  follow(J)
  const PART_JOINT: Record<Part, Joint> = { hips: 'root', spineBase: 'spine', chest: 'spine', neck: 'neck', head: 'head', r_upper: 'r_shoulder', r_lower: 'r_elbow', r_hand: 'r_elbow',
    l_upper: 'l_shoulder', l_lower: 'l_elbow', l_hand: 'l_elbow', r_thigh: 'r_hip', r_calf: 'r_knee', r_foot: 'r_knee', l_thigh: 'l_hip', l_calf: 'l_knee', l_foot: 'l_knee' }
  const boneJoint = new Map<THREE.Object3D, Joint>()
  for (const p of Object.keys(PART_JOINT) as Part[]) boneJoint.set(part(p), PART_JOINT[p])
  const skinJoints = () => {
    const meshes: THREE.SkinnedMesh[] = []
    mannequin.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh) })
    return { meshes, jointOf: (bone: THREE.Object3D) => { for (let b: THREE.Object3D | null = bone; b; b = b.parent) { const j = boneJoint.get(b); if (j) return j } return null } }
  }
  // D240: the finger joints the pose editor picks; a bone's turn on its rest; the one under the rings held
  const fingerJoints: FingerJoint[] = []
  for (const side of ['r', 'l'] as const) for (const finger of FINGER_NAMES) for (const k of [1, 2, 3]) {
    const bone = bones.get(norm(fingerBone(rig, side, finger, k)))
    if (bone && restLocal.has(bone.uuid)) fingerJoints.push({ name: bone.name, side, finger, k, bone })
  }
  const turnOf = (name: string): number[] | null => {
    const bone = fingerJoints.find((j) => j.name === name)?.bone
    const r = bone && restLocal.get(bone.uuid)
    if (!bone || !r) return null
    const e = new THREE.Euler().setFromQuaternion(r.clone().invert().multiply(bone.quaternion), 'YXZ')
    return [e.x, e.y, e.z].map((v) => Math.round(THREE.MathUtils.radToDeg(v) * 100) / 100 || 0)
  }
  const hold = (name: string | null) => { held = name }
  return { object, bones, follow, named, handPreset, handPose, wholebody, handsOnly, clayHands, skinJoints, fingerJoints, turnOf, hold }
}
