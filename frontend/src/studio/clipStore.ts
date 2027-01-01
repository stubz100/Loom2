// proto05 wave 4b (D304): the clips of the open shot. Their ways are nodes of the shot's graph, kept by the same store today's Draft has
// (draftStore.ts); here is which way is open in the form, which clip is looked at, and what a press on Make does. One press, one clip.
import { create } from 'zustand'
import { http, unwrap, type ApiError } from '../api/client'
import type { Clip, Graph, GraphNode, GraphPlanNode, Job } from '../api/types'
import { inNewWords } from '../frame/say'
import { look as lookLarge } from '../frame/viewer'
import { isTauri, pickFiles } from '../shell/tauri'
import { onRecords } from '../store/records'
import { askText, useSession } from '../store/session'
import { useStage } from '../suites/stage/stageStore'
import { makeGraphStore, nodeAt, shownTake } from '../ui2/clay/draftStore'
import { useBoard } from './boardStore'
import { clipOf, drawn, drawnFor, dropWay, feeds, following, followsOf, madeAs, needsSeed, pickedIn, pickFor, pickOf, seedOf, takesOf, takeWith, wayOf, waysIn, withModel, type Follows, type Pick, type Taken, type Way } from './clips'
import { clayOf, graphOpen, keyframeIn, openShot, sendTimes, shotOf, takeShots, useShots, type BoardShot } from './shotStore'
import { firstOf, hereKinds, seenOn, stepName, unfinished } from './steps'
import { enter, useStudio } from './studioStore'

/** Why these cannot go into a group: a way to a clip has its place at the left, and that lists the shot's own steps. */
const noGroup = (g: Graph | null, flats: string[]): string | null => (flats.some((f) => waysIn(g).some((n) => n.id === f)) ? 'a way to a clip stays where the list at the left finds it: pick other steps' : null)
export const useShotGraph = makeGraphStore('shot', hereKinds, noGroup)
/** The film that is on the screen: playing, the playhead follows it (Shot.tsx). */
export const film: { el: HTMLVideoElement | null; seconds: number } = { el: null, seconds: 0 }
interface ClipState {
  shot: string | null                                      // whose these are
  node: string | null                                      // the way in the form
  look: string | null                                      // the clip that is looked at; none: the shot's
  clips: Record<string, Clip>
  asked: string[]                                          // what was asked for and is not made yet, so that the next press takes another seed
  asking: boolean                                          // between the press and its job in the queue
  beside: boolean                                          // what the clip followed stands beside it (S3b)
}
const NONE = { node: null, look: null, asked: [], asking: false }
export const useClips = create<ClipState>()(() => ({ shot: null, clips: {}, beside: false, ...NONE }))
const say = (text: string, kind: 'error' | 'info' = 'error') => useSession.getState().toast(text, kind)
const failed = (what: string, e: unknown) => say(`${what}: ${(e as ApiError).detail ?? (e as Error).message ?? e}`)
const g = () => useShotGraph.getState()

export const planOf = (node: string | null): GraphPlanNode | null => g().plan?.nodes.find((n) => n.id === node) ?? null
export const theWay = (): GraphNode | null => nodeAt(g().graph, useClips.getState().node)
/** The clip that shows: the one looked at, else the shot's. Its take, when it was made here. */
export function clipNow(b: BoardShot | null = openShot()): string | null { return b ? useClips.getState().look ?? b.clip ?? null : null }
export const takeNow = (): Taken | null => takeWith(g().graph, clipNow())
/** The shot's clip was picked by hand: a newer one does not take its place. */
export function pickedByHand(b: BoardShot | null = openShot()): boolean { const t = takeWith(g().graph, b?.clip); return !!t && t.node.picked === t.i }
/** What is being made for this shot, in the order it was asked for. */
export const makingOf = (jobs: Record<string, Job>, graph: string | null | undefined): Job[] =>
  Object.values(jobs).filter((j) => graph && j.origin?.surface === 'graph' && j.origin.ref === graph && ['queued', 'staged', 'running'].includes(j.status)).sort((a, b) => (a.created_at < b.created_at ? -1 : 1))

