// proto05 (D301): the basis pictures of a change of the open picture, for the change form's own place for them: the ones chosen when there are
// any, above the same small Bin as in the band. Today's Edit has its numbered boxes there. D305: they carry the number the words call them by: the
// open picture itself is image 1, save in Refine, which hands the model the basis pictures alone.
import { useAiPanel } from '../suites/edit/aiPanelStore'
import { withRoom } from './actions'
import { BasisOf, type Holder } from './BasisPart'
import { Fold } from './MakeBar'
import { taking, useChangeNames } from './names'

export function ChangeBasis({ model: id, named, max }: { model: string; named?: boolean; max?: number }) {
  const p = useAiPanel(), who = useChangeNames((s) => s.mentions.length > 0), t = taking(id, max)
  const held: Holder = { refs: p.refs, ...t, first: p.op === 'refine' ? 1 : 2, px: p.refMaxPx, add: (ids) => p.addRefs(withRoom(useAiPanel.getState().refs.map((r) => r.asset_id), ids, t.max)), out: p.removeRef, clear: p.clearRefs, move: p.moveRef, read: (refMaxPx) => p.set({ refMaxPx }) }
  return <div className="full st-change-basis"><Fold part="change" name="Basis pictures" says={p.refs.length ? `${Math.min(p.refs.length, t.max)} of ${t.max}` : undefined}><BasisOf held={held} named={!!named && who} /></Fold></div>
}
