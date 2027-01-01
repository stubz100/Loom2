import type { components } from '../../api/schema'

// CA0 (D94, proto01_animate 01 §9): a character's body — on the Cast sheet, copied onto the bound Stage figure, where builders.mannequin
// shapes the dummy from it. No three.js here: Cast (Story's bundle) draws its silhouette from the same numbers the dummy is built with.
/** CA0 (01 §9): a character's body from its Cast sheet (the server's `body.Body`) — height in metres, proportions as factors of the default
 *  dummy, a build, rigid attachments. */
export interface Body {
  height_m: number; build: 'slim' | 'average' | 'broad' | 'heavy'; head: number; torso: number; shoulders: number; arms: number; legs: number
  neck: number; hands: number; feet: number                                // CA1b (D104): fitted from the animation reference
  hips: number; elbow: number; knee: number                                // proto01_UIcast CS1 (S6, S7): the hips' width, the elbow's and knee's places
  figure: 'female' | 'male'                                                // U18: the Detailed mannequin (the Simple dummy retired)
  hand_rest: { preset: 'open' | 'relaxed' | 'fist' | 'point' | 'grip' | 'pinch'; curl: number; spread: number; thumb: number }   // S2 (CS2: spread, thumb)
  head_forward: number; shoulder_drop: number; feet_out: number             // CS2: the head carried forward (°), the shoulders' drop (×), the feet out (°)
  locks: string[]                                                          // CS2: the factors *Fit again* leaves as the author set them
  humanoid?: boolean                                                       // RG4 (D187 R6): a humanoid, not a human — wider ranges, no adult warnings
  attachments: { kind: 'tail' | 'horns' | 'ears' | 'wings' | 'antennae' | 'hat' | 'backpack' | 'other'; joint: string | null; size: number; note: string }[]
  hand_shape?: components['schemas']['Hands-Output'] | null                       // RG1 (D187): its own hands, read from its hand picture (hands.py); null = the mannequin's
  foot_shape?: components['schemas']['Feet-Output'] | null                        // RG1 (D188): its own feet, read from its feet picture (or the A-pose side view)
  joint_offsets?: Record<string, number[]>                                 // D183 (C2c): a joint placed on the shell by hand — from where the fitted body
  //                                                                          puts it, in its parent's frame, in the figure's own units (the 1.75 m adult's)
  skeleton?: components['schemas']['ModelSkeleton-Output'] | null            // S3 (D316): the joints read in its own 3D model; a figure is built from them (modelSkeleton.ts)
  motion?: components['schemas']['FigureMotion-Output'] | null                     // D236: how the figure moves in scenes (its rack); null = the defaults
  sole?: number                                                            // D196: the ankle's lift in the character's shoes (dummy units), from its shell's
  //                                                                          picture (body.py sole_of); 0 / absent: the bare dummy's ankle 0.04 over the floor
}
/** D183: the four ends a hand can place besides the twelve joints (the wrist and ankle markers). */
export const ENDS = ['r_wrist', 'l_wrist', 'r_ankle', 'l_ankle'] as const
export type End = (typeof ENDS)[number]
/** D183: how many joints and ends a body has placed by hand. */
export const placedCount = (b: Body | null | undefined): number => Object.keys(b?.joint_offsets ?? {}).length
/** D183 (*Reset clears one or all*) — review K113: one joint or end back where the fitted body has it (null: all of them). */
export function resetPlaced(b: Body, key: string | null): Body {
  if (key === null) return { ...b, joint_offsets: {} }
  const rest = { ...(b.joint_offsets ?? {}) }
  delete rest[key]
  return { ...b, joint_offsets: rest }
}
/** S6: the upper arm's and the thigh's shares of their limbs at ×1 (0.29 + 0.27, 0.44 + 0.43): body.py ELBOW_AT, KNEE_AT. */
export const ELBOW_AT = 29 / 56, KNEE_AT = 44 / 87
export const DEFAULT_BODY: Body = { height_m: 1.75, build: 'average', head: 1, torso: 1, shoulders: 1, arms: 1, legs: 1, neck: 1, hands: 1, feet: 1,
  hips: 1, elbow: ELBOW_AT, knee: KNEE_AT, figure: 'female', hand_rest: { preset: 'relaxed', curl: 1, spread: 0, thumb: 0 }, head_forward: 0, shoulder_drop: 1,
  feet_out: 0, locks: [], attachments: [], joint_offsets: {} }
