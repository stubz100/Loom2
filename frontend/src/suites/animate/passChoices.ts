// K1d (D210, proto03 11): a pass's name, hint and own strength are `PassBody.preset`'s declared choices (orchestrator/loom2/routes/finals.py).
// Their own module (FB4): Post's composition store and the Frames bench both read them.
import { useSession } from '../../store/session'

type PassChoice = { value: string; label: string; hint?: string | null; sets?: { strength?: number } | null }
export const passChoices = (): PassChoice[] => ((useSession.getState().capabilities?.params?.pass ?? []).find((d) => d.key === 'preset')?.options ?? []) as unknown as PassChoice[]
export const passLabel = (preset: string): string => passChoices().find((c) => c.value === preset)?.label ?? preset
export const passStrength = (preset: string): number => {
  const own = passChoices().find((c) => c.value === preset)?.sets?.strength
  return own ?? Number((useSession.getState().capabilities?.params?.pass ?? []).find((d) => d.key === 'strength')?.default ?? 0.1)
}
