// proto05 4f (D304): a shot's graph as the Shot room shows it — what each kind of step is called here and which are offered, the pictures on a
// card, what feeds a step and which of that has to be made first. Pure: clipStore.ts makes the steps, ShotGraph.tsx draws them.
import type { Graph, GraphKind, GraphNode, GraphPlan, GraphPlanNode, ParamCaps } from '../api/types'
import { GROUP, GROUP_IN, GROUP_OUT, kindLabel } from '../ui2/clay/draftLayout'
import { nodeAt, shownTake, split } from '../ui2/clay/draftStore'
import { givesWord, socketWord } from '../ui2/clay/graphWords'
import { clipOf, wayOf, WAYS } from './clips'

/** The steps a shot is made of here, each by what it gives. */
const KINDS: Record<string, string> = {
  picture_asset: 'A picture from the Bin', keyframe: 'One keyframe', keyframes: 'The shot’s keyframes', shot_time: 'The shot’s length', scene_sequence: 'The clay’s movement', sequence_asset: 'A film to follow', frame: 'One image of a clip',
  picture_to_clip: 'A clip from a picture', clip_from_depth: 'A clip along a movement', clip_from_references: 'A clip from pictures of the cast', film: 'A film of one’s own', extend: 'A clip goes on (experimental)',
}
/** Kinds of today's loom2 that are not offered here, each with its reason (the test reads it). One that is in a graph already still shows. */
export const NOT_YET: Record<string, string> = {
  frames_bench: 'placed by today’s Frames bench, never added by hand',
  shot_keys: 'a shot here has its keyframes themselves',
  sketch_keys: 'a picture is made from the lines first (A picture from what is drawn…), and that is a keyframe',
  scene_pass: 'today’s clay picture of a scene; here a picture is drawn over the clay in the clay itself',
  redraw: 'as scene_pass: Draw over it, in the clay',
  graph_output: 'joins two graphs of a shot; here a shot has one',
  speaking: 'needs a line that is spoken: the sound comes with the finishing (wave 5)',
  animate_figure: 'Layered (BQ4, wave 5)', depth_difference: 'Layered (BQ4, wave 5)', shade: 'Layered (BQ4, wave 5)', over: 'Layered (BQ4, wave 5)', mask_from_depth: 'Layered (BQ4, wave 5)', mask_union: 'Layered (BQ4, wave 5)', matte_performance: 'Layered (BQ4, wave 5)',
  matte: 'the finishing (wave 5)', video_pass: 'the finishing (wave 5)',
}
type Words = { label?: string; help?: string; options?: Record<string, string> }
const ANOTHER = 'Another seed makes another one with the same words and settings.', FIT = 'It is brought to what the model can make; what runs is said below.'
/** Settings in the words of this version, by kind and name; `*`: of every kind. */
const SETTINGS: Record<string, Words> = {
  '*.frames': { label: 'images', help: `How many images the clip has. ${FIT}` }, '*.width': { help: `How wide the clip is. ${FIT}` }, '*.height': { help: `How high the clip is. ${FIT}` },
  '*.seed': { help: ANOTHER }, '*.seeds': { help: ANOTHER }, '*.preset': { label: 'how thoroughly', options: { draft: 'as usual' } },
  '*.gap_words': { help: 'What happens between one picture and the next, a line for each; they follow the clip’s own words.' },
  'picture_to_clip.model_id': { help: 'What makes the clip. Its own words say what it takes: a last picture, pictures held on the way, sound.' },
  '*.lora_high': { help: 'The small file that lets Wan make a clip in 4 steps, on its first half. Off: 20 steps, slower and a little less flat. Steps and CFG stay as you set them.' },
  '*.lora_low': { help: 'The same on its second half.' },
  '*.lora_high_strength': { label: 'strength, first half', help: 'How strongly that small file works on the first half of the steps, where the movement is made. As usual: 0.7 for Wan, 1 for Fun Control.' },
  '*.lora_low_strength': { label: 'strength, second half', help: 'The same on the second half, where the detail is made. As usual: 1.' },
  '*.turbo_strength': { label: 'quick file’s strength', help: 'How strongly the small file works that lets the model make a clip in a few steps. As usual: 1. At 0 it is left out, which wants many more steps.' },
  'clip_from_depth.start_fit': { label: 'its first picture', help: 'The keyframe is the clip’s first image, cropped to its frame, with everybody in it as they stand there. Or it shows one person only, who is fitted in whole, with a border round them, and plays the movement.',
    options: { crop: 'the clip’s first image', border: 'one person, with a border' } },
  'picture_asset.asset_id': { label: 'the picture' }, 'sequence_asset.asset_id': { label: 'the film', help: 'A film of depth or of poses; the clip moves as it does.' },
  'frame.index': { label: 'which image', help: 'Counted from 0, the first one of the clip.' },
  'scene_sequence.sequence': { label: 'what of it', help: 'What is drawn of the shot’s clay, through its camera, for a clip to follow.', options: { depth: 'its depth', pose: 'its poses' } },
  'extend.prompt_text': { help: 'What happens next. Without words, the clip’s own.' },
}
const inHere = (kind: string, d: ParamCaps): ParamCaps => {
  const w = { ...SETTINGS[`*.${d.key}`], ...SETTINGS[`${kind}.${d.key}`] }
  return { ...d, ...(w.label ? { label: w.label } : {}), ...(w.help ? { help: w.help } : {}), ...(w.options && d.options ? { options: d.options.map((o) => (w.options![String(o.value)] ? { ...o, label: w.options![String(o.value)] } : o)) } : {}) }
}
/** The kinds of the server, named and offered as this room does. */
export const hereKinds = (kinds: GraphKind[]): GraphKind[] => kinds.map((k) => ({ ...k, label: KINDS[k.name] ?? k.label, offered: k.offered !== false && !NOT_YET[k.name], props: k.props.map((d) => inHere(k.name, d)) }))

