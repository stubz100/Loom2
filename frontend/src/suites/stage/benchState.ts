// CS2 (proto01_UIcast 03 §3.2): the skeleton bench's state shared by its panes, the Inspector's parts and the commands (storyCommands loads
// it with the bench) and *From the picture*. Kept apart from SkeletonBench.tsx, a components-only file.
import { useEffect, useState } from 'react'
import * as THREE from 'three'
import { http, unwrap } from '../../api/client'
import type { Profile } from '../../api/types'
import type { Body } from './body'
import { mannequin, POSES } from './builders'
import { HAND_PRESETS, makeDetailed, type HandPreset } from './detailed'
import type { HandShapes } from './clayHand'
import { handSide, seen, type Points, type RowKey, type XY } from './skeleton'
import { stanceOf } from './proxy'

/** The bench's state shared by its panes and the Inspector's parts (session only). */
export interface BenchUi { pts: Points | null; forVersion: string | null; row: RowKey | null; moved: number[]
  /** RG3 (R4, F4): the bench's part — the body (the twelve joints), the hands or the feet & legs. */
  part: 'body' | 'shell'
  /** D230 (SB5): the Shell bench's view — the shell's weights, the clay hand on its arm, the shoe on its foot. */
  shellView: 'shell' | 'hand' | 'shoe'
  /** RG3: the hand's 21 points and the foot's (big toe, small toe, heel; the ankle) as dragged — null: as the read keeps them. */
  handPts: number[][] | null; footPts: { foot: number[][]; ankle: number[] | null; leg?: number[][] | null; floor?: number | null } | null
  /** RG3: the hand or foot the Inspector edits while the left is unlinked, and the clay hand's preset to try. */
  side: 'r' | 'l'; preset: string
  /** D190: the skeleton panel's make — the model card picked (null: the clay-reference model, E62's Klein 9B) and how many pictures. */
  partModel: string | null; partCount: number
  /** D231: the Shell bench's tool, joint picked, brush (metres, 0–1) and mirror. D232: Pose (the joints moved by hand), Pick (the joint under
   *  the brush), Draw (toward `shellWeight`); `shellShow` the one joint's heat or every joint's region. */
  shellTool: 'view' | 'pose' | 'pick' | 'draw' | 'add' | 'subtract' | 'smooth' | 'remove' | 'cut'; shellJoint: string; shellRadius: number; shellStrength: number; shellMirror: boolean
  shellShow: 'joint' | 'regions'; shellWeight: number
  /** D234: the shell rig kept from outside the bench (its weighting's rack) — the bench reads it again. */
  shellRigTick: number }
export const ui: BenchUi & { subs: Set<() => void> } = { pts: null, forVersion: null, row: null, moved: [], part: 'body', handPts: null, footPts: null, side: 'r', preset: 'open', partModel: null, partCount: 2, shellView: 'shell', shellTool: 'view', shellJoint: 'r_shoulder', shellRadius: 0.05, shellStrength: 0.4, shellMirror: true, shellShow: 'joint', shellWeight: 1, shellRigTick: 0, subs: new Set() }
export function setUi(patch: Partial<BenchUi>) { Object.assign(ui, patch); for (const f of ui.subs) f() }
export function useUi(): BenchUi { const [, tick] = useState(0); useEffect(() => { const f = () => tick((n) => n + 1); ui.subs.add(f); return () => { ui.subs.delete(f) } }, []); return ui }


/** D140: a picture's people as SDPose reads them — a short `keypoints` job (one GPU job through the queue), its first person as points;
 *  null when it finds nobody or the job fails. */
