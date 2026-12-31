// proto05 (D302): the runs — every press of *Make*, kept as a small picture beside the band's selector. The server reads them from the
// pictures (`runs.py`); here is the row of each kind, the one the fields hold now, and what a click does: the fields as they were made.
import { create } from 'zustand'
import { http, unwrap, type ApiError } from '../api/client'
import type { components } from '../api/schema'
import type { Job } from '../api/types'
import { sep, type MenuItem } from '../frame/commands'
import { look } from '../frame/viewer'
import { onRecords } from '../store/records'
import { askText, useSession } from '../store/session'
import { batchOf, useGenerate, type Panel } from '../suites/generate/generateStore'
import { bringBack } from './actions'
import { enterKind } from './kinds'
import { setBand, useStudio, type Kind } from './studioStore'

export type Run = components['schemas']['Run']
type RunList = components['schemas']['RunList']
type RunMade = components['schemas']['RunMade']
/** What the sheet of all runs shows: those of the row, with them the ones whose pictures lie in the Trash, or the ones taken off the row. */
export type Which = 'row' | 'thrown' | 'off'

interface RunState {
  of: Partial<Record<Kind, RunList>>
  /** The run whose fields these are, with the fields as they were then: another word in them, and they are nobody's any more. */
  now: Partial<Record<Kind, { id: string; fields: string }>>
  sheet: boolean; which: Which; listed: RunList | null
  pick: string | null                                        // the one a right click was on
}
export const useRuns = create<RunState>()(() => ({ of: {}, now: {}, sheet: false, which: 'row', listed: null, pick: null }))

const toast = (...a: Parameters<ReturnType<typeof useSession.getState>['toast']>) => useSession.getState().toast(...a)
const failed = (what: string, e: unknown) => toast(`${what}: ${(e as ApiError).detail ?? e}`, 'error')

// ---- the row ---------------------------------------------------------------------------------------------------------------------------------
const LISTED = 200
const read = (kind: Kind, which: Which, limit = LISTED): Promise<RunList> => unwrap(http.GET('/board/runs', { params: { query: { kind, limit, ...(which === 'thrown' ? { thrown: true } : which === 'off' ? { off: true } : {}) } } }))
let waits: { last: string; kind: Kind; fields: string } | null = null
let seq = 0
export async function loadRuns(kind: Kind = useStudio.getState().kind): Promise<void> {
  if (!useSession.getState().project?.open) { useRuns.setState({ of: {}, now: {}, listed: null }); return }
  const n = ++seq
  try {
    const list = await read(kind, 'row'), s = useRuns.getState()
    if (n !== seq) return
    const mine = waits?.kind === kind ? list.runs.find((r) => r.last === waits!.last) : undefined
    useRuns.setState({ of: { ...s.of, [kind]: list }, ...(mine ? { now: { ...s.now, [kind]: { id: mine.id, fields: waits!.fields } } } : {}) })
    if (mine) waits = null
    if (s.sheet) await loadSheet()
  } catch { /* the next picture asks again */ }
}
/** The sheet with all of them. */
export async function loadSheet(which: Which = useRuns.getState().which, limit = LISTED): Promise<void> {
  try { const listed = await read(useStudio.getState().kind, which, limit); if (useRuns.getState().sheet) useRuns.setState({ which, listed }) } catch (e) { failed('Not read', e) }
}
export function openSheet(open = !useRuns.getState().sheet): void {
  useRuns.setState({ sheet: open, which: 'row', listed: null })
  if (open) { setBand(true); void loadSheet('row') }
}
export function followRuns(): () => void {
  let t: ReturnType<typeof setTimeout> | null = null
  const soon = () => { t ??= setTimeout(() => { t = null; void loadRuns() }, 350) }
  const off = onRecords('studio.runs', ['asset.created', 'asset.updated', 'asset.deleted', 'story.changed', 'resync'], (f) => { if (f.type !== 'story.changed' || (f.data as { kind?: string } | undefined)?.kind === 'runs') soon() })
  const kinds = useStudio.subscribe((s, was) => { if (s.kind !== was.kind) { useRuns.setState({ sheet: false, listed: null, pick: null }); void loadRuns(s.kind) } })
  void loadRuns()
  return () => { off(); kinds(); if (t) clearTimeout(t) }
}

