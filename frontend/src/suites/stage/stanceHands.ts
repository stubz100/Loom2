// D229 (proto01_rig 01 §10): the reference's stance carries its hands. The stance sets the arms' angles from the A-pose's points but not the
// forearm's turn or the fingers, so the guide drew the hands at rest — edge-on, the thumb in, curled — over an A-pose whose palms face the
// camera, open (char01: the knuckles 0.22 palm lengths wide against 0.58, the thumb on the other side). Here each hand's wrist turn and
// each finger's curl, the spread and the thumb are fitted to the picture's 21 points, seen from the front: the hand's own shape laid on its
// wrist and scaled by its palm (the arm places the wrist; the body's hands factor sizes it). The result is a pose's `extra` (the rig's bone
// names), used wherever the figure stands in the reference's stance: the bench guide's A-pose and Test in motion's turn. Shots keep the
// hands at rest.
import * as THREE from 'three'
import type { Body } from './body'
import { mannequin, POSES } from './builders'
import type { HandShapes } from './clayHand'
import { makeDetailed, type Detailed, type HandPose } from './detailed'
import { stanceOf } from './proxy'
import { handSide, pictureMap, seen, type Points, type XY } from './skeleton'

const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const

/** A hand's 21 points laid on its wrist and scaled by its palm (the wrist to the middle knuckle); a point not seen is null. Null without
 *  the wrist or the middle knuckle. */
export function handShape(pts: (XY | null)[]): (XY | null)[] | null {
  const w = pts[0], m = pts[9]
  if (!w || !m) return null
  const L = Math.hypot(m[0] - w[0], m[1] - w[1])
  if (L < 1e-9) return null
  return pts.map((p) => (p ? [(p[0] - w[0]) / L, (p[1] - w[1]) / L] as XY : null))
}

