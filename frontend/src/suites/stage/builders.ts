// P13 / ST1 (D81): the things a stage is made of, as three.js objects — the procedural mannequin of E10 (a joint tree with COCO-18
// markers; no licence question, proven to carry a blocking), the three E10 sets, primitive props, and image planes from Catalogue
// assets. Pure builders: no DOM, no store. Lifted from frontend/src/spikes/e10Stage.ts.
import * as THREE from 'three'
import { BUILD_WIDTH, DEFAULT_BODY, bodyDims, type Body, type Limbs } from './body'
import { FINGERS, SIDES, SKELETON, type SkeletonJoint } from './jointNames'
import { measuredOf, type Measured } from './modelSkeleton'
import { JOINTS, MORE_JOINTS, POSES, type Euler3, type Joint, type Pose, type TreeJoint } from './presetPoses'

export { bodyDims, type Body, type Limbs } from './body'

export { JOINTS, MORE_JOINTS, POSES, POSE_NAMES, type Joint, type Pose, type TreeJoint } from './presetPoses'

const rad = THREE.MathUtils.degToRad
function limb(parent: THREE.Object3D, length: number, radius: number, mat: THREE.Material): void {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(radius, Math.max(0.01, length - 2 * radius), 6, 12), mat)
  m.position.y = -length / 2
  m.userData.limb = length
  parent.add(m)
}
/** D183 (C2c): the limb drawn under `parent` re-aimed at `child` once a hand has placed either — along their line, as long as it. */
function aimLimb(parent: THREE.Object3D, child: THREE.Object3D): void {
  const m = parent.children.find((c) => (c as THREE.Mesh).isMesh && c.userData.limb) as THREE.Mesh | undefined
  if (!m) return
  const to = child.position.clone(), len = to.length()
  if (len < 1e-6) return
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), to.clone().normalize())
  m.position.copy(to).multiplyScalar(0.5)
  m.scale.y = len / (m.userData.limb as number)
}
/** D183 (C2c): the joints and ends a hand placed on the shell — each an offset in its parent's frame (body.joint_offsets); the limbs
 *  between follow (their lean and length), and the lengths the binder and the retargeter read become the placed ones (the sides' mean). */
export function placeJoints(J: Record<Joint, THREE.Object3D>, ends: { rW: THREE.Object3D; lW: THREE.Object3D; rA: THREE.Object3D; lA: THREE.Object3D }, limbs: Limbs, off: Record<string, number[]> | undefined): void {
  if (!off || !Object.keys(off).length) return
  const shift = (o: THREE.Object3D, k: string) => { const d = off[k]; if (d && d.length === 3) o.position.add(new THREE.Vector3(d[0], d[1], d[2])) }
  for (const j of JOINTS) if (j !== 'root') shift(J[j], j)
  shift(ends.rW, 'r_wrist'); shift(ends.lW, 'l_wrist'); shift(ends.rA, 'r_ankle'); shift(ends.lA, 'l_ankle')
  const len = (o: THREE.Object3D) => o.position.length()
  limbs.upper_arm = (len(J.r_elbow) + len(J.l_elbow)) / 2; limbs.forearm = (len(ends.rW) + len(ends.lW)) / 2
  limbs.thigh = (len(J.r_knee) + len(J.l_knee)) / 2; limbs.shin = (len(ends.rA) + len(ends.lA)) / 2
  for (const [p, c] of [[J.r_shoulder, J.r_elbow], [J.l_shoulder, J.l_elbow], [J.r_elbow, ends.rW], [J.l_elbow, ends.lW], [J.r_hip, J.r_knee], [J.l_hip, J.l_knee], [J.r_knee, ends.rA], [J.l_knee, ends.lA]] as const) aimLimb(p, c)
}

/** Set a mannequin's joint rotations (degrees; joints a pose leaves out go back to rest). The root's height follows the figure's legs
 *  (CA0: `userData.hip`, the standing hip height; 0.95 for the default dummy), less the pose's `ground` (AP1: motion/contact.ts). */
