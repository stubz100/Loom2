// proto04_world D277, D279: a place all round — what World › a place › Clay › All round does: its record kept on the version (`pano`), each
// step's job by the settings shown, the picture turned and the surface stood (no GPU). Every step is the author's own; none starts another.
import { create } from 'zustand'
import { http, unwrap, type ApiError } from '../../api/client'
import type { components } from '../../api/schema'
import type { Capabilities, Profile, StageObject } from '../../api/types'
import { plainly, say as inWords } from '../../frame/say'
import { useSession } from '../../store/session'
import { storeProfile, useStory } from './storyStore'

export type PlacePano = components['schemas']['PlacePano']
export type PanoRun = components['schemas']['PanoRun-Output']
export type PanoStep = 'words' | 'around' | 'seam' | 'sky'
export type PanoJob = PanoStep | 'depth' | 'lens'
type Version = Profile['versions'][number]

interface PanoCaps { models: { id: string; seconds: number | null }[]; default_model: Partial<Record<PanoStep, string>>; defaults: PlacePano; depth_model: { id: string; label: string; short: string; hint?: string | null } | null }
export const panoCaps = (caps: Capabilities | null | undefined): PanoCaps | null => {
  const c = caps?.panorama as PanoCaps | undefined
  return c?.models?.length ? c : null
}

/** The version's record, the defaults when it has none yet. */
export const panoOf = (v: Pick<Version, 'pano'> | undefined, caps: Capabilities | null | undefined): PlacePano | null => (v?.pano as PlacePano | null | undefined) ?? panoCaps(caps)?.defaults ?? null

/** What the centre shows: the picture (dragged round: `heading` is what stands in its middle) or the place standing in 3D. */
export const useRound = create<{ view: 'picture' | 'look'; heading: number }>()(() => ({ view: 'picture', heading: 0 }))

/** Degrees kept in −180 … 180, in tenths. */
export function wrap(deg: number): number {
  const x = Math.round((((deg + 180) % 360 + 360) % 360 - 180) * 10) / 10
  return x === 0 ? 0 : x                                                     // never −0
}

/** Where the strip's background starts, in px, so that `heading` stands in the middle of a `w` px wide view of a `strip` px long panorama. */
export const stripAt = (heading: number, w: number, strip: number): number => w / 2 - (heading / 360 + 0.5) * strip

/** A picture that can be one all round: twice as wide as high. */
export const allRound = (a: { w?: number | null; h?: number | null; kind?: string }): boolean => a.kind === 'image' && !!a.w && !!a.h && Math.abs(a.w / a.h - 2) <= 0.06

const SURFACES = { panorama: true, panorama_depth: true, panorama_lens: true } as Record<string, boolean>
/** The step of this version's panorama jobs still on their way. */
export function roundBusy(jobs: ReturnType<typeof useSession.getState>['jobs'], pid: string, vid: string): PanoJob[] {
  return Object.values(jobs).filter((j) => SURFACES[j.origin?.surface ?? ''] && j.origin?.ref === pid && !['done', 'failed', 'cancelled'].includes(j.status))
    .map((j) => ({ s: j.origin!.surface, p: j.origin!.payload as { version?: string; step?: PanoStep } | null })).filter((x) => x.p?.version === vid)
    .map((x) => (x.s === 'panorama_depth' ? 'depth' : x.s === 'panorama_lens' ? 'lens' : x.p?.step ?? 'words'))
}

const here = (): { pid: string; vid: string; v: Version } | null => {
  const s = useStory.getState(), p = s.profile(), v = s.version()
  return p?.cls === 'place' && v ? { pid: p.id, vid: v.id, v } : null
}
const say = (t: string, kind: 'info' | 'error' = 'info') => useSession.getState().toast(t, kind)
const fault = (what: string, e: unknown) => say(`${what}: ${(e as ApiError).detail ?? e}`, 'error')
const URL = '/story/profiles/{pid}/versions/{vid}/panorama' as const

