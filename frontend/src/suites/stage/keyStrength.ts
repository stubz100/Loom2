// D252: a shot key's own strength — how strongly a model holds it (a multishot pass's beats, Picture to clip and Clip from depth); none: the
// context's default (the pass's inner keys' strength, the clip node's key strength). A shot's first key is held at 1: its start, or the cut.
import { http } from '../../api/client'
import { useSession } from '../../store/session'
import { useStory } from '../story/storyStore'

export const STRENGTHS = [1, 0.8, 0.6, 0.4, 0.2] as const
export const FIRST_KEY_WHY = "held at 1 — the shot's first key: a clip's start, a pass's cut"

export async function setKeyStrength(shotId: string, versionId: string, keyId: string, strength: number | null): Promise<boolean> {
  const r = await http.PUT('/story/shots/{sid}/versions/{vid}/keys/{kid}/strength', { params: { path: { sid: shotId, vid: versionId, kid: keyId } }, body: { strength } })
  if (r.error || !r.data) {
    useSession.getState().toast(`The key's strength: ${(r.error as { detail?: string } | undefined)?.detail ?? 'refused'}`, 'error')
    return false
  }
  const next = r.data
  useStory.setState({ shots: useStory.getState().shots.map((x) => (x.id === next.id ? next : x)) })
  return true
}

/** The *Strength ▸* items of a key's right-click (the first key: one line saying why it is held at 1). */
export function strengthItems(shotId: string, versionId: string, key: { id: string; strength?: number | null }, first: boolean, fallback: string) {
  if (first) return [{ label: `Strength: 1 (${FIRST_KEY_WHY})`, disabled: true, run: () => {} }]
  return [{ label: `Strength${key.strength != null ? ` · ${key.strength}` : ''}`, items: [
    ...STRENGTHS.map((s) => ({ label: String(s), checked: key.strength === s, run: () => void setKeyStrength(shotId, versionId, key.id, s) })),
    { label: `Default (${fallback})`, checked: key.strength == null, run: () => void setKeyStrength(shotId, versionId, key.id, null) }] }]
}