export function applyPose(J: Record<Joint, THREE.Object3D>, pose: Pose, joints?: Record<string, number[]>, ground = 0): void {
  for (const n of JOINTS) {
    const e = (joints?.[n] as Euler3 | undefined) ?? pose.j[n] ?? [0, 0, 0]
    J[n].rotation.set(rad(e[0]), rad(e[1]), rad(e[2]), 'YXZ')
  }
  for (const n of MORE_JOINTS) {                                                    // S2 (D315): at rest unless the pose turns them; a tree without them has no more
    const o = (J as Partial<Record<TreeJoint, THREE.Object3D>>)[n], e = joints?.[n]
    if (o) o.rotation.set(rad(e?.[0] ?? 0), rad(e?.[1] ?? 0), rad(e?.[2] ?? 0), 'YXZ')
  }
  const own = J.root.userData.own as Measured | undefined
  if (own) for (const [n, as] of Object.entries(own.rest)) {                        // S3: a finger nothing is said about stands as the model holds it
    const e = joints?.[n] ?? as
    ;(J as Partial<Record<SkeletonJoint, THREE.Object3D>>)[n as SkeletonJoint]?.rotation.set(rad(e[0]), rad(e[1]), rad(e[2]), 'YXZ')
  }
  const hip = (J.root.userData.hip as number | undefined) ?? 0.95
  J.root.position.y = (pose.rootY ?? 0.95) * (hip / 0.95) - ground                 // AP1 (D141): the drop that stands it on its feet
}

/** S2: how far out towards the shoulder a collar begins, from the middle of the body (the collarbone's inner end). */
const COLLAR_FROM = 0.15

export interface Mannequin {
  root: THREE.Object3D; joints: Record<TreeJoint, THREE.Object3D> & Partial<Record<SkeletonJoint, THREE.Object3D>>; markers: THREE.Object3D[]; limbs: Limbs
  /** S3 (D316): the joints are those of its own 3D model: what was measured there, and the openpose's points of its hands and feet (detailed.ts
   *  has the same for the others). */
  own?: Measured; wholebody?: { feet: THREE.Object3D[]; left: THREE.Object3D[]; right: THREE.Object3D[] }
}

/** S2 (D315): a joint put between two others without moving anything: `turn` stands at `at` in `parent`'s frame, and what it carries hangs in
 *  `carry`, which at rest is `parent`'s frame again — so a joint below keeps the place it always had under `parent`, to the last digit, and
 *  whoever reads that place (the binder, the retargeter, a joint placed by hand) reads what they read before. */
function pivot(turn: THREE.Object3D, parent: THREE.Object3D, x: number, y: number, z: number): THREE.Object3D {
  const carry = new THREE.Object3D()
  carry.userData.carry = true
  turn.add(carry); parent.add(turn); pivotAt(turn, new THREE.Vector3(x, y, z))
  return carry
}
/** S2: such a joint turned about another place — what it carries stays where it is (the skinned figure's own bones, detailed.ts). */
export function pivotAt(turn: THREE.Object3D, at: THREE.Vector3): void {
  turn.position.copy(at)
  turn.children.find((c) => c.userData.carry)?.position.copy(at).negate()
}

/** One posed mannequin and its COCO-18 marker objects (nose, neck, shoulders, elbows, wrists, hips, knees, ankles, eyes, ears). Without a
 *  body it is E10's 1.75 m dummy, unchanged; with one (CA0) its lengths, widths and height follow the Cast sheet, and its attachments
 *  ride on their joints (in the clay, depth and mask passes; never in the pose pass — they carry no marker). */