export const BUILD_WIDTH: Record<Body['build'], number> = { slim: 0.85, average: 1, broad: 1.15, heavy: 1.3 }
/** A factor's range on the sliders (body.py's fields): an adult's — and RG4 (D187 R6) a humanoid's, wider (arms to ×1.8, legs from ×0.4, the
 *  head to ×3; body.py HUMAN_LIMITS keeps a human's fit within the adult's). */
const RANGE: Record<string, [number, number]> = { head: [0.5, 2.5], neck: [0.5, 3], torso: [0.6, 1.6], shoulders: [0.6, 1.8], hips: [0.6, 1.6], elbow: [0.35, 0.65],
  arms: [0.6, 1.6], knee: [0.35, 0.65], legs: [0.5, 1.6], hands: [0.5, 1.6], feet: [0.5, 1.6] }
const HUMANOID: Record<string, [number, number]> = { head: [0.5, 3], arms: [0.6, 1.8], legs: [0.4, 1.6] }
export const rangeOf = (b: { humanoid?: boolean } | null | undefined, k: string): [number, number] => (b?.humanoid ? HUMANOID[k] : undefined) ?? RANGE[k] ?? [0.5, 1.6]
/** `sides`: each side's own lengths where the joints were read in the model (S3); the lengths beside them are the two sides' middle. */
export type Limbs = { upper_arm: number; forearm: number; thigh: number; shin: number; sides?: Record<'r' | 'l', Limbs> }
export const limbsOf = (l: Limbs, side: 'r' | 'l'): Limbs => l.sides?.[side] ?? l

/** The body's dimensions in the dummy's own units (before the height scale): limb lengths, the standing hip height, the head top. */
export function bodyDims(b: Body | null | undefined) {
  const x = b ?? DEFAULT_BODY
  const elbow = x.elbow ?? ELBOW_AT, knee = x.knee ?? KNEE_AT                // S6 (a body stored before CS1 has neither: ×1's places)
  const limbs: Limbs = { upper_arm: 0.29 * x.arms * (elbow / ELBOW_AT), forearm: 0.27 * x.arms * ((1 - elbow) / (1 - ELBOW_AT)),   // ×1's 0.29 / 0.27 exactly
    thigh: 0.44 * x.legs * (knee / KNEE_AT), shin: 0.43 * x.legs * ((1 - knee) / (1 - KNEE_AT)) }
  const hip = b ? 0.07 + 0.88 * x.legs + (x.sole ?? 0) : 0.95             // D196: standing in its shoes (body.py _nose_ankle)
  const lean = Math.cos(((x.head_forward ?? 0) * Math.PI) / 180)          // CS2: a head carried forward stands a little lower
  const top = hip + 0.06 + 0.44 * x.torso + 0.12 * (x.neck ?? 1) * lean + 0.161 * x.head    // S3: the neck to the head's pivot, the head's top above it
  return { limbs, hip, top, scale: b ? x.height_m / top : 1 }
}

/** S3: how high the nose stands in the dummy's own units — what a model is made to when its joints come from itself, so that nobody changes size. */
export function noseUnits(b: Body): number {
  const moved = ['spine', 'neck', 'head'].reduce((a, j) => a + (b.joint_offsets?.[j]?.[1] ?? 0), 0)
  return bodyDims(b).hip + 0.06 + 0.44 * b.torso + 0.12 * (b.neck ?? 1) * Math.cos(((b.head_forward ?? 0) * Math.PI) / 180) + 0.02 * b.head + moved
}
