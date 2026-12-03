// K8a (D214, proto03 18 §2): each shot's outputs as the episode bench takes them — final (the version marked final ✓), draft (the newest
// made clip of the current version), animatic — read from the server (`GET /story/shots/outputs`, strips.py) and kept here; the bench's
// strips are fixed copies (Q13) that are offered the shot's best output when it is another clip at least as high as their own state. The
// rules (`stateOf`, `newerOf`) mirror strips.py; they are pure (outputs.test.ts).
import { create } from 'zustand'
import { http, unwrap } from '../../../api/client'
import { useSession } from '../../../store/session'

export type StripState = 'animatic' | 'draft' | 'final'
export interface ShotOutput { state: StripState; version: string; clip_id: string }
export const RANK: Record<StripState, number> = { animatic: 0, draft: 1, final: 2 }
export const STATE_LABEL: Record<StripState, string> = { animatic: 'animatic', draft: 'draft', final: 'final' }

/** The state a strip's clip stands for now — the output it is; null: an older take of the shot (no output now). */
export const stateOf = (outs: readonly ShotOutput[] | undefined, clipId: string | null | undefined): StripState | null =>
  outs?.find((o) => o.clip_id === clipId)?.state ?? null

/** The output a strip laid with `clipId` may update to: the shot's best, another clip at least as high as the strip's state — or whatever it
 *  is when the strip's clip is an older take (no output now). */
export function newerOf(outs: readonly ShotOutput[] | undefined, clipId: string | null | undefined): ShotOutput | null {
  const best = outs?.[0]
  if (!best || !clipId) return null
  const mine = stateOf(outs, clipId)
  return best.clip_id !== clipId && (mine === null || RANK[best.state] >= RANK[mine]) ? best : null
}

interface OutputsState { items: Record<string, ShotOutput[]>; loaded: boolean; load: () => Promise<void>; later: () => void }
let timer: ReturnType<typeof setTimeout> | null = null
export const useOutputs = create<OutputsState>()((set, get) => ({
  items: {}, loaded: false,
  load: async () => {
    if (!useSession.getState().project?.open) return                          // nothing to read without a project (an event, a test)
    try { const r = await unwrap(http.GET('/story/shots/outputs')); set({ items: r.items as Record<string, ShotOutput[]>, loaded: true }) } catch { /* the project closed meanwhile */ }
  },
  /** Events come in bursts (a run's saves, a story edit): one read for them. */
  later: () => { if (timer) clearTimeout(timer); timer = setTimeout(() => { timer = null; void get().load() }, 250) },
}))