/** A step by its own name; a way to a clip as the list at the left has it; else by its kind. */
export const stepName = (n: GraphNode, kinds: GraphKind[], g: Graph | null = null): string => { const way = n.label ? null : wayOf(n, g); return n.label || WAYS.find((w) => w.way === way)?.label || kindLabel(kinds, n.kind) }
export const givesClip = (n: GraphNode, kinds: GraphKind[]): boolean => Object.values(kinds.find((k) => k.name === n.kind)?.outputs ?? {}).includes('clip')
/** Steps that make a clip and are none of the ways at the left: only the graph has them. */
export const otherClips = (g: Graph | null, kinds: GraphKind[]): GraphNode[] => (g?.nodes ?? []).filter((n) => !wayOf(n, g) && (givesClip(n, kinds) || n.takes.some((t) => clipOf(t))))

// ---- what feeds what ---------------------------------------------------------------------------------------------------------------------------
/** The steps that feed one, by their flat ids; through a group's border to what stands on its other side. */
export function feedersOf(g: Graph, flat: string): string[] {
  const { path, id } = split(flat), at = (x: string) => [...path, x].join('/'), n = nodeAt(g, flat)
  if (n?.kind === GROUP_IN) return []
  return Object.values(n?.inputs ?? {}).flatMap((r) => {
    const f = nodeAt(g, at(r.node))
    if (f?.kind === GROUP) { const inner = f.graph?.nodes.find((x) => x.kind === GROUP_OUT)?.inputs[r.out]; return inner ? [`${at(r.node)}/${inner.node}`] : [] }
    if (f?.kind === GROUP_IN) { const outer = path.length ? nodeAt(g, path.join('/'))?.inputs[r.out] : undefined; return outer ? [[...path.slice(0, -1), outer.node].join('/')] : [] }
    return id && f ? [at(r.node)] : []
  })
}
/** Where a line comes from, through a group's border; null: nothing leads there. */
const source = (g: Graph, path: string[], r: { node: string; out: string }): string | null => {
  const f = nodeAt(g, [...path, r.node].join('/'))
  if (f?.kind !== GROUP_IN) return f ? [...path, r.node].join('/') : null
  const outer = path.length ? nodeAt(g, path.join('/'))?.inputs[r.out] : undefined
  return outer ? source(g, path.slice(0, -1), outer) : null
}
/** What a step still has to be given: the first of its openings that needs something and has nothing. */
function lacks(g: Graph, flat: string, kinds: GraphKind[]): string | null {
  const n = nodeAt(g, flat), k = kinds.find((x) => x.name === n?.kind), { path } = split(flat)
  if (!n || !k) return null
  const has = Object.entries(n.inputs).filter(([, r]) => source(g, path, r)).map(([i]) => i)
  if ('keys' in k.inputs && !has.some((i) => ['start', 'keys', 'more_keys'].includes(i) || i.startsWith('key:'))) return 'start'
  return Object.keys(k.inputs).find((i) => !k.optional.includes(i) && !has.includes(i)) ?? null
}
/** Why a step cannot be made because of a line that is missing: its own, or one of a step that feeds it. */
export function unfinished(g: Graph | null, flat: string, kinds: GraphKind[]): string | null {
  const seen = new Set<string>()
  const walk = (f: string): [string, string] | null => {
    if (!g || seen.has(f)) return null
    seen.add(f)
    const its = lacks(g, f, kinds)
    if (its) return [f, its]
    for (const x of feedersOf(g, f)) { const deeper = walk(x); if (deeper) return deeper }
    return null
  }
  const found = walk(flat), n = found && g && nodeAt(g, found[0])
  if (!found || !n) return null
  const type = kinds.find((k) => k.name === n.kind)?.inputs[found[1]] ?? '', opening = `“${socketWord(found[1], type, 'in')}”`
  return `${found[0] === flat ? `Nothing leads to ${opening} yet` : `Before it, nothing leads to ${opening} of ${stepName(n, kinds, g)} yet`}: pull a line there from a step that gives ${givesWord(type)}.`
}
/** The first step on the way to this one that a model has to make first: not made yet, or made before something was changed. */
export function firstOf(g: Graph | null, plan: GraphPlan | null, flat: string): GraphPlanNode | null {
  const seen = new Set<string>()
  const walk = (f: string): GraphPlanNode | null => {
    if (!g || seen.has(f)) return null
    seen.add(f)
    for (const x of feedersOf(g, f)) { const deeper = walk(x); if (deeper) return deeper; const p = plan?.nodes.find((y) => y.id === x); if (p?.gpu && p.state !== 'done') return p }
    return null
  }
  return walk(flat)
}

/** The pictures on a step's card: what it made last, else what is chosen in it. `keyframes`: the pictures of the shot's, `of`: that of one. */
export function seenOn(n: GraphNode, keyframes: string[], of: (keyframe: string) => string | null): string[] {
  const p = n.props as { keyframe?: string; asset_id?: string }
  if (n.kind === 'keyframes') return keyframes.slice(0, 4)
  if (n.kind === 'keyframe') return [p.keyframe ? of(p.keyframe) : keyframes[0]].filter((x): x is string => !!x)
  const made = shownTake(n)?.outputs, its = made && (made.out ?? Object.values(made)[0])?.asset_id
  return [its ?? p.asset_id].filter((x): x is string => !!x)
}
