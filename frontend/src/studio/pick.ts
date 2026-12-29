// proto05 wave 2, step 2c (D295): a thing picked in the open picture. A click with *Pick a thing* looks for its outline (another adds to it,
// one that takes away leaves a part out, a drag looks inside a box, words look for what they say); every other way of selecting leads to
// the same place. What one does with it — into the cast, this is somebody, change it, take it out — is here; PickBar.tsx draws the bar.
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { fetchRead, http, unwrap, type ApiError } from '../api/client'
import type { components } from '../api/schema'
import type { MenuItem } from '../frame/commands'
import { useSession } from '../store/session'
import { useAiPanel, type AiPanelState } from '../suites/edit/aiPanelStore'
import { selectPlan } from '../suites/edit/aiRecipes'
import { aiCtx, showAiOp } from '../suites/edit/editCommands'
import { useEditor } from '../suites/edit/editorStore'
import { inOrder, memberOf, useCast, whoIn, type Member } from './castStore'
import { show, useStudio } from './studioStore'

export type CutTo = components['schemas']['CutBody']['to']
/** How something is cut out of its picture: alone on a plain ground (null: on nothing) or with what is around it, and the room about it. */
export interface CutLook { surroundings: boolean; ground: string | null; margin: number }
export const CUT: CutLook = { surroundings: false, ground: '#c8c8c8', margin: 6 }

interface PickState extends CutLook {
  atOnce: boolean                                          // every click looks at once; off: only *Look for it*
  form: boolean                                            // *Add to the cast* is open, at the head of the Cast beside the layers
  again: { member: string; version: string } | null        // … or *Make this one …* is: who the picked one is to be (redo.ts)
  looking: string | null                                   // the job that looks, or 'asked' until it has a name
}
export const usePick = create<PickState>()(persist(() => ({ atOnce: true, form: false, again: null, looking: null, ...CUT }) as PickState,
  { name: 'loom2.studio.pick', partialize: (s) => ({ atOnce: s.atOnce, surroundings: s.surroundings, ground: s.ground, margin: s.margin }) as never }))

const ed = () => useEditor.getState()
const toast = useSession.getState().toast
const failed = (what: string, e: unknown) => toast(`${what}: ${(e as ApiError).detail ?? (e as Error).message ?? e}`, 'error')
type Prompt = ReturnType<typeof useEditor.getState>['aiPrompt']
const asks = (p: Prompt) => p.box !== null || p.points.some((q) => q.label === 1)

/** Why nothing can be done with a picked thing now, or null when something is picked. */
export function notPicked(): string | null {
  const s = ed()
  return useStudio.getState().view !== 'picture' || !s.doc ? 'open a picture first' : s.transform ? 'finish the transform first' : s.quickMask || s.editingMask ? 'finish the mask first'
    : s.lassoPoly ? 'close the shape first' : !s.selection ? 'pick a thing in the picture first' : null
}
/** The saved picture an outline is kept with. */
const saved = (): string | null => useStudio.getState().opened?.picture ?? null
export const noCast = (): string | null => notPicked() ?? (saved() ? null : 'save the picture first')

// ---- looking for the outline --------------------------------------------------------------------------------------------------------------
let again = false
/** Look for what the clicks, the box or the words mean, with the settings above the picture. A click while it looks makes it look once more. */
export async function look(): Promise<void> {
  const plan = selectPlan(aiCtx())
  if (plan.reason) { toast(`Cannot look for it: ${plan.reason}`, 'info'); return }
  if (usePick.getState().looking) { again = true; return }
  again = false
  usePick.setState({ looking: 'asked' })
  try {
    const doc = ed().doc!
    if (!(await ed().sync())) { usePick.setState({ looking: null }); return }
    const { jobs } = await unwrap(http.POST('/documents/{doc_id}/ai', { params: { path: { doc_id: doc.id } }, body: { recipe: plan.recipe(), stage: false } }))
    usePick.setState({ looking: jobs[0].id })
    looked()
  } catch (e) { usePick.setState({ looking: null }); failed('Not looked for', e) }
}
/** The job that looks has ended? Then look again when the author has clicked on meanwhile. */
function looked(): void {
  const id = usePick.getState().looking, job = id ? useSession.getState().jobs[id] : null
  if (!job || !['done', 'failed', 'cancelled'].includes(job.status)) return
  usePick.setState({ looking: null })
  const found = (job.result as { selection?: { coverage?: number } } | null)?.selection?.coverage
  if (again && job.status === 'done') { void look(); return }
  again = false
  if (job.status === 'done' && found === 0) toast('Nothing found there. Click its middle, or drag a box around it.', 'info')
}
/** The next click picks the next thing. */
const forget = () => { if (ed().aiPrompt.points.length || ed().aiPrompt.box) ed().setAiPrompt({ points: [], box: null }) }

/** While a picture is open: a click of *Pick a thing* looks at once, and what was clicked is forgotten with the selection or the tool. */
export function followPicks(): () => void {
  const off = [useEditor.subscribe((s, was) => {
    if (s.doc?.id !== was.doc?.id) { again = false; usePick.setState({ form: false, again: null }); return }
    if ((was.selection && !s.selection) || (was.tool === 'ai' && s.tool !== 'ai')) { queueMicrotask(forget); return }
    if (s.aiPrompt !== was.aiPrompt && s.tool === 'ai' && usePick.getState().atOnce && asks(s.aiPrompt)
      && (s.aiPrompt.points.length > was.aiPrompt.points.length || (s.aiPrompt.box && s.aiPrompt.box !== was.aiPrompt.box))) queueMicrotask(() => void look())   // the tool says after the click what it was
  }), useSession.subscribe((s, was) => { if (s.jobs !== was.jobs) looked() })]
  return () => { off.forEach((f) => f()); again = false; usePick.setState({ form: false, again: null, looking: null }) }
}

