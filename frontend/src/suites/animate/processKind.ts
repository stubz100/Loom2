// RS6b (D197 Q9 · Q12): Process's kind — the shot version's method (Layered · One pass · From the still · Speaking), or Extend while it is
// picked (a step of the moment that continues the take, not a method). Pure helper and the one flag; the column is AnimateSuite's.
import { create } from 'zustand'

export type ProcessKind = 'layered' | 'one_pass' | 'start_still' | 'speaking' | 'extend'

export const useProcessKind = create<{ extend: boolean; setExtend: (on: boolean) => void }>()((set) => ({ extend: false, setExtend: (extend) => set({ extend }) }))

/** The kind the column shows: Extend while picked, else the version's method (Layered when none). */
export function processKind(method: string | null | undefined, extend: boolean): ProcessKind {
  if (extend) return 'extend'
  return (['layered', 'one_pass', 'start_still', 'speaking'] as const).find((k) => k === method) ?? 'layered'
}
