// CA1 (D94, proto01_animate 01 step 5): a library clip retargeted onto the Stage figure — pure three.js maths, no DOM, no store.
//
// The figure has 12 joints (builders.JOINTS); a source rig (Quaternius' Rigify DEF- or Unreal names, Mixamo's mixamorig) has 50–65 bones.
// Each figure joint follows one source bone: its rotation away from the source's rest pose ("delta") is applied to the figure joint's own
// rest, after the rest directions are aligned (a T-pose arm along X and the figure's hanging arm along −Y are the same limb). The spine
// follows the chest; the clavicles, wrists, ankles, toes and fingers fold into their neighbours (01 step 5: the pose pass needs none of
// them). The hips' travel is the **root motion**, scaled by the hip heights, so a 1.2 m child takes shorter steps than the source.
// S4 (proto05/23): asked for with its hands, the wrists and every finger joint come along too, in the joints' own axes.
// The source's facing is read from its rest pose (the right shoulder against the left) and turned to the figure's (+Z), so a rig that
// faces another way still walks forward.
import * as THREE from 'three'
import type { Joint } from '../builders'
import { eulerDeg } from '../ik'
import { FINGERS, SIDES, type Finger, type Side, type SkeletonJoint } from '../jointNames'
import { aim, palmOf, THUMB_ACROSS, THUMB_UP, turnOf } from '../modelSkeleton'

export type RigName = 'rigify' | 'unreal' | 'mixamo'
export type Part = 'hips' | 'spineBase' | 'chest' | 'neck' | 'head' | 'r_upper' | 'r_lower' | 'r_hand' | 'l_upper' | 'l_lower' | 'l_hand'
  | 'r_thigh' | 'r_calf' | 'r_foot' | 'l_thigh' | 'l_calf' | 'l_foot'

/** Bone names per rig, as written in the files (matched after three.js's sanitising: no '.', ':', spaces; case-blind). */
export const RIGS: Record<RigName, Record<Part, string>> = {
  rigify: { hips: 'DEF-hips', spineBase: 'DEF-spine.001', chest: 'DEF-spine.003', neck: 'DEF-neck', head: 'DEF-head',
    r_upper: 'DEF-upper_arm.R', r_lower: 'DEF-forearm.R', r_hand: 'DEF-hand.R', l_upper: 'DEF-upper_arm.L', l_lower: 'DEF-forearm.L', l_hand: 'DEF-hand.L',
    r_thigh: 'DEF-thigh.R', r_calf: 'DEF-shin.R', r_foot: 'DEF-foot.R', l_thigh: 'DEF-thigh.L', l_calf: 'DEF-shin.L', l_foot: 'DEF-foot.L' },
  unreal: { hips: 'pelvis', spineBase: 'spine_01', chest: 'spine_03', neck: 'neck_01', head: 'Head',
    r_upper: 'upperarm_r', r_lower: 'lowerarm_r', r_hand: 'hand_r', l_upper: 'upperarm_l', l_lower: 'lowerarm_l', l_hand: 'hand_l',
    r_thigh: 'thigh_r', r_calf: 'calf_r', r_foot: 'foot_r', l_thigh: 'thigh_l', l_calf: 'calf_l', l_foot: 'foot_l' },
  mixamo: { hips: 'mixamorig:Hips', spineBase: 'mixamorig:Spine', chest: 'mixamorig:Spine2', neck: 'mixamorig:Neck', head: 'mixamorig:Head',
    r_upper: 'mixamorig:RightArm', r_lower: 'mixamorig:RightForeArm', r_hand: 'mixamorig:RightHand', l_upper: 'mixamorig:LeftArm', l_lower: 'mixamorig:LeftForeArm', l_hand: 'mixamorig:LeftHand',
    r_thigh: 'mixamorig:RightUpLeg', r_calf: 'mixamorig:RightLeg', r_foot: 'mixamorig:RightFoot', l_thigh: 'mixamorig:LeftUpLeg', l_calf: 'mixamorig:LeftLeg', l_foot: 'mixamorig:LeftFoot' },
}