/** The mean squared distance of two hands' shapes over the points both see (the wrist excepted: it is the origin of both). */
export function shapeError(a: (XY | null)[], b: (XY | null)[]): number {
  let sum = 0, n = 0
  for (let i = 1; i < Math.min(a.length, b.length); i++) {
    const p = a[i], q = b[i]
    if (!p || !q) continue
    sum += (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2; n++
  }
  return n ? sum / n : Infinity
}

/** Coordinate descent: each number tried a step up and down within its bounds, the best kept; the steps halved when none helps. */
export function descend(x0: number[], lo: number[], hi: number[], step0: number[], f: (x: number[]) => number, passes = 80): { x: number[]; err: number } {
  const x = [...x0], step = [...step0]
  let err = f(x)
  for (let pass = 0; pass < passes; pass++) {
    let better = false
    for (let i = 0; i < x.length; i++) {
      for (const dir of [1, -1]) {
        const y = [...x]; y[i] = Math.max(lo[i], Math.min(hi[i], x[i] + dir * step[i]))
        if (y[i] === x[i]) continue
        const e = f(y)
        if (e < err - 1e-9) { err = e; x[i] = y[i]; better = true; break }
      }
    }
    if (!better) {
      for (let i = 0; i < step.length; i++) step[i] /= 2
      if (step.every((s, i) => s < step0[i] / 64)) break
    }
  }
  return { x, err }
}

const LO = [-180, -70, -35, -10, -30, 0, 0, 0, 0, 0], HI = [180, 70, 35, 35, 45, 1, 1, 1, 1, 1]
const STEP = [30, 15, 10, 8, 10, 0.25, 0.25, 0.25, 0.25, 0.25]
const poseOf = (x: number[]): HandPose => ({ roll: x[0], flex: x[1], dev: x[2], spread: x[3], thumb: x[4], curl: Object.fromEntries(FINGERS.map((f, i) => [f, x[5 + i]])) as HandPose['curl'] })

export interface StanceHands { extra: Record<string, number[]>; report: Partial<Record<'r' | 'l', { rest: number; fitted: number; pose: HandPose }>> }

/** The hands of `d` (following `fig`'s joints in the reference's stance, under `g`) fitted to the picture's hands. `map` takes the picture's
 *  pixels to the figure's front plane. */
export function fitHands(d: Detailed, fig: { joints: Parameters<Detailed['follow']>[0] }, g: THREE.Object3D, pts: Points, map: { toFig: (p: XY) => XY }): StanceHands {
  const out: StanceHands = { extra: {}, report: {} }
  if (!d.wholebody) return out
  const inv = new THREE.Matrix4(), v = new THREE.Vector3()
  for (const side of ['r', 'l'] as const) {
    const key = (['hand_left', 'hand_right'] as const).find((k) => handSide(pts, k) === (side === 'r' ? 'right' : 'left') && (pts[k] ?? []).filter((q) => seen(q)).length >= 10)
    const read = key ? handShape((pts[key] ?? []).map((q) => (seen(q) ? map.toFig([q[0], q[1]]) : null))) : null
    if (!read) continue
    const markers = side === 'r' ? d.wholebody.right : d.wholebody.left
    const err = (x: number[]) => {
      d.follow(fig.joints, { ...out.extra, ...d.handPose(side, poseOf(x)) })
      g.updateMatrixWorld(true); inv.copy(g.matrixWorld).invert()
      const seenNow = handShape(markers.map((m) => { m.getWorldPosition(v).applyMatrix4(inv); return [v.x, v.y] as XY }))
      return seenNow ? shapeError(seenNow, read) : Infinity
    }
    d.follow(fig.joints, out.extra); g.updateMatrixWorld(true); inv.copy(g.matrixWorld).invert()
    const restShape = handShape(markers.map((m) => { m.getWorldPosition(v).applyMatrix4(inv); return [v.x, v.y] as XY }))
    const rest = restShape ? shapeError(restShape, read) : Infinity
    let best: { x: number[]; err: number } | null = null
    for (const roll of [0, 90, 180, -90]) {                                  // the wrist's turn has more than one valley: start from four
      const r = descend([roll, 0, 0, 0, 0, 0.2, 0.2, 0.2, 0.2, 0.2], LO, HI, STEP, err)
      if (!best || r.err < best.err) best = r
    }
    const pose = poseOf(best!.x)
    Object.assign(out.extra, d.handPose(side, pose))
    out.report[side] = { rest: Math.round(rest * 1000) / 1000, fitted: Math.round(best!.err * 1000) / 1000, pose }
  }
  d.follow(fig.joints, out.extra)
  return out
}

const cache = new Map<string, Promise<StanceHands | null>>()

/** D229: the reference's own hands as a pose's `extra`, for a figure in the reference's stance (null without the picture's hands, or
 *  without the starter set's mannequin). Computed in the page (a fraction of a second), kept per body and read. */
export function stanceHands(body: Body, points: Points | null | undefined): Promise<StanceHands | null> {
  if (!points?.pose || (!points.hand_left?.length && !points.hand_right?.length)) return Promise.resolve(null)
  const key = JSON.stringify([body, points.pose, points.hand_left, points.hand_right])
  let p = cache.get(key)
  if (!p) {
    p = (async () => {
      const stance = stanceOf(points as never)
      const mat = new THREE.MeshBasicMaterial()
      const fig = mannequin(mat, POSES.stand, stance, body)
      const g = new THREE.Group(); g.add(fig.root); g.updateMatrixWorld(true)
      const markers = fig.markers.map((m) => { const q = m.getWorldPosition(new THREE.Vector3()); return [q.x, q.y] as XY })
      const map = pictureMap(points.pose, markers)
      if (!map) return null
      const { mannequinClone } = await import('./motion/mannequins')
      const { root, rig } = await mannequinClone(body.figure ?? 'female', mat)
      const d = makeDetailed(root, rig, fig.joints.root.parent!, fig.joints, fig.limbs, { hands: body.hands, feet: body.feet, head: body.head, sole: body.sole, handRest: body.hand_rest, feetOut: body.feet_out, handShape: (body.hand_shape as HandShapes | null | undefined) ?? null })
      return fitHands(d, fig, g, points, map)
    })().catch(() => null)
    cache.set(key, p)
    if (cache.size > 8) cache.delete(cache.keys().next().value!)
  }
  return p
}
