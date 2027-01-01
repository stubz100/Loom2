// S3 (D316, D317, .docs/proto05/20): what the Skeleton part of somebody's clay does with the joints in their 3D body — read from it, pulled by
// hand, made alike on both sides, put back, begun from the sizes, taken out — and how its two views stand. Every change is kept at once, one
// after another, with a way back; the joints stand on the body, so whoever is shown in a clay stands on them too.
import { create } from 'zustand'
import { http, unwrap, type ApiError } from '../api/client'
import type { components } from '../api/schema'
import type { Profile } from '../api/types'
import { paramDefaults } from '../frame/params'
import { useSession } from '../store/session'
import { DEFAULT_BODY, type Body } from '../suites/stage/body'
import type { ModelSkeleton } from '../suites/stage/modelSkeleton'
import { stanceOf } from '../suites/stage/proxy'
import { storeProfile, useStory } from '../suites/story/storyStore'
import { clayed } from './memberClay'
import { framed, fromSizes, goesWith, otherSide, partOfPoint, pulled, seenFrom, whole, type Framing, type Joints, type Look } from './modelJoints'

type Version = Profile['versions'][number]
export type SkeletonHow = NonNullable<Version['skeleton_how']>
export type SkeletonPart = 'joints' | 'picture' | 'surface'
export const skeletonOf = (v: Pick<Version, 'body'> | null | undefined): ModelSkeleton | null => (v?.body as Body | null | undefined)?.skeleton ?? null

interface SkeletonUi {
  of: string                                                                     // whose: another one begins anew
  part: SkeletonPart | null                                                      // null: the joints when there is a body, the picture before
  wide: number                                                                   // how wide a view is for its height
  moved: boolean                                                                 // the views were moved by hand since a part was framed
  frame: Framing; look: Look                                                     // what both views show, and the side the second is seen from
  sel: string | null; along: boolean                                             // the joint picked; pulling it takes along what hangs on it
  behind: boolean; colours: boolean; bend: string                                // the picture behind the first view; the model's own colours; bent to see ('': as it stands)
  draft: Joints | null                                                           // what is being pulled, before it is kept
  back: ModelSkeleton[]; forth: ModelSkeleton[]
}
const NEW = { part: null, moved: false, frame: 'whole', look: { at: [0, 0.5, 0], span: 1.12, yaw: 90, pitch: 0 }, sel: null, along: false, bend: '', draft: null, back: [], forth: [] } as const
export const useSkeleton = create<SkeletonUi>()(() => ({ ...NEW, of: '', wide: 0.6, behind: false, colours: true, look: { ...NEW.look, at: [0, 0.5, 0] }, back: [], forth: [] }))
const ui = () => useSkeleton.getState()
export const setSkeletonUi = (x: Partial<SkeletonUi>) => useSkeleton.setState(x)
/** Whose joints, in which 3D body: in another one nothing that was taken back belongs. */
export const keyOf = (pid: string, v: Pick<Version, 'id' | 'shell_asset_id'>): string => `${pid}/${v.id}/${v.shell_asset_id ?? ''}`
export function beginWith(key: string): void { if (ui().of !== key) useSkeleton.setState((s) => ({ ...NEW, part: s.of.startsWith(key.slice(0, key.lastIndexOf('/') + 1)) ? s.part : null, look: { ...NEW.look, at: [0, 0.5, 0] }, back: [], forth: [], of: key })) }
/** A reading has landed: how they stood before it is one step back. */
export const wasRead = (before: ModelSkeleton | null): void => { if (before) useSkeleton.setState((s) => ({ back: [...s.back, before].slice(-60), forth: [] })) }
export type SkeletonRead = { of?: string; at?: string; joints?: Joints; off_cm?: Record<string, number>; sides?: Record<string, number>; lost?: string[] } | null
export const readOf = (v: Pick<Version, 'skeleton_read'>): SkeletonRead => (v.skeleton_read ?? null) as SkeletonRead
/** Which of the three shows: the joints where there is a 3D body, the picture with its points before. */
export const skeletonPart = (v: Pick<Version, 'shell_asset_id' | 'body_points'>, part: SkeletonPart | null): SkeletonPart => (!v.shell_asset_id ? 'picture' : part === 'picture' && !v.body_points ? 'joints' : part ?? 'joints')
export const pickJoint = (name: string | null) => setSkeletonUi({ sel: name, along: !!name && goesWith(name) })
const facing = (f: Framing): Partial<Look> => (seenFrom(f) !== seenFrom(ui().frame) ? { yaw: seenFrom(f), pitch: 0 } : {})
export function frameJoints(f: Framing, joints: Joints | null): void { setSkeletonUi({ frame: f, moved: false, look: { ...ui().look, ...facing(f), ...framed(f, joints, ui().wide) } }) }
/** Bent, what was in view is in view again: all of it with an arm that went up, or the hand where it hangs now. */
export function frameBent(joints: Joints): void { const { frame, moved, look, wide } = ui(); if (!moved) setSkeletonUi({ look: { ...look, ...(frame === 'whole' ? whole(joints, wide) : framed(frame, joints, wide)) } }) }
/** The joint picked where both views show it, as close as they are or closer. */
export function showJoint(name: string, joints: Joints): void {
  const part = partOfPoint(name), hand = part === 'r_hand' || part === 'l_hand', f: Framing = hand ? part : ui().frame === 'r_hand' || ui().frame === 'l_hand' ? 'whole' : ui().frame; pickJoint(name)
  setSkeletonUi({ frame: f, moved: true, look: { ...ui().look, ...facing(f), at: joints[name].slice(0, 3) as Look['at'], span: Math.min(ui().look.span, hand ? 0.24 : 0.6) } })
}

