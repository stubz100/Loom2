// proto05 wave 2, step 2e (D295): somebody made again inside their outline, from their basis — in the keyframes picked side by side, where each
// new picture stands beside the old one until the author takes it, or in the open picture, where it is a layer. And their outline looked
// for in the keyframes. The settings are the author's, kept over what the server declares (`/capabilities.params`); RedoForm.tsx draws them.
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { http, unwrap, type ApiError } from '../api/client'
import type { components } from '../api/schema'
import type { Job } from '../api/types'
import { declaredDefaults } from '../frame/params'
import { useSession } from '../store/session'
import { useEditor } from '../suites/edit/editorStore'
import { keyframeOf, numberOf, useBoard } from './boardStore'
import { memberOf, pickedPlaces, shown, useCast, whereIs, type Member, type Place, type Redone } from './castStore'
import { sent, usePick } from './pick'
import { useStudio } from './studioStore'
import { useWall } from './wallStore'

type S = components['schemas']
export type RedoSettings = Required<S['CastRedo']>
export type FindSettings = Required<S['CastFind']>
export type RedoPlan = S['RedoPlan']
type Body = S['RedoBody']

interface RedoState {
  redo: Partial<RedoSettings>                              // what the author set; the rest is as declared
  find: Partial<FindSettings>
  form: 'redo' | 'find' | null                             // which form stands at the Cast's right
  version: string | null                                   // in the picked keyframes: this version for all of them; null: as each asks
  without: string[]                                        // basis pictures left out this time
  plan: RedoPlan | null                                    // what a run would do now
  error: string | null
  busy: boolean
}
export const useRedo = create<RedoState>()(persist(() => ({ redo: {}, find: {}, form: null, version: null, without: [], plan: null, error: null, busy: false }) as RedoState,
  { name: 'loom2.studio.redo', partialize: (s) => ({ redo: s.redo, find: s.find }) as never }))