/** A bone name as three.js keeps it (PropertyBinding.sanitizeNodeName drops '.', ':', '/', brackets and turns spaces into '_'), case-blind. */
export const norm = (s: string) => s.replace(/[\s.:/[\]_-]/g, '').toLowerCase()

/** The figure joint, the source bone it follows, the bone its direction points to, and the figure joint's rest direction. */
export const LINKS: { joint: Joint; bone: Part; to: Part; from?: Part; rest: [number, number, number]; parent: Joint | null }[] = [
  { joint: 'spine', bone: 'chest', to: 'neck', from: 'spineBase', rest: [0, 1, 0], parent: 'root' },     // the chest's twist, the whole spine's direction
  { joint: 'neck', bone: 'neck', to: 'head', rest: [0, 1, 0], parent: 'spine' },
  { joint: 'head', bone: 'head', to: 'head', rest: [0, 1, 0], parent: 'neck' },
  { joint: 'r_shoulder', bone: 'r_upper', to: 'r_lower', rest: [0, -1, 0], parent: 'spine' },
  { joint: 'r_elbow', bone: 'r_lower', to: 'r_hand', rest: [0, -1, 0], parent: 'r_shoulder' },
  { joint: 'l_shoulder', bone: 'l_upper', to: 'l_lower', rest: [0, -1, 0], parent: 'spine' },
  { joint: 'l_elbow', bone: 'l_lower', to: 'l_hand', rest: [0, -1, 0], parent: 'l_shoulder' },
  { joint: 'r_hip', bone: 'r_thigh', to: 'r_calf', rest: [0, -1, 0], parent: 'root' },
  { joint: 'r_knee', bone: 'r_calf', to: 'r_foot', rest: [0, -1, 0], parent: 'r_hip' },
  { joint: 'l_hip', bone: 'l_thigh', to: 'l_calf', rest: [0, -1, 0], parent: 'root' },
  { joint: 'l_knee', bone: 'l_calf', to: 'l_foot', rest: [0, -1, 0], parent: 'l_hip' },
]

const LEGS: [Joint, Joint, Part, Part, Part][] = [['r_hip', 'r_knee', 'r_thigh', 'r_calf', 'r_foot'], ['l_hip', 'l_knee', 'l_thigh', 'l_calf', 'l_foot']]

/** How far the foot points away from a segment, as a sine: below the first it says nothing of the leg's front, above the second all. The
 *  shin is turned with the foot for longer: how the foot points is seen. */
const sine = (deg: number) => Math.sin((deg * Math.PI) / 180)
export const ALONG = { thigh: [sine(10), sine(30)], shin: [sine(4), sine(12)] } as const
/** A leg segment's world rotation: its rest −Y onto the segment's direction and its rest +Z (the foot's forward) onto the foot's forward
 *  made square to the segment; null when the foot points along the segment (the swing alone then decides). D319 (proto05/24 §1): with the
 *  foot's sideways axis (its rest +X, `across`) the front comes from that where the foot points along the segment — a shin that swings back
 *  takes the foot's forward past the thigh, and the leg was turned over for some frames; the axis a knee bends about never falls together
 *  with the leg. Where the foot points clear of the segment nothing of it is used. */
export function segmentFrame(dir: THREE.Vector3, forward: THREE.Vector3, across?: THREE.Vector3, [none, all]: readonly [number, number] = ALONG.thigh): THREE.Quaternion | null {
  if (dir.lengthSq() < 1e-10) return null
  const y = dir.clone().normalize().negate()
  const z = forward.clone().sub(y.clone().multiplyScalar(forward.dot(y)))
  const front = across?.clone().sub(y.clone().multiplyScalar(across.dot(y)))
  if (front && front.lengthSq() > 1e-4) {
    front.normalize().cross(y)
    const clear = z.dot(front)
    if (clear < all) {                                                 // along it, or past it: what points behind then is the front, turned over
      const t = Math.min(1, Math.max(0, (Math.abs(clear) - none) / (all - none))), w = t * t * (3 - 2 * t)
      if (w > 0) z.normalize().multiplyScalar(Math.sign(clear) * w).addScaledVector(front, 1 - w); else z.copy(front)
    }
  }
  if (z.lengthSq() < 1e-4) return null
  z.normalize()
  const x = new THREE.Vector3().crossVectors(y, z)
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z))
}

