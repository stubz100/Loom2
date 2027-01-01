// proto05 wave 4b, 4c (D304): what is read out of a shot's graph — the ways to a clip in it, their takes, which clip is an older one, what a
// press would make, the words as the model gets them. Pure: clipStore.ts holds the state.
import type { Clip, Graph, GraphNode, GraphPlanNode, GraphTake, I2vModelCaps } from '../api/types'
import { CAMERA_MOVES, DEFAULT_CAMERA } from '../suites/animate/animateStore'
import { gapsOf } from '../ui2/clay/gapWords'

export type Way = 'keyframes' | 'clay' | 'one' | 'cast' | 'film'
/** The ways that are offered, in their order: what each is called and what it takes. */
export const WAYS: { way: Way; label: string; needs: string }[] = [
  { way: 'keyframes', label: 'From the keyframes', needs: 'Each keyframe is held at its moment, and a model makes what happens between them' },
  { way: 'clay', label: 'From the clay’s movement', needs: 'The camera and everybody move as they do in the shot’s clay, and the keyframes say how it looks' },
  { way: 'one', label: 'From one keyframe', needs: 'It begins with one keyframe, and a model lets it move by your words; it can end on another picture' },
  { way: 'cast', label: 'From pictures of the cast', needs: 'Pictures of who and what is in it, and your words; no keyframe is held' },
  { way: 'film', label: 'A film of one’s own', needs: 'A film you bring in, as much of it as the shot is long; no model runs' },
]
/** The node that feeds an input of this one. */
export const feeds = (n: GraphNode, g: Graph | null, input: string): GraphNode | null => { const id = (n.inputs as Record<string, { node: string } | undefined>)[input]?.node; return g?.nodes.find((x) => x.id === id) ?? null }
/** The way a node of the graph is; none: it makes no clip, or one that today's loom2 drafts. */
export function wayOf(n: GraphNode, g: Graph | null): Way | null {
  if (n.kind === 'picture_to_clip') return feeds(n, g, 'keys')?.kind === 'keyframes' ? 'keyframes' : !n.inputs.keys && feeds(n, g, 'start')?.kind === 'keyframe' ? 'one' : null
  if (n.kind === 'clip_from_depth') return feeds(n, g, 'guide')?.kind === 'scene_sequence' && feeds(n, g, 'keys')?.kind === 'keyframes' ? 'clay' : null
  if (n.kind === 'clip_from_references') return feeds(n, g, 'shot')?.kind === 'shot_time' ? 'cast' : null
  return n.kind === 'film' ? 'film' : null
}

// ---- the clay's movement ---------------------------------------------------------------------------------------------------------------------
export type Follows = 'depth' | 'pose'
/** What of the clay a clip follows. */
export const followsOf = (n: GraphNode, g: Graph | null): Follows => ((feeds(n, g, 'guide')?.props as { sequence?: Follows } | undefined)?.sequence ?? 'depth')
const placeOf = (m: I2vModelCaps, v: Follows): number | undefined => (m.recipes.follows as Partial<Record<Follows, number>> | undefined)?.[v]
/** S3b (D315): the models whose clip follows this of the clay, the one offered first at the head. */
export const following = (along: Record<string, I2vModelCaps> | null | undefined, v: Follows): [string, I2vModelCaps][] =>
  Object.entries(along ?? {}).filter(([, m]) => placeOf(m, v) != null).sort((a, b) => placeOf(a[1], v)! - placeOf(b[1], v)!)
/** What a clip followed: the film of the clay its model was given. */
export function followedBy(c: Clip | null | undefined): { asset: string; kind: Follows } | null {
  const g = (c?.params as { recipe?: { guide?: { asset_id: string; kind?: Follows } | null } } | undefined)?.recipe?.guide
  return g?.asset_id ? { asset: g.asset_id, kind: g.kind ?? 'depth' } : null
}
/** How the clay has to be drawn for a clip, and why it has to be now; from the plan. */
export interface Drawn { asset: string | null; owed: 'never' | 'changed' | 'length' | 'size' | null; kind: Follows; frames: number; fps: number; width: number; height: number }
export const drawnFor = (p: GraphPlanNode | null | undefined): Drawn | null => ((p?.runs as { drawn?: Drawn } | null | undefined)?.drawn ?? null)
/** The name its words have in the node. */
export const wordsIn = (n: GraphNode): 'prompt' | 'prompt_text' => (n.kind === 'clip_from_depth' ? 'prompt' : 'prompt_text')

