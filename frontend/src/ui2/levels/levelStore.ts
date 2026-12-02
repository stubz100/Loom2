// K6a (D211, proto03 16 §2): the node editor's levels — the path from the episode down. K6a opens the Shot level: a shot node's
// double-click shows its five parts (Scene · Lines · Draft · Post · Output, built on the server from the records, GET …/level) in the
// Story layer's centre, with the breadcrumb back to the episode. The place is in the hash: #shots/<shot>/level (K6c names the layer Story).
// K6b: Draft and Post open inside — `part` — with the groups opened after it: #shots/<shot>/draft/<group>/<group>.
import { create } from 'zustand'
import { http, unwrap } from '../../api/client'
import type { components } from '../../api/schema'
import { useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'

export type ShotLevel = components['schemas']['ShotLevel']
export type LevelNode = components['schemas']['LevelNode']
export type PartId = LevelNode['id']

/** What a part's double-click does, in words (its title and the Inspector's Open). */
export const OPENS: Record<PartId, string> = {
  scene: "the scene in Clay, through the shot's camera",
  lines: "the shot's lines in the Flow's Inspector",
  draft: "the shot's draft — its stack, viewer, node editor and Inspector, here",
  post: "the shot's Post graph, here",
  output: 'the take in the Inspector',
}

// the place is written only while Shots shows it: a level following the shot picked in Clay leaves Clay's hash alone
const writeHash = (h: string): void => { if (location.hash.startsWith('#shots') && location.hash !== h) history.replaceState(null, '', `${location.pathname}${location.search}${h}`) }

export type Inside = 'draft' | 'post'
/** The place's hash for a shot's level, or a graph inside it with its opened groups. */
export const levelHash = (shot: string, part: Inside | null, groups: readonly string[] = []): string =>
  `#shots/${shot}/${part ? [part, ...groups].join('/') : 'level'}`

interface LevelState {
  /** The shot whose level is open (null: the episode). */
  shotId: string | null
  version: string | null
  level: ShotLevel | null
  picked: PartId | null
  /** K6b: the graph opened inside the shot's level (its groups are the graph store's own path). */
  part: Inside | null
  /** Groups to open once the graph is read (a link to a place inside one). */
  pendingGroups: string[]
  error: string | null
  openShot: (shotId: string) => Promise<void>
  /** K6b: Draft or Post opened inside (from the Shot level or a link), the groups after it. */
  openInside: (part: Inside, groups?: string[]) => void
  /** ◂ Up: from a graph to the shot's level, from the shot to the episode (its node picked there). */
  up: () => void
  /** The hash follows the groups opened in the graph on screen. */
  groupsMoved: (groups: readonly string[]) => void
  pick: (id: PartId | null) => void
  reload: () => Promise<void>
  onGraphUpdated: (d: { id?: string } | null) => void
  onStoryChanged: (d: { kind?: string; id?: string } | null) => void
}

let timer: ReturnType<typeof setTimeout> | null = null
let seq = 0

export const useLevel = create<LevelState>()((set, get) => ({
  shotId: null, version: null, level: null, picked: null, part: null, pendingGroups: [], error: null,
  openShot: async (shotId) => {
    const st = useStory.getState()
    if (!st.shots.some((x) => x.id === shotId)) await st.loadShots()
    const s = useStory.getState().shots.find((x) => x.id === shotId)
    if (!s) { useSession.getState().toast('That shot is gone', 'error'); return }
    useStory.getState().selectShot(shotId)
    if (s.owner_node) useStory.getState().selectNode(s.owner_node)
    const same = get().shotId === shotId
    set({ shotId, version: s.current, level: same ? get().level : null, picked: same ? get().picked : null, part: same ? get().part : null, error: null })
    writeHash(levelHash(shotId, get().part))
    await get().reload()
  },
  openInside: (part, groups = []) => {
    const sid = get().shotId
    if (!sid) return
    set({ part, picked: part, pendingGroups: groups })
    writeHash(levelHash(sid, part, groups))
  },
  up: () => {
    const sid = get().shotId
    if (sid && get().part) { set({ part: null, pendingGroups: [] }); writeHash(levelHash(sid, null)); void get().reload(); return }
    set({ shotId: null, version: null, level: null, picked: null, part: null, pendingGroups: [], error: null })
    writeHash(sid ? `#shots/${sid}/flow` : '#shots/flow')
  },
  groupsMoved: (groups) => { const { shotId, part } = get(); if (shotId && part) writeHash(levelHash(shotId, part, groups)) },
  pick: (picked) => set({ picked }),
  reload: async () => {
    const { shotId, version } = get()
    if (!shotId || !version) return
    const n = ++seq
    try {
      const level = await unwrap(http.GET('/story/shots/{sid}/versions/{vid}/level', { params: { path: { sid: shotId, vid: version } } }))
      if (n === seq && get().shotId === shotId) set({ level, error: null })
    } catch (e) {
      if (n === seq) set({ error: (e as { detail?: string }).detail ?? String(e) })
    }
  },
  onGraphUpdated: (d) => {
    const lv = get().level
    if (!lv || !d?.id || !lv.nodes.some((x) => x.ref.graph_id === d.id)) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => { timer = null; void get().reload() }, 150)              // a run's events come in bursts
  },
  onStoryChanged: (d) => {
    const { shotId, level } = get()
    if (!shotId || !level) return
    const lines = level.nodes.find((x) => x.id === 'lines')?.ref.node_id
    if (d?.id && d.id !== shotId && d.id !== lines) return
    const s = useStory.getState().shots.find((x) => x.id === shotId)
    if (s && s.current !== get().version) set({ version: s.current })                 // the shot's current version moved: its level follows
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => { timer = null; void get().reload() }, 150)
  },
}))

// the shot picked elsewhere (the storyboard, a new shot, Clay's shot rail): the open level follows it
useStory.subscribe((s, p) => {
  const open = useLevel.getState().shotId
  if (open && s.shotId && s.shotId !== p.shotId && s.shotId !== open) void useLevel.getState().openShot(s.shotId)
})
