// D237 (.docs/racks 00 §4): Edit's retouch calculation — the heal's grow and blend ring, the Poisson solve the heal and Seamless share, the
// AI tab's paste-back (the seam's smoothing, the colour ring) — the app's settings (`Settings.edit_calc`), kept at once.
import type { RackGroups } from '../../frame/Rack'
import { Rack } from '../../frame/Rack'
import { http, unwrap } from '../../api/client'
import { useSession } from '../../store/session'

const SOLVE: [string, string[]] = ['the Poisson solve', ['tol', 'fine_iters', 'fine_omega', 'coarse_iters', 'coarse_omega']]
const HEAL: RackGroups = [['the heal', ['heal_grow', 'heal_ring']], SOLVE]
const PASTE: RackGroups = [['the paste-back', ['clone_smooth', 'match_ring']], SOLVE]

export function EditRack({ which }: { which: 'heal' | 'paste' }) {
  const params = useSession((s) => s.capabilities?.params?.edit_calc)
  const calc = useSession((s) => (s.settings as { edit_calc?: Record<string, number> } | null)?.edit_calc ?? {})
  const keep = (patch: Record<string, unknown>) => {                       // quietly: no "Settings saved" toast, no models rescan for a rack value
    void unwrap(http.PUT('/settings', { body: { edit_calc: { ...calc, ...patch } } as never })).then((settings) => useSession.setState({ settings }))
      .catch((e) => useSession.getState().toast(`Edit's calculation was not kept: ${(e as { detail?: string }).detail ?? e}`, 'error'))
  }
  return <div className="full rig-sec"><Rack testId={`edit-rack-${which}`} title={which === 'heal' ? "the heal's calculation" : "the paste-back's calculation"}
    params={params} groups={which === 'heal' ? HEAL : PASTE} values={calc} editable onChange={(k, x) => keep({ [k]: x })} onReset={(d) => keep(d)}
    help={which === 'heal'
      ? 'How a heal is computed: the stroke is grown for the patch synthesis (PatchMatch) and, less, for the Poisson blend back; the blend is solved level by level, so many sweeps with so much over-relaxation above the coarsest level and at it, until no pixel moves more than the tolerance. For every document (the app\'s settings).'
      : "How an AI or Quick Remove result is pasted back: Seamless smooths the seam's colour mismatch over so many pixels before the Poisson solve (whose sweeps and tolerance it shares with the heal); Match colour measures the drift on a ring this far past the feather. For every document (the app's settings)."} /></div>
}
