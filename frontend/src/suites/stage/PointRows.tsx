// C2 (P9), D285: a thing's points as numbers — x · z typed, one more after it, one removed; the same points the view drags (points.ts).
import type { StageObject } from '../../api/types'
import { NumField } from './NumField'
import { canInsert, pointsOf, toOwn, type P } from './points'
import { useStage } from './stageStore'

export function PointRows({ o, path }: { o: StageObject; path?: string }) {
  const s = useStage.getState(), pts = pointsOf(o, path) ?? []
  const put = (i: number, p: P) => s.setPathPoint(o.id, i, o.ground ? [Math.min(o.transform.scale[0] / 2, Math.max(-o.transform.scale[0] / 2, p[0])), Math.min(o.transform.scale[2] / 2, Math.max(-o.transform.scale[2] / 2, p[1]))] : toOwn(o, p[0], p[1]), path)
  return <div className="path-fields">{pts.map((p, i) => <div key={i} className="kv path-point" data-point={i}><span>{i + 1}</span><span className="vec">
    <NumField step={0.05} label={`point ${i + 1} x`} value={p[0]} onCommit={(v) => put(i, [v, p[1]])} />
    <NumField step={0.05} label={`point ${i + 1} z`} value={p[1]} onCommit={(v) => put(i, [p[0], v])} />
    <button type="button" className="quiet" title="Another point after this one" aria-label={`add a point after ${i + 1}`} disabled={!canInsert(o, path, i)} onClick={() => s.insertPathPoint(o.id, i, path)}>＋</button>
    <button type="button" className="quiet danger" title="Remove this point" aria-label={`remove point ${i + 1}`} onClick={() => s.removePathPoint(o.id, i, path)}>✕</button></span></div>)}</div>
}
