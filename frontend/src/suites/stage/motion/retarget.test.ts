// CA1: retargeting onto the figure's 12 joints — a synthetic Unreal-named rig in a T-pose whose right arm comes down and whose hips travel
// a metre: the figure's right arm starts sideways and ends hanging, the left stays out, the travel scales by the hip heights; a rig facing
// another way still walks the figure forward (+Z); the baked keys sit where the figure stands and turn with it; thinning keeps what the
// in-between cannot rebuild.
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { bakeKeys, thinKeys } from './bake'
import { detectRig, norm, retarget, segmentFrame } from './retarget'

function rig(facing = 0) {
  const root = new THREE.Group(); root.name = 'Armature'
  root.rotation.y = facing
  const bone = (name: string, parent: THREE.Object3D, x: number, y: number, z: number) => { const b = new THREE.Bone(); b.name = name; b.position.set(x, y, z); parent.add(b); return b }
  const pelvis = bone('pelvis', root, 0, 1, 0)
  const sp1 = bone('spine_01', pelvis, 0, 0.1, 0), sp3 = bone('spine_03', sp1, 0, 0.3, 0)
  const neck = bone('neck_01', sp3, 0, 0.2, 0); bone('Head', neck, 0, 0.1, 0)
  for (const [side, sx] of [['r', -1], ['l', 1]] as const) {
    const up = bone(`upperarm_${side}`, sp3, sx * 0.2, 0.15, 0), low = bone(`lowerarm_${side}`, up, sx * 0.3, 0, 0); bone(`hand_${side}`, low, sx * 0.25, 0, 0)
    const th = bone(`thigh_${side}`, pelvis, sx * 0.1, -0.05, 0), calf = bone(`calf_${side}`, th, 0, -0.45, 0); bone(`foot_${side}`, calf, 0, -0.45, 0)
  }
  const down = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2)        // the T-pose right arm (−X) down to −Y
  const clip = new THREE.AnimationClip('Lower_and_walk', 1, [
    new THREE.QuaternionKeyframeTrack('upperarm_r.quaternion', [0, 1], [0, 0, 0, 1, down.x, down.y, down.z, down.w]),
    new THREE.VectorKeyframeTrack('pelvis.position', [0, 1], [0, 1, 0, 0, 1, 1]),
  ])
  return { root, clip }
}

/** The figure's joint direction in world space: the rest direction (−Y for an arm) turned by the joint's chain of local Eulers. */
function dirOf(chain: number[][], rest: [number, number, number]) {
  const q = new THREE.Quaternion()
  for (const e of chain) q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...e.map((d) => (d * Math.PI) / 180) as [number, number, number], 'YXZ')))
  return new THREE.Vector3(...rest).applyQuaternion(q)
}