/** RG2b (D188 F3, F5): each foot's turn at the ankle and at the ball, in degrees, rig-independent — [ankle, ball]: the ankle the source
 *  foot's forward tipped toward the shin's way down (toes down +), the ball the toes' forward tipped up from the foot's (a push-off +). The
 *  twelve joints fold the ankle into the shin; these ride on a pose as `extra` (r_ankle, r_ball, l_ankle, l_ball), turning the Detailed
 *  figure's feet (the guide's heel and toes) and a shell's rigged shoe. */
export interface FootTurns { r: [number, number]; l: [number, number] }
export interface MotionFrame { joints: Record<Joint, number[]>; offset: [number, number, number]; feet?: FootTurns
  /** S4: wrists and fingers, only when asked for (`hands`) and only the ones the recording has */ hands?: Partial<Record<SkeletonJoint, number[]>> }
/** RG2b: the toe bone of each rig (the ball's turn); a rig without it gives the ankle alone. */
export const TOES: Record<RigName, { r: string; l: string }> = {
  unreal: { r: 'ball_r', l: 'ball_l' }, rigify: { r: 'DEF-toe.R', l: 'DEF-toe.L' }, mixamo: { r: 'mixamorig:RightToeBase', l: 'mixamorig:LeftToeBase' },
}
/** RG2b: a pose's `extra` from a frame's foot turns (rounded to a tenth of a degree); none without them. */
export function feetExtra(f: Pick<MotionFrame, 'feet'>): Record<string, number[]> | undefined {
  if (!f.feet) return undefined
  const r = (v: number) => Math.round(v * 10) / 10 || 0
  return { r_ankle: [r(f.feet.r[0]), 0, 0], r_ball: [r(f.feet.r[1]), 0, 0], l_ankle: [r(f.feet.l[0]), 0, 0], l_ball: [r(f.feet.l[1]), 0, 0] }
}
export interface Retargeted { rig: RigName; fps: number; duration: number; frames: MotionFrame[]; travel: number }
export interface RetargetOptions {
  fps: number                                    // the stage's rate (24)
  start?: number; end?: number                   // trim, seconds of the source clip
  speed?: number                                 // 1 = as made; 0.5 = half speed (twice the frames)
  hip?: number                                   // the figure's hip above its ankles, metres (0.91 for the default dummy)
  inPlace?: boolean                              // drop the horizontal travel (a path gives it instead, CA1 step 3)
  hands?: boolean                                // S4: the wrists and fingers too
}

/** Which rig a set of bone names is (the one whose every mapped bone is present), or null. */
export function detectRig(names: Iterable<string>): RigName | null {
  const have = new Set([...names].map(norm))
  for (const rig of Object.keys(RIGS) as RigName[]) if (Object.values(RIGS[rig]).every((n) => have.has(norm(n)))) return rig
  return null
}

function bonesOf(root: THREE.Object3D, rig: RigName): Record<Part, THREE.Object3D> {
  const byName = new Map<string, THREE.Object3D>()
  root.traverse((o) => { const k = norm(o.name); if (!byName.has(k)) byName.set(k, o) })
  return Object.fromEntries((Object.entries(RIGS[rig]) as [Part, string][]).map(([p, n]) => [p, byName.get(norm(n))!])) as Record<Part, THREE.Object3D>
}

/** A skeleton at one moment, standing upright and turned to the figure's facing: where each mapped bone is and how it is turned; the toes' turns
 *  for a rig that has them. */