export function mannequin(mat: THREE.Material, pose: Pose = POSES.stand, joints?: Record<string, number[]>, b?: Body | null, ground = 0): Mannequin {
  const own = b && measuredOf(b)
  if (own) return ownMannequin(mat, pose, joints, b, own, ground)
  const J = Object.fromEntries([...JOINTS, ...MORE_JOINTS].map((n) => [n, new THREE.Object3D()])) as Record<TreeJoint, THREE.Object3D>
  const x = b ?? DEFAULT_BODY
  const { limbs, hip, scale } = bodyDims(b)
  const w = BUILD_WIDTH[x.build] ?? 1, t = x.torso, hd = x.head
  const root = J.root
  root.userData.hip = hip
  const marker = (parent: THREE.Object3D, mx: number, my: number, mz: number) => { const o = new THREE.Object3D(); o.position.set(mx, my, mz); parent.add(o); return o }
  const hp = x.hips ?? 1                                              // S7: the hips' width
  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.32 * w * hp, 0.16, 0.18 * w), mat); root.add(pelvis)
  root.add(J.spine); J.spine.position.set(0, 0.06, 0)
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.38 * w * x.shoulders, 0.42 * t, 0.2 * w), mat); torso.position.y = 0.22 * t; J.spine.add(torso)
  // S3 (proto01_UIcast CS1): ×1 an adult's neck — 0.12 from the neck joint to the head's pivot at the jaw, the head's points 0.06·head lower on
  // it than before (the nose 0.02 over the pivot), so a body of before (neck′ = (neck + head) / 2, body.py rebase_body) stands where it stood
  const nk = 0.12 * (x.neck ?? 1), lean = THREE.MathUtils.degToRad(x.head_forward ?? 0)   // CS2: the head carried forward of the neck
  const shY = 0.44 * t - 0.04 * t * (x.shoulder_drop ?? 1)                 // CS2: the shoulders under the neck joint (×1: 0.4 · torso)
  // S2 (D315): the one straight spine bends in two more places, a third and two thirds of the way from its foot to the neck; the arms and the
  // neck hang from the upper one, each arm from a collar that begins beside the neck's foot
  const waist = pivot(J.waist, J.spine, 0, 0.44 * t / 3, 0), chest = pivot(J.chest, waist, 0, 0.88 * t / 3, 0)
  chest.add(J.neck); J.neck.position.set(0, 0.44 * t, 0)
  J.neck.add(J.head); J.head.position.set(0, nk * Math.cos(lean), nk * Math.sin(lean))
  limb(J.head, nk + 0.04 * t, 0.045 * w, mat)                        // CB6: the neck, from the shoulders' line to the pivot (the Simple level drew none)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.11 * hd, 20, 14), mat); head.position.y = 0.04 * hd; head.scale.set(0.9, 1.1, 1); J.head.add(head)
  const neckMarker = marker(chest, 0, shY, 0)                       // CA1b (D104): OpenPose's neck is the shoulders' midpoint, as SDPose and DWPose read people
  const nose = marker(J.head, 0, 0.02 * hd, 0.11 * hd), rEye = marker(J.head, -0.035 * hd, 0.06 * hd, 0.09 * hd), lEye = marker(J.head, 0.035 * hd, 0.06 * hd, 0.09 * hd)
  const rEar = marker(J.head, -0.095 * hd, 0.04 * hd, 0), lEar = marker(J.head, 0.095 * hd, 0.04 * hd, 0)
  const sx = 0.21 * x.shoulders * (b ? 0.5 + 0.5 * w : 1)
  const arm = (shoulder: Joint, elbow: Joint, side: number) => {
    pivot(J[side < 0 ? 'r_collar' : 'l_collar'], chest, side * COLLAR_FROM * sx, shY, 0).add(J[shoulder]); J[shoulder].position.set(side * sx, shY, 0)
    limb(J[shoulder], limbs.upper_arm, 0.055 * w, mat)
    J[shoulder].add(J[elbow]); J[elbow].position.set(0, -limbs.upper_arm, 0)
    limb(J[elbow], limbs.forearm, 0.045 * w, mat)
    return [marker(J[shoulder], 0, 0, 0), marker(J[elbow], 0, 0, 0), marker(J[elbow], 0, -limbs.forearm, 0)]
  }
  const [rS, rE, rW] = arm('r_shoulder', 'r_elbow', -1), [lS, lE, lW] = arm('l_shoulder', 'l_elbow', 1)
  const leg = (hipJ: Joint, knee: Joint, side: number) => {
    root.add(J[hipJ]); J[hipJ].position.set(side * 0.1 * w * hp, -0.04, 0)
    limb(J[hipJ], limbs.thigh, 0.07 * w, mat)
    J[hipJ].add(J[knee]); J[knee].position.set(0, -limbs.thigh, 0)
    limb(J[knee], limbs.shin, 0.055 * w, mat)
    const fs = x.feet ?? 1, sole = x.sole ?? 0                       // D196: the shoe's block reaches the floor under a lifted ankle
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.1 * w * fs, 0.06 + sole, 0.24 * fs), mat); foot.position.set(0, -limbs.shin - 0.01 - sole / 2, 0.06 * fs); J[knee].add(foot)
    return [marker(J[hipJ], 0, 0, 0), marker(J[knee], 0, 0, 0), marker(J[knee], 0, -limbs.shin, 0)]
  }
  const [rH, rK, rA] = leg('r_hip', 'r_knee', -1), [lH, lK, lA] = leg('l_hip', 'l_knee', 1)
  Object.assign(J, { r_wrist: rW, l_wrist: lW, r_ankle: rA, l_ankle: lA })    // S2: the points at the ends of the arms and legs are joints themselves
  for (const a of ['r', 'l'] as const) { J[`${a}_ankle`].add(J[`${a}_ball`]); J[`${a}_ball`].position.set(0, -0.06 - (x.sole ?? 0), 0.13 * (x.feet ?? 1)) }
  placeJoints(J, { rW, lW, rA, lA }, limbs, b?.joint_offsets)                 // D183 (C2c): the joints a hand placed on the shell
  if (b) for (const a of b.attachments) attach(J, a, mat, x)
  applyPose(J, pose, joints, ground)
  let top: THREE.Object3D = root
  if (scale !== 1) { top = new THREE.Group(); top.add(root); top.scale.setScalar(scale) }     // the height: one uniform scale over the whole figure
  return { root: top, joints: J, markers: [nose, neckMarker, rS, rE, rW, lS, lE, lW, rH, rK, rA, lH, lK, lA, rEye, lEye, rEar, lEar], limbs }
}