describe('retargeting a clip onto the figure (CA1)', () => {
  it('knows the rigs by their bone names, as three.js keeps them', () => {
    expect(detectRig(['DEF-hips', 'DEF-spine001', 'DEF-spine003', 'DEF-neck', 'DEF-head', 'DEF-upper_armR', 'DEF-forearmR', 'DEF-handR', 'DEF-upper_armL', 'DEF-forearmL', 'DEF-handL',
      'DEF-thighR', 'DEF-shinR', 'DEF-footR', 'DEF-thighL', 'DEF-shinL', 'DEF-footL'])).toBe('rigify')
    expect(norm('mixamorig:RightArm')).toBe(norm('mixamorigRightArm'))
    expect(detectRig(['Hips', 'Spine'])).toBeNull()
  })

  it('brings the right arm down, keeps the left out, and scales the travel by the hips', () => {
    const { root, clip } = rig()
    const r = retarget(root, clip, { fps: 4, hip: 0.91 })
    expect(r.rig).toBe('unreal')
    expect(r.frames).toHaveLength(5)
    const at = (i: number, j: 'r_shoulder' | 'l_shoulder') => dirOf([r.frames[i].joints.root, r.frames[i].joints.spine, r.frames[i].joints[j]], [0, -1, 0])
    expect(at(0, 'r_shoulder').x).toBeLessThan(-0.99)                       // sideways (the T-pose) at the start …
    expect(at(4, 'r_shoulder').y).toBeLessThan(-0.99)                       // … hanging at the end
    expect(at(4, 'l_shoulder').x).toBeGreaterThan(0.99)                     // the left arm stays out
    const s = 0.91 / 0.95                                                   // hip above the ankles: figure 0.91, source 1 − 0.05 (the foot at 0.05)
    expect(r.frames[4].offset[2]).toBeCloseTo(1 * s, 3)
    expect(r.travel).toBeCloseTo(s, 3)
    expect(retarget(root, clip, { fps: 4, hip: 0.91, inPlace: true }).frames[4].offset[2]).toBe(0)
    expect(retarget(root, clip, { fps: 4, speed: 0.5 }).frames).toHaveLength(9)           // half speed, twice the frames
    expect(retarget(root, clip, { fps: 4, start: 0.5 }).frames).toHaveLength(3)           // trimmed
  })

  it('turns a rig that faces another way to the figure\'s facing', () => {
    const { root, clip } = rig(Math.PI / 2)                                 // the source faces +X (its right at +Z)
    const r = retarget(root, clip, { fps: 4, hip: 0.91 })
    expect(r.frames[4].offset[2]).toBeGreaterThan(0.9)                      // its walk is still the figure's forward
    expect(Math.abs(r.frames[4].offset[0])).toBeLessThan(1e-3)
  })

  it('keeps the knee a hinge and points the figure foot where the source foot points (CA1b)', () => {
    const { root } = rig()
    const turn = (deg: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (deg * Math.PI) / 180)
    const bend = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.6)            // the right knee bends (shin back)
    const out30 = turn(-30), roll25 = turn(25)                                                         // the foot turned out 30°, the calf rolled 25°
    const clip = new THREE.AnimationClip('turn_out', 1, [
      new THREE.QuaternionKeyframeTrack('foot_r.quaternion', [0, 1], [0, 0, 0, 1, out30.x, out30.y, out30.z, out30.w]),
      new THREE.QuaternionKeyframeTrack('calf_r.quaternion', [0, 1], [0, 0, 0, 1, ...bend.clone().multiply(roll25).toArray()]),
    ])
    const r = retarget(root, clip, { fps: 4, hip: 0.91 })
    const f = r.frames[4].joints
    expect(Math.abs(f.r_knee[1])).toBeLessThan(0.5)                         // no twist at the knee (YXZ: [x, y, z])
    expect(Math.abs(f.r_knee[2])).toBeLessThan(5)                         // a little sideways play: the foot's forward is squared to each segment
    expect(Math.abs(f.l_knee[1])).toBeLessThan(0.5)
    // the figure's foot: +Z through root → hip → knee; the source's: +Z through the foot's own turn from rest (the calf's roll included)
    const foot = dirOf([f.root, f.r_hip, f.r_knee], [0, 0, 1]).setY(0).normalize()
    root.updateMatrixWorld(true)
    const want = new THREE.Vector3(0, 0, 1).applyQuaternion(roll25.clone().multiply(out30)).setY(0).normalize()
    expect(foot.angleTo(want)).toBeLessThan((3 * Math.PI) / 180)
    expect(segmentFrame(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, -1, 0))).toBeNull()        // a foot along its leg: no frame
    expect(segmentFrame(new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 1))!.angleTo(new THREE.Quaternion())).toBeLessThan(1e-6)
  })

  it('does not turn a leg over while its shin swings back and the foot points along the thigh, and past it (D319)', () => {
    const { root } = rig(), tip = (deg: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (deg * Math.PI) / 180).toArray(), N = 16
    // the thigh 30° forward all the while; the shin from hanging down to 110° back: the foot's forward goes past the thigh's direction on the way
    const clip = new THREE.AnimationClip('swing', 1, [new THREE.QuaternionKeyframeTrack('thigh_r.quaternion', [0, 1], [...tip(-30), ...tip(-30)]), new THREE.QuaternionKeyframeTrack('calf_r.quaternion', [0, 1], [...tip(0), ...tip(110)])])
    const f = retarget(root, clip, { fps: N, hip: 0.91 }).frames
    for (const [i, x] of f.entries()) {
      expect(x.joints.r_hip[0]).toBeCloseTo(-30, 1); expect(Math.abs(x.joints.r_hip[1])).toBeLessThan(0.1)                     // the thigh stays, and looks ahead
      const a = (110 * i * Math.PI) / 180 / N
      expect(dirOf([x.joints.r_knee], [0, -1, 0]).distanceTo(new THREE.Vector3(0, -Math.cos(a), -Math.sin(a)))).toBeLessThan(5e-3)   // the knee bends …
      expect(dirOf([x.joints.r_knee], [1, 0, 0]).x).toBeGreaterThan(0.9999)                                                    // … about its own axis, and nothing else
      expect(Math.abs(x.feet!.r[0])).toBeLessThan(0.1)                                                                        // the foot stands on the shin as it did
    }
    // a foot stretched along the shin and past it: said at the ankle, not by turning the leg round
    const point = retarget(root, new THREE.AnimationClip('point', 1, [new THREE.QuaternionKeyframeTrack('foot_r.quaternion', [0, 1], [...tip(0), ...tip(110)])]), { fps: N, hip: 0.91 }).frames
    for (const [i, x] of point.entries()) { expect(Math.abs(x.joints.r_knee[1])).toBeLessThan(0.1); expect(Math.abs(x.feet!.r[0] - point[0].feet!.r[0])).toBeGreaterThanOrEqual((105 * i) / N) }
    // where the foot points clear of the leg its sideways axis says nothing, whatever it is
    const down = new THREE.Vector3(0, -1, 0), ahead = new THREE.Vector3(0.3, -0.5, 1).normalize()
    expect(segmentFrame(down, ahead, new THREE.Vector3(1, 0, -0.3).normalize())!.toArray()).toEqual(segmentFrame(down, ahead)!.toArray())
  })

  it('brings the wrists and the fingers only when asked for, each joint by how far it bends (S4)', () => {
    const { root, clip } = rig(), bone = (name: string, parent: THREE.Object3D, x: number, y: number, z: number) => { const b = new THREE.Bone(); b.name = name; b.position.set(x, y, z); parent.add(b); return b }
    const turn = (axis: [number, number, number], deg: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...axis), (deg * Math.PI) / 180).toArray()
    for (const [side, sx] of [['r', -1], ['l', 1]] as const) {                                               // palms down, thumbs forward; each finger straight out
      const hand = root.getObjectByName(`hand_${side}`)!
      for (const [f, z] of [['index', 0.03], ['middle', 0.01], ['ring', -0.01], ['pinky', -0.03]] as const) { let at = bone(`${f}_01_${side}`, hand, sx * 0.09, 0, z); at = bone(`${f}_02_${side}`, at, sx * 0.04, 0, 0); at = bone(`${f}_03_${side}`, at, sx * 0.025, 0, 0); bone(`${f}_04_leaf_${side}`, at, sx * 0.02, 0, 0) }
      let th = bone(`thumb_01_${side}`, hand, sx * 0.02, 0, 0.03); th = bone(`thumb_02_${side}`, th, sx * 0.03, 0, 0.03); th = bone(`thumb_03_${side}`, th, sx * 0.02, 0, 0.02); bone(`thumb_04_leaf_${side}`, th, sx * 0.02, 0, 0.02)
    }
    const fist = new THREE.AnimationClip('fist', 1, [
      new THREE.QuaternionKeyframeTrack('index_02_r.quaternion', [0, 1], [0, 0, 0, 1, ...turn([0, 0, 1], 60)]),                                                  // the right hand's fingers bend down, to the palm …
      new THREE.QuaternionKeyframeTrack('pinky_01_l.quaternion', [0, 1], [0, 0, 0, 1, ...turn([0, 0, -1], 45)]),                                                 // … and so do the left one's
      new THREE.QuaternionKeyframeTrack('hand_l.quaternion', [0, 1], [0, 0, 0, 1, ...turn([0, 0, -1], 30)]),                                                     // while that hand drops at the wrist
      ...clip.tracks.filter((t) => t.name.startsWith('upperarm_r'))])                                                                                              // and the right arm comes down
    expect(retarget(root, fist, { fps: 4, hip: 0.91 }).frames[4].hands).toBeUndefined()
    const r = retarget(root, fist, { fps: 4, hip: 0.91, hands: true }), end = r.frames[4].hands!, start = r.frames[0].hands!
    expect(Object.keys(end)).toHaveLength(32)                                                                 // two wrists and thirty finger joints
    for (const v of Object.values(start)) for (const x of v!) expect(Math.abs(x)).toBeLessThan(1e-3)        // as it stands at rest: straight
    for (const [j, v] of Object.entries(end)) { const want = ({ r_index2: 60, l_pinky1: 45 } as Record<string, number>)[j] ?? 0; if (j !== 'l_wrist') { expect(v![0], j).toBeCloseTo(want, 2); expect(Math.hypot(v![1], v![2]), j).toBeLessThan(1e-2) } }
    expect(new THREE.Quaternion().setFromEuler(new THREE.Euler(...end.l_wrist!.map((d) => (d * Math.PI) / 180) as [number, number, number], 'YXZ')).angleTo(new THREE.Quaternion())).toBeCloseTo(Math.PI / 6, 3)
  })

  it('bakes keys where the figure stands, turned with it, and thins them', () => {
    const { root, clip } = rig()
    const r = retarget(root, clip, { fps: 4, hip: 0.91 })
    const keys = bakeKeys(r.frames, { pos: [2, 0, 0], rot: [0, 90, 0], scale: [1, 1, 1] }, 10)
    expect(keys[0].frame).toBe(10)
    expect(keys[4].transform.pos[0]).toBeCloseTo(2 + r.travel, 3)           // facing +X: forward is +X
    expect(keys[4].transform.rot).toEqual([0, 90, 0])
    expect(thinKeys(keys).length).toBeLessThan(keys.length)
    const linear = keys.map((k, i) => ({ ...k, pose: { preset: 'stand', joints: { root: [0, 0, 0], spine: [0, 0, 0] } }, transform: { ...k.transform, pos: [i, 0, 0] } }))
    expect(thinKeys(linear).map((k) => k.frame)).toEqual([10, 14])           // a straight line keeps its ends
    const corner = linear.map((k, i) => ({ ...k, transform: { ...k.transform, pos: [i <= 2 ? i : 2, 0, i <= 2 ? 0 : i - 2] } }))
    expect(thinKeys(corner).map((k) => k.frame)).toEqual([10, 12, 14])      // a corner is kept
  })
})