export async function readPicture(assetId: string): Promise<Points | null> {
  const r = await unwrap(http.POST('/jobs', { body: { recipe: { kind: 'keypoints', asset_id: assetId } as never, stage: false } }))
  const id = r.jobs[0]?.id
  for (let i = 0; id && i < 240; i++) {
    const j = await unwrap(http.GET('/jobs/{job_id}', { params: { path: { job_id: id } } }))
    if (j.status === 'failed' || j.status === 'cancelled') return null
    if (j.status === 'done') {
      const person = ((j.result as { people?: Record<string, number[]>[] } | null)?.people ?? [])[0]
      if (!person) return null
      const rows = (flat?: number[]) => { const out: number[][] = []; for (let k = 0; k + 2 < (flat ?? []).length; k += 3) out.push([flat![k], flat![k + 1], flat![k + 2]]); return out }
      return { pose: rows(person.pose_keypoints_2d), hand_left: rows(person.hand_left_keypoints_2d), hand_right: rows(person.hand_right_keypoints_2d), feet: rows(person.foot_keypoints_2d) }
    }
    await new Promise((res) => setTimeout(res, 500))
  }
  return null
}

// ------------------------------------------------------------------ E83 (D228): the hands read closer
/** The crop a hand is read closer from: a square round its seen points and its wrist, 1.6× their extent and at least 6 % of the picture's
 *  height (E83's crop); null with fewer than five seen. */
/** D234: Read the hands closer's values (FitSettings' closer_*; absent: E83's). */
export type Closer = { closer_crop_px: number; closer_margin: number; closer_min: number; closer_inset: number; closer_inset2: number; closer_enough: number
  closer_accept: number; closer_points: number }
export const CLOSER: Closer = { closer_crop_px: 768, closer_margin: 1.6, closer_min: 0.06, closer_inset: 1, closer_inset2: 0.3, closer_enough: 15, closer_accept: 10, closer_points: 5 }
export function closerBox(hand: number[][] | undefined, wrist: number[] | undefined, pictureH: number, c: Closer = CLOSER): [number, number, number, number] | null {
  const ok = [...(hand ?? []), ...(wrist ? [wrist] : [])].filter((q) => seen(q))
  if ((hand ?? []).filter((q) => seen(q)).length < c.closer_points) return null
  const xs = ok.map((q) => q[0]), ys = ok.map((q) => q[1])
  const s = Math.max(c.closer_min * pictureH, Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * c.closer_margin)
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2
  return [Math.round(cx - s / 2), Math.round(cy - s / 2), Math.round(s), Math.round(s)]
}

/** The surest hand of a read's people (either list: a lone hand's side is a guess), 21 × [x, y, c]; with how many of its points are seen. */
export function surestHand(people: Record<string, number[]>[]): { hand: number[][]; seen: number } | null {
  let best: number[][] | null = null, conf = -1
  for (const p of people) for (const k of ['hand_left_keypoints_2d', 'hand_right_keypoints_2d']) {
    const f = p[k] ?? [], rows: number[][] = []
    for (let i = 0; i + 2 < f.length; i += 3) rows.push([f[i], f[i + 1], f[i + 2]])
    if (rows.length < 21) continue
    const c = rows.reduce((a, q) => a + q[2], 0) / rows.length
    if (c > conf) { best = rows; conf = c }
  }
  return best ? { hand: best, seen: best.filter((q) => seen(q)).length } : null
}

async function keypointsPeople(recipe: Record<string, unknown>): Promise<Record<string, number[]>[] | null> {
  const r = await unwrap(http.POST('/jobs', { body: { recipe: recipe as never, stage: false } }))
  const id = r.jobs[0]?.id
  for (let i = 0; id && i < 240; i++) {
    const j = await unwrap(http.GET('/jobs/{job_id}', { params: { path: { job_id: id } } }))
    if (j.status === 'failed' || j.status === 'cancelled') return null
    if (j.status === 'done') return ((j.result as { people?: Record<string, number[]>[] } | null)?.people ?? [])
    await new Promise((res) => setTimeout(res, 500))
  }
  return null
}