export interface Snap { pos: Record<Part, THREE.Vector3>; rot: Record<Part, THREE.Quaternion>; toe?: { r: THREE.Quaternion | null; l: THREE.Quaternion | null } }
/** What a skeleton at rest gives every pose of it. */
export interface Rest { inv: Record<Part, THREE.Quaternion>; toeInv: { r: THREE.Quaternion | null; l: THREE.Quaternion | null }; align: Map<Joint, THREE.Quaternion> }

/** A bone's turn and place in the source root's space. */
function worldTurn(b: THREE.Object3D, root: THREE.Object3D): THREE.Quaternion {
  const q = new THREE.Quaternion()
  new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(b.matrixWorld).decompose(new THREE.Vector3(), q, new THREE.Vector3())
  return q
}
const placeIn = (b: THREE.Object3D, root: THREE.Object3D): THREE.Vector3 => b.getWorldPosition(new THREE.Vector3()).applyMatrix4(new THREE.Matrix4().copy(root.matrixWorld).invert())

/** World pose of the mapped bones in the source root's space, turned to the figure's facing by `turn`. */
function snapshot(root: THREE.Object3D, bones: Record<Part, THREE.Object3D>, turn: THREE.Quaternion): Snap {
  root.updateMatrixWorld(true)
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert()
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3()
  const pos = {} as Record<Part, THREE.Vector3>, rot = {} as Record<Part, THREE.Quaternion>
  for (const [part, b] of Object.entries(bones) as [Part, THREE.Object3D][]) {
    m.multiplyMatrices(inv, b.matrixWorld).decompose(p, q, s)
    pos[part] = p.clone().applyQuaternion(turn)
    rot[part] = turn.clone().multiply(q)
  }
  return { pos, rot }
}

/** The skeleton at rest, as every pose of it needs it: each figure joint's rest direction laid onto the source bone's. */
export function restOf(at: Snap): Rest {
  const inv = Object.fromEntries(Object.entries(at.rot).map(([k, q]) => [k, q.clone().invert()])) as Record<Part, THREE.Quaternion>
  // rest alignment: the figure joint's rest direction onto the source bone's rest direction
  const align = new Map<Joint, THREE.Quaternion>()
  for (const l of LINKS) {
    const from = new THREE.Vector3(...l.rest)
    const dir = l.to === l.bone ? new THREE.Vector3(0, 1, 0).applyQuaternion(at.rot[l.bone]) : at.pos[l.to].clone().sub(at.pos[l.from ?? l.bone])
    align.set(l.joint, dir.lengthSq() > 1e-10 ? new THREE.Quaternion().setFromUnitVectors(from, dir.normalize()) : new THREE.Quaternion())
  }
  if (align.has('head')) align.set('head', align.get('neck')!.clone())          // the head's own axis varies by rig: it follows the neck's alignment
  return { inv, toeInv: { r: at.toe?.r?.clone().invert() ?? null, l: at.toe?.l?.clone().invert() ?? null }, align }
}

