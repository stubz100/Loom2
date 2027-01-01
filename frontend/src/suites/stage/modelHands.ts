// S3 (D316, .docs/proto05/20): the fingers, hands and feet of a figure built from its own model's joints, as the viewport asks any figure for them
// (detailed.ts `Detailed`). They are joints of its tree, so nothing stands in for them: the rings turn the joint itself, the openpose points
// are the model's own, and a hand preset is angles from a flat hand. What a scene kept under a mannequin's bone names is read in that
// mannequin's axes and put on the joints — never written down by opening it.
import * as THREE from 'three'
import type { Mannequin } from './builders'
import { HAND_CURL, type Detailed, type FingerJoint } from './detailed'
import { FINGERS, isJoint, SIDES, type SkeletonJoint } from './jointNames'

const degrees = (o: THREE.Object3D): number[] => { const e = new THREE.Euler().setFromQuaternion(o.quaternion, 'YXZ'); return [e.x, e.y, e.z].map((v) => Math.round(THREE.MathUtils.radToDeg(v) * 100) / 100 || 0) }

/** `d`: the mannequin that stands there until the model does, when there is one; its bones are what old names mean. */
export function modelHands(fig: Mannequin, d: Detailed | null): Detailed {
  const own = fig.own!, J = fig.joints as Record<SkeletonJoint, THREE.Object3D>
  let held: string | null = null, drawn = !!d
  const fingerJoints: FingerJoint[] = SIDES.filter((s) => own.hands.includes(s)).flatMap((side) => FINGERS.flatMap((finger) => [1, 2, 3].map((k) => ({ name: `${side}_${finger}${k}`, side, finger, k, bone: J[`${side}_${finger}${k}` as SkeletonJoint] }))))
  const named: Detailed['named'] = (extra, all = true) => ({
    ...(all ? own.rest : {}), ...(d && extra ? d.named(extra, false) : {}),
    ...Object.fromEntries(Object.entries(extra ?? {}).filter(([j]) => isJoint(j) && !/_(ankle|ball)$/.test(j))),          // the feet's two are angles the rig reads itself (RG2b)
  })
  const put = new Map<string, THREE.Quaternion>(), still = new THREE.Quaternion()
  const follow: Detailed['follow'] = (_tree, extra, joints) => {
    const old = extra && Object.keys(extra).length ? named(extra, false) : {}
    for (const j of new Set([...Object.keys(old), ...put.keys()]) as Set<SkeletonJoint>) {
      const o = J[j], e = old[j]
      if (!o || joints?.[j] || held === j) { put.delete(j); continue }
      const was = put.get(j), q = e ? new THREE.Quaternion().setFromEuler(new THREE.Euler(...e.map(THREE.MathUtils.degToRad) as [number, number, number], 'YXZ')) : still
      if (!own.rest[j] && o.quaternion.angleTo(was ?? still) > 1e-4 && o.quaternion.angleTo(still) > 1e-4) continue          // the rings have it
      if (e || was) o.quaternion.copy(e || !own.rest[j] ? q : new THREE.Quaternion().setFromEuler(new THREE.Euler(...own.rest[j].map(THREE.MathUtils.degToRad) as [number, number, number], 'YXZ')))
      if (e) put.set(j, q.clone()); else put.delete(j)
    }
    if (d && drawn) { J.root.parent?.updateWorldMatrix(true, true); d.follow(fig.joints, null, Object.fromEntries(fingerJoints.map((f) => [f.name, degrees(f.bone)]))) }
  }
  return {
    object: d?.object ?? new THREE.Group(), bones: d?.bones ?? new Map(), follow, named, fingerJoints, wholebody: fig.wholebody ?? null, clayHands: [],
    handPreset: (side, preset, curl = 1) => Object.fromEntries(fingerJoints.filter((f) => f.side === side).map((f) => [f.name, [HAND_CURL[preset][f.finger][f.k - 1] * curl, 0, 0]])),
    handPose: (side, pose) => d?.handPose(side, pose) ?? {},
    turnOf: (name) => { const f = fingerJoints.find((x) => x.name === name); return f ? degrees(f.bone) : null },
    hold: (name) => { held = name },
    handsOnly: (on) => { drawn = !on; d?.handsOnly(on, 0, true) },                                                             // the model's own hands, never the mannequin's (D296)
    skinJoints: () => d?.skinJoints() ?? { meshes: [], jointOf: () => null },
  }
}
