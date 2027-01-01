// proto05 wave 2, 2d (D295): names from the cast in the words of the making bar. `@Mara` brings her basis pictures along; the bar shows
// which ones go, each can be left out of this one picture, and another version of her can be meant. The words say who is in it: a name
// written, typed or taken from the list, is found again here, so nothing has to be kept beside them. 2e: the words of *Change it…*, for a
// picked part of the open picture, name people in the same way.
import { flushSync } from 'react-dom'
import { create } from 'zustand'
import { useSession } from '../store/session'
import { useAiPanel } from '../suites/edit/aiPanelStore'
import { aiModels } from '../suites/edit/aiRecipes'
import { panelModelOf, promptStrings, useGenerate, type MentionRef, type Panel, type Preview } from '../suites/generate/generateStore'
import { keyframe, toWords } from './actions'
import { inOrder, showsWords, useCast, versionOf, type Member, type MemberVersion } from './castStore'
import { mainOf, writeMain } from './kinds'
import { setBand } from './studioStore'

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

// ---- what the model is told for a name (D302) ----------------------------------------------------------------------------------------------
/** A model that paints pictures may paint a name as lettering: a place is pointed at in its picture instead. `{pictures}`: "image 3". */
export const POINTED: Record<Member['cls'], string> = { place: 'the place in {pictures}', prop: 'the thing in {pictures}', character: 'the person in {pictures}' }
/** Where nothing was chosen yet; `called: null` is a choice: the name. */
const told = (m: Member): Pick<MentionRef, 'called' | 'colours'> => ({ called: m.cls === 'place' ? POINTED.place : null, colours: 'words' })
/** … as it reads on the screen, before the picture has its number. */
export const saysCalled = (called: string): string => called.replace('{pictures}', 'its picture')

const refOf = (m: Member, version?: string | null): MentionRef | null => {
  const v = versionOf(m, version) ?? versionOf(m)
  return v && { ...told(m), group_id: v.group, name: m.name, profile_id: m.id, ...(v.id !== m.current ? { version: v.id } : {}) }
}
/** The names the words carry, each with what was chosen for it; somebody new to them comes in the version `asked` for, else the one their
 *  name means. What is not of the cast (a group of today's loom2) stays as it is. */
export function namedAs(text: string, had: MentionRef[], all: Member[], asked: Record<string, string> = {}): MentionRef[] {
  const cast = new Set(all.map((m) => m.id))
  return [...had.filter((r) => !r.profile_id || !cast.has(r.profile_id)), ...namesIn(text, all).map((m) => {
    const r = had.find((x) => x.profile_id === m.id), v = versionOf(m, r?.version)
    return r && v ? { ...told(m), ...r, name: m.name, group_id: v.group } : refOf(m, asked[m.id])
  }).filter((r): r is MentionRef => !!r)]
}
/** Words with names in them, and what was chosen for each name. `all`: every text the names are found in, where that is more than this field's (the Tree). */
export interface Bar { all?: () => string; id: string; text: () => string; write: (text: string) => void; had: () => MentionRef[]; have: (mentions: MentionRef[]) => void }
/** Every word of the next picture, in the way its prompt is written: in one box, field by field, or as JSON. */
export function allWords(p: Panel = useGenerate.getState().panel): string { return p.prompt_mode === 'json' ? p.json_text : promptStrings(p).join('\n') }
/** The making bar's: its one box, or the first field of the Tree. */
export const MAKING: Bar = { id: 'st-words', text: () => mainOf(useGenerate.getState().panel), write: writeMain, all: allWords, had: () => useGenerate.getState().panel.mentions ?? [], have: (mentions) => useGenerate.getState().set({ mentions }) }
export const useChangeNames = create<{ mentions: MentionRef[] }>()(() => ({ mentions: [] }))
/** Those of the change of a picked part (*Change it…*). */
export const CHANGE: Bar = { id: 'st-change-words', text: () => useAiPanel.getState().prompt, write: (prompt) => useAiPanel.getState().set({ prompt }), had: () => useChangeNames.getState().mentions, have: (mentions) => useChangeNames.setState({ mentions }) }
const named = (bar: Bar, text = (bar.all ?? bar.text)()): MentionRef[] => namedAs(text, bar.had(), members(), keyframe()?.cast ?? {})
/** Whom the change names, as its recipe carries them. */
export const inChange = (text: string): MentionRef[] => named(CHANGE, text)
/** The bar follows its words. */
export function followWords(bar: Bar = MAKING): void {
  if (!useCast.getState().view) return
  const next = named(bar)
  if (JSON.stringify(next) !== JSON.stringify(bar.had())) bar.have(next)
}