// ---- S4: the hands ----
/** A rig's own name of a finger joint (k = 1 the knuckle … 3 the tip joint, 4 its very end where the rig has one). */
export function fingerName(rig: RigName, side: Side, finger: Finger, k: number): string {
  if (rig === 'unreal') return k === 4 ? `${finger}_04_leaf_${side}` : `${finger}_0${k}_${side}`
  if (rig === 'rigify') return finger === 'thumb' ? `DEF-thumb.0${k}.${side.toUpperCase()}` : `DEF-f_${finger}.0${k}.${side.toUpperCase()}`
  const S = side === 'r' ? 'Right' : 'Left'
  return `mixamorig:${S}Hand${finger[0].toUpperCase()}${finger.slice(1)}${k}`
}
/** Where the joints of a hand's fingers are, four points each (the fourth the finger's end), from the wrist, as the hand stands at rest. */
export type HandPoints = Partial<Record<Finger, THREE.Vector3[]>>
/** Each finger laid straight into the palm it has at rest: what its angles count from, as in a model's own skeleton (modelSkeleton.ts). */
export function straightFingers(side: Side, at: HandPoints): Map<Finger, THREE.Quaternion> {
  const out = new Map<Finger, THREE.Quaternion>()
  if (!at.index || !at.middle || !at.pinky) return out
  const { up, normal, toPinky } = palmOf(side, new THREE.Vector3(), at.index[0], at.middle[0], at.pinky[0])
  for (const f of FINGERS) {
    const p = at[f]
    if (!p) continue
    const flat = p[1].clone().sub(p[0]).normalize()
    if (f !== 'thumb') flat.addScaledVector(normal, -flat.dot(normal)).normalize()
    const toward = f === 'thumb' ? normal.clone().addScaledVector(toPinky, THUMB_ACROSS).addScaledVector(up, THUMB_UP) : normal.clone()
    toward.addScaledVector(flat, -toward.dot(flat)).normalize()
    out.set(f, new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(flat.clone().cross(toward), flat, toward)))
  }
  return out
}
/** A hand's fingers as angles of their joints: how far each bends to the palm and to the side from the one before it. */
export function fingerAngles(side: Side, straight: Map<Finger, THREE.Quaternion>, at: HandPoints): Partial<Record<SkeletonJoint, number[]>> {
  const out: Partial<Record<SkeletonJoint, number[]>> = {}
  for (const [f, from] of straight) {
    const p = at[f], frame = from.clone()
    if (p) for (const k of [1, 2, 3] as const) {
      const e = aim(p[k].clone().sub(p[k - 1]).applyQuaternion(frame.clone().invert()))
      out[`${side}_${f}${k}`] = e
      frame.multiply(turnOf(e))
    }
  }
  return out
}

