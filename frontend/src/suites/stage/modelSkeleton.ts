// S3 (D316, D317, .docs/proto05/20): a figure's tree measured from the joints read in its own 3D model (`body.skeleton`, shares of the model's
// height, its floor at 0, its middle at 0, facing +z), so that every joint lies where the model has it, the fingers and the feet too. At rest the
// limbs hang straight down at their own lengths, left and right each at its own; the back keeps the model's lean; a wrist stands as the model
// holds it and a foot upright. A finger's angles count from a flat hand — 0 straight on, + to the palm — the same on any hand; what the model's
// own fingers stand at is their rest. Pure maths: builders.ts makes the objects, modelBind.ts lays the skin on them.
import * as THREE from 'three'
import type { components } from '../../api/schema'
import { noseUnits, type Body, type Limbs } from './body'
import { FINGERS, SIDES, type Finger, type Side, type SkeletonJoint } from './jointNames'

export type ModelSkeleton = components['schemas']['ModelSkeleton-Output']
/** The points of a skeleton that turn nothing: each rides on a joint. */
export type SkeletonPoint = 'nose' | `${Side}_${'eye' | 'ear' | 'toe' | 'small' | 'heel'}` | `${Side}_${Finger}_tip`

export interface Measured {
  /** Figure units (the dummy's own, before its height) a share of the model's height. */
  scale: number
  /** Where the hips stand over the floor of the model, in shares. */
  origin: THREE.Vector3
  /** Every joint's place in the frame it hangs in: the trunk's below the hips, a limb's straight down, a finger's along the finger before it. */
  at: Partial<Record<SkeletonJoint, THREE.Vector3>>
  /** The frame each finger begins in, in its wrist's: x bends it to the palm, y runs along it flat, z out of the palm. */
  socket: Partial<Record<SkeletonJoint, THREE.Quaternion>>
  /** The points, each in the frame of the joint it rides on. */
  points: { name: SkeletonPoint; on: SkeletonJoint; at: THREE.Vector3 }[]
  /** The fingers as the model holds them (degrees YXZ); what a pose says nothing of stands so. */
  rest: Record<string, number[]>
  /** The pose the model stands in (degrees YXZ), and its hips' height — the pose its skin is laid on in. */
  stance: Record<string, number[]>; rootY: number
  /** The hips' height over the floor with both legs straight. */
  hip: number
  limbs: Limbs
  hands: Side[]
}

const DOWN = new THREE.Vector3(0, -1, 0), deg = THREE.MathUtils.radToDeg
const euler = (q: THREE.Quaternion): number[] => { const e = new THREE.Euler().setFromQuaternion(q, 'YXZ'); return [deg(e.x), deg(e.y), deg(e.z)] }
const between = (a: THREE.Vector3, b: THREE.Vector3) => new THREE.Quaternion().setFromUnitVectors(a, b.clone().normalize())
/** The turn that takes +y onto `v` without rolling about it, in degrees YXZ: the bend first, then the spread. */
export function aim(v: THREE.Vector3): number[] { const n = v.clone().normalize(); return [deg(Math.atan2(n.z, n.y)), 0, -deg(Math.asin(Math.max(-1, Math.min(1, n.x))))] }
export const turnOf = (e: number[]) => new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(e[0]), THREE.MathUtils.degToRad(e[1]), THREE.MathUtils.degToRad(e[2]), 'YXZ'))

/** A thumb curls to the palm's side, across it to the little finger and up to the fingers — the detailed hand's own shares (detailed.ts). */
export const THUMB_ACROSS = 0.35, THUMB_UP = 0.6

/** A hand's own directions out of its points: along it, out of the palm, across it to the little finger. */
export function palmOf(side: Side, wrist: THREE.Vector3, index: THREE.Vector3, middle: THREE.Vector3, pinky: THREE.Vector3): { up: THREE.Vector3; normal: THREE.Vector3; toPinky: THREE.Vector3 } {
  const up = middle.clone().sub(wrist).normalize(), across = index.clone().sub(pinky)
  const normal = (side === 'r' ? across.clone().cross(up) : up.clone().cross(across)).normalize()
  return { up, normal, toPinky: across.addScaledVector(up, -across.dot(up)).normalize().negate() }
}

