// proto05 wave 2, 2d (D295): names from the cast in the words of the making bar. `@Mara` brings her basis pictures along; the bar shows
// which ones go, each can be left out of this one picture, and another version of her can be meant. The words say who is in it: a name
// written, typed or taken from the list, is found again here, so nothing has to be kept beside them.
import { create } from 'zustand'
import { useSession } from '../store/session'
import { panelModelOf, useGenerate, type MentionRef, type Panel, type Preview } from '../suites/generate/generateStore'
import { keyframe, toWords } from './actions'
import { inOrder, showsWords, useCast, versionOf, type Member, type MemberVersion } from './castStore'
import { useStudio } from './studioStore'

const members = (): Member[] => useCast.getState().view?.members ?? []
const letter = /[\p{L}\p{N}_]/u

/** Who is named in the words: `@` and a whole name, the longest that fits (`@The pump` is not `@The`), each once, in the order written. */
export function namesIn(text: string, all: Member[] = members()): Member[] {
  const longest = [...all].filter((m) => m.name.trim()).sort((a, b) => b.name.length - a.name.length), out: Member[] = []
  for (let i = text.indexOf('@'); i >= 0; i = text.indexOf('@', i + 1)) {
    const m = longest.find((x) => text.startsWith(x.name, i + 1) && !letter.test(text[i + 1 + x.name.length] ?? ''))
    if (m && !out.includes(m)) out.push(m)
  }
  return out
}

const refOf = (m: Member, version?: string | null): MentionRef | null => {
  const v = versionOf(m, version) ?? versionOf(m)
  return v && { group_id: v.group, name: m.name, profile_id: m.id, ...(v.id !== m.current ? { version: v.id } : {}) }
}
/** The names the words carry, each with what was chosen for it; somebody new to them comes in the version `asked` for, else the one their
 *  name means. What is not of the cast (a group of today's loom2) stays as it is. */
export function namedAs(text: string, had: MentionRef[], all: Member[], asked: Record<string, string> = {}): MentionRef[] {
  const cast = new Set(all.map((m) => m.id))
  return [...had.filter((r) => !r.profile_id || !cast.has(r.profile_id)), ...namesIn(text, all).map((m) => {
    const r = had.find((x) => x.profile_id === m.id), v = versionOf(m, r?.version)
    return r && v ? { ...r, name: m.name, group_id: v.group } : refOf(m, asked[m.id])
  }).filter((r): r is MentionRef => !!r)]
}
/** The bar follows its words. */
export function followWords(): void {
  const g = useGenerate.getState(), p = g.panel
  if (p.prompt_mode !== 'text' || !useCast.getState().view) return
  const next = namedAs(p.text, p.mentions ?? [], members(), keyframe()?.cast ?? {})
  if (JSON.stringify(next) !== JSON.stringify(p.mentions ?? [])) g.set({ mentions: next })
}

// ---- which pictures go -------------------------------------------------------------------------------------------------------------------
/** `goes` · `out`: left out of this picture · `there`: among the basis pictures of the bar already · `room`: the model takes no more. */
export type State = 'goes' | 'out' | 'there' | 'room'
export interface Along { ref: MentionRef; m: Member; v: MemberVersion; pictures: { id: string; shows: string; state: State }[] }
export function along(p: Panel, pv: Preview | null, all: Member[]): Along[] {
  const own = new Set(p.refs.map((r) => r.asset_id)), kept = pv ? new Set(pv.ref_list?.map((r) => r.asset_id)) : null
  return (p.mentions ?? []).flatMap((ref) => {
    const m = all.find((x) => x.id === ref.profile_id), v = versionOf(m, ref.version)
    if (!m || !v) return []
    const said = pv?.mentions?.find((x) => x.profile_id === m.id && x.version === v.id), out = new Set(ref.without ?? [])
    return [{ ref, m, v, pictures: v.basis.filter((b) => b.state === 'here').map((b) => ({ id: b.asset_id, shows: showsWords(b.shows),
      state: (out.has(b.asset_id) ? 'out' : own.has(b.asset_id) ? 'there' : said && said.revision != null && kept && !kept.has(b.asset_id) && !fresh(said.asset_ids, v, out) ? 'room' : 'goes') as State })) }]
  })
}
/** The reply is older than what is shown: a picture it does not know yet is on its way, not left out. */
const fresh = (given: string[] | undefined, v: MemberVersion, out: Set<string>): boolean => (given ?? []).some((id) => out.has(id) || !v.basis.some((b) => b.asset_id === id))

