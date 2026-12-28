// D286: what terrain.test and terrain.starter.test measure a clip on uneven ground with.
import * as THREE from 'three'
import type { StageObject } from '../../../api/types'
import type { ObjectKey } from '../anim'
import { applyPose, mannequin, POSES } from '../builders'
import { GROUND_START, standAt, type GroundSpec } from '../ground'
import { footContact } from './contact'
import { footLock } from './footlock'
import type { MotionFrame } from './retarget'
import { walkAlong } from './walkpath'

export const fig = (extra: object = {}): StageObject => ({ id: 'f', kind: 'mannequin', name: 'F', visible: true, body: null, parent: null, transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, pose: { preset: 'stand', joints: {} }, ...extra }) as unknown as StageObject
export const ground = (g: Partial<GroundSpec>, t: object = {}): StageObject => ({ id: 'g', kind: 'prop', preset: 'ground', visible: true, pieces: [], ground: { ...GROUND_START, level_m: 0, level_soft_m: 0, ...g },
  transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [40, 1, 40], ...t } }) as unknown as StageObject
/** Rising to the front (+z), `metres` over its 40 m. */
export const rising = (metres: number) => ground({ shape: 'heights', n: 2, heights: [0, 0, 1, 1], strength: metres })
export const keysOf = (frames: MotionFrame[], at: StageObject): ObjectKey[] => walkAlong(footContact(footLock(frames)), at.transform, 0, [[at.transform.pos[0], at.transform.pos[2]], [at.transform.pos[0], at.transform.pos[2] + 12]])
/** The ankles of a figure's keys, in the scene. */
export function feet(keys: ObjectKey[]): { r: THREE.Vector3; l: THREE.Vector3 }[] {
  const f = mannequin(new THREE.MeshBasicMaterial(), POSES.stand), h = new THREE.Group(); h.add(f.root)
  return keys.map((k) => {
    applyPose(f.joints, POSES.stand, k.pose?.joints)
    h.position.fromArray(k.transform.pos); h.rotation.set(...(k.transform.rot.map(THREE.MathUtils.degToRad) as [number, number, number])); h.scale.fromArray(k.transform.scale); h.updateMatrixWorld(true)
    const at = (j: 'r_knee' | 'l_knee') => new THREE.Vector3(0, -f.limbs.shin, 0).applyMatrix4(f.joints[j].matrixWorld)
    return { r: at('r_knee'), l: at('l_knee') }
  })
}
/** How far the feet went sideways of where the level clip has them; the most a foot is under, and the most a planted one is over, where it
 *  should be; the hips' sharpest change of pace (metres a frame a frame). */
export function measure(level: ObjectKey[], keys: ObjectKey[], grounds: StageObject[], floor: number) {
  const a = feet(level), b = feet(keys)
  let aside = 0, under = 0, over = 0, jerk = 0
  a.forEach((x, i) => (['r', 'l'] as const).forEach((s) => {
    aside = Math.max(aside, Math.hypot(x[s].x - b[i][s].x, x[s].z - b[i][s].z))
    const off = (b[i][s].y - standAt(grounds, b[i][s].x, b[i][s].z).y) - (x[s].y - floor)
    under = Math.max(under, -off)
    const still = i > 0 && Math.hypot(x[s].x - a[i - 1][s].x, x[s].z - a[i - 1][s].z) < 0.0125
    if (still) over = Math.max(over, off)
  }))
  const bump = (k: ObjectKey[]) => k.map((_, i) => (i > 0 && i < k.length - 1 ? k[i + 1].transform.pos[1] - 2 * k[i].transform.pos[1] + k[i - 1].transform.pos[1] : 0))
  const l = bump(level); bump(keys).forEach((v, i) => { jerk = Math.max(jerk, Math.abs(v - l[i])) })
  return { aside, under, over, jerk }
}