// ---- what one begins with and ends on ------------------------------------------------------------------------------------------------------
export type Pick = { keyframe: string } | { picture: string }
/** Nodes that feed one way alone: another way does not change with them. */
const OWN = new Set(['keyframe', 'picture_asset', 'scene_sequence'])
export function pickOf(f: { kind?: unknown; props?: unknown } | null | undefined): Pick | null {
  const p = f?.props as { keyframe?: string; asset_id?: string } | undefined
  return f?.kind === 'keyframe' && p?.keyframe ? { keyframe: p.keyframe } : f?.kind === 'picture_asset' && p?.asset_id ? { picture: p.asset_id } : null
}
export const pickedIn = (n: GraphNode, g: Graph | null, input: 'start' | 'end'): Pick | null => pickOf(feeds(n, g, input))
/** Those of its own feeders that nobody else reads, out of the list. */
function dropFed(nodes: GraphNode[], ids: string[]): GraphNode[] {
  const gone = nodes.filter((x) => ids.includes(x.id) && OWN.has(x.kind) && !nodes.some((y) => Object.values(y.inputs).some((r) => r.node === x.id)))
  for (const x of gone) nodes.splice(nodes.indexOf(x), 1)
  return gone
}
/** It begins with, or ends on, this one from now on; null: it ends on nothing. In the graph's own list (draftStore's edit). */
export function pickFor(nodes: GraphNode[], id: string, input: 'start' | 'end', what: Pick | null): void {
  const n = nodes.find((x) => x.id === id), was = n?.inputs[input]?.node
  if (!n) return
  delete n.inputs[input]
  if (was) dropFed(nodes, [was])
  if (!what) return
  const base = 'keyframe' in what ? 'keyframe' : 'picture', taken = new Set(nodes.map((x) => x.id))
  let nid = base
  for (let i = 2; taken.has(nid); i++) nid = `${base}_${i}`
  nodes.push({ id: nid, kind: 'keyframe' in what ? 'keyframe' : 'picture_asset', label: input === 'start' ? 'the keyframe it starts with' : 'what it ends on', props: 'keyframe' in what ? { keyframe: what.keyframe } : { asset_id: what.picture },
    inputs: {}, takes: [], graph: null, picked: null, at: null, keys: {}, source: null })
  n.inputs[input] = { node: nid, out: 'out' }
}
/** The way out of the list, with what fed it alone; what went, to be put back. */
export function dropWay(nodes: GraphNode[], id: string): GraphNode[] {
  const n = nodes.find((x) => x.id === id)
  if (!n) return []
  nodes.splice(nodes.indexOf(n), 1)
  return [...dropFed(nodes, Object.values(n.inputs).map((r) => r.node)), n]
}
export const waysIn = (g: Graph | null): GraphNode[] => (g?.nodes ?? []).filter((n) => wayOf(n, g))

export const clipOf = (t: GraphTake | null | undefined): string | null => t?.outputs.out?.clip_id ?? null
export const pictureOf = (t: GraphTake | null | undefined): string | null => t?.outputs.out?.asset_id ?? null
export interface Taken { node: GraphNode; i: number; take: GraphTake }
/** Every clip of the shot that was made here, the newest first. */
export const takesOf = (g: Graph | null): Taken[] => (g?.nodes ?? []).flatMap((node) => node.takes.map((take, i) => ({ node, i, take }))).filter((t) => clipOf(t.take)).sort((a, b) => (a.take.at < b.take.at ? 1 : -1))
export const takeWith = (g: Graph | null, clip: string | null | undefined): Taken | null => (clip ? takesOf(g).find((t) => clipOf(t.take) === clip) ?? null : null)
/** Its keyframes, their moments or the shot's length were changed since. Other words or another seed do not make a clip older. */
export const older = (t: GraphTake, p: GraphPlanNode | null | undefined): boolean => !!t.fed && !!p?.fed && t.fed !== p.fed

