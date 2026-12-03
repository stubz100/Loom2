// K9f (D210, proto03 19 §4, 03 §12): adjust last — the run form of the last generating operator, kept at the foot of Properties once the
// form is no longer on screen. A run form that runs (a click on a button in its foot) remembers itself with the thing it ran on; the foot
// shows "Last: Fill ▶ · the street's set" folded, unfolded the same form bound to that thing — change a value and its ▶ runs the same
// operator on the same thing again (a new take, where that operator's takes go). The run form and the redo are the same panel.
import { createContext, useEffect, type ComponentType } from 'react'
import { create } from 'zustand'

/** A run remembered: `key` names the form and its thing (a form on screen with the same key hides the foot); `Form` draws that form for
 *  that thing with a ▶ bound to it (never the open entity's). */
export interface LastRun { key: string; label: string; thing: string; Form: ComponentType }

interface AdjustState { last: LastRun | null; shown: Record<string, number> }
export const useAdjustLast = create<AdjustState>()(() => ({ last: null, shown: {} }))

export function rememberRun(r: LastRun): void { useAdjustLast.setState({ last: r }) }
export function forgetRun(): void { useAdjustLast.setState({ last: null }) }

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
