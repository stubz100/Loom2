// The joints read from one 3D model on the rig (2027-01-01, .docs/proto05/20): what the tests of the figure and of the skin are made with.
import * as THREE from 'three'
import { DEFAULT_BODY, type Body } from './body'
import type { ModelSkeleton } from './modelSkeleton'

export const READ: ModelSkeleton = { kind: 'human', of: 'ast_model', how: 'model', by_hand: [], nose_y: 0.87347, joints: {
  nose: [0.00649, 0.87347, 0.10741], r_shoulder: [-0.1263, 0.80521, -0.02554], r_elbow: [-0.20902, 0.6602, -0.03519], r_wrist: [-0.25588, 0.57621, 0.06168],
  l_shoulder: [0.13495, 0.80803, -0.03428], l_elbow: [0.21819, 0.65896, -0.03707], l_wrist: [0.24782, 0.57579, 0.07127], r_hip: [-0.08724, 0.45717, -0.03497],
  r_knee: [-0.09228, 0.28015, -0.04303], r_ankle: [-0.09031, 0.0891, -0.08385], l_hip: [0.0938, 0.45542, -0.03565], l_knee: [0.10044, 0.28175, -0.04995],
  l_ankle: [0.09106, 0.08766, -0.08276], r_eye: [-0.01816, 0.89457, 0.09961], l_eye: [0.0274, 0.89623, 0.09794], r_ear: [-0.05929, 0.89757, 0.02963],
  l_ear: [0.06594, 0.90082, 0.02655], l_toe: [0.12251, 0.03874, 0.0394], l_small: [0.13558, 0.04094, 0.01845], l_heel: [0.07644, 0.0523, -0.11999],
  r_toe: [-0.12589, 0.03825, 0.03897], r_small: [-0.14107, 0.04176, 0.01442], r_heel: [-0.07467, 0.05102, -0.12267], r_thumb1: [-0.26772, 0.5825, 0.08608],
  r_thumb2: [-0.27787, 0.59219, 0.10241], r_thumb3: [-0.28774, 0.59584, 0.11732], r_thumb_tip: [-0.296, 0.60098, 0.13014], r_index1: [-0.29381, 0.56532, 0.11794],
  r_index2: [-0.29937, 0.56325, 0.13592], r_index3: [-0.29849, 0.55975, 0.15191], r_index_tip: [-0.29532, 0.55683, 0.16423], r_middle1: [-0.2883, 0.54913, 0.11626],
  r_middle2: [-0.29252, 0.54505, 0.13713], r_middle3: [-0.29061, 0.54318, 0.15609], r_middle_tip: [-0.28699, 0.54053, 0.16815], r_ring1: [-0.27878, 0.53702, 0.11128],
  r_ring2: [-0.28017, 0.53297, 0.13222], r_ring3: [-0.27709, 0.53129, 0.14994], r_ring_tip: [-0.27488, 0.53045, 0.16256], r_pinky1: [-0.26646, 0.52748, 0.10597],
  r_pinky2: [-0.26476, 0.52429, 0.12054], r_pinky3: [-0.26069, 0.52303, 0.13297], r_pinky_tip: [-0.25731, 0.52226, 0.14377], l_thumb1: [0.25279, 0.58482, 0.09623],
  l_thumb2: [0.26584, 0.59716, 0.1088], l_thumb3: [0.27729, 0.60264, 0.12099], l_thumb_tip: [0.28654, 0.61166, 0.13268], l_index1: [0.28665, 0.57266, 0.12612],
  l_index2: [0.29611, 0.57115, 0.14371], l_index3: [0.29786, 0.5674, 0.15949], l_index_tip: [0.29768, 0.56467, 0.16912], l_middle1: [0.27966, 0.55601, 0.12651],
  l_middle2: [0.28907, 0.55197, 0.14572], l_middle3: [0.29081, 0.54926, 0.16329], l_middle_tip: [0.29077, 0.54649, 0.1736], l_ring1: [0.26996, 0.54293, 0.12363],
  l_ring2: [0.27461, 0.5373, 0.14088], l_ring3: [0.27594, 0.53532, 0.15835], l_ring_tip: [0.27674, 0.53342, 0.16947], l_pinky1: [0.25661, 0.53189, 0.11674],
  l_pinky2: [0.25702, 0.52797, 0.13123], l_pinky3: [0.25507, 0.5261, 0.14363], l_pinky_tip: [0.2535, 0.52501, 0.15358], root: [0.00328, 0.4563, -0.03531],
  spine: [0.00342, 0.50199, -0.03461], waist: [0.00375, 0.61369, -0.03289], chest: [0.00408, 0.72539, -0.03117], neck: [0.00441, 0.83708, -0.02944],
  head: [0.00333, 0.87281, 0.02809], r_collar: [-0.01527, 0.80641, -0.02926], r_ball: [-0.11701, 0.04, -0.01513], l_collar: [0.02392, 0.80683, -0.03057],
  l_ball: [0.11432, 0.03984, -0.01277],
} }
export const bodyWith = (joints: ModelSkeleton['joints'] = READ.joints, more: Partial<Body> = {}): Body => ({ ...DEFAULT_BODY, ...more, skeleton: { ...READ, joints } })

