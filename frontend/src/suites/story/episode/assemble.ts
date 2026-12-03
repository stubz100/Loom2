// D125 (S13, proto01_UIcomp 04 §3.4; SP6): the cut from the Flow — one route (play mode's walk, a pick at each Choice), each visual node's
// shot at its approved version (bin.ts: the final one, else the current), stamped; *Assemble again* keeps the trims and the dissolves where
// the same shots follow each other; a lane clip whose shot has a newer approved take is *changed*, and *Update* swaps it with its trims kept
// (RC3's rule). Pure: assemble.test.ts.
import type { AssembleReport, CutTracks, FlowGraph, FlowNode, FlowOption, StoryVariable } from '../../../api/types'
import { optionsAvailable, startPlay, stepPlay } from '../flow/play'
import { clampOverlaps, type Lane, type LaneClip } from './lane'
import { newerOf, stateOf, type ShotOutput, type StripState } from './outputs'

export interface RouteChoice { node: FlowNode; options: FlowOption[]; pick: string }
interface ShotLike { id: string; name: string; current: string; versions: { id: string; state: string; clip_id?: string | null }[] }
type Outputs = Record<string, readonly ShotOutput[] | undefined>
interface ClipLike { id: string; frames: number; fps: number }

/** One route of the Flow: from the Start, play mode's walk with `picks` at each Choice (an unpicked one, or a pick no longer offered, takes
 *  its first available option). The visual nodes in order and the Choices met with the options they offered. A node met again ends it. */
export function walkRoute(graph: FlowGraph, nodes: Record<string, FlowNode>, variables: StoryVariable[], picks: Record<string, string>): { nodes: FlowNode[]; choices: RouteChoice[] } {
  let s = startPlay(graph, nodes, variables)
  const seen = new Set<string>()
  const out: FlowNode[] = [], choices: RouteChoice[] = []
  while (!s.ended && s.node && !seen.has(s.node)) {
    seen.add(s.node)
    const n = nodes[s.node]
    if (s.waiting === 'choice') {
      const options = optionsAvailable(n, s.vars)
      if (!options.length) break
      const pick = options.some((o) => o.id === picks[n.id]) ? picks[n.id] : options[0].id
      choices.push({ node: n, options, pick })
      s = stepPlay(s, graph, nodes, pick)
    } else { out.push(n); s = stepPlay(s, graph, nodes) }
  }
  return { nodes: out, choices }
}

/** The route's name from its picks ("Stay", "Stay · Left"), empty for a Flow without a Choice. */
export const routeLabel = (choices: RouteChoice[]): string => choices.map((c) => c.options.find((o) => o.id === c.pick)?.label || c.pick).join(' · ')
/** The picks a cut keeps (`Timeline.route`): a Choice node id → its option id. */
export const routePicks = (choices: RouteChoice[]): Record<string, string> => Object.fromEntries(choices.map((c) => [c.node.id, c.pick]))

/** The lane of a route: each visual node's shot at its best output (K8a, D214: final, else draft, else animatic), its whole clip, stamped
 *  (shot, version, node); `missing` names the nodes without a shot or an output yet. With `prev` (Assemble again) a shot already on the lane
 *  keeps its clip and trims (Q13: a strip is a fixed copy — a newer output is the author's Update), and a dissolve is kept where the same two
 *  shots still follow each other. */
export function assembleLane(route: FlowNode[], shots: ShotLike[], clips: Map<string, ClipLike>, fps: number, prev: Lane | null = null, outputs: Outputs = {}): { lane: Lane; missing: string[] } {
  const out: LaneClip[] = [], missing: string[] = []
  for (const n of route) {
    const sh = n.shot_id ? shots.find((x) => x.id === n.shot_id) : undefined
    const kept = sh ? prev?.clips.find((x) => x.shot?.id === sh.id && clips.has(x.source)) : undefined
    if (sh && kept) { out.push({ ...kept, shot: { ...kept.shot!, node: n.id } }); continue }
    const best = sh ? outputs[sh.id]?.[0] : undefined
    const c = best ? clips.get(best.clip_id) : undefined
    if (!sh || !best || !c) { missing.push(sh?.name || n.title || n.type); continue }
    out.push({ id: `${c.id}-${n.id}`, source: c.id, in: 0, out: c.frames, ...(c.fps !== fps ? { fps: c.fps } : {}), shot: { id: sh.id, version: best.version, node: n.id } })
  }
  const pairOv = (a: string | undefined, b: string | undefined): number => {
    if (!prev || !a || !b) return 0
    const j = prev.clips.findIndex((x, k) => k > 0 && x.shot?.id === b && prev.clips[k - 1].shot?.id === a)
    return j > 0 ? prev.overlaps[j] ?? 0 : 0
  }
  const lane: Lane = { fps, clips: out, overlaps: out.map((c, i) => (i ? pairOv(out[i - 1].shot?.id, c.shot?.id) : 0)) }
  return { lane: { ...lane, overlaps: clampOverlaps(lane) }, missing }
}