// ---- whose fields these are ------------------------------------------------------------------------------------------------------------------
/** Not part of what is made: how many, what is done with the pictures afterwards, and the clay's picture, which is drawn for each press. */
const LEFT: ReadonlySet<string> = new Set(['count', 'count_after', 'tier'])
const tidy = (v: unknown): unknown => (Array.isArray(v) ? v.map(tidy) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidy(x)] as const).filter(([, x]) => x != null && x !== '' && x !== false && !(typeof x === 'object' && !Object.keys(x as object).length)).sort(([a], [b]) => (a < b ? -1 : 1))) : v)
/** The fields as one text to compare. What another way of writing the words holds is not in it: only what goes to the model. */
export function fieldsOf(p: Panel): string {
  const { json_text, tree, clay, seed, style_id, ...rest } = p
  return JSON.stringify(tidy({ look: style_id === null ? 'none' : style_id, ...Object.fromEntries(Object.entries(rest).filter(([k]) => !LEFT.has(k))), ...(p.prompt_mode === 'tree' ? { tree } : p.prompt_mode === 'json' ? { json_text } : {}), ...(p.seed_mode === 'random' ? {} : { seed }),
    ...(clay ? { clay: clay.taken ? { ...clay, asset_id: null } : clay } : {}) }))
}
/** The run the fields hold now, untouched since it was brought back or made. */
export function runNow(kind: Kind, p: Panel, now = useRuns.getState().now[kind]): string | null { return now && now.fields === fieldsOf(p) ? now.id : null }
/** *Make* was pressed with these fields: they are the run that comes. */
export function madeNow(jobs: Pick<Job, 'id' | 'batch_id'>[] | null, fields: string): void {
  if (jobs?.length) waits = { last: batchOf(jobs[0]), kind: useStudio.getState().kind, fields }
}
/** Something is written that no run holds yet. */
const unsaved = (kind: Kind, p: Panel): boolean => !runNow(kind, p) && !!(p.text.trim() || p.json_text.trim() || p.refs.length || p.tree.scene?.trim() || p.tree.subjects?.some((s) => s.description?.trim()) || p.tree.composition?.trim())

/** The fields as they were when it was made; what stood in them comes back with Undo. */
export async function fill(id: string): Promise<void> {
  const g = useGenerate.getState(), kind = useStudio.getState().kind, before = g.panel, had = useRuns.getState().now[kind], write = unsaved(kind, before)
  try {
    const r: RunMade = await unwrap(http.GET('/board/runs/{rid}', { params: { path: { rid: id } } }))
    await bringBack(r.recipe, r.kind, r.prompt_text)
    useGenerate.getState().set({ count: r.count })
    requestAnimationFrame(() => useRuns.setState((s) => ({ sheet: false, listed: null, now: { ...s.now, [r.kind]: { id, fields: fieldsOf(useGenerate.getState().panel) } } })))      // once the names in the words are found again
    if (write) toast('The fields are as it was made', 'info', { label: 'Undo', run: () => { enterKind(kind); useGenerate.getState().set(before); useRuns.setState((s) => ({ now: { ...s.now, [kind]: had } })) } })
  } catch (e) { failed('Not read', e) }
}

// ---- what can be done with one --------------------------------------------------------------------------------------------------------------
const every = (): Run[] => [...(useRuns.getState().listed?.runs ?? []), ...(useRuns.getState().of[useStudio.getState().kind]?.runs ?? [])]
/** The one a right click was on, else the one the fields hold. */
export function picked(): Run | null {
  const { pick } = useRuns.getState(), kind = useStudio.getState().kind, id = pick ?? runNow(kind, useGenerate.getState().panel)
  return every().find((r) => r.id === id) ?? null
}
const change = async (r: Run, body: components['schemas']['RunChanges']): Promise<boolean> => { try { await unwrap(http.PATCH('/board/runs/{rid}', { params: { path: { rid: r.id } }, body })); await loadRuns(); return true } catch (e) { failed('Not changed', e); return false } }
export async function nameIt(r: Run): Promise<void> {
  const name = await askText({ title: 'Name it', text: 'Its fields are kept with the name, also when its pictures are deleted. Empty: no name.', initial: r.name, okLabel: 'Name it', allowEmpty: true })
  if (name !== null) await change(r, { name })
}
export const inFront = (r: Run): void => void change(r, { front: !r.front })
export function offRow(r: Run, off = true): void {
  void change(r, { off }).then((ok) => { if (ok && off) toast('Taken off the row — its pictures stay', 'info', { label: 'Undo', run: () => void change(r, { off: false, front: r.front }) }) })
}
export const lookAt = (r: Run): void => { if (r.picture) look(r.picture, r.pictures) }

/** What it is, on its icon. */
export function saysRun(r: Run): string {
  const model = useSession.getState().capabilities?.models[r.model_id ?? '']?.label.replace(/ · JSON$/, '') ?? r.model_id
  return [r.name, r.words, [model, r.w && r.h ? `${r.w} × ${r.h}` : null, r.pictures.length === 1 ? 'one picture' : r.pictures.length ? `${r.pictures.length} pictures` : 'its pictures are thrown away', whenMade(r.made_at)].filter(Boolean).join(' · ')].filter(Boolean).join('\n')
}
export function whenMade(at: string): string {
  const d = new Date(at), today = new Date().toDateString() === d.toDateString()
  return d.toLocaleString([], today ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}
/** The last ones by name or words, for the menu bar. */
export function runItems(): MenuItem[] {
  const kind = useStudio.getState().kind, runs = useRuns.getState().of[kind]?.runs ?? [], now = runNow(kind, useGenerate.getState().panel), cut = (s: string) => (s.length > 60 ? `${s.slice(0, 58).trimEnd()} …` : s)
  return [...runs.slice(0, 12).map((r) => ({ label: cut(r.name || r.words || 'without words'), checked: r.id === now, run: () => void fill(r.id) })), ...(runs.length ? [sep] : [])]
}