// ---- what to do with it --------------------------------------------------------------------------------------------------------------------
/** The layers and the selection as they are now are what the cast's records are made from. */
export async function sent(): Promise<{ picture: string; doc: string } | null> {
  const why = noCast(), picture = saved(), doc = ed().doc?.id
  if (why || !picture || !doc) { toast(why ?? 'open a picture first', 'info'); return null }
  try { return (await ed().sync()) ? { picture, doc } : null } catch (e) { failed('Not sent', e); return null }
}
/** This is Mara: the outline is hers, in the version the keyframe asks for, or the one her name means. */
export async function thisIs(m: Member, version: string | null = null): Promise<void> {
  const at = await sent()
  if (!at) return
  const kf = useStudio.getState().opened?.keyframe, asked = useCast.getState().view?.keyframes.find((k) => k.keyframe === kf)?.asked[m.id] ?? null
  if (!(await useCast.getState().say(at.picture, m.id, version ?? asked, at.doc))) return
  forget()
  toast(`Noted: this is ${m.name}`, 'success', { label: 'Show', run: () => { useCast.getState().show(m.id); show('cast') } })
}
/** *Add to the cast…* opens at the right, where it hides nothing of the picture; again, and it closes. */
export function addForm(): void {
  const s = useStudio.getState(), there = s.column === 'cast' && s.making === 'new'
  usePick.setState({ form: !(there && usePick.getState().form), again: null })
  useStudio.setState({ column: 'cast', making: 'new' })
}
/** *Make this one Mara*: the settings for painting them there open at the right; nothing runs yet. */
export function makeThis(member: string, version: string): void {
  usePick.setState({ form: false, again: { member, version } })
  useStudio.setState({ column: 'cast', making: 'new' })
}
/** Cut it out of the picture, into the cast. */
export async function addToCast(to: CutTo, shows: string): Promise<boolean> {
  const at = await sent()
  if (!at) return false
  const { surroundings, ground, margin } = usePick.getState()
  try {
    const r = await unwrap(http.POST('/cast/cut', { body: { picture: at.picture, document_id: at.doc, who: null, to, shows, surroundings, ground, margin_pct: margin, say: true } }))
    usePick.setState({ form: false })
    forget()
    await useCast.getState().load()
    const m = memberOf(r.profile.id), name = r.profile.name
    toast(to.kind === 'new' ? `${name} is in the cast` : to.kind === 'version' ? `${name} has a new version` : `${name} is drawn from it too`, 'success', m ? { label: 'Show', run: () => { useCast.getState().show(m.id); show('cast') } } : undefined)
    return true
  } catch (e) { failed('Not added', e); return false }
}
/** The column at the right on changing the picked part: nothing runs until its button is pressed. */
export function changeIt(mode: AiPanelState['mode']): void {
  usePick.setState({ form: false, again: null })
  useAiPanel.getState().set({ mode })
  showAiOp('inpaint')
}
/** Somebody's outline, kept with the picture, as the selection. */
export async function selectThem(picture: string, who: string): Promise<void> {
  try {
    const b = useSession.getState().backend!
    const r = await fetchRead(`http://${b.host}:${b.port}/cast/pictures/${picture}/who/${encodeURIComponent(who)}/outline`, { headers: { 'X-Loom-Token': b.token } })
    if (!r.ok) throw new Error(r.status === 404 ? 'they have no outline yet' : String(r.status))
    if (!ed().takeSelection(Number(r.headers.get('x-loom-width')), Number(r.headers.get('x-loom-height')), new Uint8Array(await r.arrayBuffer()), 'Select them')) toast('Not possible now: the picture has another size than when they were picked, or a transform is open', 'info')
    else forget()
  } catch (e) { failed('Not selected', e) }
}

// ---- menus made of who is there ------------------------------------------------------------------------------------------------------------
/** The version of somebody a picture is to show: what its keyframe asks for, else the one their name means. */
const versionHere = (m: Member): string => useCast.getState().view?.keyframes.find((k) => k.keyframe === useStudio.getState().opened?.keyframe)?.asked[m.id] ?? m.current
/** *Make this one ▸*: everyone; somebody with several versions opens them. */
export const makeThisItems = (): MenuItem[] => {
  const all = inOrder(useCast.getState().view?.members ?? []), why = noCast()
  if (!all.length) return [{ label: 'Nobody is in the cast yet', disabled: true, run: () => undefined }]
  return all.map((m) => (m.versions.length > 1 ? { label: m.name, items: m.versions.map((v) => ({ label: v.label, disabled: !!why, run: () => makeThis(m.id, v.id) })) } : { label: m.name, disabled: !!why, run: () => makeThis(m.id, versionHere(m)) }))
}
/** *This is ▸*: everyone; somebody with several versions opens them. */
export const thisIsItems = (): MenuItem[] => {
  const all = inOrder(useCast.getState().view?.members ?? []), why = noCast()
  if (!all.length) return [{ label: 'Nobody is in the cast yet', disabled: true, run: () => undefined }]
  const here = new Set(whoIn(saved(), useStudio.getState().opened?.keyframe ?? null).map((w) => w.member))
  return all.map((m) => (m.versions.length > 1 ? { label: m.name, items: m.versions.map((v) => ({ label: v.label, disabled: !!why, run: () => void thisIs(m, v.id) })) }
    : { label: m.name, checked: here.has(m.id), disabled: !!why, run: () => void thisIs(m) }))
}
