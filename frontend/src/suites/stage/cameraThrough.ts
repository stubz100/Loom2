// D300 (3e): a camera in another frame — an arrangement's camera as a place standing in it has it, and the other way round. Pure.
import * as THREE from 'three'
import { sourceCamera, type SourceCam } from './setOverlay'

const r = (n: number) => +n.toFixed(5) + 0
/** The camera through `m`. Null when `m` stretches things differently each way, or mirrors them: no camera sees that. */
export function cameraThrough(cam: SourceCam, m: THREE.Matrix4): SourceCam | null {
  const s = new THREE.Vector3(), q = new THREE.Quaternion()
  m.decompose(new THREE.Vector3(), q, s)
  const all = s.toArray(), least = Math.min(...all)
  if (least <= 0 || Math.max(...all) / least > 1.01) return null
  const was = sourceCamera(cam, 1), pos = was.position.clone().applyMatrix4(m), target = new THREE.Vector3(...cam.target as [number, number, number]).applyMatrix4(m)
  const out: SourceCam = { pos: pos.toArray().map(r), target: target.toArray().map(r), roll: 0, focal_mm: cam.focal_mm, sensor_mm: cam.sensor_mm }
  const level = sourceCamera(out, 1).quaternion, up = new THREE.Vector3(0, 1, 0).applyQuaternion(was.quaternion).applyQuaternion(q)
  return { ...out, roll: r((Math.atan2(-up.dot(new THREE.Vector3(1, 0, 0).applyQuaternion(level)), up.dot(new THREE.Vector3(0, 1, 0).applyQuaternion(level))) * 180) / Math.PI) }
}