/** The one shown in the Cast, when it is somebody. */
export const somebody = (): { p: Profile; v: Version } | null => { const c = clayed(); return c?.p.cls === 'character' ? c : null }
const fault = (what: string, e: unknown) => useSession.getState().toast(`${what}: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error')
let chain: Promise<unknown> = Promise.resolve()
function inTurn(what: string, work: () => Promise<void>): Promise<boolean> {
  const run = chain.then(async () => { try { await work(); return true } catch (e) { fault(what, e); return false } })
  chain = run
  return run
}
const URL = '/story/profiles/{pid}/versions/{vid}/skeleton' as const
type Change = components['schemas']['SkeletonChange']
/** `way`: a change that is done ('new'), or a step back or forth to how it stood. */
function change(what: string, make: (now: ModelSkeleton | null) => Partial<Change> | null, way: 'new' | 'back' | 'forth' = 'new'): Promise<boolean> {
  const at = somebody(); if (!at) return Promise.resolve(false)
  const path = { pid: at.p.id, vid: at.v.id }, key = keyOf(at.p.id, at.v)
  return inTurn(what, async () => {
    const now = skeletonOf(useStory.getState().profiles.find((x) => x.id === path.pid)?.versions.find((x) => x.id === path.vid)), body = make(now)
    if (!body) return
    try { storeProfile(await unwrap(http.PUT(URL, { params: { path }, body: body as Change }))) } finally { if (ui().of === key) setSkeletonUi({ draft: null }) }
    if (ui().of !== key || !now || (now.of && now.of !== at.v.shell_asset_id)) return
    const { back, forth } = ui()
    useSkeleton.setState(way === 'new' ? { back: [...back, now].slice(-60), forth: [] } : way === 'back' ? { back: back.slice(0, -1), forth: [...forth, now] } : { back: [...back, now], forth: forth.slice(0, -1) })
  })
}
export const moveJoints = (move: Joints) => change('The joint', () => (Object.keys(move).length ? { move } : null))
export const pullJoint = (name: string, by: [number, number, number], along = ui().along) => change('The joint', (now) => (now?.joints[name] ? { move: pulled(now.joints, name, by, along) } : null))
/** Back where the reading had them; none named: every joint set by hand. */
export const asRead = (names: string[]) => change('Back as read', () => ({ back: names }))
export const alike = (name: string) => change('The other side', (now) => (now ? { move: otherSide(now.joints, name) } : null))
export const stepSkeleton = (way: 'back' | 'forth') => { const to = ui()[way].at(-1); return to ? change(way === 'back' ? 'Undo' : 'Redo', () => ({ start: to as never }), way) : Promise.resolve(false) }
export function beginFromSizes(): Promise<boolean> {
  const at = somebody(); if (!at) return Promise.resolve(false)
  const s = fromSizes({ ...DEFAULT_BODY, ...(at.v.body as Body | null) }, (stanceOf(at.v.body_points as never) ?? null) as never)
  return change('The skeleton', () => ({ start: s as never }))
}
export const skeletonOut = () => { const at = somebody(); return !at ? Promise.resolve(false) : inTurn('The skeleton', async () => {
  const was = skeletonOf(somebody()?.v)
  storeProfile(await unwrap(http.DELETE(URL, { params: { path: { pid: at.p.id, vid: at.v.id } } })))
  setSkeletonUi({ sel: null, bend: '', draft: null })
  if (was) useSession.getState().toast('The skeleton is taken out', 'info', { label: 'Undo', run: () => void change('The skeleton', () => ({ start: was as never })) })
}) }

// ---- how it is read --------------------------------------------------------------------------------------------------------------------------------
/** The rows of the form, in its order; the rest stands behind *more*. */
export const HOW_PARAMS = ['around', 'upper', 'near_hands', 'hands', 'hand_view_cm', 'px', 'upper_shows', 'upper_from', 'lift', 'sure', 'body_cm', 'hand_cm', 'at_once', 'over_hand'] as const
/** What the next reading runs with: what the version keeps, else what is set from the start. */
export function skeletonHow(v: Pick<Version, 'skeleton_how'> | null | undefined): SkeletonHow {
  const caps = useSession.getState().capabilities, params = caps?.params?.skeleton
  return { ...(paramDefaults(params, HOW_PARAMS) as unknown as SkeletonHow), model_id: ((caps?.keypoints ?? null) as { model_id?: string | null } | null)?.model_id ?? '', after_model: true, ...(v?.skeleton_how ?? {}) }
}
export const setSkeletonHow = (pid: string, vid: string, patch: Partial<SkeletonHow>) => inTurn('The settings', async () => {
  const v = useStory.getState().profiles.find((x) => x.id === pid)?.versions.find((x) => x.id === vid)
  storeProfile(await unwrap(http.PUT('/story/profiles/{pid}/versions/{vid}/skeleton-settings', { params: { path: { pid, vid } }, body: { ...skeletonHow(v), ...patch } as never })))
})
export async function readSkeleton(step: 'body' | 'hands'): Promise<void> {
  const at = somebody(); if (!at) return
  await chain                                                                    // the setting just typed is written first: what is shown is what runs
  try { await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/skeleton/read', { params: { path: { pid: at.p.id, vid: at.v.id }, query: { step } } } as never)) } catch (e) { fault('The reading', e) }
}