// ---- which pictures go -------------------------------------------------------------------------------------------------------------------
/** `goes` · `out`: left out of this picture · `there`: among the basis pictures of the bar already · `room`: the model takes no more. */
export type State = 'goes' | 'out' | 'there' | 'room'
export interface Along { ref: MentionRef; m: Member; v: MemberVersion; pictures: { id: string; shows: string; state: State }[] }
export function along(p: Pick<Panel, 'refs' | 'mentions'>, pv: Preview | null, all: Member[]): Along[] {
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

/** Without the server's word on it: they take turns, one picture each, until the model has no more room (as `mentions.py` shares it out). */
export function shareOut(who: Along[], room: number): Along[] {
  const goes = who.map((w) => w.pictures.filter((x) => x.state === 'goes').map((x) => x.id)), took = new Map(who.map((w) => [w, new Set<string>()])), given = new Set<string>()
  for (let turn = 0; given.size < room && goes.some((g) => g.length > turn); turn++) who.forEach((w, i) => { const id = goes[i][turn]; if (id && (given.has(id) || given.size < room)) { given.add(id); took.get(w)!.add(id) } })
  return who.map((w) => ({ ...w, pictures: w.pictures.map((x) => (x.state === 'goes' && !took.get(w)!.has(x.id) ? { ...x, state: 'room' as const } : x)) }))
}

const change = (bar: Bar, member: string, by: (r: MentionRef) => MentionRef) => bar.have(bar.had().map((r) => (r.profile_id === member ? by(r) : r)))
const bare = ({ version: _v, without: _w, ...r }: MentionRef): MentionRef => r
/** One basis picture left out of this picture, or taken along again. */
export const leaveOut = (member: string, id: string, out: boolean, bar = MAKING): void => change(bar, member, (r) => {
  const rest = (r.without ?? []).filter((x) => x !== id), without = out ? [...rest, id] : rest
  return { ...bare(r), ...(r.version ? { version: r.version } : {}), ...(without.length ? { without } : {}) }
})
/** What the model is told for their name in this picture, and how it is told their colours. */
export const calledAs = (member: string, called: string | null, bar = MAKING): void => change(bar, member, (r) => ({ ...r, called }))
export const coloursAs = (member: string, colours: 'codes' | 'words', bar = MAKING): void => change(bar, member, (r) => ({ ...r, colours }))
/** The words written about them left out of this picture, or said again (D311): the name and the pictures still go. */
export const leaveWords = (member: string, out: boolean, bar = MAKING): void => change(bar, member, ({ unsaid: _u, ...r }) => ({ ...r, ...(out ? { unsaid: true } : {}) }))
/** All that is left out of this picture of theirs, at once. */
export const leaveOutOnly = (member: string, without: string[], bar = MAKING): void => change(bar, member, (r) => ({ ...bare(r), ...(r.version ? { version: r.version } : {}), ...(without.length ? { without } : {}) }))
/** Another version of them in this picture; a picture both versions have stays left out. */
export const inVersion = (member: string, vid: string, bar = MAKING): void => change(bar, member, (r) => {
  const m = members().find((x) => x.id === member), v = versionOf(m, vid)
  if (!m || !v) return r
  const without = (r.without ?? []).filter((x) => v.basis.some((b) => b.asset_id === x))
  return { ...bare(r), group_id: v.group, ...(vid !== m.current ? { version: vid } : {}), ...(without.length ? { without } : {}) }
})
/** Only the name stays in the words, as a word: nobody comes along. */
export const bareName = (r: MentionRef, bar = MAKING): void => { if (bar === MAKING) useGenerate.getState().removeMention(r.group_id); else bar.write(bar.text().split(`@${r.name}`).join(r.name)) }
export interface Made { profile_id?: string | null; version?: string | null; without?: string[]; called?: string | null; colours?: string; unsaid?: boolean }
/** A picture's words in the bar again: its people in the version, without the pictures, and called what it was made with. */
export function asMade(had: MentionRef[], made: Made[] | undefined, all: Member[] = members()): MentionRef[] {
  return had.map((r) => {
    const w = made?.find((x) => x.profile_id && x.profile_id === r.profile_id), m = all.find((x) => x.id === r.profile_id), v = versionOf(m, w?.version)
    if (!w || !m || !v) return r
    const without = (w.without ?? []).filter((x) => v.basis.some((b) => b.asset_id === x))
    const { unsaid: _u, ...rest } = bare(r)
    return { ...rest, ...(w.unsaid ? { unsaid: true } : {}), called: w.called ?? null, colours: w.colours === 'words' ? 'words' : 'codes', group_id: v.group, ...(v.id !== m.current ? { version: v.id } : {}), ...(without.length ? { without } : {}) }
  })
}
/** Why a picture does not go, or what a click on it does. */
export const stateWords = (s: State, model: string, max: number): string =>
  s === 'out' ? 'left out of this picture — click to take it along' : s === 'there' ? 'it is a basis picture of the bar already' : s === 'room' ? (max ? `no room: ${model} takes ${max} basis pictures` : `${model} takes no basis pictures`) : 'click to leave it out of this picture'

// ---- the list while a name is written ----------------------------------------------------------------------------------------------------
/** `at`: where the `@` stands in the words (null: no list); `i`: the entry the arrow keys are on; `bar`: whose words. */
export const useNames = create<{ at: number | null; q: string; i: number; bar: string }>()(() => ({ at: null, q: '', i: 0, bar: 'st-words' }))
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
export function follow(text: string, caret: number, typed: boolean, bar = MAKING): void {
  const a = asking(text, caret), s = useNames.getState()
  if (!a || (!typed && (s.at !== a.at || s.bar !== bar.id))) { hush(); return }
  if (s.at !== a.at || s.q !== a.q || s.bar !== bar.id) useNames.setState({ ...a, i: 0, bar: bar.id })
}
const field = (bar: Bar) => document.getElementById(bar.id) as HTMLTextAreaElement | null
/** The words written and the caret put behind them: at once for somebody who is typing, whose next key may come before the next frame; from a button or a menu one frame later, when that has closed.
 *  Once somebody has typed on, the caret is theirs. */
const write = (bar: Bar, text: string, caret: number): void => {
  const place = (): HTMLTextAreaElement | null => { const f = field(bar); if (!f || f.value !== text) return null; f.focus(); f.setSelectionRange(caret, caret); return f }
  const typing = !!field(bar) && document.activeElement === field(bar)
  flushSync(() => bar.write(text))
  const f = typing ? place() : null
  requestAnimationFrame(() => { if (!f || document.activeElement !== f) place() })
}
/** The name into the words, where it was being written. */
export function take(m: Member, bar = MAKING): void {
  const { at, q } = useNames.getState(), text = bar.text()
  if (at === null) return
  const head = `${text.slice(0, at)}@${m.name} `
  hush(); write(bar, head + text.slice(at + 1 + q.length).replace(/^ /, ''), head.length)
}
/** By the mouse: an `@` where the caret is, and the list. */
export function askName(): void {
  const text = MAKING.text(), f = field(MAKING), at = f ? f.selectionStart : text.length
  if (useNames.getState().at !== null) { hush(); return }
  const lead = at > 0 && !/\s/.test(text[at - 1]) ? ' ' : ''
  setBand(true)
  write(MAKING, `${text.slice(0, at)}${lead}@${text.slice(at)}`, at + lead.length + 1)
  useNames.setState({ at: at + lead.length, q: '', i: 0, bar: MAKING.id })
  if (!f) toWords()
}
export const nobody = (): string | null => (!useSession.getState().project?.open ? 'open a project first' : useGenerate.getState().panel.prompt_mode === 'json' ? 'in JSON a name is typed: @ and the name' : !members().length ? 'nobody is in the cast yet' : null)
/** A model's name, and how many basis pictures it takes: the bar's, or the change's. */
export const taking = (id: string, max?: number): { model: string; max: number } => { const c = useSession.getState().capabilities?.models[id]; return { model: c?.label.replace(/ · JSON$/, '') ?? 'this model', max: max ?? c?.max_refs ?? 0 } }
export const takes = (p: Panel): { model: string; max: number } => taking(panelModelOf(p, useSession.getState().capabilities))
export const changeTakes = (): { model: string; max: number } => {
  const p = useAiPanel.getState(), m = aiModels({ p, caps: useSession.getState().capabilities })
  return p.op === 'instruct' ? taking(m.instructModel ?? '', m.changeMax) : taking(m.inpaintModel, m.refsMax(m.inpaintModel))                                   // D305: a change by words has the picture itself as its first
}
