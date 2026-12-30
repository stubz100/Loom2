// proto05 wave 2, step 2f (D295): the people in a picture counted, because a model now and then draws somebody twice. SAM 3 gives a box to
// each whole figure; more of them than its words name is a small note on the picture. A note, nothing more: the author looks, and says so
// when it is right.
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { http, unwrap, type ApiError } from '../api/client'
import type { components } from '../api/schema'
import type { MenuItem } from '../frame/commands'
import { declaredDefaults } from '../frame/params'
import { onRecords } from '../store/records'
import { useSession } from '../store/session'
import { useGenerate } from '../suites/generate/generateStore'
import { useStudio } from './studioStore'

type S = components['schemas']
export type CountView = S['CountView']
export type CountHow = Required<S['CountHow']>

interface CountState { counts: Record<string, CountView>; mine: Partial<CountHow>; busy: boolean }
export const useCounts = create<CountState>()(persist(() => ({ counts: {}, mine: {}, busy: false }) as CountState, { name: 'loom2.studio.count', partialize: (s) => ({ mine: s.mine }) as never }))

const toast = useSession.getState().toast
const failed = (what: string, e: unknown) => toast(`${what}: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error')
const params = () => useSession.getState().capabilities?.params?.count
/** How they are counted: the words looked for, `most`, `least` and the `threshold`, as declared unless the author set another. */
export const countHow = (): CountHow => ({ ...declaredDefaults<CountHow>(params()), ...useCounts.getState().mine })
export function setHow(p: Partial<CountHow>): void {
  const all = declaredDefaults<CountHow>(params())
  useCounts.setState({ mine: Object.fromEntries(Object.entries({ ...useCounts.getState().mine, ...p }).filter(([k, v]) => v !== all[k as keyof CountHow])) })
  if (useGenerate.getState().panel.count_after) useGenerate.getState().set({ count_after: countHow() })
}
/** After each new picture: with the settings as they are, or not at all. */
export const countAfter = (on: boolean): void => useGenerate.getState().set({ count_after: on ? countHow() : null })

export async function loadCounts(): Promise<void> {
  try { useCounts.setState({ counts: (await unwrap(http.GET('/cast/counts'))).counts }) } catch { /* the notes stay as they were */ }
}
export async function countNow(pictures: string[]): Promise<void> {
  if (!pictures.length || useCounts.getState().busy) return
  useCounts.setState({ busy: true })
  try {
    for (let i = 0; i < pictures.length; i += 64) await unwrap(http.POST('/jobs', { body: { recipe: { kind: 'count_people', pictures: pictures.slice(i, i + 64), ...countHow() }, stage: false, origin: { suite: 'generate', surface: 'count-people' } } as never }))
    toast(pictures.length === 1 ? 'The people in it are being counted' : `The people in ${pictures.length} pictures are being counted`, 'info')
    void useSession.getState().refreshAll()
  } catch (e) { failed('Not counted', e) } finally { useCounts.setState({ busy: false }) }
}
/** *That is right*: the note goes, and comes back with *Undo*. */
export async function thatIsRight(picture: string, right = true): Promise<void> {
  try {
    await unwrap(http.PATCH('/cast/pictures/{aid}/counted', { params: { path: { aid: picture } }, body: { right } }))
    await loadCounts()
    if (right) toast('Noted: that many belong in it', 'info', { label: 'Undo', run: () => void thatIsRight(picture, false) })
  } catch (e) { failed('Not noted', e) }
}

const many = (n: number, words: string) => (words === 'person' ? (n === 1 ? 'one person' : `${n} people`) : `${n} × ${words}`)
/** What was counted, in words; `short` is what stands on a picture. */
export const counted = (c: CountView, short = false): string => (short ? `${many(c.n, c.words)}, ${c.named} named` : `${many(c.n, c.words)} in it; the words name ${c.named}`)
/** The note on a picture, when there is one. */
export const noteOn = (picture: string | null | undefined): CountView | null => { const c = picture ? useCounts.getState().counts[picture] : null; return c?.more ? c : null }
export const noteMenu = (picture: string): MenuItem[] => { const c = noteOn(picture)
  return c ? [{ heading: counted(c) }, { label: 'That is right', run: () => void thatIsRight(picture) }, { label: 'Count them again', run: () => void countNow([picture]) }, { label: 'How they are counted…', run: () => useStudio.getState().set({ beside: 'count' }) }] : [] }

export function followCounts(): () => void {
  let t: ReturnType<typeof setTimeout> | null = null
  const soon = () => { t ??= setTimeout(() => { t = null; void loadCounts() }, 300) }
  const off = onRecords('studio.counts', ['story.changed', 'asset.deleted', 'resync'], (f) => { const d = f.data as { kind?: string } | undefined; if (f.type !== 'story.changed' || !d?.kind || d.kind === 'cast' || d.kind === 'profile') soon() })
  return () => { off(); if (t) clearTimeout(t) }
}