let chain: Promise<unknown> = Promise.resolve()
/** What is being written has landed: the settings shown are the ones kept. */
export const settled = (): Promise<unknown> => chain
/** Settings and picks written one after another; only what is named changes (a landing between two edits stays). */
export function patchPano(pid: string, vid: string, body: components['schemas']['PanoPatch']): Promise<boolean> {
  const run = chain.then(async () => {
    try { storeProfile(await unwrap(http.PUT(URL, { params: { path: { pid, vid } }, body }))); return true }
    catch (e) { fault('The panorama', e); return false }
  })
  chain = run.catch(() => false)
  return run
}
/** One step's setting — written over the step as it is when its turn comes. */
export function patchStep(pid: string, vid: string, step: PanoStep | 'depth' | 'stand', patch: Record<string, unknown>): Promise<boolean> {
  const run = chain.then(async () => {
    const v = useStory.getState().profiles.find((x) => x.id === pid)?.versions.find((x) => x.id === vid)
    const cur = panoOf(v, useSession.getState().capabilities)
    if (!cur) return false
    try { storeProfile(await unwrap(http.PUT(URL, { params: { path: { pid, vid } }, body: { [step]: { ...cur[step], ...patch } } as never }))); return true }
    catch (e) { fault('The setting', e); return false }
  })
  chain = run.catch(() => false)
  return run
}

const SAID: Record<PanoJob, string> = { words: 'Making the picture all round from words', around: 'Painting round the photograph', seam: 'Painting the band again', sky: 'Painting the sky', depth: "Reading the picture's depth", lens: "Reading the photograph's lens" }
export async function runRound(step: PanoJob): Promise<void> {
  const at = here(); if (!at) return
  await chain                                                                // the setting just typed is written first: what is shown is what runs
  try {
    await unwrap(http.POST(`${URL}/run`, { params: { path: { pid: at.pid, vid: at.vid } }, body: { step } }))
    if (!plainly()) say(`${SAID[step]} — it lands here`)
  } catch (e) { fault(SAID[step], e) }
}
export async function turnRound(): Promise<void> {
  const at = here(); if (!at) return
  try {
    storeProfile(await unwrap(http.POST(`${URL}/turn`, { params: { path: { pid: at.pid, vid: at.vid } }, body: { heading_deg: useRound.getState().heading } })))
    useRound.setState({ heading: 0 })
  } catch (e) { fault('Turning it', e) }
}
export async function standRound(): Promise<void> {
  const at = here(); if (!at) return
  await chain
  try {
    storeProfile(await unwrap(http.POST(`${URL}/stand`, { params: { path: { pid: at.pid, vid: at.vid } } })))
    useRound.setState({ view: 'look' })
  } catch (e) { fault('Standing it', e) }
}
/** D281: the place's sky among its pieces. */
export const skyOf = (v: Pick<Version, 'pieces'> | undefined): StageObject | undefined => (v?.pieces as StageObject[] | undefined)?.find((o) => !!o.sky)
export type Made = { origin?: { payload?: unknown } | null }
/** Made as a sky: Make's sky framing, or the Sky part's picture all round. */
export const isSkyPicture = (a: Made): boolean => { const o = a.origin?.payload as { side?: string; step?: string } | null | undefined; return o?.side === 'sky' || o?.step === 'sky' }
/** The sky's picture as All round's: its band painted again, turned, edited there. */
export async function skyToRound(): Promise<boolean> {
  const at = here(), id = panoOf(at?.v, useSession.getState().capabilities)?.sky_asset_id
  if (!at || !id || !(await patchPano(at.pid, at.vid, { picture_asset_id: id }))) return false
  useRound.setState({ view: 'picture', heading: 180 })
  return true
}
/** The band taken where the picture is dragged to. */
export const bandHere = (): void => { const at = here(); if (at) void patchStep(at.pid, at.vid, 'seam', { band_at_deg: useRound.getState().heading }) }

/** Why a step cannot run now (its button's tooltip); null when it can. */
export function whyNot(step: PanoJob | 'turn' | 'stand' | 'edit', v: Version | undefined, caps: Capabilities | null | undefined, busy: readonly PanoJob[]): string | null {
  const pano = panoOf(v, caps)
  if (!v || !pano) return 'no model in this build makes a picture all round'
  if (v.state !== 'open' && step !== 'edit') return inWords('the version is final — make a new version to change it', 'the look of this version is fixed — make a new version')
  if (step === 'stand') return pano.relief_asset_id ? null : 'read the depth first'
  if (step === 'sky') { if (!pano.sky.prompt_text.trim()) return 'write what the sky is like first' }
  else if (step === 'around' || step === 'lens') { if (!pano.photo_asset_id) return 'pick a photograph first' }
  else if (step !== 'words' && !pano.picture_asset_id) return 'make a picture all round first, or pick one'
  if (step === 'around' && pano.around.lens_deg == null) return "the photograph's lens is not known: type it, or read it"
  if (step !== 'turn' && step !== 'edit' && busy.includes(step)) return 'it is on its way'
  return null
}