/** S3 (D316): the same figure built from the joints read in its own model (modelSkeleton.ts): every joint where the model has it, the fingers below
 *  the wrists. The simple shapes are only there until the model is. */
function ownMannequin(mat: THREE.Material, pose: Pose, joints: Record<string, number[]> | undefined, b: Body, own: Measured, ground: number): Mannequin {
  const J = Object.fromEntries(SKELETON.map((n) => [n, new THREE.Object3D()])) as Record<SkeletonJoint, THREE.Object3D>
  const at = own.at as Record<SkeletonJoint, THREE.Vector3>, w = BUILD_WIDTH[b.build] ?? 1, root = J.root, scale = bodyDims(b).scale
  const mesh = (on: THREE.Object3D, geo: THREE.BufferGeometry, x: number, y: number, z: number) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); on.add(m); return m }
  const put = (on: THREE.Object3D, j: SkeletonJoint) => { on.add(J[j]); J[j].position.copy(at[j]) }
  Object.assign(root.userData, { hip: own.hip, own })
  put(root, 'spine')
  const waist = pivot(J.waist, J.spine, at.waist.x, at.waist.y, at.waist.z), chest = pivot(J.chest, waist, at.chest.x, at.chest.y, at.chest.z)
  put(chest, 'neck'); put(J.neck, 'head')
  const wide = at.l_shoulder.x - at.r_shoulder.x, hips = at.l_hip.x - at.r_hip.x
  mesh(root, new THREE.BoxGeometry(hips + 0.12 * w, 0.16, 0.18 * w), 0, 0, 0)
  mesh(J.spine, new THREE.BoxGeometry(Math.max(0.1, wide - 0.04), at.neck.y, 0.2 * w), 0, at.neck.y / 2, at.neck.z / 2)
  const points = Object.fromEntries(own.points.map((p) => { const o = new THREE.Object3D(); o.position.copy(p.at); J[p.on].add(o); return [p.name, o] })) as Record<string, THREE.Object3D>
  const size = points.l_ear.position.distanceTo(points.r_ear.position) / 2
  mesh(J.head, new THREE.SphereGeometry(Math.max(0.05, size), 20, 14), 0, size * 0.3, 0).scale.set(0.9, 1.15, 1)
  limb(J.head, at.head.y + 0.04, 0.045 * w, mat)
  const middle = (a: SkeletonJoint, c: SkeletonJoint) => at[a].clone().add(at[c]).multiplyScalar(0.5)
  const neck = new THREE.Object3D(); neck.position.copy(middle('r_shoulder', 'l_shoulder')); chest.add(neck)
  for (const s of SIDES) {
    const c = at[`${s}_collar`], L = own.limbs.sides![s]
    pivot(J[`${s}_collar`], chest, c.x, c.y, c.z).add(J[`${s}_shoulder`]); J[`${s}_shoulder`].position.copy(at[`${s}_shoulder`])
    put(J[`${s}_shoulder`], `${s}_elbow`); put(J[`${s}_elbow`], `${s}_wrist`); put(root, `${s}_hip`); put(J[`${s}_hip`], `${s}_knee`); put(J[`${s}_knee`], `${s}_ankle`); put(J[`${s}_ankle`], `${s}_ball`)
    limb(J[`${s}_shoulder`], L.upper_arm, 0.055 * w, mat); limb(J[`${s}_elbow`], L.forearm, 0.045 * w, mat); limb(J[`${s}_hip`], L.thigh, 0.07 * w, mat); limb(J[`${s}_knee`], L.shin, 0.055 * w, mat)
    const ball = at[`${s}_ball`], foot = mesh(J[`${s}_ankle`], new THREE.BoxGeometry(0.09, 0.05, 0.22), 0, ball.y, 0); foot.rotation.y = Math.atan2(ball.x, ball.z); foot.position.set(ball.x * 0.6, ball.y, ball.z * 0.6)
    for (const f of FINGERS) {
      const S = own.socket[`${s}_${f}1`]
      if (!S) continue
      const socket = new THREE.Object3D(); socket.position.copy(at[`${s}_${f}1`]); socket.quaternion.copy(S); J[`${s}_wrist`].add(socket)
      socket.add(J[`${s}_${f}1`]); put(J[`${s}_${f}1`], `${s}_${f}2`); put(J[`${s}_${f}2`], `${s}_${f}3`)
    }
  }
  const gone = () => { const o = new THREE.Object3D(); o.userData.hidden = true; root.add(o); return o }     // a point nobody read: the guide leaves it out
  const hand = (s: 'r' | 'l') => (own.hands.includes(s) ? [J[`${s}_wrist`], ...FINGERS.flatMap((f) => [J[`${s}_${f}1`], J[`${s}_${f}2`], J[`${s}_${f}3`], points[`${s}_${f}_tip`]])] : Array.from({ length: 21 }, gone))
  const wholebody = { feet: (['l', 'r'] as const).flatMap((s) => ['toe', 'small', 'heel'].map((n) => points[`${s}_${n}`] ?? gone())), left: hand('l'), right: hand('r') }
  for (const a of b.attachments) attach(J, a, mat, b)
  applyPose(J, pose, joints, ground)
  let top: THREE.Object3D = root
  if (scale !== 1) { top = new THREE.Group(); top.add(root); top.scale.setScalar(scale) }
  const arm = (s: 'r' | 'l') => [J[`${s}_shoulder`], J[`${s}_elbow`], J[`${s}_wrist`]], leg = (s: 'r' | 'l') => [J[`${s}_hip`], J[`${s}_knee`], J[`${s}_ankle`]]
  return { root: top, joints: J, limbs: own.limbs, own, wholebody, markers: [points.nose, neck, ...arm('r'), ...arm('l'), ...leg('r'), ...leg('l'), points.r_eye, points.l_eye, points.r_ear, points.l_ear] }
}
/** S3: the figure in the pose its model stands in, so that every joint lies where it was read. */
export function asModelled(J: Record<Joint, THREE.Object3D>, own: Measured): void { applyPose(J, POSES.stand, own.stance, own.hip - own.rootY) }