async function readClip(id: string): Promise<void> {
  if (useClips.getState().clips[id]) return
  try { const c = await unwrap(http.GET('/clips/{clip_id}', { params: { path: { clip_id: id } } })); useClips.setState((s) => ({ clips: { ...s.clips, [id]: c } })) } catch { /* the clip is gone: the shot shows its keyframes */ }
}
/** The open shot's graph read, and the first of its ways in the form. */
export async function readShot(b: BoardShot | null): Promise<void> {
  if (useClips.getState().shot !== (b?.id ?? null)) useClips.setState({ shot: b?.id ?? null, ...NONE })
  if (b?.clip) void readClip(b.clip)
  useShotGraph.setState({ locked: b?.fixed ? 'It is finished in today’s loom2: a new version there takes it further' : null })
  await g().load(b?.graph ?? null)
  settleWay()
}
function settleWay(): void {
  const ways = waysIn(g().graph), s = useClips.getState()
  if (s.node && !ways.some((n) => n.id === s.node)) useClips.setState({ node: null })
  if (!useClips.getState().node && ways.length) useClips.setState({ node: takeWith(g().graph, openShot()?.clip)?.node.id ?? ways[0].id })
}
/** The step the graph and the form are about; a way is the one in the form as well. */
export function pickStep(id: string | null): void {
  if (g().selected !== id) g().select(id)
  if (id && waysIn(g().graph).some((n) => n.id === id)) useClips.setState({ node: id })
  if (id) useShots.setState({ tab: 'clip' })
}
/** The step picked in the graph, while that shows and it is none of the ways: those have the form. */
export function stepNow(): GraphNode | null {
  const n = graphOpen() ? nodeAt(g().graph, g().selected) : null
  return n && !(g().selected === n.id && wayOf(n, g().graph)) ? n : null
}
export function look(clip: string | null): void {
  useClips.setState({ look: clip })
  if (clip) void readClip(clip)
  useShots.setState({ shows: 'clip', graph: false })
}
/** What a step is called here. */
export const nameOf = (n: GraphNode): string => stepName(n, g().kinds, g().graph)
/** The pictures of a step: what it made last, else what is chosen in it. */
export function picturesOf(n: GraphNode): string[] {
  const of = (k: string) => keyframeIn(k)?.picture ?? null
  return seenOn(n, (openShot()?.time.moments ?? []).map((m) => of(m.keyframe)).filter((x): x is string => !!x), of)
}
/** A step's clip plays in the middle — the graph gives way, one click brings it back; a picture opens large. */
export function lookAtStep(id: string): void {
  const n = nodeAt(g().graph, id), clip = clipOf(n ? shownTake(n) : null)
  if (clip) { look(clip); return }
  const its = n ? picturesOf(n) : []
  if (its.length) lookLarge(its[0], its)
}

/** A way opened in the form: the one there is, or a new one with settings to change. No model runs. */
export async function openWay(way: Way, like: string | null = null, keyframe: string | null = null): Promise<void> {
  const b = openShot(), had = like ? null : waysIn(g().graph).find((n) => wayOf(n, g().graph) === way)
  if (!b) return
  useShots.setState((s) => ({ tab: 'clip', ...(s.shows === 'clay' ? { shows: clipNow(b) ? 'clip' as const : 'keyframes' as const, beginning: false } : {}) }))      // the form stands beside the keyframes and the clip, the tools beside the clay
  if (had) { pickStep(had.id); return }
  if (b.fixed) { say('This one is finished in today’s loom2: a new version there takes it further', 'info'); return }
  try {
    await Promise.all([useBoard.getState().flush(), sendTimes(), g().idle()])                       // what happens in a keyframe, just typed, is its first words
    const r = await unwrap(http.POST('/board/shots/{sid}/ways', { params: { path: { sid: b.id } }, body: { way, like, keyframe } }))
    takeShots(r.view)
    if (g().gid === r.shot.graph) await g().refresh(); else await g().load(r.shot.graph ?? null)
    if (openShot()?.id === b.id) pickStep(r.node)
  } catch (e) { failed('Not begun', e) }
}
/** The way goes, its clips stay in the Bin; the shot keeps the clip it shows. */
export async function removeWay(node: string): Promise<void> {
  const n = nodeAt(g().graph, node), gid = g().gid, out = g().graph?.output ?? null
  let gone: GraphNode[] = []
  if (!n || !(await g().edit((nodes, x) => { gone = dropWay(nodes, node); if (x.output === node) x.output = null }, []))) return
  settleWay()
  useSession.getState().toast(`${nameOf(n)} is taken out${n.takes.length ? '; its clips are in the Bin' : ''}`, 'info', { label: 'Undo', run: () => void g().edit((nodes, x) => { for (const y of gone) if (!nodes.some((z) => z.id === y.id)) nodes.push(y); x.output ??= out }, [], gid).then((ok) => { if (ok && g().gid === gid) useClips.setState({ node }) }) })
}