/** One moment of a skeleton as the figure's twelve joints and its feet's turns. */
export function poseOf(rest: Rest, now: Snap): { joints: Record<Joint, number[]>; feet: FootTurns; wrists: Record<Side, number[]> } {
  const world = new Map<Joint, THREE.Quaternion>()
  world.set('root', now.rot.hips.clone().multiply(rest.inv.hips))             // the hips' turn from rest is the root joint's
  for (const l of LINKS) {
    const q = now.rot[l.bone].clone().multiply(rest.inv[l.bone]).multiply(rest.align.get(l.joint)!)
    if (l.to !== l.bone) {                                                   // swing onto where the source segment really points (several bones fold
      const want = now.pos[l.to].clone().sub(now.pos[l.from ?? l.bone])      // into one, a child offset may move); the twist stays the bone's
      const have = new THREE.Vector3(...l.rest).applyQuaternion(q)
      if (want.lengthSq() > 1e-10) q.premultiply(new THREE.Quaternion().setFromUnitVectors(have.normalize(), want.normalize()))
    }
    world.set(l.joint, q)
  }
  // CA1b (D104): the legs from two directions — each segment's own and the source foot's forward — so the knee is a hinge (no twist left
  // over from the rigs' different bone rolls: E23b's Idle had 42° on one knee) and the figure's foot points where the source's foot does
  for (const [hipJ, kneeJ, thigh, calf, foot] of LEGS) {
    const turned = now.rot[foot].clone().multiply(rest.inv[foot]), fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(turned), across = new THREE.Vector3(1, 0, 0).applyQuaternion(turned)
    const qh = segmentFrame(now.pos[calf].clone().sub(now.pos[thigh]), fwd, across)
    const qk = segmentFrame(now.pos[foot].clone().sub(now.pos[calf]), fwd, across, ALONG.shin)
    if (qh && qk) { world.set(hipJ, qh); world.set(kneeJ, qk) }
  }
  // RG2b: each foot's turn at the ankle (its forward against the shin's way down) and at the ball (the toes' forward against the foot's)
  const turns = { r: [0, 0] as [number, number], l: [0, 0] as [number, number] }
  for (const [side, calf, foot, kneeJ] of [['r', 'r_calf', 'r_foot', 'r_knee'], ['l', 'l_calf', 'l_foot', 'l_knee']] as const) {
    const shin = now.pos[foot].clone().sub(now.pos[calf])
    if (shin.lengthSq() < 1e-10) continue
    shin.normalize()
    const turned = now.rot[foot].clone().multiply(rest.inv[foot]), fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(turned)
    const ahead = fwd.dot(new THREE.Vector3(0, 0, 1).applyQuaternion(world.get(kneeJ)!)), past = ahead < ALONG.shin[1]          // D319: tipped down along the shin, or past it
    turns[side][0] = THREE.MathUtils.radToDeg(past ? Math.atan2(fwd.dot(shin), ahead) : Math.asin(Math.max(-1, Math.min(1, fwd.dot(shin)))))
    const toe = now.toe?.[side], inv = rest.toeInv[side]
    if (toe && inv) {
      const toeFwd = new THREE.Vector3(0, 0, 1).applyQuaternion(toe.clone().multiply(inv))
      const down = past ? new THREE.Vector3(0, -1, 0).applyQuaternion(turned) : shin.clone().addScaledVector(fwd, -shin.dot(fwd))    // the foot's own down (across its sole)
      if (down.lengthSq() > 1e-10) turns[side][1] = THREE.MathUtils.radToDeg(Math.asin(Math.max(-1, Math.min(1, -toeFwd.dot(down.normalize())))))
    }
  }
  const joints = {} as Record<Joint, number[]>
  joints.root = eulerDeg(world.get('root')!)
  for (const l of LINKS) {
    const local = world.get(l.parent!)!.clone().invert().multiply(world.get(l.joint)!)
    joints[l.joint] = eulerDeg(local)
  }
  // S4: a wrist's turn in the figure's axes, as the forearm's are: how the hand is turned from where it rests on the forearm
  const wrist = (s: Side) => eulerDeg(world.get(`${s}_elbow`)!.clone().invert().multiply(now.rot[`${s}_hand`]).multiply(rest.inv[`${s}_hand`]).multiply(rest.align.get(`${s}_elbow`)!))
  return { joints, feet: turns, wrists: { r: wrist('r'), l: wrist('l') } }
}

