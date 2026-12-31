// D303: how a picture, a clip or a 3D model was made, read from the record it carries: the words as they were typed and as the model got them,
// the model, the seed, what it was made from and who that is, the look, the clay, the LoRA files, and every other setting with the value that
// ran. A setting's name and its help are the server's declarations (`/capabilities.params`), so a new one shows up here by itself. What is
// empty is left out. Nothing is asked for or written here; PictureInfo.tsx draws it.
import type { Asset, Capabilities, ParamCaps } from '../api/types'
import { say } from './say'

export interface Row { key: string; label: string; value: string; help?: string; copy?: string }
export interface From { id: string; who: string; left?: string }
export interface Info {
  way: string                                              // what it is, in a few words
  words: { label: string | null; text: string }[]          // as typed; with labels when they were written field by field
  sent: string | null                                      // as the model got them, where that is something else
  not: { text: string; used: boolean } | null              // what should not be in it, and whether the model had a part for it
  rows: Row[]
  from: From[]
  look: { name: string; words: string; left: string[] } | null
  clay: { way: string; who: string } | null
  names: Row[]                                             // what the model was told for a name
  files: Row[]                                             // LoRA files
  rest: Row[]                                              // every other setting
}

type Bag = Record<string, unknown>
const bag = (v: unknown): Bag => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Bag) : {})
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const empty = (v: unknown): boolean => v == null || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v as object).length)
const num = (n: number): string => String(+n.toFixed(4))
/** How the clay was given, and how far that went (D307: by its depth, its poses or its lines). */
const clayWay = (c: Record<string, unknown>): string => {
  if (c.way === 'held') return `held to its ${c.shows === 'pose' ? 'poses' : c.shows === 'lines' ? 'lines' : 'depth'}${typeof c.hold === 'number' ? ` at ${num(c.hold)}` : ''}${typeof c.hold_until === 'number' && c.hold_until < 1 ? `, for ${Math.round(c.hold_until * 100)} % of the steps` : ''}`
  return `${c.shows === 'lines' ? 'only what was drawn over it by hand, ' : c.shows === 'both' ? 'with what was drawn over it by hand, ' : ''}${c.way === 'over' ? `painted over${typeof c.strength === 'number' ? ` at ${num(c.strength)}` : ''}` : 'as a guide'}`
}

// ---- what it is -------------------------------------------------------------------------------------------------------------------------
const MADE: Partial<Record<string, string>> = {
  t2i: 'made from words', i2i: 'refined', instruct: 'changed by words', take_apart: 'taken apart into layers', upscale: 'made larger', reangle: 'another angle of a picture', image_to_mesh: '3D model made from a picture', image_to_set: 'surface read from a picture',
  panorama: 'the place all round', frame_sides: 'one side, cut out', stage_shot: 'drawn over the clay', i2v: 'clip', segment: 'an outline', render: 'drawn from its layers', film_clip: 'part of a film',
}
const CAME: Partial<Record<string, string>> = {
  'clay-view': 'the clay as a camera sees it', 'stage-pass': 'drawn from the clay', 'frame-extract': 'one moment of a clip', 'surface-bake': 'a picture cast on a surface', 'set-bake': 'a picture cast on a place',
  'set-coverage': 'where a picture lies on a place', 'set-fill': 'the missing part of a place, painted', 'clean-plate': 'a place without what stood in it', 'surface-paint': 'painted onto a surface', 'cast-cut': 'cut out of a picture', 'image-to-mesh': '3D model made from a picture',
}
function wayOf(a: Asset, p: Bag, r: Bag): string {
  if (r.kind === 'inpaint') return r.outpaint ? 'made wider' : 'painted anew in one part'
  if (r.kind) return MADE[String(r.kind)] ?? 'made in today’s loom2'
  if (a.lineage_kind && CAME[a.lineage_kind]) return CAME[a.lineage_kind]!
  if (p.document_id) { const n = Number(p.layers) || 0; return `saved in the picture editor${n > 1 ? `, ${n} layers` : ''}` }
  if (a.suite === 'import' || p.imported_from) return 'brought in from a file'
  return 'not made by a model here'
}