/** E83 (D228): each hand of the A-pose read again by SDPose on a close crop round its points — at its size, then shrunk to 30 % when fewer
 *  than 15 points come back (a hand closed on a handle); a hand list replaced when the closer read found the hand (a point it did not see
 *  keeping the first read's), kept otherwise. Two to
 *  four short GPU jobs, one at a time through the queue. */
export async function readHandsCloser(assetId: string, pts: Points, given?: Partial<Closer> | null): Promise<{ pts: Points; read: number }> {
  const c: Closer = { ...CLOSER, ...Object.fromEntries(Object.entries(given ?? {}).filter(([k, x]) => k in CLOSER && typeof x === 'number')) }
  const next = JSON.parse(JSON.stringify(pts)) as Points
  const H = pts.canvas?.[1] ?? 1024
  let read = 0
  for (const key of ['hand_left', 'hand_right'] as const) {
    const wrist = pts.pose?.[handSide(pts, key) === 'right' ? 4 : 7]
    const box = closerBox(pts[key], wrist, H, c)
    if (!box) continue
    let got: { hand: number[][]; seen: number } | null = null
    for (const inset of [c.closer_inset, c.closer_inset2].filter((x) => x > 0)) {
      const people = await keypointsPeople({ kind: 'keypoints', asset_id: assetId, boxes: false, inset, crop: box, crop_px: c.closer_crop_px })
      const h = people ? surestHand(people) : null
      if (h && (!got || h.seen > got.seen)) got = h
      if (got && got.seen >= c.closer_enough) break
    }
    if (got && got.seen >= c.closer_accept) {                                               // a point the closer read did not see keeps the first read's (the wrist
      const was = pts[key] ?? []                                               // under the cuff, at the crop's edge: the palm is measured from it)
      next[key] = got.hand.map((q, i) => (seen(q) || !seen(was[i]) ? [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10, q[2]] : [...was[i]]))
      read++
    }
  }
  return { pts: next, read }
}

/** *From the picture*: the hand preset and curl whose 21 points — the Detailed figure in the reference's stance, seen from the front — lie
 *  nearest SDPose's hands (each hand from its wrist, by its palm, turned so the palm points the same way: D140 reads the hero, whose hands
 *  hang or rest anyhow; SDPose's `hand_left` is the picture's left, the figure's right). */
export async function handFromPicture(body: Body, pts: Points | null): Promise<{ preset: HandPreset; curl: number; err: number } | null> {
  if (!pts) return null
  const shape = (rows: number[][] | undefined, flipY: boolean): XY[] | null => {
    if (!rows || rows.length < 21 || !seen(rows[0]) || !seen(rows[9])) return null
    const dx = rows[9][0] - rows[0][0], dy = (rows[9][1] - rows[0][1]) * (flipY ? -1 : 1)
    const s = Math.hypot(dx, dy) || 1, c = dx / s, n = dy / s                // the palm turned onto +x, scaled to one
    return rows.map((r) => {
      if (!seen(r)) return [NaN, NaN] as XY
      const x = (r[0] - rows[0][0]) / s, y = ((r[1] - rows[0][1]) * (flipY ? -1 : 1)) / s
      return [x * c + y * n, -x * n + y * c] as XY
    })
  }
  const want = { r: shape(pts.hand_left, true), l: shape(pts.hand_right, true) }
  if (!want.r && !want.l) return null
  const { mannequinClone } = await import('./motion/mannequins')
  const stance = stanceOf(pts as never)
  const mat = new THREE.MeshBasicMaterial()
  let best: { preset: HandPreset; curl: number; err: number } | null = null
  for (const preset of HAND_PRESETS) for (const curl of [0.6, 1, 1.4]) {
    const fig = mannequin(mat, POSES.stand, stance, body)
    const g = new THREE.Group(); g.add(fig.root); g.updateMatrixWorld(true)
    const { root, rig } = await mannequinClone(body.figure ?? 'female', mat)
    const d = makeDetailed(root, rig, fig.joints.root.parent!, fig.joints, fig.limbs, { hands: body.hands, feet: body.feet, head: body.head, sole: body.sole, handRest: { preset, curl, spread: body.hand_rest.spread, thumb: body.hand_rest.thumb }, handShape: (body.hand_shape as HandShapes | null | undefined) ?? null })   // RG2: its own hands
    d.follow(fig.joints, null); g.updateMatrixWorld(true)
    if (!d.wholebody) return null
    let sum = 0, n = 0
    for (const [side, markers] of [['r', d.wholebody.right], ['l', d.wholebody.left]] as const) {
      const w = want[side]; if (!w) continue
      const xy = shape(markers.map((m) => { const p = m.getWorldPosition(new THREE.Vector3()); return [p.x, p.y, 1] }), false)!
      for (let k = 1; k < 21; k++) { if (Number.isNaN(w[k][0])) continue; sum += Math.hypot(xy[k][0] - w[k][0], xy[k][1] - w[k][1]); n++ }
    }
    const err = n ? sum / n : Infinity
    if (!best || err < best.err) best = { preset, curl, err }
  }
  return best
}

