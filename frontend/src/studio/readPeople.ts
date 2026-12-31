// proto05 wave 3, step 3b (D300): *Read from the picture* — how a picture's people are read, the job that does it, and what a picture that was
// read offers: a clay with everybody in their pose (ReadWay.tsx), and one person's pose for a figure picked in the clay. The reading is kept
// with the picture, so it is read once. The maths is in reading.ts.
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { http, unwrap, type ApiError } from '../api/client'
import type { Job } from '../api/types'
import type { MenuItem } from '../frame/commands'
import type { ModelCardItem } from '../frame/modelCardItems'
import { declaredDefaults } from '../frame/params'
import { useSession } from '../store/session'
import { useStage } from '../suites/stage/stageStore'
import { inOrder, useCast, versionOf, whoIn, type Member } from './castStore'
import { itsInView, openKeyframe } from './ownClay'
import { poseAsRead, small, tiltOf, whereIn, whoIsWho, type Chosen, type PeopleRead } from './reading'

export interface ReadHow { model_id: string; words: string; most: number; threshold: number; lens_mm: number | null; hands: boolean }
/** The sizes of the model, as the server offers them. */
export interface ReadCaps { model_id: string | null; models: ModelCardItem[] }
/** Smaller than this part of the tallest one in the picture: a face on a poster, somebody far down the street. They are left out until picked. */
export const SMALL = 0.4

export const useReadHow = create<{ mine: Partial<ReadHow>; busy: boolean }>()(persist(() => ({ mine: {}, busy: false }) as { mine: Partial<ReadHow>; busy: boolean }, { name: 'loom2.studio.read', partialize: (s) => ({ mine: s.mine }) as never }))
const params = () => useSession.getState().capabilities?.params?.read
export const readCaps = (): ReadCaps | null => (useSession.getState().capabilities?.read_people as ReadCaps | undefined) ?? null
/** The settings as declared, unless the author set another. */
export const readHow = (): ReadHow => ({ ...declaredDefaults<ReadHow>(params()), model_id: readCaps()?.model_id ?? '', ...useReadHow.getState().mine })
export function setReadHow(p: Partial<ReadHow>): void { useReadHow.setState((s) => ({ mine: { ...s.mine, ...p } })) }

/** The people of a picture read once more, with the settings as they are. */
export async function readNow(picture: string): Promise<void> {
  if (useReadHow.getState().busy) return
  useReadHow.setState({ busy: true })
  try {
    await unwrap(http.POST('/jobs', { body: { recipe: { ...readHow(), kind: 'read_people', picture }, stage: false, origin: { suite: 'generate', surface: 'read-people', ref: picture } } as never }))
    void useSession.getState().refreshAll()
  } catch (e) { useSession.getState().toast(`Not read: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error') } finally { useReadHow.setState({ busy: false }) }
}
/** The last job that read this picture. */
export const readJob = (jobs: Record<string, Job>, picture: string): Job | null =>
  Object.values(jobs).filter((j) => j.origin?.surface === 'read-people' && j.origin.ref === picture).sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null

/** The reading kept with the open keyframe's picture. */
export const readingOf = (picture: string | null | undefined): PeopleRead | null => { const o = useCast.getState().open; return picture && o?.picture === picture ? o.read : null }
export const characters = (): Member[] => inOrder(useCast.getState().view?.members ?? []).filter((m) => m.cls === 'character')
/** Somebody of the reading as this member, in the version they have in the picture or else the one their name means. */
export function chosen(n: number, member: string | null, version: string | null = null): Chosen {
  const m = member ? characters().find((x) => x.id === member) : null, v = versionOf(m, version)
  return { n, member: m?.id ?? null, version: v?.id ?? null, body: (v?.body as Chosen['body']) ?? null }
}
/** Who everybody is, as far as the outlines tell; nobody known: somebody. The very small ones are not among them. */
export function asSeen(read: PeopleRead, picture: string, keyframe: string | null): Map<number, { member: string | null; version: string | null }> {
  const people = new Set(characters().map((m) => m.id))
  const known = whoIsWho(read, whoIn(picture, keyframe).filter((w) => w.box && people.has(w.member)).map((w) => ({ member: w.member, version: w.version, box: w.box! }))), tiny = small(read, SMALL)
  const out = new Map<number, { member: string | null; version: string | null }>()
  read.people.forEach((_, n) => { if (known.has(n) || !tiny.has(n)) out.set(n, known.get(n) ?? { member: null, version: null }) })
  return out
}

/** For the figure picked in the clay: the pose of one person in the keyframe's picture. The way it faces stays as it is. */
export function poseItems(): MenuItem[] {
  const k = openKeyframe(), o = itsInView() ? useStage.getState().object(useStage.getState().selected) : null, read = readingOf(k?.picture)
  if (!k || !o || o.kind !== 'mannequin') return []
  if (!read) return [{ label: 'the picture was not read yet: Begin again ▸ Read from the picture', disabled: true, run: () => undefined }]
  const seen = asSeen(read, k.picture, k.id), all = [...seen].map(([n, w]) => chosen(n, w.member, w.version)), tilt = tiltOf(read, all), where = whereIn(read, all.map((c) => c.n))
  return all.map((c, i) => ({ label: `${i + 1} · ${characters().find((m) => m.id === c.member)?.name ?? 'somebody'}${where.has(c.n) ? `, ${where.get(c.n)}` : ''}`,
    run: () => { const p = poseAsRead(read, { n: c.n, body: (o.body as Chosen['body']) ?? null }, tilt); useStage.getState().updateObject(o.id, { pose: { ...o.pose, preset: 'stand', joints: p.joints, extra: p.extra ?? {}, ground: p.ground ?? 0, pins: {}, contacts: {}, gaze: null } }) } }))
}