// ---- its words --------------------------------------------------------------------------------------------------------------------------
/** The fields of the Tree by the names they have in the band. */
const FIELDS: [string, string][] = [['scene', 'the picture'], ['subjects', ''], ['lighting', 'light'], ['mood', 'mood'], ['style', 'art style'], ['background', 'background'], ['composition', 'arranged'], ['color_palette', 'colours'], ['camera', 'camera']]
const OF_ONE: [string, string][] = [['description', ''], ['position', 'where'], ['action', 'doing'], ['pose', 'pose']]
const CAMERA: [string, string][] = [['distance', 'shot size'], ['angle', 'angle'], ['lens', 'lens'], ['depth_of_field', 'depth of field'], ['f-number', 'aperture']]
const said = (o: Bag, names: [string, string][]): string => names.map(([k, l]) => { const v = o[k], t = typeof v === 'number' ? num(v) : text(v); return t && (l ? `${l}: ${t}` : t) }).filter(Boolean).join('\n')
export function fieldWords(j: Bag): Info['words'] {
  const out: Info['words'] = [], known = new Set(FIELDS.map(([k]) => k)), many = list(j.subjects).length > 1
  for (const [k, label] of FIELDS) {
    const v = j[k]
    if (k === 'subjects') list(v).forEach((s, i) => { const t = typeof s === 'string' ? s.trim() : said(bag(s), OF_ONE); if (t) out.push({ label: many ? `in it, ${i + 1}` : 'in it', text: t }) })
    else if (k === 'camera') { const t = typeof v === 'string' ? v.trim() : said(bag(v), CAMERA); if (t) out.push({ label, text: t }) }
    else { const t = Array.isArray(v) ? v.filter((x) => typeof x === 'string').join(', ') : text(v); if (t) out.push({ label, text: t }) }
  }
  for (const [k, v] of Object.entries(j)) if (!known.has(k) && !empty(v)) out.push({ label: k.replace(/_/g, ' '), text: typeof v === 'string' ? v : JSON.stringify(v) })
  return out
}
const same = (a: string, b: string): boolean => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()

// ---- its settings -----------------------------------------------------------------------------------------------------------------------
/** Shown above with a place of its own, or done after the picture was there. */
const ABOVE = new Set(['model_id', 'prompt_mode', 'prompt_text', 'negative', 'width', 'height', 'seeds', 'loras', 'refs', 'style_id', 'style_text', 'style_without', 'look', 'clay', 'count_after', 'tier'])
/** Means nothing unless the other one is on. */
const ONLY_WITH: Partial<Record<string, string>> = { turbo_strength: 'turbo', tile_size: 'tiled_vae' }
/** A 3D model's record has its four steps in one list, in this order. */
const PASSES = ['structure', 'shape', 'detail', 'texture']
/** What ran: the record's own value where it has one, else what was set. */
function ranWith(p: Bag, r: Bag): Bag {
  const out: Bag = { ...r, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v != null)) }
  if (r.kind === 'image_to_mesh') PASSES.forEach((name, i) => { for (const [of, key] of [['steps', `${name}_steps`], ['cfg', `${name}_cfg`]]) { const v = list(p[of])[i]; if (v != null && (name !== 'texture' || r.texture !== false)) out[key] = v } })
  out.refs = r.refs
  return out
}
/** The names of every model `/capabilities` speaks of: the picture models stand in one list, the 3D and clip models each with their own tool. */
const named = new WeakMap<object, Map<string, string>>()
function namesIn(caps: Capabilities): Map<string, string> {
  let out = named.get(caps)
  if (out) return out
  out = new Map(); named.set(caps, out)
  const walk = (x: unknown): void => {
    if (!x || typeof x !== 'object') return
    if (!Array.isArray(x)) { const o = x as Bag, id = o.model_id ?? o.id, name = o.short ?? o.label; if (typeof id === 'string' && typeof name === 'string' && !out!.has(id)) out!.set(id, name) }
    for (const [k, v] of Object.entries(x)) { const s = (v as Bag | null)?.short; if (typeof s === 'string' && !out!.has(k)) out!.set(k, s); walk(v) }          // the clip models: a table by their ids
  }
  walk(caps)
  return out
}
const modelName = (id: string, caps: Capabilities | null): string => (caps && (caps.models[id]?.label.replace(/ · JSON$/, '') ?? namesIn(caps).get(id))) ?? id
function shown(d: ParamCaps, v: unknown, mid: string, caps: Capabilities | null): string | null {
  if (empty(v) || (d.none_as != null && v === d.none_as)) return null
  if (typeof v === 'boolean') return v ? 'yes' : 'no'
  const o = d.options?.find((x) => x.value === v)
  if (o) return say(String(o.label))
  if (d.key === 'te_id') return caps?.models[mid]?.te_options?.find((t) => t.id === v)?.label ?? String(v)
  if (d.kind === 'model') return modelName(String(v), caps)
  if (typeof v === 'number') return `${num(v * (d.scale ?? 1))}${d.unit ? ` ${d.unit}` : ''}`
  return Array.isArray(v) ? (v.every((x) => typeof x !== 'object') ? v.join(', ') : null) : typeof v === 'object' ? null : String(v)
}

// ---- the rest -------------------------------------------------------------------------------------------------------------------------------
export const took = (s: number): string => (s < 60 ? `${s < 10 ? num(+s.toFixed(1)) : Math.round(s)} s` : `${Math.floor(s / 60)} min${Math.round(s % 60) ? ` ${Math.round(s % 60)} s` : ''}`)
const TURNED: Partial<Record<string, string>> = { front: 'from the front', side: 'from the side', behind: 'from behind' }
const PARTS: Record<string, string> = { words: 'its words', pictures: 'its pictures', loras: 'its LoRA files' }

