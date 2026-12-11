// RS7d (D225, proto02 08 §7.21): *Copy to other shots…* — a shot's Draft graph and its Post copied into the shots ticked
// (POST /story/shots/{sid}/copy). The sheet (CopyShotsSheet) lists the Flow's shots; the report says per shot what came, what is to redo
// and what was skipped. The command acts on the shot right-clicked (the shot rail, the storyboard), else the shot open.
import { Copy } from 'lucide-react'
import { create } from 'zustand'
import { http } from '../../api/client'
import type { components } from '../../api/schema'
import { registerCommands, type OnItem } from '../../frame/commands'
import { useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'

export type Copied = components['schemas']['ShotCopied']

interface CopyState {
  from: string | null                 // the shot copied from (the sheet is open while set)
  picks: string[]                     // the shots ticked
  draft: boolean
  post: boolean
  busy: boolean
  report: Copied[] | null             // after Copy: per shot
  error: string | null                // the server's refusal
  open: (from: string) => void
  close: () => void
  toggle: (id: string) => void
  setPicks: (ids: string[]) => void
  setDraft: (on: boolean) => void
  setPost: (on: boolean) => void
  copy: () => Promise<boolean>
}

/** The source shot's version in use has a Draft graph to copy. */
export function hasDraft(shotId: string | null): boolean {
  const s = shotId ? useStory.getState().shots.find((x) => x.id === shotId) : undefined
  const v = s?.versions.find((x) => x.id === s.current)
  return !!v?.draft_graph_id
}

export const useCopyShots = create<CopyState>((set, get) => ({
  from: null, picks: [], draft: false, post: true, busy: false, report: null, error: null,
  open: (from) => set({ from, picks: [], draft: hasDraft(from), post: true, busy: false, report: null, error: null }),
  close: () => { if (!get().busy) set({ from: null, report: null, error: null }) },
  toggle: (id) => set((s) => ({ picks: s.picks.includes(id) ? s.picks.filter((x) => x !== id) : [...s.picks, id], error: null })),
  setPicks: (ids) => set({ picks: ids, error: null }),
  setDraft: (on) => set({ draft: on, error: null }),
  setPost: (on) => set({ post: on, error: null }),
  copy: async () => {
    const { from, picks, draft, post } = get()
    if (!from || !picks.length || !(draft || post) || get().busy) return false
    set({ busy: true, error: null })
    try {
      const r = await http.POST('/story/shots/{sid}/copy', { params: { path: { sid: from } }, body: { to: picks, draft, post } })
      if (r.error || !r.data) { set({ error: (r.error as { detail?: string } | undefined)?.detail ?? 'the copy was refused' }); return false }
      const items = r.data.items
      set({ report: items })
      const n = items.filter((x) => !x.skipped).length
      useSession.getState().toast(n ? `Copied into ${n} shot${n === 1 ? '' : 's'}` : 'Nothing copied — see why in the sheet', n ? 'info' : 'error')
      void useStory.getState().loadShots()                                      // the targets' drafts (a draft made, a version's graph)
      return n > 0
    } finally { set({ busy: false }) }
  },
}))

// the shot a menu entry names (OnItem, D93's per-item pattern), else the shot open
let menuShot: string | null = null
export const forShot = (id: string): OnItem => (f) => { const was = menuShot; menuShot = id; try { return f() } finally { menuShot = was } }
const target = () => menuShot ?? useStory.getState().shotId ?? null

registerCommands([
  { id: 'shots.copy', scope: 'shots', label: 'Copy to other shots…', icon: Copy, placement: ['context', 'panel'],
    when: () => !!useSession.getState().project?.open && !!target(),
    hint: "this shot's Draft graph and its Post (the grade, the effects, the layers by hand, its AI steps owed) into the shots ticked — each keeps a snapshot first; nothing runs",
    run: () => { const id = target(); if (id) useCopyShots.getState().open(id) } },
])