/** D191: the reference's points moved by hand — those the version keeps apart from SDPose's own read (`sdpose`), by more than half a pixel. */
export function movedOf(pts: Points | null): number[] {
  const sd = (pts as (Points & { sdpose?: { pose?: number[][] } }) | null)?.sdpose?.pose
  if (!pts?.pose || !sd) return []
  return pts.pose.flatMap((q, k) => (seen(q) && sd[k] && Math.hypot(q[0] - sd[k][0], q[1] - sd[k][1]) > 0.5 ? [k] : []))
}

/** Review K113: the moved points in the order they were moved (Mirror copies the side moved last) — after a refit the version's read says
 *  which are moved, in the joints' order: those moved before this session first, then this session's in its order. Mirror took the last
 *  by index after every refit (a left point beat the right one just dragged). */
export function orderMoved(was: number[], now: number[]): number[] {
  return [...now.filter((k) => !was.includes(k)), ...was.filter((k) => now.includes(k))]
}
/** Review K113: a point moved again goes last (it stayed where it first was in the order). */
export const movedLast = (was: number[], k: number): number[] => [...was.filter((x) => x !== k), k]

/** The bench's commands' state (storyCommands registers them; the view publishes what they act on). */
export const bench = {
  points: () => ui.pts, moved: () => ui.moved,
  resetPoints: (v: Profile['versions'][number]) => { const sd = ((v.body_points as Record<string, unknown> | null)?.sdpose ?? v.body_points) as Points | null; setUi({ pts: sd ? JSON.parse(JSON.stringify({ ...(v.body_points as object), ...sd })) : null, moved: [] }) },
  mirror: (): boolean => {                                                   // the side last moved onto the other, about the nose–ankles axis
    const pts = ui.pts; if (!pts || !ui.moved.length) return false
    const pairs: [number, number][] = [[2, 5], [3, 6], [4, 7], [8, 11], [9, 12], [10, 13], [14, 15], [16, 17]]
    const last = [...ui.moved].reverse().find((k) => pairs.some((pr) => pr.includes(k)))     // review K113: a nose or a neck has no side
    if (last === undefined) return false
    const from = pairs.some(([a]) => a === last) ? 0 : 1
    const ax = (pts.pose[0][0] + (pts.pose[10][0] + pts.pose[13][0]) / 2) / 2
    const next = JSON.parse(JSON.stringify(pts)) as Points
    for (const pr of pairs) { const a = pr[from], c = pr[1 - from]; if (seen(pts.pose[a])) next.pose[c] = [2 * ax - pts.pose[a][0], pts.pose[a][1], pts.pose[a][2]] }
    const copied = pairs.filter((pr) => seen(pts.pose[pr[from]])).map((pr) => pr[1 - from])
    setUi({ pts: next, moved: [...copied.filter((k) => !ui.moved.includes(k)), ...ui.moved] })   // review K113: the side copied from stays last
    return true
  },
}