export function infoOf(a: Asset, caps: Capabilities | null): Info {
  const p = bag(a.params), r = bag(p.recipe), ran = ranWith(p, r), mid = a.model_id ?? text(ran.model_id)
  const mentions = list(r.mentions).map(bag), clay = bag(r.clay), look = bag(p.look), refs = list(r.refs).map(bag).filter((x) => text(x.asset_id))

  const typed = r.prompt_json && !text(r.prompt_text) ? fieldWords(bag(r.prompt_json)) : [text(r.prompt_text)].filter(Boolean).map((t) => ({ label: null, text: t }))
  const got = text(a.prompt_text), words = typed.length ? typed : got ? [{ label: null, text: got }] : []
  const not = text(r.negative)

  const whole = a.kind === 'video' && a.frames && a.fps ? `${num(a.frames / a.fps)} s, ${num(a.fps)} pictures a second` : null
  const file = text(p.imported_from)
  const rows: Row[] = ([
    ['model', 'model', mid ? modelName(mid, caps) : text(p.model)],
    ['seed', 'seed', a.seed != null ? String(a.seed) : ''],
    ['size', 'size', a.w && a.h ? `${a.w} × ${a.h}` : ''],
    ['long', 'length', whole ?? ''],
    ['took', 'took', typeof a.timings?.wall_s === 'number' ? took(a.timings.wall_s) : ''],
    ['made', a.suite === 'import' ? 'brought in' : 'made', a.created_at ? new Date(a.created_at).toLocaleString() : ''],
    ['file', 'file', file.split(/[\\/]/).pop() ?? ''],
    ['tags', 'tags', (a.tags ?? []).join(', ')],
  ] as [string, string, string][]).filter(([, , v]) => v).map(([key, label, value]) => ({ key, label, value, ...(key === 'seed' ? { copy: value } : key === 'file' ? { help: file } : {}) }))

  const nameOf = new Map(mentions.map((m) => [m.group_id, text(m.name)] as const))
  const went = typeof p.refs === 'number' ? p.refs : refs.length, from: From[] = [], add = (id: string, who: string, left?: string) => { if (id && !from.some((x) => x.id === id)) from.push({ id, who, ...(left ? { left } : {}) }) }
  if (text(clay.asset_id)) add(text(clay.asset_id), 'the clay')
  refs.forEach((x, i) => add(text(x.asset_id), nameOf.get(x.mention) ?? '', i >= went ? 'there was no room for it: the model was not shown it' : undefined))
  for (const id of list(look.pictures)) add(String(id), 'the look')
  for (const id of a.parents ?? []) add(id, '')

  const words2 = text(p.style_text), left = list(r.style_without).map((x) => PARTS[String(x)] ?? String(x))
  const who = list(clay.who).map(bag).map((w) => [text(w.name), TURNED[text(w.turned)]].filter(Boolean).join(' ')).filter(Boolean).join(', ')
  const declared = ((caps?.params as Record<string, ParamCaps[]> | undefined)?.[String(r.kind)] ?? []).filter((d) => d.role !== 'allowed' && !ABOVE.has(d.key))
  const rest = declared.flatMap((d): Row[] => {
    if (ONLY_WITH[d.key] && !ran[ONLY_WITH[d.key]!]) return []
    if (d.key === 'ref_max_px' && !refs.length) return []
    const value = shown(d, ran[d.key], mid, caps)
    return value === null ? [] : [{ key: d.key, label: say(d.label), value, ...(d.help ? { help: say(d.help) } : {}) }]
  })
  if (!r.kind && typeof p.steps === 'number') rest.push({ key: 'steps', label: 'steps', value: String(p.steps) })       // another program's, written into the file

  return {
    way: wayOf(a, p, r), words, sent: got && typed.length && !typed.some((w) => same(w.text, got)) ? got : null, not: not ? { text: not, used: p.negative_used !== false } : null, rows, from,
    look: text(look.name) || words2 ? { name: text(look.name), words: words2, left } : null,
    clay: clay.way ? { way: clayWay(clay), who } : null,
    names: mentions.filter((m) => text(m.name)).map((m) => ({ key: text(m.group_id), label: text(m.name), value: [text(m.called) ? `told as “${text(m.called).replace('{pictures}', 'its picture')}”` : 'told by name', list(m.without).length ? `${list(m.without).length} of the basis pictures left out` : ''].filter(Boolean).join(', ') })),
    files: list(p.loras ?? r.loras).map(bag).map((l) => ({ key: text(l.model_id), label: text(l.lora_name).split(/[\\/]/).pop()!.replace(/\.safetensors$/, '') || text(l.model_id), value: num(Number(l.strength ?? 1)) })),
    rest,
  }
}
/** Everything as text, for the clipboard. */
export function asText(i: Info): string {
  const rows = (xs: Row[]) => xs.map((x) => `${x.label}: ${x.value}`)
  return [i.way, '', ...i.words.map((w) => (w.label ? `${w.label}: ${w.text}` : w.text)), ...(i.not ? ['', `not: ${i.not.text}`] : []), '', ...rows(i.rows), ...(i.look ? [`look: ${[i.look.name, i.look.words].filter(Boolean).join(' — ')}`] : []), ...(i.clay ? [`clay: ${[i.clay.way, i.clay.who].filter(Boolean).join(', ')}`] : []),
    ...rows(i.names), ...rows(i.files), ...rows(i.rest)].join('\n').replace(/\n{3,}/g, '\n\n').trim()
}
