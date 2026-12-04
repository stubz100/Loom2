// K9f (D210, proto03 19 §4, 03 §12): adjust last — the run form of the last generating operator, kept at the foot of Properties once the
// form is no longer on screen. The foot shows "Last: Fill ▶ · the street's set" folded, unfolded the same form bound to that thing — change a
// value and its ▶ runs the same operator on the same thing again (a new take, where that operator's takes go).
// JF4 (proto03_rev 03; review J12–J14, J21, J23): a form on screen *offers* its redo under its key (`useOffer`); the run itself says it ran
// (`ranOn`, after its confirm and its request succeeded — a click, a cancel or a failure remembers nothing), with what it ran on (a Fill's
// faces). The foot's ▶, fold and ✕ are commands (`adjust.*`, frame/globalCommands.ts): the ▶ greys with the run's own check and reason.
import { createContext, useEffect, type ComponentType } from 'react'
import { RotateCcw, X } from 'lucide-react'
import { create } from 'zustand'
import { useSession } from '../store/session'
import { registerCommands } from './commands'

/** What a run does again, on its own thing: `run` with the arguments it ran with; `why` — why it cannot now (null: it can). */
export interface Redo { label: string; run: (args: unknown) => void; why?: (args: unknown) => string | null }

/** A run remembered: `key` names the form and its thing (a form on screen with the same key hides the foot); `Form` draws that form for
 *  that thing (its ▶ is `adjust.redo`, never the open entity's); `args` — what the run was given. */
export interface LastRun { key: string; label: string; thing: string; Form: ComponentType; redo: Redo; args?: unknown }
export type Offer = Omit<LastRun, 'args'>

interface AdjustState { last: LastRun | null; shown: Record<string, number>; open: boolean }
export const useAdjustLast = create<AdjustState>()(() => ({ last: null, shown: {}, open: false }))

export function rememberRun(r: LastRun): void { useAdjustLast.setState({ last: r, open: false }) }
export function forgetRun(): void { useAdjustLast.setState({ last: null, open: false }) }

/** The redos the forms on screen offer, by key (the foot's own copy offers none). */
const offers = new Map<string, Offer>()

/** A run form on screen offers its redo while it is mounted. */
export function useOffer(o: Offer | undefined): void {
  useEffect(() => {
    if (!o) return
    offers.set(o.key, o)
    return () => { if (offers.get(o.key) === o) offers.delete(o.key) }
  })
}

/** The run with this key happened (its request succeeded), with `args`: it becomes the last — when its form offered a redo. A redo from the
 *  foot keeps the last as it is (its form is not on screen: nothing to offer), so the foot never swaps under the click (K9f's e2e find). */
export function ranOn(key: string, args?: unknown): void {
  const o = offers.get(key)
  if (o) rememberRun({ ...o, args })
}

/** The keys the forms and the runs share. */
export const adjustKey = {
  setPaint: (pid: string, vid: string) => `set-paint:${pid}:${vid}`,
  shell: (pid: string, vid: string) => `shell:${pid}:${vid}`,
  turnTest: (pid: string, vid: string) => `turn-test:${pid}:${vid}`,
  perform: (fid: string, lid: string) => `perform:${fid}:${lid}`,
}

/** The last run's redo, unless its own check says no (adjust.redo's `when` and `why`). */
export function lastRedoWhy(): string | null {
  const l = useAdjustLast.getState().last
  if (!l) return 'nothing run yet'
  return l.redo.why?.(l.args) ?? null
}
export function runLastRedo(): void {
  const l = useAdjustLast.getState().last
  if (l && !lastRedoWhy()) l.redo.run(l.args)
}

/** A run form on screen with this key (none: not counted — the foot's own copy). */
export function useShownForm(key: string | undefined): void {
  useEffect(() => {
    if (!key) return
    const bump = (d: number) => useAdjustLast.setState((s) => ({ shown: { ...s.shown, [key]: Math.max(0, (s.shown[key] ?? 0) + d) } }))
    bump(1)
    return () => bump(-1)
  }, [key])
}

/** Inside the foot: the form is the redo, not a form on screen. */
export const InAdjustFoot = createContext(false)

// JF4 (review J21): another project, or none — the last run was on a thing of the one before
let path = useSession.getState().project?.path ?? null
useSession.subscribe((s) => {
  const now = s.project?.path ?? null
  if (now !== path) { path = now; forgetRun() }
})

registerCommands([
  // JF4 (review J12, J23 — RQ6): the foot's ▶, fold and ✕ — its ▶ greys with the run's own check and says why
  { id: 'adjust.redo', scope: 'global', label: 'Run the last again ▶', icon: RotateCcw, placement: ['inspector'], when: () => !lastRedoWhy(), why: lastRedoWhy,
    hint: "the last run's operator again on the thing it ran on (Properties' foot), with the form's values as they are now — a new take",
    run: runLastRedo },
  { id: 'adjust.unfold', scope: 'global', label: "The last run's form", placement: ['inspector'], when: () => !!useAdjustLast.getState().last,
    hint: "Properties' foot unfolded: the last run's form, bound to the thing it ran on — change a value and run it again",
    run: () => useAdjustLast.setState((x) => ({ open: !x.open })) },
  { id: 'adjust.forget', scope: 'global', label: 'Forget the last run', icon: X, placement: ['inspector'], when: () => !!useAdjustLast.getState().last, run: forgetRun },
])