const toast = useSession.getState().toast
const failed = (what: string, e: unknown) => toast(`${what}: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error')
const params = () => useSession.getState().capabilities?.params
export const redoSettings = (): RedoSettings => ({ ...declaredDefaults<RedoSettings>(params()?.cast_redo), ...useRedo.getState().redo })
export const findSettings = (): FindSettings => ({ ...declaredDefaults<FindSettings>(params()?.cast_find), ...useRedo.getState().find })
/** A setting; one that is as declared again is not kept. */
export function setRedo(p: Partial<RedoSettings>): void { useRedo.setState({ redo: kept({ ...useRedo.getState().redo, ...p }, declaredDefaults<RedoSettings>(params()?.cast_redo)) }) }
export function setFind(p: Partial<FindSettings>): void { useRedo.setState({ find: kept({ ...useRedo.getState().find, ...p }, declaredDefaults<FindSettings>(params()?.cast_find)) }) }
export function kept<T extends object>(now: Partial<T>, declared: T): Partial<T> {
  return Object.fromEntries(Object.entries(now).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(declared[k as keyof T]))) as Partial<T>
}

// ---- whom, and where -------------------------------------------------------------------------------------------------------------------------
/** Whom the form is about: `here` in the open picture, else in the keyframes picked side by side. */
export interface Target { m: Member; version: string | null; here: boolean; at: Place[] }
export function target(): Target | null {
  if (useStudio.getState().view === 'picture') { const a = usePick.getState().again, m = memberOf(a?.member); return a && m ? { m, version: a.version, here: true, at: [] } : null }
  const s = shown()
  return s && useStudio.getState().view === 'cast' ? { m: s.m, version: useRedo.getState().version, here: false, at: pickedPlaces() } : null
}
/** What is asked of the server; null while there is nothing to ask. */
export function asked(t: Target | null = target()): Body | null {
  const s = useRedo.getState(), w = useWall.getState()
  if (!t || (!t.here && !t.at.length)) return null
  const own = { member: t.m.id, version: t.version, without: s.without, settings: redoSettings(), find: findSettings() }
  if (t.here) { const doc = useEditor.getState().doc?.id, picture = useStudio.getState().opened?.picture; return doc && picture ? { ...own, document_id: doc, picture, keyframes: [], group_id: null } : null }
  return { ...own, document_id: null, picture: null, keyframes: [...new Set(t.at.map((p) => p.keyframe))], group_id: w.pile ?? w.home ?? null }
}
/** Where somebody's outline would be looked for: the picked keyframes, else those where nobody has said where they are. */
export function lookIn(): Place[] { const s = shown(), picked = pickedPlaces(); return picked.length ? picked : s ? whereIs(s.m.id).filter((p) => !p.who.box) : [] }

let asks = 0
/** What a run would do, asked again after every change; an older answer is not taken. */
export async function plan(): Promise<void> {
  const body = asked(), n = ++asks
  if (!body) { useRedo.setState({ plan: null, error: null }); return }
  try { const p = await unwrap(http.POST('/cast/redo/plan', { body })); if (n === asks) useRedo.setState({ plan: p, error: null }) }
  catch (e) { if (n === asks) useRedo.setState({ plan: null, error: (e as ApiError).detail ?? String(e) }) }
}

/** The form at the Cast's right; the same one again closes it. */
export function openForm(form: 'redo' | 'find' | null): void { if (form) useStudio.getState().set({ beside: null }); useRedo.setState({ form: useRedo.getState().form === form ? null : form, plan: null, error: null }) }

// ---- the runs --------------------------------------------------------------------------------------------------------------------------------
const keyframes = (n: number) => (n === 1 ? 'one keyframe' : `${n} keyframes`)
/** The run the form describes: only its button starts it. */
export async function redo(): Promise<void> {
  if (useRedo.getState().busy) return
  useRedo.setState({ busy: true })
  try {
    await useCast.getState().flush(); await useBoard.getState().flush()                                   // words still under the author's hands go along
    const t = target()
    if (!t || (t.here && !(await sent()))) return
    const body = asked(t)
    if (!body) return
    const r = await unwrap(http.POST('/cast/redo', { body }))
    if (t.here) { useEditor.getState().awaitAi(r.jobs); toast(`${t.m.name} is being made there — it comes as a layer`, 'info') }
    else toast(`${t.m.name} is being made again in ${keyframes(new Set(r.jobs.map((j) => j.origin?.ref)).size)}`, 'info')
    void useSession.getState().refreshAll()
  } catch (e) { failed('Not started', e) } finally { useRedo.setState({ busy: false }) }
}
export async function find(): Promise<void> {
  const s = shown(), at = lookIn()
  if (!s || !at.length || useRedo.getState().busy) return
  useRedo.setState({ busy: true })
  try {
    await unwrap(http.POST('/cast/find', { body: { member: s.m.id, keyframes: [...new Set(at.map((p) => p.keyframe))], settings: findSettings() } }))
    void useSession.getState().refreshAll()
  } catch (e) { failed('Not looked for', e) } finally { useRedo.setState({ busy: false }) }
}

const LIVE = ['queued', 'running']
const about = (j: Job): { surface: string; ref: string; payload: Record<string, unknown> } => ({ surface: j.origin?.surface ?? '', ref: j.origin?.ref ?? '', payload: (j.origin?.payload ?? {}) as Record<string, unknown> })
/** What is being done to somebody in a keyframe now, in words, or null. */
export function goingOn(jobs: Record<string, Job>, p: Place): string | null {
  const live = Object.values(jobs).filter((j) => LIVE.includes(j.status)).map((j) => ({ ...about(j), running: j.status === 'running' }))
  const redos = live.filter((j) => j.surface === 'cast-redo' && j.ref === p.keyframe && j.payload.member === p.who.member)
  if (redos.length) return `${redos.some((j) => j.running) ? 'being made again' : 'waits to be made again'}${redos.length > 1 ? ` · ${redos.length}` : ''}`
  const looks = live.filter((j) => j.surface === 'cast-find' && j.ref === p.picture && j.payload.who === p.who.id)
  return looks.length ? (looks[0].running ? 'looking …' : 'waits to be looked for') : null
}

/** The looks that found nothing are said once, when the last one has ended. */
export function followRedo(): () => void {
  const missed = new Set<string>()
  let old = 0
  return useSession.subscribe((s, was) => {
    if (s.jobs === was.jobs) return
    let ended = false
    for (const j of Object.values(s.jobs)) {
      const before = was.jobs[j.id]
      if (before === j || about(j).surface !== 'cast-find' || j.status !== 'done' || !before || before.status === 'done') continue
      ended = true
      if ((j.result as { found?: boolean } | null)?.found !== false) continue
      const k = useCast.getState().view?.keyframes.find((x) => x.picture === about(j).ref)
      if (k) missed.add(k.keyframe); else old++
    }
    if (!ended || Object.values(s.jobs).some((j) => about(j).surface === 'cast-find' && LIVE.includes(j.status))) return
    const at = [...missed].map(numberOf).filter(Boolean).sort((a, b) => a - b)
    if (at.length) toast(`Not found in ${at.length === 1 ? 'keyframe' : 'keyframes'} ${at.join(', ')}. Say it in other words, or pick them in the picture.`, 'info')
    if (old) toast('The new outline was not found: the old one stays with the new picture', 'info')
    missed.clear(); old = 0
  })
}

// ---- the new pictures ------------------------------------------------------------------------------------------------------------------------
/** The new pictures onto the board, each in its keyframe; one that asked for another version of them asks for the new one's now. */
export async function takeNew(member: string, news: { keyframe: string; one: Redone }[]): Promise<void> {
  const board = useBoard.getState(), was: { id: string; picture: string; cast: Record<string, string> }[] = []
  for (const { keyframe, one } of news) {
    const k = keyframeOf(keyframe), asks = k?.cast[member]
    if (!k) continue
    was.push({ id: k.id, picture: k.picture, cast: k.cast })
    void board.change(k.id, { picture: one.picture, ...(asks && asks !== one.version ? { cast: { ...k.cast, [member]: one.version } } : {}) })
  }
  if (!was.length) return
  await board.flush()
  await useCast.getState().load()
  const back = async () => { for (const k of was) void board.change(k.id, { picture: k.picture, cast: k.cast }); await board.flush(); await useCast.getState().load() }
  toast(was.length === 1 ? `Keyframe ${numberOf(was[0].id)} shows the new one` : `${was.length} keyframes show the new ones`, 'success', { label: 'Undo', run: () => void back() })
}
/** The newest new picture of each of these keyframes. */
export const newest = (at: Place[]): { keyframe: string; one: Redone }[] => at.filter((p) => p.redone.length).map((p) => ({ keyframe: p.keyframe, one: p.redone[0] }))
