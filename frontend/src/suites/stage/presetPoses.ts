// P13 / ST1 (D81): the pose presets (the ones E10 scored) and the twelve joints they turn. Pure, for anim.ts reads them too (S2, D315: a key that
// holds one joint moves it from where the preset of the key before has it).
export const JOINTS = ['root', 'spine', 'neck', 'head', 'r_shoulder', 'r_elbow', 'l_shoulder', 'l_elbow', 'r_hip', 'r_knee', 'l_hip', 'l_knee'] as const
export type Joint = (typeof JOINTS)[number]
/** S2 (D315, jointNames.ts): the joints of the one skeleton that the figure's own tree has beside the twelve. No preset turns them, so at rest
 *  they change nothing. (The fingers are the hand rig's, detailed.ts.) */
export const MORE_JOINTS = ['waist', 'chest', 'r_collar', 'l_collar', 'r_wrist', 'l_wrist', 'r_ankle', 'l_ankle', 'r_ball', 'l_ball'] as const
export type TreeJoint = Joint | (typeof MORE_JOINTS)[number]
export type Euler3 = [number, number, number]
export interface Pose { rootY?: number; j: Partial<Record<Joint, Euler3>> }

// presets in degrees (x pitches a limb forward when negative for arms / legs; z swings an arm outwards: − right, + left)
export const POSES: Record<string, Pose> = {
  stand: { j: { r_shoulder: [0, 0, -8], l_shoulder: [0, 0, 8] } },
  point: { j: { r_shoulder: [-88, 0, -4], l_shoulder: [0, 0, 8], head: [0, -10, 0] } },
  arms_crossed: { j: { r_shoulder: [-25, 35, -8], r_elbow: [-110, 0, 0], l_shoulder: [-25, -35, 8], l_elbow: [-110, 0, 0] } },
  walk: { j: { r_hip: [-25, 0, 0], r_knee: [15, 0, 0], l_hip: [20, 0, 0], l_knee: [25, 0, 0], r_shoulder: [22, 0, -6], l_shoulder: [-22, 0, 6], l_elbow: [-20, 0, 0] } },
  run: { j: { spine: [14, 0, 0], r_hip: [-60, 0, 0], r_knee: [75, 0, 0], l_hip: [35, 0, 0], l_knee: [60, 0, 0], r_shoulder: [45, 0, -8], r_elbow: [-85, 0, 0], l_shoulder: [-55, 0, 8], l_elbow: [-85, 0, 0] } },
  reach: { j: { r_shoulder: [-165, 0, -10], l_shoulder: [-160, 0, 12], head: [-20, 0, 0] } },
  sit: { rootY: 0.5, j: { r_hip: [-88, 0, 0], r_knee: [88, 0, 0], l_hip: [-88, 0, 0], l_knee: [88, 0, 0], r_shoulder: [-40, 0, -4], r_elbow: [-35, 0, 0], l_shoulder: [-40, 0, 4], l_elbow: [-35, 0, 0] } },
  crouch: { rootY: 0.52, j: { spine: [35, 0, 0], r_hip: [-105, 0, 0], r_knee: [130, 0, 0], l_hip: [-95, 0, 0], l_knee: [125, 0, 0], r_shoulder: [-70, 0, -6], r_elbow: [-35, 0, 0], l_shoulder: [-55, 0, 6], l_elbow: [-40, 0, 0], head: [20, 0, 0] } },
  wave: { j: { r_shoulder: [0, 0, -150], r_elbow: [0, 0, 35], l_shoulder: [0, 0, 8], head: [0, -15, 0] } },
  look_left: { j: { neck: [0, 20, 0], head: [0, 45, 0], r_shoulder: [0, 0, -6], l_shoulder: [0, 0, 6] } },
}
export const POSE_NAMES = Object.keys(POSES)
