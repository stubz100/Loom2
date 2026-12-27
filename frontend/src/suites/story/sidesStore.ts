// proto04_world D277, D282: a prop's four side pictures — what World › a prop › Clay › Four sides does: each side's own slot kept on the version
// (`sides`), the framing job by the settings shown, and what a build from them needs. The model itself is made in Model; none starts another.
import { http, unwrap, type ApiError } from '../../api/client'
import type { components } from '../../api/schema'
import type { Capabilities, Profile } from '../../api/types'
import { useSession } from '../../store/session'
import type { Move } from '../generate/generateStore'
import { meshKey, storeProfile, useStory } from './storyStore'

export type PropSides = components['schemas']['PropSides']
export type FrameFields = components['schemas']['FrameFields']
export type Side = 'front' | 'left' | 'back' | 'right'
type Version = Profile['versions'][number]

/** The sides in the order they stand round the object; what each shows, seen from the front picture; the quarter turn that makes it. */
export const SIDES: readonly { id: Side; label: string; shows: string; turn: { from: Side; move: Move } | null }[] = [
  { id: 'front', label: 'Front', shows: 'square on; the model faces this way', turn: null },
  { id: 'left', label: 'Left', shows: "what is at the front picture's right", turn: { from: 'front', move: 'right90' } },
  { id: 'back', label: 'Back', shows: 'square on, from behind', turn: { from: 'left', move: 'right90' } },
  { id: 'right', label: 'Right', shows: "what is at the front picture's left", turn: { from: 'front', move: 'left90' } },
]
export const sideOf = (id: Side) => SIDES.find((s) => s.id === id)!

export const FRAME_PARAMS = ['pad', 'scale', 'cut', 'edge'] as const
export const pictureOf = (v: Pick<Version, 'sides'> | undefined, side: Side) => v?.sides?.[side] ?? null
/** The sides with a picture, by side. */
export const picturesOf = (v: Pick<Version, 'sides'> | undefined): Partial<Record<Side, string>> =>
  Object.fromEntries(SIDES.flatMap((s) => { const p = pictureOf(v, s.id); return p ? [[s.id, p.asset_id]] : [] }))

/** Why no model can be built from the sides yet, null when one can (a picture that is not square is said by the server). */
export function sidesWhy(v: Pick<Version, 'sides'> | undefined): string | null {
  const got = picturesOf(v)
  return !got.front ? 'pick the front picture first, in Four sides' : Object.keys(got).length < 2 ? 'pick at least one other side, in Four sides' : null
}

interface MeshTile { id: string; label: string; short?: string; sides?: boolean; side_seconds?: number | null; seconds?: number | null; health?: string; missing?: string[] }
export const meshTiles = (caps: Capabilities | null | undefined): MeshTile[] => ((caps?.mesh?.models ?? []) as unknown as MeshTile[])
/** The model that builds from sides, when this build has one. */
export const sidesModel = (caps: Capabilities | null | undefined): MeshTile | null => meshTiles(caps).find((m) => m.sides) ?? null
/** The seconds a build from this many sides takes. */
export const sidesSeconds = (m: MeshTile, sides: number): number | null => (m.seconds ? m.seconds - (4 - Math.max(2, sides)) * (m.side_seconds ?? 0) : null)
/** The model of the next run is the one that reads sides: the form's draft, else what the version keeps. */
export function builtFromSides(caps: Capabilities | null | undefined, pid: string, v: Pick<Version, 'id' | 'mesh'>): boolean {
  const id = (useStory.getState().meshDraft[meshKey(pid, v.id)] ?? v.mesh)?.model_id
  return !!id && meshTiles(caps).some((m) => m.id === id && m.sides)
}

/** This version's framing job, while it runs. */
export const framing = (jobs: ReturnType<typeof useSession.getState>['jobs'], pid: string, vid: string): boolean =>
  Object.values(jobs).some((j) => j.origin?.surface === 'prop_sides' && j.origin.ref === pid && (j.origin.payload as { version?: string } | null)?.version === vid && !['done', 'failed', 'cancelled'].includes(j.status))

