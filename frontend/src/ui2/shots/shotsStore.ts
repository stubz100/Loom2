// U4 (D157, proto01_UI2 04): Shots' own view state — the level (Flow, or the open shot's Clay · Performance · Final). The shot and its node
// are the Story store's selection (the records of today), so Shots and the old Story tabs act on the same records. The place is kept in the
// hash: #shots/<shot>/<level>. A level is also an old suite (the Flow is Story's Flow tab), so the reused parts' keys and reads follow
// through U1's router (the layer stays Shots). C0 (D181): Clay is a layer of its own — the shot's Clay opens its scene there, with the way back.
import { create } from 'zustand'
import { http, unwrap } from '../../api/client'
import { navigate, onNavigate, type Place } from '../../frame/router'
import { askText, useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'
import type { FinalOwed } from '../../api/types'
import { useClay, type ShotMode } from '../clay/clayStore'
import { layerFromHash } from '../layers'
import { levelHash, useLevel } from '../levels/levelStore'

export type ShotLevel = 'flow' | 'clay' | 'performance' | 'final'
/** U4d (G13): the picture the header's words are shown for. */
export type WordsFor = 'still' | 'plate' | 'performance'
export const LEVELS: { id: ShotLevel; label: string }[] = [{ id: 'flow', label: 'Flow' }, { id: 'clay', label: 'Clay' }, { id: 'performance', label: 'Draft' }, { id: 'final', label: 'Post' }]

/** The hash's Shots place: #shots/<shot>/<level> (its parts optional). */
export function placeOfHash(hash: string): { shot: string | null; level: ShotLevel; inside?: boolean; part?: 'draft' | 'post'; groups?: string[] } | null {
  const [layer, a, b, ...rest] = hash.replace(/^#/, '').split('/')
  if (layer !== 'shots') return null
  const lv = (x: string | undefined) => LEVELS.find((l) => l.id === x)?.id
  if (lv(a)) return { shot: null, level: lv(a)! }
  if (a && b === 'level') return { shot: a, level: 'flow', inside: true }        // K6a: the shot's level in the node editor
  if (a && (b === 'draft' || b === 'post')) return { shot: a, level: 'flow', inside: true, part: b, groups: rest.filter(Boolean) }   // K6b: a graph inside it
  return { shot: a || null, level: lv(b) ?? (a ? 'clay' : 'flow') }
}
const writeHash = (shot: string | null, level: ShotLevel): void => {
  const inside = level === 'flow' && !!shot && useLevel.getState().shotId === shot      // K6a: the Flow showing that shot's level (K6b: a graph in it)
  const h = shot ? (inside ? levelHash(shot, useLevel.getState().part) : `#shots/${shot}/${level}`) : `#shots/${level}`
  if (location.hash !== h) history.replaceState(null, '', `${location.pathname}${location.search}${h}`)
}

/** The old suite a level reads with (its keys and its reused parts): the Flow is Story's Flow tab, Clay the stage suite. */
export function suiteOf(level: ShotLevel): { suite: 'story' | 'stage' | 'animate' | 'final'; tab?: string } {
  return level === 'flow' ? { suite: 'story', tab: 'flow' } : level === 'clay' ? { suite: 'stage' } : level === 'performance' ? { suite: 'animate' } : { suite: 'final' }
}

/** The level an old place is (a command of the old suites navigates there), or null — the stage suite is Clay's layer (C0); RS4 (D197):
 *  Performance and Final are Clay's Process and Final, so only the Flow is Shots'. */
export function levelOf(p: Place): ShotLevel | null {
  return p.suite === 'story' && p.tab === 'flow' && (!p.layer || p.layer === 'shots') ? 'flow' : null
}
const clayMode = (): string | null => { const c = useClay.getState(); return c.rail === 'shot' ? c.mode : null }

interface ShotsState {
  level: ShotLevel
  setLevel: (level: ShotLevel) => void
  flowView: 'canvas' | 'list'                // B2a (D157 Q11): the Flow's canvas or its List view (the Shots board)
  setFlowView: (v: 'canvas' | 'list') => void
  open: (shotId: string, level?: ShotLevel) => void
  /** The shot's scene or camera changed: Clay opens on it again. */
  reopen: () => void
  wordsOpen: boolean
  wordsFor: WordsFor
  /** U6c (04 §4): what the shot's newest final still owes — its plate, the character layers not performed yet, D164 their face work —
   *  and the GPU minutes. */
  owed: Owed | null
  toggleWords: () => void
  setWordsFor: (w: WordsFor) => void
  /** C4 (04 §4.4): the storyboard playing — each card's current picture in order (the final, else the performance, else the animatic). */
  playing: boolean
  playingShot: string | null
  setPlaying: (on: boolean) => void
}

/** U6b–c (04 §4): a shot's method is its version's (`ShotVersion.method`), shown as Performance's card — Layered the Final shot card (the
 *  default), One pass the Stage clip, From the start still Image to video. */
type Card = 'final' | 'clip' | 'i2v'
type Method = 'layered' | 'one_pass' | 'start_still' | 'speaking'
const CARD: Record<Method, Card> = { layered: 'final', one_pass: 'clip', start_still: 'i2v', speaking: 'i2v' }
const METHOD: Record<Card, Method> = { final: 'layered', clip: 'one_pass', i2v: 'start_still' }

/** U6c → D164: the shot's final's owed work as the server counts it (GET /finals/{fid}/owed): what *Perform the owed layers ▶* queues,
 *  with the GPU minutes, and what it only lists (why). */
export interface Owed { fid: string; items: FinalOwed['items']; queued: number; minutes: number; extra: string }   // W42: `extra` — what the minutes add to the performances
type FinalLite = { id: string; shot_id?: string | null; shot_version?: string | null; created_at: string; revision?: number }
/** The newest final made for the shot version, or null. */
export function newestFinal<T extends FinalLite>(finals: T[], shotId: string, version: string): T | null {
  return finals.filter((x) => x.shot_id === shotId && (!x.shot_version || x.shot_version === version)).sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0] ?? null
}
/** What the newest final owes, from its server count — null when nothing is queued or listed. */
export function owedOf(finals: FinalLite[], owed: Record<string, FinalOwed>, shotId: string, version: string): Owed | null {
  const f = newestFinal(finals, shotId, version)
  const o = f ? owed[f.id] : undefined
  if (!f || !o || !o.items.length) return null
  const queued = o.items.filter((x) => x.queue).length
  const kinds = new Set(o.items.filter((x) => x.queue).map((x) => x.kind))
  const extra = [kinds.has('plate') && 'the plate', kinds.has('face') && 'the face work', kinds.has('lipsync') && 'lip-sync'].filter(Boolean).join(' and ')   // W42: the card counts the performances only
  return { fid: f.id, items: o.items, queued, minutes: queued ? Math.max(1, Math.round(o.seconds / 60)) : 0, extra }
}
const OWED_WORD: Record<string, string> = { perform: 'performance', face: 'face pass', lipsync: 'lip-sync' }
/** D164: the owed items, one a line, for the foot's tooltip (rule 11: no block of text on the screen) — what is queued with its minutes,
 *  what is only listed and why. */
export function owedTitle(o: Owed): string {
  return o.items.map((it) => {
    const who = it.kind === 'plate' ? 'The plate' : `${it.name}: ${OWED_WORD[it.kind] ?? it.kind}`
    return it.queue ? `${who}${it.after ? ' (after its performance)' : ''}${it.seconds ? ` · ≈ ${Math.max(1, Math.round(it.seconds / 60))} min` : ''}` : `${who} — not queued: ${it.why}`
  }).join('\n')
}
let unOwed: (() => void) | null = null
async function followOwed(): Promise<void> {
  const { useFinals } = await import('../../suites/stage/finalShot')
  let asked = ''
  const calc = () => {
    const st = useStory.getState(), s = st.shot(), v = st.shotVersion(), fs = useFinals.getState()
    const f = s && v ? newestFinal(fs.finals as unknown as FinalLite[], s.id, v.id) : null
    const key = f ? `${f.id}:${f.revision ?? 0}` : ''
    if (f && key !== asked) { asked = key; void fs.loadOwed(f.id) }          // the server counts it again when the final moves
    useShots.setState({ owed: s && v ? owedOf(fs.finals as unknown as FinalLite[], fs.owed, s.id, v.id) : null })
  }
  calc()
  unOwed?.()
  unOwed = useFinals.subscribe(calc)
}

/** The card picked becomes the open version's method (a final version keeps its own). */
const keepMethod = (card: Card): Promise<void> => setShotMethod(METHOD[card])

export const METHOD_LABEL: Record<Method, string> = { layered: 'Layered', one_pass: 'One pass', start_still: 'From the start still', speaking: 'Speaking' }
export const METHODS: Method[] = ['layered', 'one_pass', 'start_still']
/** C4 (04 §4.4, the performance row's method ▾): the open version's method written on its record; Performance's card follows when open. */
export async function setShotMethod(method: Method): Promise<void> {
  const st = useStory.getState(), s = st.shot(), v = st.shotVersion()
  if (!s || !v || v.state !== 'open' || (v.method ?? 'layered') === method) return
  // RS4: the store first — Process re-opened before the write lands (Scene and back) reads the card picked, not the old one, and so does
  // not write the old one back
  useStory.setState({ shots: useStory.getState().shots.map((x) => (x.id === s.id ? { ...x, versions: x.versions.map((y) => (y.id === v.id ? { ...y, method } : y)) } : x)) })
  try {
    const next = await unwrap(http.PATCH('/story/shots/{sid}', { params: { path: { sid: s.id } }, body: { revision: s.revision, versions: [{ id: v.id, method }] } as never }))
    useStory.setState({ shots: useStory.getState().shots.map((x) => (x.id === next.id ? next : x)) })
    if (clayMode() === 'process' && method !== 'speaking') { const { useAnimRoute } = await import('../../suites/animate/routeStore'); useAnimRoute.getState().set(CARD[method] ?? 'final') }   // RS6b: Speaking is its own kind (the route stays)
  } catch (e) { useSession.getState().toast(`Method: ${(e as { detail?: string }).detail ?? e}`, 'error'); void useStory.getState().loadShots() }
}

/** U6b: Performance and Final act on this shot (F41) — Animate's For chip is the open shot version, its method's card is open, and the
 *  card picked is kept as the shot's method. */
export async function enterPerformance(): Promise<void> {
  const s = useStory.getState().shot(), v = useStory.getState().shotVersion()
  if (!s || !v) return
  const [{ useMakeFor }, { forShot }, { useAnimRoute }] = await Promise.all([import('../../store/origin'), import('../../suites/story/makeFor'), import('../../suites/animate/routeStore')])
  useMakeFor.getState().set('animate', forShot(s, v))
  useAnimRoute.getState().set(CARD[(v.method ?? 'layered') as Method] ?? 'final')
  unfollow?.()
  unfollow = useAnimRoute.subscribe((r, prev) => { if (r.route !== prev.route && clayMode() === 'process' && useStory.getState().shotVersion()?.method !== 'speaking') void keepMethod(r.route as Card) })   // RS4: Clay's Process; RS6b: Speaking kept
  void followOwed()
  if (v.clip_id) {                                                       // W50: the Clips card opens on this shot's clip, not the oldest final's or another shot's
    const { useAnimate } = await import('../../suites/animate/animateStore')
    if (!useAnimate.getState().clips.some((c) => c.id === v.clip_id)) await useAnimate.getState().loadClips()
    if (useAnimate.getState().clips.some((c) => c.id === v.clip_id) && useAnimate.getState().current !== v.clip_id) useAnimate.getState().select(v.clip_id)
  }
}
let unfollow: (() => void) | null = null

/** U6b (04 §5): Final opens on this shot's final — the newest final made for the shot version that has its composition — not a final of
 *  whatever stage was open last (F41). None yet: Final says so, and Performance makes one. */
export async function openShotFinal(): Promise<void> {
  const s = useStory.getState().shot(), v = useStory.getState().shotVersion()
  if (!s || !v) return
  const [{ useFinals, postOf }, { useComposition }] = await Promise.all([import('../../suites/stage/finalShot'), import('../../suites/animate/compositionStore')])
  await useFinals.getState().load()
  const { finals, compositions } = useFinals.getState()
  const { post } = postOf(finals, compositions, s.id, v.id)                             // PO1c (D205): the shot's one Post
  const mine = post && compositions[post.id] ? post : undefined
  if (!mine && useComposition.getState().finalId) useComposition.getState().close()   // C4 (P23): not the last shot's composition under this shot's name
  if (mine && useComposition.getState().finalId !== mine.id) await useComposition.getState().open(mine.id)
  if (mine && !(useComposition.getState().comp?.audio ?? []).length) await useComposition.getState().layLines()   // U6c: the shot's lines on their lanes by themselves
}

/** Clay on the shot's scene, through its camera (U4: the stage the version points at, its camera active). */
export async function openShotStage(): Promise<void> {
  const v = useStory.getState().shotVersion()
  if (!v?.stage_id) return
  const { useStage, stageContext } = await import('../../suites/stage/stageStore')
  stageContext.enter(`shots/${useStory.getState().shotId}/${v.id}`)
  const st = useStage.getState(), cur = st.current
  // the server changed the open stage since Clay read it (a camera copied for this shot): read it again, or a save would be refused
  const behind = cur?.id === v.stage_id && ((!!v.camera_id && !cur.cameras.some((c) => c.id === v.camera_id)) || (v.stage_revision != null && cur.revision < v.stage_revision))
  if (cur?.id !== v.stage_id || behind) await st.open(v.stage_id)
  if (v.camera_id) { useStage.getState().setActiveCamera(v.camera_id); useStage.getState().setView('camera') }   // 04 §3: the shot's camera by default
}

/** C3 (D181): the shot's scene in Clay's Record mode — Record ▸ / Record again ▸ on the header's animatic row. */
export const recordInClay = (): Promise<void> => openInClay('scene', true)

/** C0 (D181) → RS4 (D197): the shot on Clay's bench — its scene through its camera, or its Process or Final. */
export async function openInClay(mode: ShotMode = 'scene', record = false): Promise<void> {
  const s = useStory.getState().shot(), v = useStory.getState().shotVersion()
  if (!s || !v) return
  await useClay.getState().openShot(s.id, mode, { version: v.id, record })
}

/** Before a server change to the open stage (a camera copied for a shot): Clay's pending save goes first. */
export async function flushClay(): Promise<void> {
  const { useStage } = await import('../../suites/stage/stageStore')
  await useStage.getState().flush()
}

let opens = 0                                                            // the shots opened: the mount's place from the hash yields to a later one
/** RS5: the shot on Clay's bench from Shots (*Open in Clay ▸*) — a place chosen, so Shots' mount (still reading the Flow on a slow machine)
 *  does not take the author back to the Flow when its read lands (found by the e2e under load). */
export function openOnBench(shotId: string): void {
  opens++
  void useClay.getState().openShot(shotId)
}

export const useShots = create<ShotsState>()((set, get) => ({
  level: 'flow',                                                        // RS4 (D197): a shot's Clay, Performance and Final are Clay's bench; Shots is the Flow
  flowView: 'canvas',
  setFlowView: (flowView) => set({ flowView }),
  setLevel: (level) => {
    opens++                                                             // e2e 2026-11-08: a level picked counts as a place chosen, as an open does
    if (level === 'final') { const sid = useStory.getState().shotId; if (sid) void import('../post/postStore').then((m) => m.openPost(sid)); return }   // PO0 (D204): the shot's Post
    if (level !== 'flow') { void openInClay(level === 'performance' ? 'draft' : 'scene'); return }   // RS4: Clay's bench, in its mode; proto04_UI WF2: the old Performance level is Draft
    set({ level })
    navigate(suiteOf(level))
    writeHash(useStory.getState().shotId, level)
  },
  open: (shotId, level) => {
    opens++
    const st = useStory.getState()
    if (!st.shots.some((x) => x.id === shotId)) {                       // B2: opened from a layer that reads no shots (World's uses, the Bin)
      void st.loadShots().then(() => { if (useStory.getState().shots.some((x) => x.id === shotId)) get().open(shotId, level) })
      return
    }
    st.selectShot(shotId)
    const s = useStory.getState().shot()
    if (s?.owner_node) useStory.getState().selectNode(s.owner_node)
    if (level) get().setLevel(level)                                    // RS4: a level other than the Flow opens Clay's bench
    else writeHash(shotId, 'flow')
  },
  reopen: () => { void useClay.getState().reopenShot() },               // RS4: the bench shows the shot
  wordsOpen: false, wordsFor: 'still', owed: null,
  toggleWords: () => set({ wordsOpen: !get().wordsOpen }),
  setWordsFor: (wordsFor) => set({ wordsFor }),
  playing: false, playingShot: null,
  setPlaying: (playing) => set({ playing, ...(playing ? {} : { playingShot: null }) }),
}))

/** Mounted with the Shots layer: once a project is open, the Flow, the shots and the board's facts, then the place from the hash — unless a
 *  shot was opened meanwhile (Episode's Finals open one as they switch to Shots: the hash's place came after it and took it back to the Flow). */
/** W49: the jobs that change a shot's record on the server when they land. */
const RECORD_KINDS = new Set(['comp_render'])

export function startShots(): () => void {
  let opened: string | null = null
  const go = () => {
    const pj = useSession.getState().project
    const path = pj?.open ? (pj as { path?: string }).path ?? 'open' : null
    if (!path || path === opened) return
    opened = path
    const st = useStory.getState(), from = placeOfHash(location.hash), n = opens, picked = st.shotId
    void Promise.all([st.loadFlow(), st.loadShots(), st.loadProfiles()]).then(() => {
      void useStory.getState().loadBoard()
      const sh = useShots.getState()
      if (opens !== n) return                                           // a shot opened or a level picked meanwhile (the rail's Performance while a big
                                                                        // project loaded) — the hash read at the start no longer sends it back to the Flow
      const now = useStory.getState().shotId                            // RS7d (the recurring e2e race): a shot picked elsewhere meanwhile (Clay's rail
      if (now && now !== picked && now !== from?.shot) return           //   while the lists loaded) wins over the hash read at the start
      if (layerFromHash(location.hash) !== 'shots') return               // RS5: the author left Shots meanwhile (Open in Clay ▸, another tab): its place is theirs
      const bare = location.hash.slice(1) === 'shots' || location.hash.slice(1) === 'shots/'   // the layer's tab, from another layer
      if (from?.shot && useStory.getState().shots.some((x) => x.id === from.shot)) {
        sh.open(from.shot, from.level)
        if (from.inside) void useLevel.getState().openShot(from.shot!).then(() => { if (from.part) useLevel.getState().openInside(from.part, from.groups) })   // K6a, K6b
      }
      else if (from?.level && from.level !== 'flow' && !bare && useStory.getState().shotId) sh.setLevel(from.level)   // an old #shots/<shot>/<level> link: Clay's bench
      else sh.setLevel('flow')
    })
  }
  const off = useSession.subscribe((s, prev) => {
    if (s.project !== prev.project) go()
    if (s.jobs !== prev.jobs && Object.values(s.jobs).some((j) => RECORD_KINDS.has(j.kind) && j.status === 'done' && prev.jobs[j.id]?.status !== 'done'))
      void useStory.getState().loadShots()                             // W49: a final's render became the shot's clip on the server — the page follows
  })
  const follow = onNavigate((p) => {                                   // the level follows a navigation that lands on Shots
    const lv = levelOf(p)
    if (lv && lv !== useShots.getState().level) { useShots.setState({ level: lv }); writeHash(useStory.getState().shotId, lv) }
  })
  go()
  return () => { off(); follow() }
}

/** U4 (G12): a new Shot after the open one — in a new scene, or the same scene as the shot before (a new camera on its stage). C4 (P12): it
 *  is named as it is made (the storyboard's card, the Flow's node and the scene after it); P25: the server wires a Start before the first. */
export async function newShot(scene: 'new' | 'same'): Promise<void> {
  const st = useStory.getState()
  const after = st.shot()?.owner_node ?? null
  const at = useShots.getState().level === 'flow' ? st.addAt : null                 // W30: the Flow canvas's right-click point — read before the await (the menu's close clears it)
  const n0 = st.shots.length + 1
  const title = await askText({ title: scene === 'same' ? 'Another angle' : 'New shot', placeholder: 'shot name', initial: `Shot ${n0}`,
    text: scene === 'same' ? "A new shot on a copy of this shot's scene: its blocking and its camera. A later edit of either does not reach the other." : "A Shot after this one, and its scene — the place's set when the shot before has a place." })
  if (!title?.trim()) return
  if (scene === 'same') await flushClay()
  try {
    const n = await unwrap(http.POST('/story/flow/shots', { body: { title: title.trim(), after, scene, ...(at ? { x: at.x, y: at.y, connect: false } : {}) } }))
    await Promise.all([st.loadFlow(), st.loadShots()])
    void useStory.getState().loadBoard()
    if (at) { useStory.getState().selectNode(n.id); return }                         // W29: it stays in the Flow, the new node selected, unwired
    if (n.shot_id) useShots.getState().open(n.shot_id, 'clay')
  } catch (e) { useSession.getState().toast(`New shot: ${(e as { detail?: string }).detail ?? e}`, 'error') }
}