/** A model around those joints, as an image-to-3D model makes one: one closed surface, a wide coat with the sleeves hanging beside it, the
 *  fingers partly grown together. Cells of `cell` shares of its height; two specks hold its box where the joints were read in. */
export function modelAround(joints: ModelSkeleton['joints'] = READ.joints, cell = 0.008): THREE.Group {
  const P = (j: string) => new THREE.Vector3(...(joints[j] as [number, number, number])), tubes: [THREE.Vector3, THREE.Vector3, number][] = [[P('root'), P('chest'), 0.12], [P('neck'), P('head'), 0.04], [P('head').setY(0.9), P('head').setY(0.93), 0.065]]
  for (const s of ['r', 'l']) {
    tubes.push([P('chest'), P(`${s}_shoulder`), 0.05], [P(`${s}_shoulder`), P(`${s}_elbow`), 0.035], [P(`${s}_elbow`), P(`${s}_wrist`), 0.03], [P(`${s}_hip`), P(`${s}_knee`), 0.06], [P(`${s}_knee`), P(`${s}_ankle`), 0.045],
      [P(`${s}_ankle`), P(`${s}_ball`), 0.035], [P(`${s}_ball`), P(`${s}_toe`), 0.03], [P(`${s}_ankle`), P(`${s}_heel`), 0.03])
    for (const f of ['thumb', 'index', 'middle', 'ring', 'pinky']) tubes.push([P(`${s}_wrist`), P(`${s}_${f}1`), 0.014], ...[[`${f}1`, `${f}2`], [`${f}2`, `${f}3`], [`${f}3`, `${f}_tip`]].map(([a, b]) => [P(`${s}_${a}`), P(`${s}_${b}`), 0.0075] as [THREE.Vector3, THREE.Vector3, number]))
  }
  const N = 512, full = new Set<number>(), key = (x: number, y: number, z: number) => ((x + 256) * N + y) * N + z + 256, v = new THREE.Vector3(), q = new THREE.Vector3(), line = new THREE.Line3()
  for (const [a, b, r] of tubes) {
    line.set(a, b)
    const at = (f: 'min' | 'max', k: 'x' | 'y' | 'z', d: number) => Math.round((Math[f](a[k], b[k]) + d) / cell)
    for (let x = at('min', 'x', -r); x <= at('max', 'x', r); x++) for (let y = Math.max(1, at('min', 'y', -r)); y <= at('max', 'y', r); y++) for (let z = at('min', 'z', -r); z <= at('max', 'z', r); z++) {
      v.set(x * cell, y * cell, z * cell); line.closestPointToPoint(v, true, q)
      if (v.distanceTo(q) <= r) full.add(key(x, y, z))
    }
  }
  const out: number[] = [], SIDE = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
  for (const c of full) {
    const z = (c % N) - 256, y = Math.floor(c / N) % N, x = Math.floor(c / (N * N)) - 256
    for (const [i, j, k] of SIDE) {
      if (full.has(key(x + i, y + j, z + k))) continue
      const n = new THREE.Vector3(i, j, k), u = new THREE.Vector3(j, k, i), w = n.clone().cross(u), m = new THREE.Vector3(x, y, z).addScaledVector(n, 0.5)
      const corner = (s: number, t: number) => m.clone().addScaledVector(u, s / 2).addScaledVector(w, t / 2).multiplyScalar(cell).toArray()
      out.push(...corner(-1, -1), ...corner(1, -1), ...corner(1, 1), ...corner(-1, -1), ...corner(1, 1), ...corner(-1, 1))
    }
  }
  for (const s of [-1, 1]) { const at = [s * 0.35, s > 0 ? 1 : 0, s * 0.25]; out.push(...at, at[0] - s * 1e-3, at[1], at[2], at[0], at[1] - s * 1e-3, at[2]) }
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(out, 3))
  geo.computeVertexNormals()
  return new THREE.Group().add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial()))
}
