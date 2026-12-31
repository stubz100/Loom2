// K3c (D210): the Inspector of a graph's picked node — its settings drawn from their declarations, what feeds it, its takes. Draft's and
// Post's Properties in today's loom2 (DraftView.tsx); in the new version what the Shot room says of a step that has no form of its own (D304).
import { STRENGTHS, setKeyStrength } from '../../suites/stage/keyStrength'
import { useStory } from '../../suites/story/storyStore'
import { useContext, useEffect, useState } from 'react'
import { api } from '../../api/client'
import type { GraphNode, ParamCaps } from '../../api/types'
import { CommandButton } from '../../frame/CommandButton'
import { runCommand } from '../../frame/commands'
import { showMenu } from '../../frame/ContextMenu'
import { Help } from '../../frame/Help'
import { plainly, say } from '../../frame/say'
import { Pane } from '../../frame/Properties'
import { useSession } from '../../store/session'
import { sketchOf, useStage } from '../../suites/stage/stageStore'
import { ClipReferences } from './ClipReferences'
import { modelChoices, presetFor, runsLine, unusedOn, type ClipRuns } from './clipModel'
import { kindLabel, levelOf } from './draftLayout'
import { nodeAt, shownTake, split, useG } from './draftStore'
import { gapsOf, joinGapWords } from './gapWords'
import './graphCommands'
import { HereCtx, modelRuns, OwnPropCtx, socketWord } from './graphWords'
import { framesOf, keysOf, nodeValueAt } from './nodeKeys'
import { Prop, type V } from './NodeProp'
import './draft.css'

// ---- K3c: the Inspector ----------------------------------------------------------------------------------------------------------------

function TakeThumb({ n, i, flat }: { n: GraphNode; i: number; flat: string }) {
  const t = n.takes[i], v = Object.values(t.outputs)[0]
  const held = n.picked === i
  const S = useG()
  const act = () => { S.getState().setTarget({ node: flat, take: i }); runCommand('clay.draft.pick') }
  return (
    <button type="button" className={`d-take${held ? ' held' : ''}${shownTake(n) === t ? ' shown' : ''}`} data-take={i} aria-pressed={held}
      title={`take ${i + 1}${t.seed != null ? ` · seed ${t.seed}` : ''}${held ? say(' — held', ': this step gives this one, whatever changes before it') : say(' — click: hold this take', ': click, and this step gives this one')}`} onClick={act}>
      {v?.asset_id ? <img src={api.thumbUrl(v.asset_id, 256)} alt="" draggable={false} /> : <span>{v?.type ?? '—'}</span>}<small>{i + 1}</small>
    </button>
  )
}

/** K7d: a keyable property's key button at the Inspector's frame — ◆ a key there (a click clears it), ◇ keyed elsewhere or not at all (a
 *  click keys the value shown); its right-click is the label's. */
function NodeKey({ flat, node, d }: { flat: string; node: GraphNode; d: ParamCaps }) {
  const S = useG()
  const frame = S((s) => s.keyFrame)
  const keys = keysOf(node)[d.key]
  const here = !!keys?.some((k) => k.frame === frame)
  const state = here ? 'here' : keys?.length ? 'keyed' : 'none'
  const aim = () => S.getState().setKeyTarget({ node: flat, prop: d.key })
  return <button type="button" className={`key-prop ${state}`} data-key-prop={d.key} data-state={state}
    aria-label={here ? `Clear the key of ${d.label} at frame ${frame}` : `Key ${d.label} at frame ${frame}`}
    title={here ? `${d.label}: a key at frame ${frame} — click: clear it` : keys?.length ? `${d.label} is keyed (${keys.length}) — click: key it at frame ${frame} too` : `Key ${d.label} at frame ${frame}: it then varies over the frames`}
    onPointerDown={aim} onClick={() => { aim(); runCommand(here ? 'clay.draft.prop.clear' : 'clay.draft.prop.key') }}
    onContextMenu={(e) => { e.preventDefault(); aim(); showMenu(e, keyMenuItems) }}>{here ? '◆' : '◇'}</button>
}
const keyMenuItems = [{ cmd: 'clay.draft.prop.key' }, { cmd: 'clay.draft.prop.clear' }]