const change = (member: string, by: (r: MentionRef) => MentionRef) => { const g = useGenerate.getState(); g.set({ mentions: (g.panel.mentions ?? []).map((r) => (r.profile_id === member ? by(r) : r)) }) }
const bare = ({ version: _v, without: _w, ...r }: MentionRef): MentionRef => r
/** One basis picture left out of this picture, or taken along again. */
export const leaveOut = (member: string, id: string, out: boolean): void => change(member, (r) => {
  const rest = (r.without ?? []).filter((x) => x !== id), without = out ? [...rest, id] : rest
  return { ...bare(r), ...(r.version ? { version: r.version } : {}), ...(without.length ? { without } : {}) }
})
/** Another version of them in this picture; a picture both versions have stays left out. */
export const inVersion = (member: string, vid: string): void => change(member, (r) => {
  const m = members().find((x) => x.id === member), v = versionOf(m, vid)
  if (!m || !v) return r
  const without = (r.without ?? []).filter((x) => v.basis.some((b) => b.asset_id === x))
  return { ...bare(r), group_id: v.group, ...(vid !== m.current ? { version: vid } : {}), ...(without.length ? { without } : {}) }
})
/** A picture's words in the bar again: its people in the version, and without the pictures, it was made with. */
export function asMade(had: MentionRef[], made: { profile_id?: string | null; version?: string | null; without?: string[] }[] | undefined, all: Member[] = members()): MentionRef[] {
  return had.map((r) => {
    const w = made?.find((x) => x.profile_id && x.profile_id === r.profile_id), m = all.find((x) => x.id === r.profile_id), v = versionOf(m, w?.version)
    if (!w || !m || !v) return r
    const without = (w.without ?? []).filter((x) => v.basis.some((b) => b.asset_id === x))
    return { ...bare(r), group_id: v.group, ...(v.id !== m.current ? { version: v.id } : {}), ...(without.length ? { without } : {}) }
  })
}
/** Why a picture does not go, or what a click on it does. */
export const stateWords = (s: State, model: string, max: number): string =>
  s === 'out' ? 'left out of this picture — click to take it along' : s === 'there' ? 'it is a basis picture of the bar already' : s === 'room' ? (max ? `no room: ${model} takes ${max} basis pictures` : `${model} takes no basis pictures`) : 'click to leave it out of this picture'

// ---- the list while a name is written ----------------------------------------------------------------------------------------------------
/** `at`: where the `@` stands in the words (null: no list); `i`: the entry the arrow keys are on. */
export const useNames = create<{ at: number | null; q: string; i: number }>()(() => ({ at: null, q: '', i: 0 }))
/** The name being written at the caret: an `@` that starts a word, and what follows it up to the caret. */
export function asking(text: string, caret: number): { at: number; q: string } | null {
  const at = text.lastIndexOf('@', caret - 1), q = text.slice(at + 1, caret)
  return at < 0 || (at > 0 && letter.test(text[at - 1])) || q.length > 40 || /[\n@]/.test(q) || q.startsWith(' ') ? null : { at, q }
}
export function matching(q: string, all: Member[] = members()): Member[] {
  const s = q.toLowerCase()
  return inOrder(all).filter((m) => { const n = m.name.toLowerCase(); return n.startsWith(s) || n.split(/\s+/).some((w) => w.startsWith(s)) })
}
export const hush = (): void => { if (useNames.getState().at !== null) useNames.setState({ at: null, q: '', i: 0 }) }
/** After every key and click in the words. Nobody of that name yet: it stays open, unseen, for somebody who is just coming into the cast. */
export function follow(text: string, caret: number, typed: boolean): void {
  const a = asking(text, caret), s = useNames.getState()
  if (!a || (!typed && s.at !== a.at)) { hush(); return }
  if (s.at !== a.at || s.q !== a.q) useNames.setState({ ...a, i: 0 })
}
const field = () => document.getElementById('st-words') as HTMLTextAreaElement | null
const write = (text: string, caret: number): void => { useGenerate.getState().set({ text }); requestAnimationFrame(() => { const f = field(); f?.focus(); f?.setSelectionRange(caret, caret) }) }
/** The name into the words, where it was being written. */
export function take(m: Member): void {
  const { at, q } = useNames.getState(), text = useGenerate.getState().panel.text
  if (at === null) return
  const head = `${text.slice(0, at)}@${m.name} `
  hush(); write(head + text.slice(at + 1 + q.length).replace(/^ /, ''), head.length)
}
/** By the mouse: an `@` where the caret is, and the list. */
export function askName(): void {
  const text = useGenerate.getState().panel.text, f = field(), at = f ? f.selectionStart : text.length
  if (useNames.getState().at !== null) { hush(); return }
  const lead = at > 0 && !/\s/.test(text[at - 1]) ? ' ' : ''
  useStudio.getState().set({ making: 'new' })
  write(`${text.slice(0, at)}${lead}@${text.slice(at)}`, at + lead.length + 1)
  useNames.setState({ at: at + lead.length, q: '', i: 0 })
  if (!f) toWords()
}
export const nobody = (): string | null => (!useSession.getState().project?.open ? 'open a project first' : useGenerate.getState().panel.prompt_mode !== 'text' ? 'the words are in the settings, field by field' : !members().length ? 'nobody is in the cast yet' : null)
/** The model of the bar: its name, and how many basis pictures it takes. */
export function takes(p: Panel): { model: string; max: number } {
  const caps = useSession.getState().capabilities, c = caps?.models[panelModelOf(p, caps)]
  return { model: c?.label.replace(/ · JSON$/, '') ?? 'this model', max: c?.max_refs ?? 0 }
}
