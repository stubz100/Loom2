// proto05 (D301): the basis pictures of a change of the open picture, for the change form's own place for them: the ones chosen when there are
// any, above the same small Bin as in the band. Today's Edit has its numbered boxes there.
import { useAiPanel } from '../suites/edit/aiPanelStore'
import { withRoom } from './actions'
import { BasisOf, type Holder } from './BasisPart'
import { Fold } from './MakeBar'
import { taking, useChangeNames } from './names'

export function ChangeBasis({ model: id, named }: { model: string; named?: boolean }) {
  const p = useAiPanel(), who = useChangeNames((s) => s.mentions.length > 0), t = taking(id)
  const held: Holder = { refs: p.refs, ...t, px: p.refMaxPx, add: (ids) => p.addRefs(withRoom(useAiPanel.getState().refs.map((r) => r.asset_id), ids, t.max)), out: p.removeRef, clear: p.clearRefs, move: p.moveRef, read: (refMaxPx) => p.set({ refMaxPx }) }
  return <div className="full st-change-basis"><Fold part="change" name="Basis pictures" says={p.refs.length ? `${Math.min(p.refs.length, t.max)} of ${t.max}` : undefined}><BasisOf held={held} named={!!named && who} /></Fold></div>
}