const URL = '/story/profiles/{pid}/versions/{vid}/sides' as const
const fault = (what: string, e: unknown) => useSession.getState().toast(`${what}: ${(e as ApiError).detail ?? e}`, 'error')
const here = () => { const s = useStory.getState(), p = s.profile(), v = s.version(); return p?.cls === 'prop' && v ? { p, v } : null }

let chain: Promise<unknown> = Promise.resolve()
function inTurn(what: string, work: () => Promise<void>): Promise<boolean> {
  const run = chain.then(async () => { try { await work(); return true } catch (e) { fault(what, e); return false } })
  chain = run
  return run
}
export const putSide = (pid: string, vid: string, side: Side, assetId: string | null): Promise<boolean> =>
  inTurn(`The ${side} picture`, async () => { storeProfile(await unwrap(http.PUT(URL, { params: { path: { pid, vid } }, body: { [side]: assetId } }))) })
/** One framing setting, written over the settings as they are when its turn comes. */
export const putFraming = (pid: string, vid: string, patch: Partial<FrameFields>, defaults: FrameFields): Promise<boolean> => inTurn('The framing', async () => {
  const cur = useStory.getState().profiles.find((x) => x.id === pid)?.versions.find((x) => x.id === vid)?.sides?.framing ?? defaults
  storeProfile(await unwrap(http.PUT(URL, { params: { path: { pid, vid } }, body: { framing: { ...cur, ...patch } } })))
})

export async function frameSides(): Promise<void> {
  const at = here(); if (!at) return
  await chain                                                                // the setting just typed is written first: what is shown is what runs
  try {
    await unwrap(http.POST(`${URL}/frame`, { params: { path: { pid: at.p.id, vid: at.v.id } }, body: { only: [] } }))
    useSession.getState().toast('Cutting the pictures out and framing them alike — each takes its place when it lands', 'info')
  } catch (e) { fault('The framing', e) }
}

/** The next build's model set to the one that reads sides, in Model: nothing is queued. */
export async function toModel(): Promise<void> {
  const at = here(), caps = useSession.getState().capabilities, m = sidesModel(caps); if (!at || !m) return
  const [{ meshDefaults }, { useWorld }] = await Promise.all([import('./MeshRunForm'), import('../../ui2/world/worldStore')])
  const st = useStory.getState(), cur = st.meshDraft[meshKey(at.p.id, at.v.id)] ?? { ...meshDefaults(caps?.params?.image_to_mesh), ...(at.v.mesh ?? {}) }
  st.setMeshDraft(at.p.id, at.v.id, { ...cur, model_id: m.id })
  useWorld.getState().setClayTab('build')
}

/** Make on this side's framing (the front beside it as a reference); the run is Make's. */
export async function sideInMake(side: Side): Promise<void> {
  const at = here(); if (!at) return
  const [{ useWorld }, { frameReference }, { enterMake }, { navigate }] = await Promise.all([import('../../ui2/world/worldStore'), import('../../ui2/world/refFraming'), import('../../ui2/world/make'), import('../../frame/router')])
  useWorld.getState().setMode('make')
  navigate({ suite: 'generate' })
  enterMake('prop', at.p.id, at.v.id)                                       // first: opening Make for another entity clears its framing
  if (!frameReference('prop', `side_${side}`)) useSession.getState().toast('This build has no sentence for it', 'error')
}

/** New angle's sheet with the picture this side is a quarter turn from; its pictures land among the prop's candidates. */
export async function turnSide(side: Side): Promise<void> {
  const at = here(), turn = sideOf(side).turn, from = turn && pictureOf(at?.v, turn.from); if (!at || !turn || !from) return
  const gid = await useStory.getState().ensureCandidates(at.p.id, at.v.id); if (!gid) return
  const { useGenerate } = await import('../generate/generateStore')
  useGenerate.getState().setAngle({ asset_id: from.asset_id, move: turn.move })
  useGenerate.setState({ angleOpen: true, angleOrigin: { suite: 'story', surface: 'anim_ref', ref: at.p.id, payload: { version: at.v.id, side: `side_${side}`, group_id: gid } } })
}
