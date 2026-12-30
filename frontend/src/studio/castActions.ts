// proto05 wave 2 (D295): what one can do with the cast — somebody new, pictures into a basis, who is in a keyframe, a picture made with
// them, and the way to their clay in today's loom2. The commands (castCommands.ts), the menus and the Cast view call these.
import { api, http, unwrap, type ApiError } from '../api/client'
import type { MenuItem } from '../frame/commands'
import { sep } from '../frame/commands'
import { isTauri, pickFiles } from '../shell/tauri'
import { askConfirm, askText, useSession } from '../store/session'
import { useGenerate } from '../suites/generate/generateStore'
import { pictures, toWords } from './actions'
import { keyframeOf } from './boardStore'
import { basisWith, inOrder, memberOf, plain, shown, useCast, versionOf, whereIs, whoIn, type Kind, type Member } from './castStore'
import { intoLookItems } from './looks'
import { mainOf, writeMain } from './kinds'
import { allWords, followWords, inVersion, namesIn } from './names'
import { show, useStudio } from './studioStore'

const toast = useSession.getState().toast
const cast = () => useCast.getState()
const inCast = () => useStudio.getState().view === 'cast'

/** Somebody or something new, with these pictures as the first basis. */
export async function newMember(cls: Kind, ids: string[] = []): Promise<void> {
  const name = (await askText({ title: `New ${cls}`, placeholder: 'a name', okLabel: 'Add to the cast' }))?.trim()
  if (!name || !(await cast().make(name, cls, ids))) return
  if (ids.length && !inCast()) toast(`${name} is in the cast`, 'success', { label: 'Show', run: () => show('cast') })
  else show('cast')
}

/** Pictures into a member's basis: the version on the screen, or the one their name means. */
export async function toBasis(ids: string[], member?: string, at: string | null = null, after = false): Promise<void> {
  const here = shown(), m = member ? memberOf(member) : here?.m, v = m && m.id === here?.m.id ? here.v : versionOf(m)
  if (!m || !v || !ids.length) return
  if (v.final) { toast(`${m.name}’s look is fixed in this version — make a new version to change it`, 'info'); return }
  const now = v.basis.map(plain), next = basisWith(now, ids, at, after)
  if (JSON.stringify(next) === JSON.stringify(now)) { if (at === null) toast('It is in the basis already', 'info'); return }
  if (await cast().setBasis(m.id, v.id, next) && !inCast()) toast(`${m.name} is drawn from ${ids.length === 1 ? 'it' : 'them'} too`, 'success', { label: 'Show', run: () => { cast().show(m.id); show('cast') } })
}
/** Out of the basis; the picture stays where it is. */
export async function outOfBasis(id: string): Promise<void> {
  const s = shown()
  if (!s) return
  const was = s.v.chosen ? s.v.basis.map(plain) : null
  if (await cast().setBasis(s.m.id, s.v.id, s.v.basis.map(plain).filter((b) => b.asset_id !== id)))
    toast('Out of the basis — the picture is kept', 'info', { label: 'Undo', run: () => void cast().setBasis(s.m.id, s.v.id, was) })
}
export function shiftBasis(d: 1 | -1 | 'first'): void {
  const s = shown(), id = cast().pick, b = s?.v.basis.map(plain) ?? [], i = b.findIndex((x) => x.asset_id === id), to = d === 'first' ? 0 : i + d
  if (!s || i < 0 || to < 0 || to >= b.length || to === i) return
  const [one] = b.splice(i, 1)
  b.splice(to, 0, one)
  void cast().setBasis(s.m.id, s.v.id, b)
}
/** Files from the disk, brought into the project and into the basis. */
export async function basisFromDisk(): Promise<void> {
  let paths: string[]
  if (isTauri()) paths = await pickFiles('Pictures for the basis')
  else { const t = await askText({ title: 'Pictures for the basis', text: 'The full path of a file, one on each line.', multiline: true, okLabel: 'Bring in' }); paths = (t ?? '').split('\n').map((x) => x.trim()).filter(Boolean) }
  if (!paths.length) return
  try { await toBasis((await unwrap(http.POST('/assets/import', { body: { paths, to: null } }))).items.filter((a) => a.kind === 'image').map((a) => a.id)) }
  catch (e) { toast(`Not brought in: ${(e as ApiError).detail ?? e}`, 'error') }
}