// ---- U7b (D157, proto01_UI2 05 §1): the new shell's Assemble — K8a (D214): each shot at its best output, any state ----
/** F33: the route's shots and the ones with nothing made yet — what the Assemble sheet says before it runs. */
export function routeOutputs(route: FlowNode[], shots: { id: string; name: string }[], outputs: Outputs): { shots: number; without: string[] } {
  const on = route.flatMap((n) => { const sh = n.shot_id ? shots.find((x) => x.id === n.shot_id) : undefined; return sh ? [{ n, sh }] : [] })
  return { shots: on.length, without: on.filter((x) => !outputs[x.sh.id]?.length).map((x) => x.n.title || x.sh.name) }
}
export const routeOutputsText = (r: { shots: number; without: string[] }): string =>
  `${r.shots} shot${r.shots === 1 ? '' : 's'} on this route${r.without.length ? ` · ${r.without.length} with nothing made yet (left out): ${r.without.slice(0, 4).join(', ')}${r.without.length > 4 ? '…' : ''}` : ''}`

/** What the server's Assemble did, in a line. */
export function assembledText(name: string, r: AssembleReport): string {
  const n = (k: string[], what: string) => (k.length ? [`${k.length} ${what}`] : [])
  const parts = [...n(r.placed, 'placed'), ...n(r.kept, 'kept'), ...n(r.removed, 'taken off'), ...n(r.held, 'held for their lines')]
  const notes = [...(r.newer.length ? [`${r.newer.length} with a newer output to take (Update ▸): ${r.newer.slice(0, 4).join(', ')}`] : []),
    ...(r.missing.length ? [`${r.missing.length} with nothing made yet (left out): ${r.missing.slice(0, 4).join(', ')}`] : []),
    ...r.short.map((x) => `${x.name}: the lines run ${x.lines_s} s, the final ${x.final_s} s`)]
  return `${name}: ${parts.join(', ') || 'nothing changed'}${notes.length ? ` · ${notes.join(' · ')}` : ''}`
}

/** F39: V1's shots whose lines run past their end (each line placed inside its shot's run, by the node) — `lines` and `shot` in seconds. */
export function linesPast(t: CutTracks): { clip: number; shot_id: string | null; name: string; lines: number; shot: number }[] {
  const runs: CutTracks['video'][number]['items'][] = []
  for (const i of (t.video[0]?.items ?? []).filter((x) => x.kind === 'take')) {
    const r = runs[runs.length - 1], last = r?.[r.length - 1]
    if (last && i.node_id && last.node_id === i.node_id && Math.abs(last.start + last.duration - i.start) < 0.5) r.push(i); else runs.push([i])
  }
  const lines = t.audio.flatMap((tr) => tr.items).filter((i) => i.kind === 'line')
  return runs.flatMap((r) => {
    const a = r[0].start, b = r[r.length - 1].start + r[r.length - 1].duration
    const mine = r[0].node_id ? lines.filter((l) => l.node_id === r[0].node_id && l.start >= a - 0.5 && l.start < b - 0.5) : []
    const end = Math.max(...mine.map((l) => l.start + l.duration), b)
    const s1 = (x: number) => Math.round((x / t.fps) * 10) / 10
    return end > b + 0.5 ? [{ clip: r[0].id, shot_id: r[0].shot_id ?? null, name: r[0].name, lines: s1(end - a), shot: s1(b - a) }] : []
  })
}

export interface LaneChange { i: number; name: string; version: string; clip: string; state: StripState; from: StripState | 'older' }
/** K8a (D214): the lane's strips whose shot has a newer output — its best (final, else draft, else animatic), another clip at least as high
 *  as the strip's own state (`newerOf`). Nothing changes until the author takes it (Update). */
export function laneChanges(lane: Lane, shots: ShotLike[], outputs: Outputs): LaneChange[] {
  return lane.clips.flatMap((c, i) => {
    if (!c.shot) return []
    const sh = shots.find((x) => x.id === c.shot!.id), outs = outputs[c.shot.id]
    const n = newerOf(outs, c.source)
    return sh && n ? [{ i, name: sh.name, version: n.version, clip: n.clip_id, state: n.state, from: stateOf(outs, c.source) ?? 'older' }] : []
  })
}

/** *Update*: the clip at `i` becomes the change's — its trims kept within the new clip, its dissolve kept where it still fits. */
export function updateClip(lane: Lane, ch: LaneChange, clip: ClipLike): Lane {
  const c = lane.clips[ch.i]
  if (!c?.shot) return lane
  const out = Math.min(c.out, clip.frames)
  const next: LaneClip = { ...c, source: clip.id, in: Math.min(c.in, out - 1), out, shot: { ...c.shot, version: ch.version } }
  if (clip.fps !== lane.fps) next.fps = clip.fps; else delete next.fps
  const l: Lane = { ...lane, clips: lane.clips.map((x, k) => (k === ch.i ? next : x)) }
  return { ...l, overlaps: clampOverlaps(l) }
}