/** The clip, sampled at the stage's rate and retargeted onto the figure's 12 joints, with its root motion. */
export function retarget(root: THREE.Object3D, clip: THREE.AnimationClip, opts: RetargetOptions): Retargeted {
  const names: string[] = []
  root.traverse((o) => names.push(o.name))
  const rig = detectRig(names)
  if (!rig) throw new Error('the clip\'s skeleton is not one the library knows (Quaternius Rigify / Unreal names, or Mixamo)')
  const bones = bonesOf(root, rig)
  const byName = new Map<string, THREE.Object3D>()
  root.traverse((o) => { const k = norm(o.name); if (!byName.has(k)) byName.set(k, o) })
  const toes = { r: byName.get(norm(TOES[rig].r)) ?? null, l: byName.get(norm(TOES[rig].l)) ?? null }   // RG2b
  // rest pose: the file's own node transforms, before the clip plays
  const mixer = new THREE.AnimationMixer(root)
  const identity = new THREE.Quaternion()
  const rest0 = snapshot(root, bones, identity)
  // facing: the figure looks along +Z with its right hand at −X; the source's right minus left shoulder gives its right
  const right = rest0.pos.r_upper.clone().sub(rest0.pos.l_upper).setY(0).normalize()
  const turn = new THREE.Quaternion().setFromUnitVectors(right.lengthSq() > 0.5 ? right : new THREE.Vector3(-1, 0, 0), new THREE.Vector3(-1, 0, 0))
  const rest = snapshot(root, bones, turn)
  const toeRot = (b: THREE.Object3D) => { root.updateMatrixWorld(true); const q = new THREE.Quaternion(); new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(b.matrixWorld).decompose(new THREE.Vector3(), q, new THREE.Vector3()); return turn.clone().multiply(q) }
  const toe = () => ({ r: toes.r ? toeRot(toes.r) : null, l: toes.l ? toeRot(toes.l) : null })
  const from = restOf({ ...rest, toe: toe() })
  // S4: the hands' points from the wrist, turned back to how the hand stands at rest
  const chains = opts.hands ? SIDES.map((side) => ({ side, hand: bones[`${side}_hand`], fingers: FINGERS.flatMap((f) => {
    const own = [1, 2, 3].map((k) => byName.get(norm(fingerName(rig, side, f, k)))), end = byName.get(norm(fingerName(rig, side, f, 4))) ?? null
    return own.every(Boolean) ? [{ f, own: own as THREE.Object3D[], end }] : []
  }) })) : []
  const handAt = (c: (typeof chains)[number], was: THREE.Quaternion): HandPoints => {
    const back = worldTurn(c.hand, root).multiply(was).invert(), wrist = placeIn(c.hand, root)
    return Object.fromEntries(c.fingers.map(({ f, own, end }) => {
      const p = own.map((b) => placeIn(b, root))
      // a finger's last bone without an end points along itself (a bone runs along its own y)
      p.push(end ? placeIn(end, root) : p[2].clone().add(new THREE.Vector3(0, p[2].distanceTo(p[1]) * 0.8, 0).applyQuaternion(worldTurn(own[2], root))))
      return [f, p.map((v) => v.sub(wrist).applyQuaternion(back).applyQuaternion(turn))]
    }))
  }
  const resting = chains.map((c) => { const inv = worldTurn(c.hand, root).invert(); return { ...c, inv, straight: straightFingers(c.side, handAt(c, inv)) } })
  // scale: hip above the ankles, source against the figure
  const srcHip = rest.pos.hips.y - Math.min(rest.pos.r_foot.y, rest.pos.l_foot.y)
  const s = srcHip > 1e-6 ? (opts.hip ?? 0.91) / srcHip : 1
  const action = mixer.clipAction(clip)
  action.setLoop(THREE.LoopOnce, 1)                                          // a looping action wraps to its first frame at the clip's end
  action.clampWhenFinished = true
  action.play()
  const speed = Math.max(0.05, opts.speed ?? 1)
  const t0 = Math.max(0, Math.min(clip.duration, opts.start ?? 0)), t1 = Math.max(t0, Math.min(clip.duration, opts.end ?? clip.duration))
  const n = Math.max(1, Math.round(((t1 - t0) / speed) * opts.fps) + 1)
  const frames: MotionFrame[] = []
  let start: THREE.Vector3 | null = null
  for (let i = 0; i < n; i++) {
    const t = Math.min(t1, t0 + (i / opts.fps) * speed)
    mixer.setTime(t)
    const now = { ...snapshot(root, bones, turn), toe: toe() }
    const { joints, feet, wrists } = poseOf(from, now)
    const hands = opts.hands ? Object.assign({ r_wrist: wrists.r, l_wrist: wrists.l }, ...resting.map((c) => fingerAngles(c.side, c.straight, handAt(c, c.inv)))) as MotionFrame['hands'] : undefined
    start ??= now.pos.hips.clone()
    const d = now.pos.hips.clone().sub(start)
    const up = now.pos.hips.y - rest.pos.hips.y
    frames.push({ joints, offset: [opts.inPlace ? 0 : d.x * s, up * s, opts.inPlace ? 0 : d.z * s], feet, ...(hands ? { hands } : {}) })
  }
  mixer.stopAllAction(); mixer.uncacheRoot(root)
  root.updateMatrixWorld(true)
  const last = frames[frames.length - 1].offset
  return { rig, fps: opts.fps, duration: (n - 1) / opts.fps, frames, travel: Math.hypot(last[0], last[2]) }
}