export async function newVersion(): Promise<void> {
  const s = shown()
  if (!s) return
  const label = await askText({ title: `New version of ${s.m.name}`, text: 'It starts as a copy of the one there is: its words and its basis.', placeholder: 'raincoat, older, at night …', okLabel: 'Make it' })
  if (label?.trim()) await cast().newVersion(s.m.id, label)
}
export async function removeMember(): Promise<void> {
  const m = shown()?.m, n = m ? whereIs(m.id).length : 0
  if (!m || !(await askConfirm({ title: `Take ${m.name} out of the cast?`, text: `The pictures stay${n ? `, ${n === 1 ? 'the keyframe' : `the ${n} keyframes`} too` : ''}. The words, the versions and the clay go, in today’s loom2 as well.`, okLabel: 'Take out', danger: true }))) return
  if (await cast().remove(m.id)) toast(`${m.name} is out of the cast`, 'info')
}

/** Their name in the making bar's words, in this version (the one the name means): they are drawn from its basis. */
export function startWith(m: Member, version: string | null = null): void {
  const v = versionOf(m, version)
  if (!v) return
  if (useGenerate.getState().panel.prompt_mode === 'json') useGenerate.getState().set({ prompt_mode: 'text' })
  const p = useGenerate.getState().panel
  if (!namesIn(allWords(p), [m]).length) { const text = mainOf(p); writeMain(`${text.trimEnd()}${text.trim() ? ' ' : ''}@${m.name} `) }
  followWords(); inVersion(m.id, v.id)
  toWords()
}

/** Today's loom2 on this member: their page, or their clay. */
export function inToday(what: 'page' | 'clay'): void {
  const s = shown()
  if (!s) return
  useStudio.getState().set({ on: false })
  requestAnimationFrame(() => void Promise.all([import('../suites/story/storyStore'), import('../ui2/world/worldStore'), import('../frame/router')]).then(async ([y, w, r]) => {
    if (!y.useStory.getState().profiles.some((p) => p.id === s.m.id)) await y.useStory.getState().loadProfiles()
    if (what === 'clay') w.useWorld.getState().openClay(s.m.id, s.v.id)
    else { r.navigate({ suite: 'generate', layer: 'world' }); w.useWorld.getState().pick(s.m.id, s.v.id) }
  }))
}

// ---- menus made of who is there ---------------------------------------------------------------------------------------------------------
const members = () => inOrder(cast().view?.members ?? [])
/** *Add to the cast ▸*: somebody new from the pictures, or one more basis picture of somebody. */
export const addItems = (ids: () => string[] = pictures): MenuItem[] => {
  const none = !ids().length
  return [...(['character', 'prop', 'place'] as const).map((c) => ({ label: `New ${c}…`, disabled: none, run: () => void newMember(c, ids()) })),
    ...(members().length ? [sep, { heading: 'One more basis picture of' } as MenuItem] : []),
    ...members().map((m) => ({ label: m.name, disabled: none || !!versionOf(m)?.final, run: () => void toBasis(ids(), m.id) })), ...intoLookItems(ids)]
}
/** *Who is in it ▸*: everyone, ticked when they are in the picture; a click says so or takes it back. */
export const whoItems = (picture: string | null, kf: string | null): MenuItem[] => {
  const who = whoIn(picture, kf), asked = keyframeOf(kf)?.cast ?? {}
  const all = members().map((m) => { const w = who.find((x) => x.member === m.id)
    return { label: m.name, disabled: !picture, checked: !!w, run: () => void (w ? cast().notThere(picture!, w.id) : cast().say(picture!, m.id, asked[m.id] ?? null)) } })
  return all.length ? all : [{ label: 'Nobody is in the cast yet', disabled: true, run: () => undefined }]
}
export const versionItems = (): MenuItem[] => { const s = shown()
  return (s?.m.versions ?? []).map((v) => ({ label: `${v.label}${v.id === s!.m.current && s!.m.versions.length > 1 ? ` — what @${s!.m.name} means` : ''}`, checked: v.id === s!.v.id, run: () => cast().show(s!.m.id, v.id) })) }
export const memberPicture = (m: Member, size: 256 | 512 = 256): string | null => (m.picture ? api.thumbUrl(m.picture, size) : null)