/** K7d: the frame the node's keys are set at (of the sequence it makes), its keys marked. */
function KeyFrameRow({ node, frames }: { node: GraphNode; frames: number }) {
  const S = useG()
  const frame = S((s) => s.keyFrame)
  const marks = [...new Set(Object.values(keysOf(node)).flat().map((k) => k.frame))]
  return <><label>frame <Help text="The keyable settings (◇) take a value per frame: key one at a frame, another at a later frame, and the frames between ease from one to the next. Frame 0 is the first the node makes." /></label>
    <span className="d-keyframe"><span className="d-keytrack"><input type="range" data-testid="draft-key-frame" aria-label="the frame keys are set at" min={0} max={Math.max(1, frames - 1)} value={Math.min(frame, frames - 1)}
      onChange={(e) => S.getState().setKeyFrame(Number(e.target.value))} />
      {marks.map((f) => <i key={f} className="d-keymark" data-keymark={f} style={{ left: `${(f / Math.max(1, frames - 1)) * 100}%` }} title={`a key at frame ${f} — click: go there`} onClick={() => S.getState().setKeyFrame(f)} />)}</span><small>{frame}</small></span></>
}

/** The picked node: its name, its settings (declared), what feeds it, its takes (one held, or the latest), Remove. */
/** D245 (WG1): a line of words for each gap between the clip's pictures, labelled by its frames; the words the model reads behind the ?. */
function GapWords({ d, node, frames0, runs, held, onSet }: { d: ParamCaps; node: GraphNode; frames0: number; runs?: number | null; held?: number[] | null; onSet: (v: V) => void }) {
  const props = node.props as Record<string, unknown>
  const frames = runs || Number(props.frames ?? 0) || frames0                  // KY6: the clip as it runs (H3 makes 39 of 25 asked), the length asked before the plan says
  const gaps = gapsOf(node, frames, held)
  const saved = (Array.isArray(props.gap_words) ? props.gap_words : []) as string[]
  const [draft, setDraft] = useState<Record<number, string>>({})
  const lineOf = (i: number) => draft[i] ?? saved[i] ?? ''
  // KY3 (the WG1 flake, twice in full runs): a line typed stays until the node holds it — a second line written before the first one's
  // save came back was sent with the first one as the node still had it (empty), and wrote it away
  useEffect(() => {
    const held = Object.entries(draft).filter(([i, w]) => (saved[Number(i)] ?? '') === w.trim())
    if (held.length) setDraft((x) => { const y = { ...x }; for (const [i] of held) delete y[Number(i)]; return y })
  }, [saved.join('\u0000')])   // eslint-disable-line react-hooks/exhaustive-deps
  const commit = (i: number) => {
    if (!(i in draft)) return
    const next = gaps.map((_, j) => lineOf(j).trim())                     // every line as typed, not only this one
    while (next.length && !next[next.length - 1]) next.pop()
    if (JSON.stringify(next) === JSON.stringify(saved.map((w) => w.trim()))) { setDraft((x) => { const y = { ...x }; delete y[i]; return y }); return }
    onSet(next.length ? next : null)
  }
  const reads = joinGapWords(String(props.prompt_text ?? ''), gaps.map((_, i) => lineOf(i)))
  return <>
    <label data-prop-label={d.key}>{d.label} <Help text={`${d.help ?? ''}\n\nThe model reads: ${reads || '(no words yet)'}`} /></label>
    <span className="d-gaps" data-prop={d.key} data-testid="gap-words">
      {gaps.map(([a, b], i) => <span key={`${a}-${b}`} className="d-gap"><small>{a} → {b}</small>
        <input aria-label={`what happens from frame ${a} to frame ${b}`} data-gap={i} value={lineOf(i)} placeholder="what happens here"
          onChange={(e) => setDraft((x) => ({ ...x, [i]: e.target.value }))} onBlur={() => commit(i)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} /></span>)}
    </span>
  </>
}

