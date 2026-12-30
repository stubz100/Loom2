// proto05 wave 2, step 2g (D295): the picked keyframes made again in a look, as whole pictures. Each new one stands beside the old one until
// the author takes it. The settings are the author's, kept over what the server declares (`/capabilities.params.look_redo`); LookRedoForm.tsx
// draws them, and only its button starts a run.
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { http, unwrap, type ApiError } from '../api/client'
import type { components } from '../api/schema'
import type { Job } from '../api/types'
import { declaredDefaults } from '../frame/params'
import { useSession } from '../store/session'
import { keyframes } from './actions'
import { keyframeOf, numberOf, useBoard } from './boardStore'
import { lookOf, lookShown, ofKeyframe, placeOf, useLooks } from './looks'
import { kept } from './redo'
import { useStudio } from './studioStore'
import { useWall } from './wallStore'

type S = components['schemas']
export type LookRedoSettings = Required<S['LookRedo']>
export type LookPlan = S['LookRedoPlan']
export type NewOne = S['LookRedone']
type Body = S['LookRedoBody']

interface LookRedoState {
  mine: Partial<LookRedoSettings>                          // what the author set; the rest is as declared
  look: string | null                                      // on the board: this look for all of them; null: each in the one it has
  plan: LookPlan | null
  error: string | null
  busy: boolean
}
export const useLookRedo = create<LookRedoState>()(persist(() => ({ mine: {}, look: null, plan: null, error: null, busy: false }) as LookRedoState,
  { name: 'loom2.studio.lookRedo', partialize: (s) => ({ mine: s.mine }) as never }))

const toast = useSession.getState().toast
const params = () => useSession.getState().capabilities?.params?.look_redo
export const lookRedoSettings = (): LookRedoSettings => ({ ...declaredDefaults<LookRedoSettings>(params()), ...useLookRedo.getState().mine })
export function setLookRedo(p: Partial<LookRedoSettings>): void { useLookRedo.setState({ mine: kept({ ...useLookRedo.getState().mine, ...p }, declaredDefaults<LookRedoSettings>(params())) }) }

/** The look on the Cast's screen, else the one picked in the form; null: as each keyframe has it. */
export const redoLook = (): string | null => { const s = lookShown()?.id ?? useLookRedo.getState().look; return s && lookOf(s) ? s : null }
export function asked(): Body | null {
  const picked = new Set(keyframes()), ids = (useBoard.getState().view?.board.order ?? []).filter((k) => picked.has(k)), w = useWall.getState()
  return ids.length ? { keyframes: ids, look: redoLook(), group_id: w.pile ?? w.home ?? null, settings: lookRedoSettings() } : null
}

let asks = 0
export async function plan(): Promise<void> {
  const body = asked(), n = ++asks
  if (!body) { useLookRedo.setState({ plan: null, error: null }); return }
  try { const p = await unwrap(http.POST('/looks/redo/plan', { body })); if (n === asks) useLookRedo.setState({ plan: p, error: null }) }
  catch (e) { if (n === asks) useLookRedo.setState({ plan: null, error: (e as ApiError).detail ?? String(e) }) }
}
export function openLookRedo(): void { const s = useStudio.getState(); useLookRedo.setState({ plan: null, error: null }); s.set({ beside: s.beside === 'lookRedo' ? null : 'lookRedo', making: 'new' }) }

/** The run the form describes: only its button starts it. */
export async function lookRedo(): Promise<void> {
  if (useLookRedo.getState().busy) return
  useLookRedo.setState({ busy: true })
  try {
    await useLooks.getState().flush(); await useBoard.getState().flush()                                  // words still under the author's hands go along
    const body = asked()
    if (!body) return
    const r = await unwrap(http.POST('/looks/redo', { body })), n = new Set(r.jobs.map((j) => j.origin?.ref)).size
    toast(`${n === 1 ? 'One keyframe is' : `${n} keyframes are`} being made again`, 'info')
    void useSession.getState().refreshAll()
  } catch (e) { toast(`Not started: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error') } finally { useLookRedo.setState({ busy: false }) }
}

const LIVE = ['queued', 'running']
/** What is being done to a keyframe's look now, in words, or null. */
export function madeAgain(jobs: Record<string, Job>, kid: string): string | null {
  const live = Object.values(jobs).filter((j) => LIVE.includes(j.status) && j.origin?.surface === 'look-redo' && j.origin.ref === kid)
  return live.length ? `${live.some((j) => j.status === 'running') ? 'being made again' : 'waits to be made again'}${live.length > 1 ? ` · ${live.length}` : ''}` : null
}

// ---- the new pictures ------------------------------------------------------------------------------------------------------------------------
/** The new pictures onto the board, each in its keyframe; one that was made in another look than its keyframe has gives it that look. */
export async function takeRedone(news: { keyframe: string; one: NewOne }[]): Promise<void> {
  const board = useBoard.getState(), was: { id: string; picture: string; look: string | null }[] = [], view = useLooks.getState().view
  for (const { keyframe, one } of news) {
    const k = keyframeOf(keyframe)
    if (!k) continue
    was.push({ id: k.id, picture: k.picture, look: k.look })
    void board.change(k.id, { picture: one.picture, ...(one.look && lookOf(one.look) && ofKeyframe(k)?.id !== one.look ? { look: one.look === view?.board ? null : one.look } : {}) })
  }
  if (!was.length) return
  await board.flush(); await useLooks.getState().load()
  const back = async () => { for (const k of was) void board.change(k.id, { picture: k.picture, look: k.look }); await board.flush(); await useLooks.getState().load() }
  toast(was.length === 1 ? `Keyframe ${numberOf(was[0].id)} shows the new one` : `${was.length} keyframes show the new ones`, 'success', { label: 'Undo', run: () => void back() })
}
/** Not this one: it stays among the sketches, and is no longer offered. */
export async function passOver(kid: string, one: NewOne): Promise<void> {
  const k = keyframeOf(kid)
  if (k) await useBoard.getState().change(kid, { passed: [...new Set([...k.passed, one.picture])] }, true)
  await useLooks.getState().load()
}
/** The newest new picture of each of these keyframes. */
export const newestOf = (kids: string[]): { keyframe: string; one: NewOne }[] => kids.flatMap((k) => { const one = placeOf(k)?.redone[0]; return one ? [{ keyframe: k, one }] : [] })