/** The clay drawn as this way's clip needs it, when it is not already: here, picture by picture; no model runs. */
async function drawClay(node: string): Promise<void> {
  const d = drawnFor(planOf(node))
  if (!d?.owed) return
  if (!clayOf(openShot())) throw new Error('the clay of this shot is not open yet')
  await useStage.getState().renderGuide({ kind: d.kind, frames: d.frames, fps: d.fps, size: [d.width, d.height] })
  await g().refresh()
}
/** Everything typed and moved is taken, and the plan read as it is after that. */
async function settle(): Promise<void> {
  await Promise.all([useBoard.getState().flush(), sendTimes(), g().idle(), clayOf(openShot()) ? useStage.getState().flush() : null])
  await g().refresh()
}
/** What the model will follow, to be looked at before a clip is made. */
export async function drawNow(): Promise<void> {
  const node = useClips.getState().node
  if (!node || useStage.getState().rendering) return
  try { await settle(); await drawClay(node) } catch (e) { failed('Not drawn', e) }
}

/** Why a step cannot be made now; null: a press makes it. Of a way the form's own node says it (planOf), so this is about what feeds it. */
export function whyNoStep(id: string | null): string | null {
  const first = id ? firstOf(g().graph, g().plan, id) : null, n = first && nodeAt(g().graph, first.id)
  return n ? `${nameOf(n)} comes before it and is ${first.state === 'stale' ? 'older than its settings' : 'not made yet'}: make that one first${first.state === 'stale' ? ', or let it give one of those it made' : ''}` : null
}
/** What a step still needs before it can give anything; null: nothing. */
export function stepWhy(n: GraphNode, p: GraphPlanNode | null): string | null {
  if (n.kind === 'picture_asset' || n.kind === 'sequence_asset') return (n.props as { asset_id?: string }).asset_id ? null : n.kind === 'picture_asset' ? 'No picture is picked yet.' : 'No film is picked yet.'
  if (p?.state === 'waits') return unfinished(g().graph, p.id, g().kinds) ?? inNewWords(p.why ?? 'It is not finished.')
  const first = whyNoStep(p?.id ?? null)
  return first ? `${first}.` : p?.why && !p.runs && p.state !== 'done' && useShotGraph.getState().kinds.find((k) => k.name === n.kind)?.gpu ? inNewWords(p.why) : null
}
/** One clip, this way, as the form stands. */
export const makeClip = (): Promise<void> => makeStep(useClips.getState().node)
/** One step, as it is set: everything typed is taken first. Pressed again with nothing changed, it takes another seed. What feeds it is made
 *  along when no model runs for it; a model runs for the step that was asked for, and for no other. */