/** D278 (KY6): the clip's model, picked from what this build offers — one that holds no pictures is off while the clip holds some; its preset
 *  goes back to the default where the model picked has not got it. */
function ClipModel({ d, node, holds, onPick }: { d: ParamCaps; node: GraphNode; holds: boolean; onPick: (patch: Record<string, V>) => void }) {
  const caps = useSession((s) => s.capabilities?.i2v?.models)
  const props = node.props as Record<string, V>
  const cur = String(props[d.key] ?? d.default ?? '')
  const choices = modelChoices(caps, holds)
  const hint = choices.find((c) => c.id === cur)?.hint
  return <><label data-prop-label={d.key}>{d.label} <Help text={[d.help, hint].filter(Boolean).join('\n\n')} /></label>
    <select data-prop={d.key} aria-label={d.label} value={cur} onChange={(e) => onPick({ [d.key]: e.target.value === d.default ? null : e.target.value, preset: presetFor(caps?.[e.target.value], props.preset) })}>
      {!choices.some((c) => c.id === cur) && <option value={cur}>{cur} — not offered here</option>}
      {choices.map((c) => <option key={c.id} value={c.id} disabled={c.off} title={c.hint ?? undefined}>{c.label}</option>)}</select></>
}

/** D250 (KY4b): a Sketch keys node's layer — picked from the open scene's sketch layers; what it still needs said under it. */
function SketchLayerPick({ node, onSet, why }: { node: GraphNode; onSet: (v: V) => void; why: string | null }) {
  const current = useStage((s) => s.current)
  const layers = current ? sketchOf(current) : []
  const layer = String((node.props as Record<string, unknown>).layer ?? '')
  return <div className="d-insp-sec" data-testid="sketch-layer-pick"><div className="d-insp-h">Sketch layer</div>
    <select aria-label="the sketch layer it reads" value={layer} onChange={(e) => onSet(e.target.value)}>
      <option value="">— pick one —</option>
      {layers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
      {layer && !layers.some((l) => l.id === layer) && <option value={layer}>{layer} (not in the open scene)</option>}
    </select>
    {why && <div className="hint">{why}</div>}</div>
}

export function DraftInspector() {
  const { graph, kinds, selected, setProp, setProps, setLabel, setTarget, keyFrame, setKeyTarget, plan } = useG()()
  const node = nodeAt(graph, selected)
  const planned = plan?.nodes.find((x) => x.id === selected)                    // D250 (KY4a): what the node reads of the keys, what the clip holds
  const shownProps = (kinds.find((x) => x.name === node?.kind)?.props ?? []).filter((d) => !(node?.kind === 'sketch_keys' && d.key === 'layer') && !planned?.follows?.includes(d.key))   // KY4b: its own picker
  const [name, setName] = useState<string | null>(null), picker = useContext(OwnPropCtx), here = useContext(HereCtx)
  const video = useSession((s) => s.capabilities?.i2v?.models)
  if (!graph || !selected || !node) return <Pane className="d-insp" testId="draft-inspector"><div className="w-empty">{say('Pick a node', 'Pick a step')}</div></Pane>
  const k = kinds.find((x) => x.name === node.kind)
  const props = node.props as Record<string, V>
  const target = () => setTarget({ node: selected })
  const stepName = (id: string) => { const x = levelOf(graph, split(selected).path).find((y) => y.id === id); return x ? here?.name(x) ?? x.label ?? kindLabel(kinds, x.kind) : id }
  // D278 (KY6): Picture to clip's settings its model does not use go in a fold of their own, its presets are the model's
  const toClip = node.kind === 'picture_to_clip'
  const clipModel = toClip ? video?.[String(props.model_id ?? k?.props.find((d) => d.key === 'model_id')?.default ?? '')] : undefined
  const unused = unusedOn(clipModel)
  const saysRuns = toClip || node.kind === 'clip_from_references'               // KY7: what runs is said for a clip from pictures too, with the words as the model reads them
  const holds = toClip && ((planned?.held?.length ?? 0) > 0 || Object.keys(node.inputs).some((i) => i.startsWith('key:')))
  const row = (d: ParamCaps) => {
    const its = picker?.(node, d, (v) => void setProp(selected, d.key, v))
    if (its) return <div key={`${selected}:${d.key}`} className="d-own">{its}</div>
    if (d.key === 'gap_words') return <GapWords key={`${selected}:${d.key}`} d={d} node={node} held={planned?.held ?? null} runs={Number(planned?.runs?.frames ?? 0)} frames0={Number(k?.props.find((x) => x.key === 'frames')?.default ?? 0)} onSet={(v) => void setProp(selected, d.key, v)} />
    if (node.kind === 'clip_from_references' && d.key === 'pictures') return <ClipReferences key={`${selected}:${d.key}`} d={d} node={node} flat={selected} />   // KY7
    if (toClip && d.key === 'model_id') return <ClipModel key={`${selected}:${d.key}`} d={d} node={node} holds={holds} onPick={(patch) => void setProps(selected, patch)} />
    const own = d.key === 'preset' && clipModel ? { ...d, options: (d.options ?? []).filter((o) => String(o.value) in clipModel.presets) } : d
    return <Prop key={`${selected}:${d.key}`} d={own} value={nodeValueAt(node, d.key, keyFrame, props[d.key])} onSet={(v) => void setProp(selected, d.key, v)}
      extra={d.keyable ? <NodeKey flat={selected} node={node} d={d} /> : undefined}
      onMenu={(e) => { e.preventDefault(); if (plainly() && !d.keyable) return; setKeyTarget({ node: selected, prop: d.key }); showMenu(e, keyMenuItems) }} />
  }
  return (
    <Pane className="d-insp" testId="draft-inspector" data-node={selected} onPointerDownCapture={target}>
      <div className="d-insp-head">
        <input className="d-insp-name" aria-label={say("the node's name", 'the step’s name')} value={name ?? node.label ?? ''} placeholder={kindLabel(kinds, node.kind)}
          onChange={(e) => setName(e.target.value)} onBlur={() => { if (name !== null) { void setLabel(selected, name); setName(null) } }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
        <small>{plainly() ? [node.label ? kindLabel(kinds, node.kind) : '', k && modelRuns(k) ? 'a model runs' : ''].filter(Boolean).join(' · ') : `${kindLabel(kinds, node.kind)}${k?.gpu ? ' · GPU' : ''}`}</small>
      </div>
      {node.graph && <div className="d-insp-sec"><span className="hint">{node.graph.nodes.length - 2} {say('node', 'step')}{node.graph.nodes.length === 3 ? '' : 's'} inside</span> <CommandButton id="clay.draft.open" text />
        <CommandButton id="clay.draft.toLibrary" text />{node.source && <CommandButton id="clay.draft.copyAgain" text />}</div>}
      {k && shownProps.length > 0 && <div className="d-insp-sec d-props" data-testid="draft-props">
        {k.props.some((d) => d.keyable) && <KeyFrameRow node={node} frames={framesOf(node, levelOf(graph, split(selected).path))} />}
        {shownProps.filter((d) => !unused.has(d.key)).map(row)}
        {shownProps.some((d) => unused.has(d.key)) && <details className="d-unused" data-testid="draft-unused">
          <summary>not used by {clipModel?.short} · {shownProps.filter((d) => unused.has(d.key)).length} <Help text={`Settings of other video models. ${clipModel?.short} leaves them alone; what is set here is kept for when the model changes.`} /></summary>
          <div className="d-props">{shownProps.filter((d) => unused.has(d.key)).map(row)}</div></details>}</div>}
      {saysRuns && (planned?.runs || planned?.why) && <div className="d-insp-sec" data-testid="draft-runs"><div className="d-insp-h">What runs</div>
        {planned.runs ? <div className="d-runs">{runsLine(planned.runs as unknown as ClipRuns)}</div> : <div className="hint warn">{planned.why}</div>}
        {typeof planned.runs?.words === 'string' && planned.runs.words && <div className="d-words" data-testid="draft-words" title="the words as the model reads them">“{planned.runs.words}”</div>}
        {(planned.notes ?? []).map((n, j) => <div key={j} className="hint">{n}</div>)}</div>}
      {!saysRuns && (planned?.keys?.length || planned?.notes?.length) ? <div className="d-insp-sec" data-testid="draft-keys"><div className="d-insp-h">{say(planned?.keys ? 'The keys it reads' : 'Its keys', planned?.keys ? 'The keyframes it takes' : 'Its keyframes')}</div>
        {(planned?.keys ?? []).map((x) => <div key={String(x.key_id ?? x.frame)} className="d-key-row" data-frame={String(x.scene_frame ?? x.frame)}>
          frame {String(x.scene_frame ?? x.frame)} <small>{String(x.picture ?? '')}{x.frame ? ` · held at ${String(x.frame)}` : ' · the start (held at 1)'}</small>
          {x.frame && x.key_id && x.source === 'shot' ? <KeyStrengthPick keyId={String(x.key_id)} value={x.strength == null ? null : Number(x.strength)} /> : null}</div>)}
        {(planned?.notes ?? []).map((n, i) => <div key={i} className="hint">{n}</div>)}</div> : null}
      {node.kind === 'sketch_keys' && <SketchLayerPick node={node} onSet={(v) => void setProp(selected, 'layer', v)} why={planned?.why ?? null} />}
      {Object.keys(node.inputs).length > 0 && <div className="d-insp-sec"><div className="d-insp-h">{say('Inputs', 'What feeds it')}</div>
        {Object.entries(node.inputs).map(([i, r]) => <div key={i} className="d-wire" data-input={i}><span>{socketWord(i, k?.inputs[i] ?? 'any', 'in')}</span> ← {plainly() ? stepName(r.node) : r.node}{r.out !== 'out' ? `.${r.out}` : ''}</div>)}</div>}
      {node.takes.length > 0 && <div className="d-insp-sec"><div className="d-insp-h">{say('Takes', 'What it made')}</div>
        <div className="d-takes-strip" data-testid="draft-takes">{node.takes.map((_, i) => <TakeThumb key={i} n={node} i={i} flat={selected} />)}</div>
        {node.picked != null && <CommandButton id="clay.draft.follow" text label={plainly() ? 'The newest again' : undefined} />}</div>}
      {!plainly() && <div className="d-insp-sec"><CommandButton id="clay.draft.remove" text /></div>}
    </Pane>
  )
}

/** D252: a shot key's own strength from the Shot keys node's inspector (default: the clip node's key strength). */
function KeyStrengthPick({ keyId, value }: { keyId: string; value: number | null }) {
  return <select className="d-key-strength" aria-label="how strongly the clip holds this key" title="How strongly the clip holds this key (D252); default: the clip node's key strength"
    value={value == null ? '' : String(value)} onChange={(e) => {
      const st = useStory.getState(), shot = st.shot(), v = st.shotVersion()
      if (shot && v) void setKeyStrength(shot.id, v.id, keyId, e.target.value ? Number(e.target.value) : null)   // the plans refresh on the keys' change (KY4a)
    }}>
    <option value="">default</option>{STRENGTHS.map((n) => <option key={n} value={String(n)}>{n}</option>)}</select>
}