/** A press with nothing changed makes another clip, so it needs another seed; with something changed it keeps the one that shows. */
export const needsSeed = (n: GraphNode, p: GraphPlanNode | null | undefined, asked: readonly string[]): boolean => !!p?.now && (n.takes.some((t) => t.fingerprint === p.now) || asked.includes(p.now))
export const drawn = (): number => Math.floor(Math.random() * 2 ** 31)
/** Its seed; a film has none, and a clip that goes on takes its own. */
export const seedOf = (n: GraphNode): number | null => { const p = n.props as { seeds?: number[]; seed?: number }; return n.kind === 'film' || n.kind === 'extend' ? null : Number(p.seeds?.[0] ?? p.seed ?? 0) }
export const seedIs = (n: GraphNode, v: number): Record<string, unknown> => (n.kind === 'picture_to_clip' ? { seeds: [v] } : { seed: v })
/** It is made already, just as the form stands: its take. */
export const madeAs = (n: GraphNode, p: GraphPlanNode | null | undefined): GraphTake | null => (p?.now ? n.takes.find((t) => t.fingerprint === p.now) ?? null : null)

/** What stands beside each keyframe in the form: whether words follow it (one that stands on the clip's last frame ends it). */
export function gapAfter(n: GraphNode, p: GraphPlanNode | null | undefined, moments: number): boolean[] {
  const frames = Number(p?.runs?.frames ?? 0)
  return Array.from({ length: moments }, (_, i) => !frames || i < gapsOf(n, frames, p?.held).length)
}

/** The sizes a model has names for. */
export type Size = [number, number]
export function sizesOf(m: { geometry: I2vModelCaps['geometry'] } | null | undefined): { small: Size; large: Size } | null {
  const t = (m?.geometry.tiers ?? {}) as Record<string, number[]>
  return t.draft ? { small: [t.draft[0], t.draft[1]], large: t.hd ? [t.hd[0], t.hd[1]] : [t.draft[0], t.draft[1]] } : null
}
/** The settings that go with another model: its own size of the same name, its own rate, a move of the camera where it makes one, and none of
 *  the LoRA files it cannot load. */
export function withModel(was: I2vModelCaps | null | undefined, now: I2vModelCaps | null | undefined, w: number, h: number): Record<string, unknown> {
  const a = sizesOf(was), b = sizesOf(now), is = (s?: Size) => s?.[0] === w && s[1] === h, next = a && b ? (is(a.small) ? b.small : is(a.large) ? b.large : null) : null
  return { ...(next ? { width: next[0], height: next[1] } : {}), fps: null, camera: now?.recipes.camera ? DEFAULT_CAMERA : null, ...(now?.lora_slots ? {} : { loras: null }) }
}
/** It can be told on which picture the clip ends: as its last one, or as one held on its last image. */
export const endsOn = (m: I2vModelCaps | null | undefined): boolean => !!m && (m.recipes.flf || !!m.recipes.beats)
export const MOVES = CAMERA_MOVES
/** A model's preset by its own name, without the word this version has given up. */
export const presetName = (m: I2vModelCaps | null | undefined, key: string): string => (m?.presets[key] ?? key).replace(/^Draft\b[ ·]*/i, '') || key

/** The model that reads pictures of the cast, by its name alone: what it does stands beside it. */
export const readerName = (r: { short: string } | null | undefined): string => (r?.short ?? '').replace(/\s+references?$/i, '')

export const lasts = (seconds: number | null | undefined): string => (!seconds ? '' : seconds < 90 ? `≈ ${Math.round(seconds / 5) * 5} s` : `≈ ${Math.round(seconds / 30) / 2} min`)