export async function makeStep(node: string | null): Promise<void> {
  const b = openShot()
  if (!b || !node || useClips.getState().asking) return
  useClips.setState({ asking: true })
  const no = (why: string) => { say(why, 'info'); useClips.setState({ asking: false }) }
  try {
    await settle()
    const why = whyNoStep(node)
    if (why) { no(why); return }
    await drawClay(node)
    const n = nodeAt(g().graph, node), p = planOf(node)
    if (!n) return
    if (p?.why && !p.runs) { no(p.why); return }
    const its = seedOf(n), same = its == null ? clipOf(madeAs(n, p)) : null
    if (same) { look(same); no('It is this one already: change something for another'); return }     // without a seed the same settings give the same clip
    const r = await unwrap(http.POST('/board/shots/{sid}/ways/{node}/make', { params: { path: { sid: b.id, node } }, body: { seed: its == null ? null : needsSeed(n, p, useClips.getState().asked) ? drawn() : its } }))
    takeShots(r.view)
    await g().refresh()
    const now = planOf(node)?.now
    if (now) useClips.setState((s) => ({ asked: [...s.asked, now].slice(-50) }))
  } catch (e) { failed('Not made', e); useClips.setState({ asking: false }) }
}
/** The clay's movement drawn as a step of its own: through its camera, as long as the shot, at its rate. No model runs. */
export async function drawStep(n: GraphNode): Promise<void> {
  const b = openShot(), doc = clayOf(b)
  if (!b || useStage.getState().rendering) return
  try {
    await settle()
    if (!doc) throw new Error('the clay of this shot is not open yet')
    await useStage.getState().renderGuide({ kind: (n.props as { sequence?: Follows }).sequence ?? 'depth', frames: b.time.frames, fps: b.time.fps, size: [doc.size.w, doc.size.h] })
    await g().refresh()
  } catch (e) { failed('Not drawn', e) }
}
/** Steps taken out of the graph, with the lines to them; what they made stays in the Bin, and Undo puts all of it back. */
export async function removeSteps(flats: string[]): Promise<void> {
  const only = flats.length === 1 && waysIn(g().graph).some((n) => n.id === flats[0])
  if (only) { await removeWay(flats[0]); return }
  const path = flats[0]?.split('/').slice(0, -1) ?? [], ids = new Set(flats.map((f) => f.split('/').at(-1)!)), gid = g().gid, names = flats.map((f) => nodeAt(g().graph, f)).filter((n): n is GraphNode => !!n).map((n) => nameOf(n))
  let gone: GraphNode[] = [], lines: [string, string, GraphNode['inputs'][string]][] = []
  const ok = await g().edit((nodes) => {
    gone = nodes.filter((n) => ids.has(n.id) && n.kind !== 'group_input' && n.kind !== 'group_output'); lines = []
    for (const n of gone) nodes.splice(nodes.indexOf(n), 1)
    for (const n of nodes) for (const [k, r] of Object.entries(n.inputs)) if (gone.some((x) => x.id === r.node)) { lines.push([n.id, k, r]); delete n.inputs[k] }
  }, path)
  if (!ok || !gone.length) return
  g().setChosen([]); g().select(null); settleWay()
  useSession.getState().toast(`${names.length > 1 ? `${gone.length} steps are` : `${names[0]} is`} taken out`, 'info', { label: 'Undo', run: () => void g().edit((nodes) => {
    for (const n of gone) if (!nodes.some((x) => x.id === n.id)) nodes.push(n)
    for (const [id, k, r] of lines) { const n = nodes.find((x) => x.id === id); if (n && !n.inputs[k]) n.inputs[k] = r }
  }, path, gid) })
}
/** A line taken out: the step it led to takes nothing there any more. */
export async function takeLineOut(node: string, input: string): Promise<void> {
  const path = g().path, gid = g().gid, was = nodeAt(g().graph, [...path, node].join('/'))?.inputs[input]
  if (!was || !(await g().unwire(node, input))) return
  g().setTarget(null)
  useSession.getState().toast('The line is taken out', 'info', { label: 'Undo', run: () => void g().edit((nodes) => { const n = nodes.find((x) => x.id === node); if (n && !n.inputs[input] && nodes.some((x) => x.id === was.node)) n.inputs[input] = was }, path, gid) })
}

