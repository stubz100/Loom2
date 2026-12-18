// KY5 (D251; proto04_keys 05 KQ6/KQ8/KQ9, 07): *Make in one pass…* — a range of shots on Episode's route made in one generation, so one
// look carries across the cuts, cut back into one take per shot (never the one in use). The shots are ticked on Episode's Finals; the
// sheet (MultishotSheet) asks the server for the split (POST /story/multishot/plan: each shot's piece, the windows, the screenplay, the
// recipe), shows it with the pass's form, lets the words be edited per pass, then queues one job per pass (one at a time, D97).
import { Film } from 'lucide-react'
import { create } from 'zustand'
import { http } from '../../api/client'
import type { components } from '../../api/schema'
import { registerCommands } from '../../frame/commands'
import { useSession } from '../../store/session'

export type MultishotPlan = components['schemas']['MultishotPlan']
export type MultishotSettings = components['schemas']['MultishotSettings']

export const DEFAULTS: MultishotSettings = { model_id: null, tier: 'draft', max_shots: 4, max_seconds: 10, inner_strength: 0.6, last_gap: 4, seed: 0 }

interface MultishotState {
  ticked: string[]                    // the shots ticked on Episode's Finals, in the route's order
  open: boolean
  settings: MultishotSettings         // kept for the session
  plan: MultishotPlan | null
  words: Record<number, string>       // a pass's screenplay as edited (by its index)
  busy: boolean
  error: string | null
  tick: (id: string, order: string[]) => void
  tickRange: (from: string, order: string[]) => void
  clear: () => void
  show: () => Promise<void>
  close: () => void
  set: (key: keyof MultishotSettings, value: number | string | null) => Promise<void>
  setWords: (i: number, text: string) => void
  replan: () => Promise<void>
  run: () => Promise<number>
}

const inOrder = (ids: string[], order: string[]) => order.filter((x) => ids.includes(x))

export const useMultishot = create<MultishotState>((set, get) => ({
  ticked: [], open: false, settings: DEFAULTS, plan: null, words: {}, busy: false, error: null,
  tick: (id, order) => set((s) => ({ ticked: inOrder(s.ticked.includes(id) ? s.ticked.filter((x) => x !== id) : [...s.ticked, id], order) })),
  tickRange: (from, order) => {                                         // this shot and the ones after it, up to one pass's shots
    const i = order.indexOf(from)
    if (i >= 0) set({ ticked: order.slice(i, i + (get().settings.max_shots ?? 4)) })
  },
  clear: () => set({ ticked: [] }),
  show: async () => {
    if (get().ticked.length < 2) return
    set({ open: true, plan: null, words: {}, error: null })
    await plan(set, get)
  },
  close: () => { if (!get().busy) set({ open: false, plan: null, words: {}, error: null }) },
  set: async (key, value) => {
    set((s) => ({ settings: { ...s.settings, [key]: value } as MultishotSettings, words: {} }))
    await plan(set, get)
  },
  setWords: (i, text) => set((s) => ({ words: { ...s.words, [i]: text } })),
  replan: async () => { await plan(set, get) },                          // D252: a key's strength changed in the sheet
  run: async () => {
    const { plan: p, words } = get()
    if (!p || !p.passes.length || get().busy) return 0
    set({ busy: true, error: null })
    try {
      // D256: the first pass queued; each later one rides in its origin and is queued, led in by the one before, when that one lands
      const all = p.passes.map((pass, i) => ({ recipe: { ...pass.recipe, prompt_text: words[i] ?? pass.recipe.prompt_text }, origin_payload: pass.origin_payload }))
      const [first, ...rest] = all
      const jobs = await useSession.getState().submitJob(first.recipe, { suite: 'story', surface: 'multishot', ref: null, payload: { ...first.origin_payload, next: rest } })
      const n = jobs.length ? all.length : 0
      if (n) useSession.getState().toast(n === 1 ? 'The pass is queued — each shot gets its piece as a take'
        : `${n} passes, one after another — each led in by the one before; each shot gets its piece as a take`, 'info')
      set({ open: false, plan: null, words: {} })
      return n
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) })
      return 0
    } finally { set({ busy: false }) }
  },
}))

async function plan(set: (p: Partial<MultishotState>) => void, get: () => MultishotState) {
  const { ticked, settings } = get()
  const r = await http.POST('/story/multishot/plan', { body: { shot_ids: ticked, settings } })
  if (r.error || !r.data) { set({ error: (r.error as { detail?: string } | undefined)?.detail ?? 'the plan was refused', plan: null }); return }
  set({ plan: r.data, error: null })
}

registerCommands([
  { id: 'episode.multishot', scope: 'story', label: 'Make in one pass…', icon: Film, placement: ['context', 'panel'],
    when: () => !!useSession.getState().project?.open && useMultishot.getState().ticked.length >= 2,
    hint: 'the shots ticked made in one generation (one look across the cuts), each shot getting its piece as a take — tick two or more shots first',
    run: () => { void useMultishot.getState().show() } },
])