/** CA0 (01 §9b N1): a rigid attachment on its joint (the kind's own place unless the sheet names one), in clay like the figure. */
function attach(J: Record<Joint, THREE.Object3D>, a: Body['attachments'][number], mat: THREE.Material, x: Body): void {
  const s = a.size, hd = x.head, t = x.torso
  const at = (j: string | null, fallback: Joint) => J[(j && (JOINTS as readonly string[]).includes(j) ? j : fallback) as Joint]
  const mesh = (geo: THREE.BufferGeometry, parent: THREE.Object3D, px: number, py: number, pz: number, rx = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.rotation.set(rx, 0, rz); parent.add(m)
  }
  if (a.kind === 'horns') for (const side of [-1, 1]) mesh(new THREE.ConeGeometry(0.025 * s, 0.1 * s, 10), at(a.joint, 'head'), side * 0.06 * hd, 0.14 * hd + 0.04 * s, 0.02, 0, -side * 0.35)
  else if (a.kind === 'ears') for (const side of [-1, 1]) mesh(new THREE.SphereGeometry(0.035 * s, 10, 8), at(a.joint, 'head'), side * 0.11 * hd, 0.09 * hd, 0)
  else if (a.kind === 'antennae') for (const side of [-1, 1]) mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.16 * s, 6), at(a.joint, 'head'), side * 0.04 * hd, 0.16 * hd + 0.08 * s, 0, 0, -side * 0.3)
  else if (a.kind === 'hat') mesh(new THREE.CylinderGeometry(0.11 * hd, 0.13 * hd, 0.12 * s, 20), at(a.joint, 'head'), 0, 0.15 * hd + 0.05 * s, 0)
  else if (a.kind === 'wings') for (const side of [-1, 1]) mesh(new THREE.BoxGeometry(0.4 * s, 0.5 * s, 0.02), at(a.joint, 'spine'), side * 0.22 * s, 0.32 * t, -0.13, 0, side * 0.35)
  else if (a.kind === 'backpack') mesh(new THREE.BoxGeometry(0.3 * s, 0.36 * s, 0.14 * s), at(a.joint, 'spine'), 0, 0.24 * t, -0.17)
  else if (a.kind === 'tail') mesh(new THREE.CylinderGeometry(0.015 * s, 0.04 * s, 0.6 * s, 10), at(a.joint, 'root'), 0, -0.05 - 0.2 * s, -0.12 - 0.2 * s, -0.9)
  else mesh(new THREE.SphereGeometry(0.06 * s, 12, 10), at(a.joint, 'spine'), 0, 0.2, 0.12)
}