/** The clip that shows is the shot's from now on; or it is let go, and the newest one of its way is the shot's again. */
export async function putInShot(t: Taken | null, on = true): Promise<void> {
  const b = openShot()
  if (!b || !t) return
  try {
    const r = await unwrap(http.PUT('/board/shots/{sid}/clip', { params: { path: { sid: b.id } }, body: { node: t.node.id, take: on ? t.i : null } }))
    takeShots(r.view); await g().refresh()
    if (!on) look(null)
    if (r.shot.clip) void readClip(r.shot.clip)
  } catch (e) { failed('Not changed', e) }
}
/** What of the clay a way follows, in the node that reads it; a way that follows none is left alone. */
export function setFollows(nodes: GraphNode[], n: GraphNode, v: Follows): void { const f = feeds(n, { nodes } as Graph, 'guide'); if (f?.kind === 'scene_sequence') f.props = v === 'depth' ? {} : { sequence: v } }
/** S3b: another thing of the clay to follow. The model stays if it can follow that too; if not, the first that can takes its place, and that is said. */
export async function follow(id: string, v: Follows): Promise<void> {
  const i2v = useSession.getState().capabilities?.i2v, n = nodeAt(g().graph, id)
  if (!n || followsOf(n, g().graph) === v) return
  const can = following(i2v?.along, v), was = structuredClone(n.props), before = followsOf(n, g().graph), now = (n.props as { model_id?: string }).model_id, stays = !now || can.some(([x]) => x === now), next = stays ? null : can[0]
  const put = (f: Follows, props: GraphNode['props'] | null) => g().edit((nodes) => { const x = nodes.find((y) => y.id === id); if (!x) return; setFollows(nodes, x, f); if (props) x.props = structuredClone(props) }, [])
  const size = (n.props as { width?: number; height?: number }), its = next && Object.fromEntries(Object.entries({ ...n.props, model_id: next[0], preset: null, ...withModel(i2v?.along?.[now!], next[1], Number(size.width), Number(size.height)) }).filter(([, x]) => x != null))
  if (!(await put(v, its as GraphNode['props'] | null)) || !next) return
  useSession.getState().toast(`${i2v?.along?.[now!]?.short ?? 'The model there was'} does not follow ${v === 'pose' ? 'poses' : 'the depth'}: now it is ${next[1].short}`, 'info', { label: 'Undo', run: () => void put(before, was) })
}
/** The form filled with the settings a clip was made with. */
export async function settingsOf(t: Taken): Promise<void> {
  const its = t.take.props, id = t.node.id, was = { props: structuredClone(t.node.props), start: pickedIn(t.node, g().graph, 'start'), end: pickedIn(t.node, g().graph, 'end'), follows: followsOf(t.node, g().graph) }
  if (!its) return
  const fill = (props: GraphNode['props'], picks: Record<'start' | 'end', Pick | null> | null, follows: Follows) => g().edit((nodes) => {
    const n = nodes.find((x) => x.id === id)
    if (!n) return
    n.props = structuredClone(props)
    setFollows(nodes, n, follows)
    if (picks) for (const k of ['start', 'end'] as const) if (JSON.stringify(pickedIn(n, { nodes } as Graph, k)) !== JSON.stringify(picks[k])) pickFor(nodes, id, k, picks[k])
  }, [])
  const with_ = wayOf(t.node, g().graph) === 'one' && t.take.picks ? { start: pickOf(t.take.picks.start), end: pickOf(t.take.picks.end) } : null      // which keyframe it began with is not one of its settings
  if (wayOf(t.node, g().graph)) useClips.setState({ node: id })
  else { useShots.setState({ graph: true }); g().select(id) }                                           // only the graph has it
  useShots.setState({ tab: 'clip' })
  const followed = (t.take.picks?.guide as { props?: { sequence?: Follows } } | undefined)?.props?.sequence ?? 'depth'
  if (await fill(its, with_, followed)) useSession.getState().toast('The form has its settings', 'info', { label: 'Undo', run: () => void fill(was.props, with_ && { start: was.start, end: was.end }, was.follows) })
}

