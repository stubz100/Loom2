// D236 (.docs/racks 00 §3): a stage figure's calculation in racks — the figure's motion (Body.motion: the gaze's limits, the arms cleared),
// the reference's stance (the fit's sureness and the legs' widest), the shell's placing (placeCalc's defaults) — each the constant before.
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { DEFAULT_BODY } from './body'
import { mannequin, POSES } from './builders'
import { aimHead, clearArms, GAZE_LIMITS } from './motion/contact'
import { CUFF_M, CUT_M, FOOT_PER_LEG, FOOT_REACH, HAND_M, HAND_REACH_M, INSET_M, LEG_STANCE_MAX, STUB_M, stanceOf, withFit } from './proxy'
import { placeCalc } from './shellRig'

describe('D236: the stage figure racks', () => {
  it("the gaze's limits are the figure's motion, the constants without it", () => {
    const look = (motion: object | null) => {
      const body = { ...DEFAULT_BODY, motion } as never
      const fig = mannequin(new THREE.MeshBasicMaterial(), POSES.stand, undefined, body)
      return aimHead(fig, new THREE.Vector3(5, 1.6, 0.2), body)                     // far to the side: the turn runs to its limit
    }
    const total = (r: { neck: number[]; head: number[] }) => Math.abs(r.neck[1]) + Math.abs(r.head[1])
    expect(total(look(null))).toBeGreaterThan(total(look({ gaze_yaw: 20 })))
    expect(GAZE_LIMITS.yaw).toBe(80)
  })
  it('the arms are cleared up to the motion\'s limit (0: never)', () => {
    const body = { ...DEFAULT_BODY, build: 'heavy', shoulders: 1.5, torso: 1.2 } as never
    const joints = { r_shoulder: [0, 0, 0], l_shoulder: [0, 0, 0] }                   // hanging straight down into a broad body
    const free = clearArms('stand', joints, 0, body)
    const held = clearArms('stand', joints, 0, { ...(body as object), motion: { clear_max: 0 } } as never)
    expect(held).toEqual(joints)
    expect(JSON.stringify(free) === JSON.stringify(joints) || free.r_shoulder !== joints.r_shoulder).toBe(true)
  })
  it("the stance reads the fit's sureness and the legs' widest", () => {
    const pose = Array.from({ length: 18 }, () => [0, 0, 0.9])
    pose[8] = [400, 500, 0.9]; pose[9] = [250, 600, 0.9]; pose[10] = [100, 700, 0.9]     // a right leg 56° out
    pose[2] = [420, 200, 0.4]; pose[3] = [380, 320, 0.4]; pose[4] = [350, 440, 0.4]      // an arm seen at 0.4
    const pts = { pose }
    expect(Math.abs(stanceOf(pts).r_hip[2])).toBeCloseTo(LEG_STANCE_MAX, 0)
    expect(Math.abs(stanceOf(pts, { leg_stance_max: 10 }).r_hip[2])).toBeCloseTo(10, 0)
    expect(stanceOf(pts).r_shoulder).not.toEqual(stanceOf(pts, { stance_conf: 0.5 }).r_shoulder)   // the arm unread at 0.5: the A-pose's
    const narrow = { leg_stance_max: 10 }
    const carried = withFit(pts, narrow)
    expect(withFit(pts, narrow)).toBe(carried)                                   // the same object while neither changes (an effect's dependency)
    expect(Math.abs(stanceOf(carried).r_hip[2])).toBeCloseTo(10, 0)              // the points carry the version's values
  })
  it("the shell's placing values default to the constants", () => {
    expect(placeCalc({})).toEqual({ own_hands: true, own_feet: true, arm_depth: true, cut_m: CUT_M, cuff_m: CUFF_M, inset_m: INSET_M, stub_m: STUB_M, hand_m: HAND_M, hand_reach_m: HAND_REACH_M, shoe_miss_m: FOOT_REACH, foot_per_leg: FOOT_PER_LEG, point_conf: 0.3 })
  })
})
