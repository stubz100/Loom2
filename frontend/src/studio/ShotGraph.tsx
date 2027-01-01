// proto05 4f (03 §3, BQ3, D304): the shot's steps in the middle of the Shot room — each a card with what it made, a line where one feeds
// another. It is the graph the ways and the takes are read from, so what is changed here shows there, and the other way round. The editor is
// the one today's loom2 has (ui2/clay/GraphEditor.tsx); a way has its form at the right, any other step its settings (StepForm).
import { useCallback, useEffect, useMemo } from 'react'
import { api } from '../api/client'
import type { GraphNode, ParamCaps } from '../api/types'
import { CommandButton } from '../frame/CommandButton'
import { inNewWords } from '../frame/say'
import { useSession } from '../store/session'
import { VideoLoraSlots } from '../suites/animate/VideoLoraSlots'
import type { VideoLora } from '../suites/animate/animateStore'
import { DraftEditor } from '../ui2/clay/GraphEditor'
import { DraftInspector } from '../ui2/clay/GraphInspector'
import { setGraphMenus } from '../ui2/clay/draftMenus'
import { GraphStoreCtx, nodeAt, setActiveGraph, useDraft } from '../ui2/clay/draftStore'
import { HereCtx, OwnPropCtx } from '../ui2/clay/graphWords'
import { PickOne } from './BasisPart'
import { FilmList, Keyframes, Making, StepPictures } from './ClipForm'
import { lookAtStep, nameOf, picturesOf, pickStep, planOf, stepWhy, useClips, useShotGraph } from './clipStore'
import { following, followsOf, lasts, wayOf } from './clips'
import { graphMenus } from './menus'
import type { BoardShot } from './shotStore'

const APART: [number, number] = [270, 220], HERE = { pictures: picturesOf, name: nameOf }

export default function ShotGraph({ b }: { b: BoardShot }) {
  const selected = useShotGraph((s) => s.selected), way = useClips((s) => s.node), nodes = useShotGraph((s) => s.graph?.nodes.length), error = useShotGraph((s) => s.error)
  useEffect(() => {
    setActiveGraph(useShotGraph); setGraphMenus(graphMenus)
    return () => { setActiveGraph(useDraft); setGraphMenus(null); useShotGraph.getState().setTarget(null) }
  }, [])
  // the step picked in the graph and the way in the form are one: what is picked here opens there, a way opened there is picked here
  useEffect(() => { if (selected) pickStep(selected) }, [selected])
  useEffect(() => { const s = useShotGraph.getState(), n = nodeAt(s.graph, s.selected); if (way && (!n || wayOf(n, s.graph))) s.select(way) }, [way, nodes])
  const its = useMemo(() => ({ pictures: picturesOf, name: nameOf }), [b])   // eslint-disable-line react-hooks/exhaustive-deps -- a keyframe of the shot with another picture is another `b`
  const faults = useShotGraph((s) => s.plan?.problems)
  if (!nodes) return <div className="st-empty">{error ?? 'No step yet: begin a way to a clip at the left.'}</div>
  return <GraphStoreCtx.Provider value={useShotGraph}><HereCtx.Provider value={its}><div className="st-graph" data-testid="shot-graph">{!!faults?.length && <p className="st-facts st-note" role="alert">{inNewWords(faults.join('; '))}</p>}<DraftEditor apart={APART} open={lookAtStep} /></div></HereCtx.Provider></GraphStoreCtx.Provider>
}

/** What is set in a step that has no form of its own: its settings as they are declared, a picture or a keyframe picked by its look. */
export function StepForm({ b, n }: { b: BoardShot; n: GraphNode }) {
  const jobs = useSession((s) => s.jobs), graph = useShotGraph((s) => s.graph), kinds = useShotGraph((s) => s.kinds), id = useShotGraph((s) => s.selected), along = useSession((s) => s.capabilities?.i2v?.along)
  useShotGraph((s) => s.plan); useClips((s) => s.asking)
  const p = planOf(id), k = kinds.find((x) => x.name === n.kind), why = stepWhy(n, p), secs = k?.gpu ? Number((p?.cost as { seconds?: number } | null | undefined)?.seconds ?? n.takes.at(-1)?.seconds ?? 0) : 0
  const picker = useCallback((x: GraphNode, d: ParamCaps, set: (v: unknown) => void) => {
    const now = String((x.props as Record<string, unknown>)[d.key] ?? '')
    if (x.kind === 'keyframe' && d.key === 'keyframe') return <Keyframes b={b} now={now || b.time.moments[0].keyframe} label="which keyframe" onPick={(v) => set(v)} />
    if (x.kind === 'picture_asset' && d.key === 'asset_id') return <div className="st-step-pic">{now && <img src={api.thumbUrl(now, 512)} alt="the picture" draggable={false} />}<PickOne now={now || null} says="Use this picture" onPick={(v) => { if (v) set(v) }} /></div>
    if (x.kind === 'sequence_asset' && d.key === 'asset_id') return <FilmList now={now} onPick={(v) => set(v)} />
    if (x.kind === 'clip_from_references' && !id?.includes('/')) { if (d.key === 'pictures') return <StepPictures b={b} n={x} />; if (d.key === 'prompt_text') return <></> }        // in a group today's own picker has it
    if (d.key === 'loras') return <VideoLoraSlots modelId={String((x.props as { model_id?: string }).model_id ?? k?.props.find((y) => y.key === 'model_id')?.default ?? '')} loras={(x.props as { loras?: VideoLora[] }).loras ?? []} set={(v) => set(v.length ? v : null)} />
    if (x.kind === 'clip_from_depth' && d.key === 'model_id') { const of = following(along, followsOf(x, useShotGraph.getState().graph))
      return <div className="d-props"><label htmlFor="st-step-model">model</label><select id="st-step-model" value={now || String(d.default ?? of[0]?.[0] ?? '')} onChange={(e) => set(e.target.value)}>{of.map(([mid, m]) => <option key={mid} value={mid}>{m.short}</option>)}</select></div> }
    return null
  }, [b, id, k, along])
  return (
    <div className="st-panel st-step" data-testid="step-form" data-kind={n.kind} data-jobs={Object.keys(jobs).length}>
      <GraphStoreCtx.Provider value={useShotGraph}><HereCtx.Provider value={HERE}><OwnPropCtx.Provider value={picker}><fieldset disabled={b.fixed}><DraftInspector /></fieldset></OwnPropCtx.Provider></HereCtx.Provider></GraphStoreCtx.Provider>
      {why && <p className="st-facts st-note" role="alert">{why}</p>}
      {(k?.gpu || n.kind === 'scene_sequence') && <div className="st-row st-clip-do"><CommandButton id="studio.step.make" text className="primary" label={n.kind === 'scene_sequence' ? 'Draw it' : undefined} />{secs > 0 && <span className="st-facts">{lasts(secs)}</span>}</div>}
      <Making graph={graph?.id} />
    </div>
  )
}