/** A film from the disk, among what is brought in; its id. */
export async function bringInFilm(): Promise<string | null> {
  const path = isTauri() ? (await pickFiles('Bring in a film', [{ name: 'Films', extensions: ['mp4', 'webm', 'mov'] }]))[0] : (await askText({ title: 'Bring in a film', text: 'The full path of the file (mp4, webm or mov).', okLabel: 'Bring in' }))?.trim()
  if (!path) return null
  if (!/\.(mp4|webm|mov)$/i.test(path)) { say('A film has to be an mp4, a webm or a mov file', 'info'); return null }
  if (/\.mov$/i.test(path)) say('It is brought in as an mp4: a long one takes a while', 'info')
  try { return (await unwrap(http.POST('/assets/import', { body: { paths: [path] } }))).items[0]?.id ?? null } catch (e) { failed('Not brought in', e); return null }
}

/** The clip's image under the playhead, kept as a picture among the sketches; past its end, its last one. */
export async function keepFrame(): Promise<void> {
  const b = openShot(), c = useClips.getState().clips[clipNow(b) ?? '']
  if (!b || !c) return
  const n = Math.min(c.frames - 1, Math.floor((useShots.getState().frame / b.time.fps) * c.fps + 1e-6))
  try {
    const r = await unwrap(http.POST('/clips/{clip_id}/extract', { params: { path: { clip_id: c.id } }, body: { frames: [n] } }))
    useSession.getState().toast('Kept as a picture, among the Sketches', 'success', { label: 'Look at it', run: () => lookLarge(r.items[0].id) })
  } catch (e) { failed('Not kept', e) }
}

/** What changes elsewhere: a job's end, a keyframe with another picture, times typed. The graph is read again, a new clip is shown. */
export function followClips(): () => void {
  let t: ReturnType<typeof setTimeout> | null = null
  const soon = () => { t ??= setTimeout(() => { t = null; void g().refresh() }, 150) }
  const off = onRecords('studio.clips', ['graph.updated', 'story.changed', 'resync'], (f) => {
    const d = (f.data ?? {}) as { id?: string; kind?: string; event?: string; node?: string; error?: string | null }
    if (f.type === 'graph.updated') {
      if (d.event === 'one.ended' && d.error && !/ (failed|cancelled): /.test(d.error)) say(`Not made: ${d.error}`)      // a job that failed has said so itself
      if (d.id !== g().gid) return
      if (d.event === 'one.ended' || (d.event === 'node.making' && d.node === useClips.getState().node)) useClips.setState({ asking: false })
      if (d.event === 'node.made' && d.node) void landed(d.node)
      soon()
    } else if (g().gid && (f.type === 'resync' || d.kind === 'keyframe' || d.kind === 'shot')) soon()
  })
  const shots = useShots.subscribe((s, was) => { if (s.id !== was.id || shotOf(s.id, s.view)?.graph !== shotOf(was.id, was.view)?.graph || shotOf(s.id, s.view)?.clip !== shotOf(was.id, was.view)?.clip) void readShot(shotOf(s.id, s.view)) })
  const clay = useStage.subscribe((s, was) => { if (s.current?.revision !== was.current?.revision && s.current?.id === openShot()?.scene && waysIn(g().graph).some((n) => wayOf(n, g().graph) === 'clay')) soon() })      // the clay moved: what follows it was made before that
  const graph = useShotGraph.subscribe((s, was) => { if (s.graph !== was.graph) settleWay() })
  void readShot(shotOf(useShots.getState().id))
  return () => { off(); shots(); clay(); graph(); if (t) clearTimeout(t) }
}
/** A clip is there: shown at once in its shot, or said where one is. */
async function landed(node: string): Promise<void> {
  const b = shotOf(useShots.getState().id)
  await g().refresh()
  const n = nodeAt(g().graph, node), clip = clipOf(n?.takes.at(-1))
  if (!b || !n || !clip) return
  if (useStudio.getState().room === 'shot') { const s = useShots.getState(), was = { shows: s.shows, graph: s.graph }; look(clip); if (was.graph || (s.tab !== 'clip' && s.tab !== 'takes')) useShots.setState(was); return }
  useSession.getState().toast(`A clip of ${b.name} is made`, 'success', { label: 'Look at it', run: () => { useShots.setState({ id: b.id }); look(clip); enter('shot') } })
}
export const forgetClips = (): void => { useClips.setState({ shot: null, clips: {}, ...NONE }); void g().load(null) }
export const madeHere = (): number => takesOf(g().graph).length
