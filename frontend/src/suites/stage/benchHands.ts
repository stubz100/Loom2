// FD3 (D228; proto01_rig 01): the hands a scene draws at a character's shell's wrists, for the skeleton bench's views — the Detailed
// mannequin cut to its hands (or the character's own clay hands, RG2), following the figure (engine.ts dressShell).
import type * as THREE from 'three'
import type { Body } from './body'
import type { Mannequin } from './builders'
import type { HandShapes } from './clayHand'
import { makeDetailed } from './detailed'
import { STUB_M } from './proxy'

/** FD3 (D228): the Detailed mannequin cut to its hands (or the character's clay hands), following the figure — what a scene draws at the
 *  shell's wrists (engine.ts dressShell). `extra`: the hands' finger turns (a try's fist); `stub`: the bound shell's (Proxy.stub). */
export async function handsAt(body: Body, fig: Mannequin, mat: THREE.Material, extra: Record<string, number[]> | null = null, stub: number | null = STUB_M) {
  const { mannequinClone } = await import('./motion/mannequins')
  const { root, rig } = await mannequinClone(body.figure ?? 'female', mat)
  const d = makeDetailed(root, rig, fig.joints.root.parent!, fig.joints, fig.limbs, { hands: body.hands, feet: body.feet, head: body.head, sole: body.sole, handRest: body.hand_rest, feetOut: body.feet_out, handShape: (body.hand_shape as HandShapes | null | undefined) ?? null })
  d.handsOnly(true, stub ?? 0, stub === null)
  for (const m of d.clayHands) m.material = mat
  d.follow(fig.joints, extra)
  return d
}