/** The server's own architecture sets: the line-up wall (CW5) — a neutral floor before a wall marked every 0.5 m (the line-up stretches it
 *  sideways). RS8 (G1, Q22): the preset sets (room, street, deck, empty) are retired — a stage read before it has blocks in their place
 *  (orchestrator retired_presets); a picture's set and a place's set are built by the engine from their own records. */
export function set(kind: string, mat: THREE.Material): THREE.Group {
  const g = new THREE.Group()
  if (kind !== 'lineup') return g
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); g.add(m) }
  box(8, 0.02, 4, 0, -0.01, 0.6); box(8, 2.7, 0.06, 0, 1.35, -0.9)
  const ink = new THREE.MeshBasicMaterial({ color: 0x3a3d44 })
  for (let k = 1; k <= 5; k++) { const m = new THREE.Mesh(new THREE.BoxGeometry(8, k % 2 ? 0.006 : 0.014, 0.01), ink); m.position.set(0, k * 0.5, -0.865); g.add(m) }   // the metres bolder
  return g
}

/** RS8 (G1, Q22): the scene's own simple geometry is the block — a unit box standing on its foot, its scale its size in metres (w × h × d).
 *  The stand-ins (crate, stool, table, pole) are retired: a stage read before it has blocks of their bounds in their place. */
export const PROP_PRESETS = ['block'] as const
export function prop(_kind: string, mat: THREE.Material): THREE.Object3D {
  const g = new THREE.Group()
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat); m.position.y = 0.5; g.add(m)
  return g
}

export const MANNEQUIN_PRESETS: Record<string, { scale: number; label: string }> = { adult: { scale: 1, label: 'Adult (1.75 m)' }, child: { scale: 0.7, label: 'Child (1.2 m)' } }

/** The clay material the blocking is shown in (and the clay pass renders with, ST3). */
export const clay = () => new THREE.MeshLambertMaterial({ color: 0x9a9a9a })
export const setMaterial = () => new THREE.MeshLambertMaterial({ color: 0x8a8a90 })

export { vfovFor } from './vfov'