/** The tree out of the kept joints; `nose`: how high the nose stands in the figure's own units, which the model is made to (nobody changes size). */
export function measure(s: Pick<ModelSkeleton, 'joints' | 'nose_y'>, nose: number): Measured {
  const k = nose / s.nose_y, P = (j: string) => { const p = s.joints[j]; return p ? new THREE.Vector3(p[0], p[1], p[2]).multiplyScalar(k) : null }, at: Measured['at'] = {}, socket: Measured['socket'] = {}
  const p = (j: string) => P(j)!, from = (j: string, o: string) => p(j).sub(p(o))
  const points: Measured['points'] = [], rest: Measured['rest'] = {}, stance: Measured['stance'] = {}, hands: Side[] = []
  const point = (name: SkeletonPoint, on: SkeletonJoint, v: THREE.Vector3) => { points.push({ name, on, at: v }) }
  at.root = p('root'); at.spine = from('spine', 'root')
  for (const j of ['waist', 'chest', 'neck'] as const) at[j] = from(j, 'spine')
  at.head = from('head', 'neck')
  const face = from('nose', 'head'), ears = P('r_ear') && P('l_ear') ? p('r_ear').distanceTo(p('l_ear')) / 0.19 : 0.6   // 1: the dummy's own head
  point('nose', 'head', face)
  for (const [q, x] of [['r', -1], ['l', 1]] as const) {
    point(`${q}_eye`, 'head', P(`${q}_eye`) ? from(`${q}_eye`, 'head') : face.clone().add(new THREE.Vector3(x * 0.035, 0.04, -0.02).multiplyScalar(ears)))
    point(`${q}_ear`, 'head', P(`${q}_ear`) ? from(`${q}_ear`, 'head') : new THREE.Vector3(x * 0.095, 0.04, 0).multiplyScalar(ears))
  }
  const lengths = { r: {} as Limbs, l: {} as Limbs }, stands: number[] = []
  for (const q of SIDES) {
    at[`${q}_collar`] = from(`${q}_collar`, 'spine'); at[`${q}_shoulder`] = from(`${q}_shoulder`, 'spine'); at[`${q}_hip`] = from(`${q}_hip`, 'root')
    const two = (a: SkeletonJoint, b: SkeletonJoint, c: SkeletonJoint): [number, number, THREE.Quaternion] => {
      const d1 = from(b, a), q1 = between(DOWN, d1), d2 = from(c, b), q2 = between(DOWN, d2.clone().applyQuaternion(q1.clone().invert()))
      at[b] = new THREE.Vector3(0, -d1.length(), 0); at[c] = new THREE.Vector3(0, -d2.length(), 0)
      stance[a] = euler(q1); stance[b] = euler(q2)
      return [d1.length(), d2.length(), q1.clone().multiply(q2)]
    }
    const [ua, fa, fore] = two(`${q}_shoulder`, `${q}_elbow`, `${q}_wrist`), [th, sh, shin] = two(`${q}_hip`, `${q}_knee`, `${q}_ankle`)
    lengths[q] = { upper_arm: ua, forearm: fa, thigh: th, shin: sh }
    stance[`${q}_ankle`] = euler(shin.clone().invert())                                     // a foot is upright at rest: it counts from the floor, not from the leg
    at[`${q}_ball`] = from(`${q}_ball`, `${q}_ankle`)
    for (const n of ['toe', 'small'] as const) if (P(`${q}_${n}`)) point(`${q}_${n}`, `${q}_ball`, from(`${q}_${n}`, `${q}_ball`))
    if (P(`${q}_heel`)) point(`${q}_heel`, `${q}_ankle`, from(`${q}_heel`, `${q}_ankle`))
    stands.push(th + sh + p(`${q}_ankle`).y - at[`${q}_hip`]!.y)
    if (!P(`${q}_middle1`)) continue
    hands.push(q)
    const inHand = fore.clone().invert(), h = (j: string) => from(j, `${q}_wrist`).applyQuaternion(inHand)
    const { up, normal, toPinky } = palmOf(q, new THREE.Vector3(), h(`${q}_index1`), h(`${q}_middle1`), h(`${q}_pinky1`))
    for (const f of FINGERS) {
      const js = [1, 2, 3].map((n) => `${q}_${f}${n}` as SkeletonJoint), pts = [...js.map(h), h(`${q}_${f}_tip`)], ways = [0, 1, 2].map((i) => pts[i + 1].clone().sub(pts[i]))
      let flat = ways[0].clone().normalize()                                                // a thumb's: as it stands
      if (f !== 'thumb') {                                                                  // a finger's: laid into the palm's plane, its own spread kept; one bent square to it runs as the hand does
        flat.addScaledVector(normal, -flat.dot(normal))
        const sure = THREE.MathUtils.smoothstep(flat.length(), 0.2, 0.5)
        flat = flat.normalize().multiplyScalar(sure).addScaledVector(up, 1 - sure).normalize()
      }
      const toward = f === 'thumb' ? normal.clone().addScaledVector(toPinky, THUMB_ACROSS).addScaledVector(up, THUMB_UP) : normal.clone()
      toward.addScaledVector(flat, -toward.dot(flat)).normalize()
      const S = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(flat.clone().cross(toward), flat, toward)), frame = S.clone()
      at[js[0]] = pts[0]; socket[js[0]] = S
      js.forEach((j, i) => {
        const e = aim(ways[i].clone().applyQuaternion(frame.clone().invert())), along = new THREE.Vector3(0, ways[i].length(), 0)
        rest[j] = e; frame.multiply(turnOf(e))
        if (i < 2) at[js[i + 1]] = along; else point(`${q}_${f}_tip`, j, along)
      })
    }
  }
  const mean = (n: 'upper_arm' | 'forearm' | 'thigh' | 'shin') => (lengths.r[n] + lengths.l[n]) / 2
  return { scale: k, origin: p('root').divideScalar(k), at, socket, points, rest, stance, rootY: p('root').y, hip: (stands[0] + stands[1]) / 2,
    limbs: { upper_arm: mean('upper_arm'), forearm: mean('forearm'), thigh: mean('thigh'), shin: mean('shin'), sides: lengths }, hands }
}

const known = new WeakMap<object, { nose: number; m: Measured }>()
/** The body's own tree, measured once; null for a body without joints of its model's. */
export function measuredOf(b: Body | null | undefined): Measured | null {
  const s = b?.skeleton
  if (!s) return null
  const nose = noseUnits(b), was = known.get(s)
  if (was?.nose === nose) return was.m
  const m = measure(s, nose)
  known.set(s, { nose, m })
  return m
}
