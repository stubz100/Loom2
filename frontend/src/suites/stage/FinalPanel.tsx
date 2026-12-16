// D111 (PS5): the final shot in Animate's Shot section — *Make the final shot…* splits the finished scene into layers (their passes rendered
// here and stored with the final); the stage's finals listed with their layers. PS5b: the plate's still (*Make the plate*) and its
// projection along the camera path, which runs here when the still lands. PS5c–f add the characters, mattes, assembly and re-takes.
import { Rack, type RackGroups } from '../../frame/Rack'
import { adjustKey, type Offer } from '../../frame/adjustLast'
import { useEffect, useMemo, useState } from 'react'
import { Help } from '../../frame/Help'
import { api, http, unwrap } from '../../api/client'
import type { Clip, Final, FinalLayer } from '../../api/types'
import { CommandButton } from '../../frame/CommandButton'
import { markUsed, runCommand } from '../../frame/commands'
import { useSession } from '../../store/session'
import { showMenu } from '../../frame/ContextMenu'
import { assembling, batchCount, matteWarning, nextFinalStep, ofShot, PLATE_PATH_MAX, readyToAssemble, rendering, skeletonChange, useFinals, useFinalsPoll, type PerformSettings, type PlateRunSettings } from './finalShot'
import { paramDefaults, paramFields, paramOf } from '../../frame/params'
import { RunForm, type RunField } from '../../frame/RunForm'
import { askConfirm } from '../../store/session'
import { ModelCards } from '../../frame/ModelCards'
import { st, useStage } from './stageStore'
import { useStory } from '../story/storyStore'

const KIND_LABEL: Record<string, string> = { plate: 'plate', figure: 'character', prop: 'prop', shadows: 'shadows' }
const METHOD_LABEL: Record<string, string> = { projected: 'the set, projected', filled: 'the set, projected and filled', generated: 'the set, generated along the path', picture: 'the picture, through its relief', set: 'the built set, rendered', move: 'Wan Animate', rendered: 'its 3D model', drawn: 'drawn on its model', stage: "Stage's" }

function statusText(l: FinalLayer, projecting: boolean, frames: number, filling: string | null): string {
  if (l.kind === 'plate') {
    if (projecting) return l.method === 'picture' ? 'rendering the picture…' : l.method === 'set' ? 'rendering the set…' : 'projecting…'
    if (l.method === 'filled' && l.status === 'running' && l.still_asset_id) {                                   // PF1 (D135)
      const keys = l.keys as unknown as { frame: number; asset_id: string | null }[]
      const pending = keys.find((k) => !k.asset_id)
      return pending ? `filling the keyframe at frame ${pending.frame} · ${keys.length} so far` : filling ? `filling · ${filling}` : `filling · ${keys.length} keyframe${keys.length === 1 ? '' : 's'}`
    }
    const beats = (l.beats as unknown as { asset_id?: string | null }[] | undefined) ?? []              // D184 (C5): the generated plate's anchor stills
    if (l.method === 'generated' && l.status === 'queued' && l.still_asset_id && beats.some((b) => !b.asset_id)) return `anchor stills ${beats.filter((b) => b.asset_id).length} / ${beats.length}`
    if (l.method === 'generated' && (l.status === 'queued' || l.status === 'running') && l.still_asset_id) return 'generating along the path'   // CA3: LTX on the depth
    if (l.status === 'queued') return 'the still is queued'
    if (l.status === 'running') return l.still_asset_id ? 'projecting next' : 'making the still'
  }
  if (l.kind === 'figure' && l.status === 'running' && l.frames_done === frames) return 'matting (SAM 3)'   // PS5d
  if (l.kind === 'figure' && (l.status === 'queued' || l.status === 'running')) {         // PS5c: the batch at work
    const k = l.batches.filter((b) => b.clip_id).length
    return `performing · batch ${k + 1} of ${batchCount(frames)}`
  }
  if (l.status === 'failed') return `failed${l.error ? `: ${l.error}` : ''}`
  return l.status === 'passes' ? 'passes ready' : l.status === 'done' ? `done · ${l.frames_done} frames` : l.status
}

/** CA4 / CA5: a character layer's batches — each the frames it adds, its state and its time (done) or cost; a right-click re-takes from
 *  that batch on with a new seed (the batches before it kept). */
function Batches({ f, l }: { f: Final; l: FinalLayer }) {
  const plan = useFinals((s) => s.plans[f.id]?.layers.find((x) => x.id === l.id))
  if (!plan) return null
  const working = l.status === 'queued' || l.status === 'running'
  const mark: Record<string, string> = { done: '✓', running: '◐', queued: '…', staged: '⏸', failed: '!', owed: '○' }
  return (
    <span className="batches" data-batches>
      {plan.batches.map((b) => {
        const can = !working && b.k > 0 && plan.batches.slice(0, b.k).every((x) => x.state === 'done')
        const time = b.seconds ? (b.seconds < 90 ? `${Math.round(b.seconds)} s` : `${Math.round(b.seconds / 60)} min`) : ''
        return (
          <span key={b.k} className={`batch b-${b.state}`} data-batch={b.k} title={`batch ${b.k + 1}: frames ${b.covers[0]}–${b.covers[1]} (${b.frames} with the carried 5) · ${b.state}${time ? ` · ${b.state === 'done' ? 'took' : '≈'} ${time}` : ''}${can ? ' — right-click: re-take from here' : ''}`}
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); showMenu(e, [{ label: `Re-take from batch ${b.k + 1} (a new seed)`, disabled: !can, run: () => void useFinals.getState().perform(f.id, l.id, undefined, { fromBatch: b.k }) },
              { label: 'Re-take the whole layer (a new seed)', disabled: working || !l.batches.length, run: () => void useFinals.getState().perform(f.id, l.id, l.seed + 1) }]) }}>
            {b.k + 1}{mark[b.state]}</span>
        )
      })}
      {plan.seconds_owed > 0 && <span className="owed">≈ {Math.max(1, Math.round(plan.seconds_owed / 60))} min owed</span>}
    </span>
  )
}

/** D163: a window's scale as the chip shows it (×7.5, ×12). */
const fmtScale = (x: number): string => (x < 10 ? x.toFixed(1) : String(Math.round(x)))

/** U6b (04 §4): a character layer's identity — FaceSim across its batches' clips against its reference (each clip's own, after its proxy):
 *  the mean, under the "same person" band (0.45) marked; no face found (a figure seen from behind, D158) said so. Departure's take showed
 *  0.31 on its clip and nothing on the shot did. */
function LayerIdentity({ l }: { l: FinalLayer }) {
  const ids = l.batches.map((b) => b.clip_id).filter((x): x is string => !!x)
  const [got, setGot] = useState<Record<string, Clip['identity']>>({})
  const key = ids.join(',')
  useEffect(() => {
    if (!ids.length) return
    let live = true
    void Promise.all(ids.map((id) => unwrap(http.GET('/clips/{clip_id}', { params: { path: { clip_id: id } } })).then((c) => [id, c.identity] as const).catch(() => [id, null] as const)))
      .then((xs) => { if (live) setGot(Object.fromEntries(xs)) })
    return () => { live = false }
  }, [key, l.status])   // eslint-disable-line react-hooks/exhaustive-deps
  if (!ids.length || l.status === 'queued' || l.status === 'running') return null
  const ok = ids.map((id) => got[id]).filter((x) => x?.status === 'ok' && typeof x.mean === 'number')
  const faces = ok.reduce((n, x) => n + (x?.with_face ?? 0), 0)
  if (ids.some((id) => !(id in got)) || (!ok.length && ids.some((id) => !got[id]))) return <span className="chip identity" data-identity="pending" title="FaceSim measures each batch after its proxy">identity…</span>
  if (!ok.length || !faces) return <span className="chip identity" data-identity="none" title="No face found in its frames — a figure seen from behind has none (D158)">no face</span>
  const mean = ok.reduce((a, x) => a + (x!.mean as number), 0) / ok.length
  const low = mean < 0.45
  return <span className={`chip identity${low ? ' low' : ''}`} data-identity={mean.toFixed(2)}
    title={`FaceSim against its reference, the mean over ${ok.length} batch${ok.length === 1 ? '' : 'es'} (${faces} frames with a face) — the same person reads 0.45–0.7${low ? '; this take reads as someone else: re-take it' : ''}`}>
    identity {mean.toFixed(2)}{low ? ' · low' : ''}</span>
}

/** K9f (proto03 19 §4): a layer's performance form at Properties' foot for the layer it last performed — its ▶ (the form's own: it names
 *  the final and the layer) performs that layer again. */
function LastPerform({ fid, lid }: { fid: string; lid: string }) {
  const f = useFinals((s) => s.finals.find((x) => x.id === fid))
  const l = f?.layers.find((x) => x.id === lid)
  if (!f || !l) return <span className="hint">The layer is gone.</span>
  return <PerformForm f={f} l={l} working={l.status === 'queued' || l.status === 'running'} />
}

/** JF4 (review J12): why the layer cannot be performed again now; and the run, as the form's ▶ makes it (the form's seed, else the next). */
function performAgainWhy(fid: string, lid: string): string | null {
  const l = useFinals.getState().finals.find((x) => x.id === fid)?.layers.find((x) => x.id === lid)
  if (!l) return 'the layer is gone'
  if (l.status === 'queued' || l.status === 'running') return 'it is being performed'
  if (!useSession.getState().capabilities?.stage?.animate) return 'no pose-driven model in this build'
  return null
}
function performAgain(fid: string, lid: string): void {
  const st = useFinals.getState()
  const l = st.finals.find((x) => x.id === fid)?.layers.find((x) => x.id === lid)
  if (!l) return
  void st.perform(fid, lid, st.performDraft[`${fid}:${lid}`]?.seed ?? (l.batches.length ? l.seed + 1 : undefined))
}

/** RS6d (D197 G2, A31 · B25): a character layer's performance form — Wan Animate's tile, its preset, how hard the pose holds it, the view it
 *  is performed from (auto: chosen by the frames) and the words after the sheet, with the seed; kept on the layer as it runs (Q16). */
function PerformForm({ f, l, working }: { f: Final; l: FinalLayer; working: boolean }) {
  const caps = useSession((s) => s.capabilities?.stage?.animate) as ({ model_id: string; label: string; health: string; seconds?: number | null; presets?: string[]; perform?: PerformSettings } | null | undefined)
  const draft = useFinals((s) => s.performDraft[`${f.id}:${l.id}`])
  const params = useSession((s) => s.capabilities?.params)
  if (!caps) return <span className="hint">No pose-driven model in this build.</span>
  const base = { ...(caps.perform ?? { preset: 'draft', pose_strength: 1, reference: 'auto', tail: '' }), ...((l.perform ?? {}) as Partial<PerformSettings>) } as PerformSettings
  const now = draft ?? { settings: base, seed: null }
  const presets = caps.presets?.length ? caps.presets : ['draft']
  const fields: RunField[] = paramFields([...(params?.perform ?? []), ...(params?.layer_run ?? [])], ['preset', 'pose_strength', 'reference', 'tail', 'seed'], {   // K1c: PerformSettings' and RunBody's declarations
    preset: { options: presets.map((x) => ({ value: x, label: x })) }, tail: { placeholder: caps.perform?.tail ?? '' }, seed: { note: `This layer ran ${l.seed}.` } })
  const values = { ...now.settings, seed: now.seed ?? (l.batches.length ? l.seed + 1 : l.seed) } as unknown as Record<string, number | string>
  const set = (key: string, value: number | string) => useFinals.getState().setPerformDraft(f.id, l.id, key === 'seed' ? { ...now, seed: Number(value) }
    : { ...now, settings: { ...now.settings, [key]: key === 'tail' && !String(value).trim() ? (caps.perform?.tail ?? '') : value } as PerformSettings })
  const adjust: Offer = { key: adjustKey.perform(f.id, l.id), label: l.batches.length ? 'Re-take ▶' : 'Perform ▶', thing: l.name, Form: () => <LastPerform fid={f.id} lid={l.id} />,   // K9f
    redo: { label: 'Re-take with these ▶', why: () => performAgainWhy(f.id, l.id), run: () => performAgain(f.id, l.id) } }   // JF4: as the form's own ▶ (the foot shows that one)
  return <RunForm testId="perform-form" adjust={adjust} models={[{ id: caps.model_id, label: caps.label, health: caps.health, seconds: caps.seconds ?? null, measured: true }]} model={caps.model_id} onModel={() => undefined}
    fields={fields} values={values} onChange={set}>
    <button type="button" className="quiet" disabled={working} onClick={() => void useFinals.getState().perform(f.id, l.id, now.seed ?? (l.batches.length ? l.seed + 1 : undefined))}>
      {l.batches.length ? 'Re-take with these ▶' : 'Perform with these ▶'}</button>
    <MatteFields f={f} l={l} working={working} />
    <Rack testId="window-rack" title="the figure's window" params={params?.perform} groups={WINDOW_RACK} values={now.settings as never} editable={!working}
      onChange={(k, v) => { if (typeof v === 'number') set(k, v) }} onReset={(d) => useFinals.getState().setPerformDraft(f.id, l.id, { ...now, settings: { ...now.settings, ...d } as PerformSettings })}
      help="The layer is performed in Wan Animate's portrait round its figure, frame by frame: the window's centre and height smoothed over so many frames, with room above the skull, below the ankles and all round. Kept with the performance (Perform or Re-take with these)." />
  </RunForm>
}

/** RS6h (D197 G2, A28 · A29 · B25): the plate's path and Fills — LTX's preset, how hard the bare set's depth and the anchor stills hold it,
 *  the sentences before and after the place; a Fill's growth, its feather and its sentence. Kept on the plate as they change; the next
 *  generated plate or keyframe Fill runs them. */
function PlateRunForm({ f, l }: { f: Final; l: FinalLayer }) {
  const caps = useSession((s) => (s.capabilities?.stage as { plate_run?: { defaults: PlateRunSettings; path_lead: string; path_tail: string; path_lead_people: string; path_tail_people: string; fill_lead: string } } | undefined)?.plate_run)
  const params = useSession((s) => s.capabilities?.params?.plate_run)
  if (!caps) return null
  const run = { ...caps.defaults, ...((l.plate_run ?? {}) as Partial<PlateRunSettings>) } as PlateRunSettings
  const people = !!(l.extras as unknown[] | undefined)?.length
  const set = (k: keyof PlateRunSettings, v: number | string) => void useFinals.getState().setPlateRun(f.id, { ...run, [k]: typeof v === 'string' ? (v.trim() || null) : v } as PlateRunSettings)
  const fields = paramFields(params, ['path_strength', 'beat_strength', 'path_lead', 'path_tail', 'fill_expand', 'fill_feather', 'fill_lead'], {   // K1c: PlateRun's declarations
    path_lead: { placeholder: people ? caps.path_lead_people : caps.path_lead }, path_tail: { placeholder: people ? caps.path_tail_people : caps.path_tail },
    fill_lead: { placeholder: caps.fill_lead } })
  return <><RunForm testId="plate-run-form" models={[]} model={null} onModel={() => undefined} fields={fields}
    values={{ path_strength: run.path_strength, beat_strength: run.beat_strength, path_lead: run.path_lead ?? '', path_tail: run.path_tail ?? '', fill_expand: run.fill_expand, fill_feather: run.fill_feather, fill_lead: run.fill_lead ?? '' }}
    onChange={(k, v) => { if (typeof v !== 'boolean') set(k as keyof PlateRunSettings, v) }} />
    <Rack testId="plate-rack" title="the plate's calculation" params={params} groups={PLATE_RACK} values={run as never} editable
      onChange={(k, v) => void useFinals.getState().setPlateRun(f.id, { ...run, [k]: v } as PlateRunSettings)}
      onReset={(d) => void useFinals.getState().setPlateRun(f.id, { ...run, ...d } as PlateRunSettings)}
      help="How the plate is made beyond its form: a generated plate's anchor stills (one every so many seconds, and the last frame); a projected plate's keyframes — a frame past the share of bad pixels becomes the next keyframe, a keyframe below the least is kept as projected, the heal goes on until no frame keeps more; a pixel is bad when no keyframe sees it (under the cosine) or one sees it grazing (under the cosine) while the frame sees it far more head-on (past the ratio); a frame is made from so many keyframes." /></>
}
const PLATE_RACK: RackGroups = [['the anchors', ['beat_seconds']], ['the projected plate', ['key_bad', 'key_fill_min', 'heal_left', 'seen_cos', 'graze_cos', 'magnified', 'stack']]]   // D238
const WINDOW_RACK: RackGroups = [['the window', ['window_smooth', 'window_top', 'window_bottom', 'window_margin']]]
const MATTE_RACK: RackGroups = [["the matte's check", ['stray_cover', 'stray_ratio']]]

/** RS6g (D197 G2, A32): the layer's matte — what SAM 3 looks for and how sure it must be; kept on the layer (its matte after a performance
 *  runs them), *Matte it again with these* re-runs it. The mode is the build's (SAM 3 by text; BiRefNet's subject matte under open). */
function MatteFields({ f, l, working }: { f: Final; l: FinalLayer; working: boolean }) {
  const params = useSession((s) => s.capabilities?.params?.matte)                                   // K1c: MatteSettings' declarations
  const dt = paramOf(params, 'text'), dth = paramOf(params, 'threshold')
  const kept = (l.matte ?? { text: String(dt?.default ?? 'person'), threshold: Number(dth?.default ?? 0.4) }) as { text: string; threshold: number }
  const [text, setText] = useState(kept.text)
  const [threshold, setThreshold] = useState(kept.threshold)
  const [stray, setStray] = useState<Record<string, number>>({ ...paramDefaults(params, ['stray_cover', 'stray_ratio']) as Record<string, number>, ...pick(l.matte as Record<string, unknown> | null, ['stray_cover', 'stray_ratio']) })   // D238
  const lo = dth?.min ?? 0.05, hi = dth?.max ?? 0.95
  return (
    <div className="matte-fields" data-matte-fields>
      <label className="kv"><span>{dt?.label ?? 'matte'} {dt?.help ? <Help text={dt.help} /> : null}</span>
        <input type="text" aria-label="what the matte looks for" value={text} onChange={(e) => setText(e.target.value)} /></label>
      <label className="kv"><span>{dth?.label ?? 'sure'} {dth?.help ? <Help text={dth.help} /> : null}</span><input type="number" aria-label="the matte's threshold" min={lo} max={hi} step={dth?.step ?? 0.05} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} /></label>
      <button type="button" className="quiet" disabled={working || l.frames_done !== f.frames} onClick={() => void useFinals.getState().matte(f.id, l.id, { text: text.trim() || String(dt?.default ?? 'person'), threshold: Math.min(hi, Math.max(lo, threshold || Number(dth?.default ?? 0.4))), ...stray })}>
        Matte it again with these ▶</button>
      <Rack testId="matte-rack" title="the matte's check" params={params} groups={MATTE_RACK} values={stray} editable={!working}
        onChange={(k, v) => { if (typeof v === 'number') setStray({ ...stray, [k]: v }) }} onReset={(d) => setStray(d as Record<string, number>)}
        help="After a matte is made it is checked against the figure's silhouette frame by frame: it strays when it covers less than the share set or is more than so many times the silhouette — then the other model makes it again. Kept with the matte (Matte it again with these)." />
    </div>
  )
}

function LayerRow({ f, l }: { f: Final; l: FinalLayer }) {
  const [form, setForm] = useState(false)
  const projecting = useFinals((s) => s.projecting === f.id)
  const filling = useFinals((s) => (s.filling?.id === f.id ? s.filling.what : null))
  const plate = l.kind === 'plate'
  const working = l.status === 'queued' || l.status === 'running'
  const retake = () => void useFinals.getState().perform(f.id, l.id, l.seed + 1)
  const doc = useStage((s) => s.current)
  const playhead = useStage((s) => s.frame)
  const change = useMemo(() => (l.kind === 'figure' && doc ? skeletonChange(f, doc, l.id) : null), [f, l, doc])   // CS3: Cast's skeleton is not the one drawn
  const inRange = playhead >= f.range.start && playhead <= f.range.end
  const skeleton = change ? [
    { label: 'Re-render with the new skeleton ▶', disabled: working, run: () => void useFinals.getState().skeletonRerender(f.id, l.id) },
    { label: `Apply from the playhead (frame ${playhead})…`, disabled: working || !inRange, run: () => void askConfirm({ title: `${l.name}: the new skeleton from frame ${playhead}`,
      text: `The frames before ${playhead} keep the skeleton they were drawn with (skeleton keys on the figure's timeline); from ${playhead} the figure takes the skeleton World has now. The guide is drawn again, and the batches from the one frame ${playhead} falls in are performed again (the ones before kept).`,
      okLabel: 'Apply' }).then((ok) => { if (ok) void useFinals.getState().skeletonFrom(f.id, l.id, playhead) }) },
  ] : []
  const picture = plate && (l.method === 'picture' || l.method === 'set')        // SC3e: the plate is the set's picture, rendered here; CW7: a built set's faces
  const generated = plate && l.method === 'generated'                            // CA3 (D130): generated along the path from the still
  const filled = plate && l.method === 'filled'                                  // PF1 (D135): projected and filled at keyframes
  const clip = useSession((s) => s.capabilities?.stage?.clip)
  const cannot = !clip || clip.health === 'missing' ? ' (no depth-guided video model here)' : f.frames > PLATE_PATH_MAX ? ` (over ${PLATE_PATH_MAX} frames)` : ''
  const pending = filled && (l.keys as unknown as { asset_id: string | null }[]).some((k) => !k.asset_id)
  const busy = working && !(l.status === 'running' && !generated && !pending)    // a running projection or fill may change course; a queued job may not
  const methods = [
    { label: filled ? 'Project and fill again' : 'Project and fill', run: () => void useFinals.getState().setPlateMethod(f.id, 'filled'), disabled: busy || !!filling, checked: filled },
    { label: `${generated ? 'Generate it along the path again' : 'Generate it along the path'}${cannot}`, run: () => void useFinals.getState().setPlateMethod(f.id, 'generated'),
      disabled: !!cannot || busy || !!filling, checked: generated },
    { label: l.method === 'projected' ? 'Project the still again' : 'Project the still', run: () => (l.method === 'projected' ? void useFinals.getState().project(f.id) : void useFinals.getState().setPlateMethod(f.id, 'projected')),
      disabled: busy || !!filling || (l.method === 'projected' && (!l.still_asset_id || projecting)), checked: l.method === 'projected' },
    ...(filled ? [{ sep: true as const }, { label: 'Heal the frames between', run: () => void useFinals.getState().setPlateHeal(f.id, !l.heal), checked: l.heal, disabled: !!filling }] : []),
  ]
  const menu = picture ? [{ label: l.status === 'done' ? 'Render the plate again' : 'Render the plate', run: () => void useFinals.getState().plate(f.id), disabled: projecting }]
    : plate ? [{ label: l.still_asset_id ? 'Make the plate again' : 'Make the plate', run: () => void useFinals.getState().plate(f.id), disabled: l.status === 'queued' }, { sep: true as const }, ...methods]
    : l.kind === 'figure' ? [{ label: l.batches.length ? 'Re-take this layer (a new seed)' : 'Perform this layer', run: l.batches.length ? retake : () => void useFinals.getState().perform(f.id, l.id), disabled: working },
      { label: 'Matte it again', run: () => void useFinals.getState().matte(f.id, l.id), disabled: working || l.frames_done !== f.frames }, ...(skeleton.length ? [{ sep: true as const }, ...skeleton] : [])] : []
  const mc = l.matte_check as { frames: number; strays: number[] } | null      // D163: the server's matte_check
  const strays = l.kind === 'figure' ? matteWarning(mc) : null
  return (
    <li data-kind={l.kind} data-id={l.id} title={`${l.name} — ${KIND_LABEL[l.kind]}, ${METHOD_LABEL[l.method] ?? l.method}; passes: ${Object.entries(l.passes).map(([k, n]) => `${k} ${n}`).join(', ')}`}
      onContextMenu={menu.length ? (e) => { e.preventDefault(); e.stopPropagation(); showMenu(e, menu) } : undefined}>
      <span className="kind">{KIND_LABEL[l.kind]}</span>
      <span className="name">{plate && l.still_asset_id ? <img className="still" src={api.thumbUrl(l.still_asset_id, 256)} alt="" /> : null}{l.name}</span>
      <span className={`status s-${l.status}`}>{statusText(l, projecting, f.frames, filling)}</span>
      {l.kind === 'figure' && <Batches f={f} l={l} />}
      {l.kind === 'figure' && <LayerIdentity l={l} />}
      {l.kind === 'figure' && !!l.window?.length && <span className="chip window" data-window={Math.min(...l.window.map((w) => w[2])).toFixed(2)}
        title="Performed in a window of its own: the whole figure at Wan Animate's size (480×848), the take and its matte pasted back into the shot (D163)">
        window ×{fmtScale(Math.min(...l.window.map((w) => w[2])))}</span>}
      {l.kind === 'figure' && strays && <button className="chip matte-strays" data-strays={mc!.strays.length}
        onClick={(e) => { e.stopPropagation(); showMenu(e, [{ label: 'Matte it again', run: () => void useFinals.getState().matte(f.id, l.id), disabled: working }, { label: 'Re-take this layer (a new seed)', run: retake, disabled: working }]) }}
        title={`${strays} — the matte follows something else than the figure there (D163). Click to matte it again or re-take the layer`}>
        matte strays {mc!.strays.length}/{mc!.frames} ▾</button>}
      {change && <button className="chip skeleton-changed" data-from={change.frame} onClick={(e) => { e.stopPropagation(); showMenu(e, skeleton) }}
        title={`The skeleton changed from frame ${change.frame} (batch ${change.batch + 1}): the character's body in World is not the one this layer was drawn with. Nothing is done by itself — click to re-render it, or to apply the new skeleton from a frame`}>
        the skeleton changed ▾</button>}
      {plate && !picture && <button className="chip plate-method" data-method={l.method} onClick={(e) => { e.stopPropagation(); showMenu(e, methods) }}
        title={generated ? "Generated along the path: LTX-2.3 from the still on the bare set's depth — draws what comes into view, but drifts against the set. Click for the plate's other ways"
          : filled ? `Projected and filled: the still projected along the path, what it never saw filled by Klein at keyframes Stage places — it stays on the set${l.heal ? '; the frames between healed' : ''}. Click for the plate's other ways`
          : 'Projected: the still cast along the camera path by Stage, no GPU job — exact for a small move, smeared where a large one shows what the still never saw. Click for the plate\'s other ways'}>
        {generated ? 'along the path ▾' : filled ? `filled${l.heal ? ' · heal' : ''} ▾` : 'projected ▾'}</button>}
      {picture && (l.status === 'passes' || l.status === 'failed') && !projecting && <button className="quiet" onClick={() => void useFinals.getState().plate(f.id)}
        title={l.method === 'set' ? "The built set's baked and filled faces along the camera path, rendered here in seconds (no Klein still, no drift: the set is the place)" : "The set's picture through its relief along the camera path, rendered here in seconds (no Klein still: the picture is the place)"}>Render the plate</button>}
      {plate && !picture && (l.status === 'passes' || l.status === 'failed') && <button className="quiet" onClick={() => void useFinals.getState().plate(f.id)} title="A Klein Stage shot of the bare set at the first frame, with the Shot tab's prompt and references (no people, no objects: they are layers)">Make the plate</button>}
      {l.kind === 'figure' && <button className={`chip perform-settings${form ? ' active' : ''}`} aria-expanded={form} onClick={(e) => { e.stopPropagation(); setForm(!form) }}
        title="Its performance's settings — the preset, the pose, the view, the words, the seed (RS6d)">settings ▾</button>}
      {l.kind === 'figure' && form && <div className="perform-form-wrap" onClick={(e) => e.stopPropagation()}><PerformForm f={f} l={l} working={working} /></div>}
      {plate && !picture && <button className={`chip perform-settings${form ? ' active' : ''}`} aria-expanded={form} data-plate-settings onClick={(e) => { e.stopPropagation(); setForm(!form) }}
        title="The plate's path and Fills settings — the depth's and the anchors' hold, the sentences, a Fill's growth and edge (RS6h)">settings ▾</button>}
      {plate && !picture && form && <div className="perform-form-wrap" onClick={(e) => e.stopPropagation()}><PlateRunForm f={f} l={l} /></div>}
      {l.kind === 'figure' && !working && <button className="quiet" onClick={l.status === 'done' ? retake : () => void useFinals.getState().perform(f.id, l.id)}
        title={l.status === 'done' ? 'Perform it again with a new seed (the other layers stay)' : "The figure's character (its animation reference, placed where the figure starts) performs its pose sequence through Wan Animate, in 77-frame batches"}>
        {l.status === 'done' ? 'Re-take' : 'Perform'}</button>}
    </li>
  )
}

function FinalRow({ f }: { f: Final }) {
  useFinals((s) => s.finals)                                                   // re-render as the poll reloads (the assembly job's state)
  const plan = useFinals((s) => s.plans[f.id])
  const jobs = useSession((s) => s.jobs)
  const doing = Object.values(jobs).filter((j) => j.origin?.ref === f.id && (j.status === 'queued' || j.status === 'running' || j.status === 'staged')).length
  useEffect(() => { void useFinals.getState().loadPlan(f.id) }, [f.id, f.revision, f.updated_at, doing])   // CA4: the plan follows the batches
  const unperformed = f.layers.filter((l) => l.kind === 'figure' && !l.batches.length).length
  const busy = assembling(f.id)
  const ready = readyToAssemble(f)
  const comp = useFinals((s) => s.compositions[f.id]) ?? null                   // AE1: the composition, once made
  const rendersNow = rendering(f.id)
  return (
    <div className="final-row" data-id={f.id} onContextMenu={(e) => { e.preventDefault(); showMenu(e, [
      { label: 'Assemble the shot', run: () => void useFinals.getState().assemble(f.id), disabled: !ready || busy },
      { label: 'Play the shot in Animate', run: () => useFinals.getState().play(f.id), disabled: !f.clip_id }, { sep: true },
      { label: comp ? 'Make the composition again' : 'Make the composition', run: () => void useFinals.getState().compose(f.id), disabled: !f.assembled_at || busy },
      { label: 'Open in Post', run: () => useFinals.getState().openFinal(f.id), disabled: !comp },
      { label: comp?.clip_id ? 'Render the finished shot again' : 'Render the finished shot', run: () => void useFinals.getState().render(f.id), disabled: !comp || rendersNow }, { sep: true },
      { label: 'Delete this final', danger: true, run: () => void useFinals.getState().remove(f.id) }]) }}>
      <div className="final-head"><b>{f.name}</b><span className="hint">{f.frames} frames at {f.rate} fps · {f.size.w}×{f.size.h} · frames {f.range.start}–{f.range.end}</span></div>
      <ul className="final-layers">{f.layers.map((l) => <LayerRow key={l.id} f={f} l={l} />)}</ul>
      {f.layers.some((l) => l.id === 'plate' && l.method !== 'picture' && l.method !== 'set') && <PlateModel />}{/* D186: the plate's still runs on the Still's card */}
      {plan && plan.layers.length > 0 && <div className="final-plan" data-plan>
        <span className="hint" title={`the cost from ${plan.source}`}>{plan.seconds_owed > 0 ? `the performances owe ≈ ${Math.max(1, Math.round(plan.seconds_owed / 60))} min on the GPU` : 'every performance made'}</span>
        {unperformed > 0 && <button className="quiet" data-stage-runs onClick={() => void useFinals.getState().stagePerformances(f.id)}
          title="Every character layer not performed yet, staged in the queue — Run staged (the queue) starts them, one at a time (an overnight start)">Stage the performances</button>}
      </div>}
      <div className="final-foot">
        <div className="verbs">
        <button className={ready && !f.clip_id ? 'primary' : 'quiet'} disabled={!ready || busy} onClick={() => void useFinals.getState().assemble(f.id)}
          title={ready ? 'Composite the layers into the shot: the plate under the shadows, the props and characters in depth order, each character on her shadow' : 'Make every layer first: the plate, and each character performed and matted'}>
          {busy ? 'Assembling…' : f.clip_id ? 'Assemble again' : 'Assemble the shot'}</button>
        {f.clip_id && <button className="quiet" data-play onClick={() => useFinals.getState().play(f.id)} title="Play the assembled shot in Animate">Play ▶</button>}
        {f.assembled_at && <button className={comp ? 'quiet' : 'primary'} data-compose disabled={busy} onClick={() => void useFinals.getState().compose(f.id)}
          title={comp ? 'Write the composition afresh from the layers and the assembly (the edits are dropped)' : 'An EffectCraft composition beside the final: the plate, the shadows, each prop, each character over her matte at her contact offset — the shot to finish by hand'}>
          {comp ? 'Make the composition again' : 'Make the composition'}</button>}
        {comp && <button className="quiet" data-open-final onClick={() => useFinals.getState().openFinal(f.id)} title="The composition in Post — scrub, play, finish it">Open in Post ▸</button>}
        {comp && <button className={comp.clip_id ? 'quiet' : 'primary'} data-render disabled={rendersNow} onClick={() => void useFinals.getState().render(f.id)}
          title="effectcraft-cli renders the composition on the CPU with its render settings (Animate › Final › Output; RIFE to 24 fps at F16); the clip becomes the final's and a take on its shot">
          {rendersNow ? 'Rendering…' : comp.clip_id ? 'Render again' : 'Render the finished shot'}</button>}
        </div>
        {comp && <span className="hint" data-comp-rev>composition · revision {comp.revision}{comp.stale ? ' · stale: the final changed' : ''}{comp.clip_id ? ` · rendered at revision ${comp.rendered_revision}` : ''}</span>}
        {f.assembly && <span className="hint">{f.assembly.frames as number} frames{f.assembly.conform ? ' · 24 fps (RIFE)' : ''} · offsets {Object.entries((f.assembly.offsets_px ?? {}) as Record<string, number[]>).map(([k, v]) => `${k} ${v[0]}/${v[1]}`).join(', ') || '—'}</span>}
      </div>
    </div>
  )
}

/** D186: the plate's model — the Still's card (the plate is a still of the scene: Make the plate sends the Still form's prompt, references
 *  and model); the clay method's models, the measured default first. */
function PlateModel() {
  const sh = useStage((s) => s.shot)
  const method = useSession((s) => s.capabilities?.stage?.methods?.clay)
  const items = (method?.models ?? []).map((m) => ({ id: m.id, label: m.label, hint: m.hint, license: m.license, health: m.health, seconds: m.seconds, measured: m.measured }))
  if (!items.length) return null
  return (
    <div className="kv tall final-plate-model" data-testid="final-plate-model">
      <span>plate model <Help text="The model that draws the plate's still (and its anchors along the path, and the Fills of its keyframes when it fills) — the Still section's card in Clay, shared with the stage's stills. The measured one first; FLUX.2 dev follows the place's words more closely at its Turbo settings." /></span>
      <ModelCards label="plate model" time items={items} value={sh.model_id ?? method?.model_id} onPick={(id) => st().setShot({ model_id: id === method?.model_id ? null : id })} />
    </div>
  )
}

export function FinalSection() {
  const current = useStage((s) => s.current)
  const finals = useFinals((s) => s.finals)
  const making = useFinals((s) => s.making)
  const shotId = useStory((s) => s.shotId)
  useFinalsPoll(current?.id)                                                    // D121: one poll for every view of the finals
  if (!current) return null
  const mine = finals.filter((f) => f.stage_id === current.id && ofShot(f, shotId))   // W53: in a shared scene, this shot's finals only
  return (
    <details className="step final-section" data-step="final" open>
      <summary><span className="tw" aria-hidden="true">▸</span><b>Final shot</b><Help text="The finished scene split into layers — the plate, each character, each prop, the shadows — performed, matted, assembled, then finished by hand at the Final level." />
        <span className="state hint">{mine.length ? `${mine.length} final${mine.length === 1 ? '' : 's'}` : 'none yet'}</span>
        {/* JF6 (review J28, RQ2): with no final yet the action is the foot's (Make the final shot… ▶) — the row says the state on one line;
            once there is one, Make the layers again… (in place, PO1b) is the row's own verb, on a line of its own */}
        {(making || mine.some((f) => !f.from_clip)) && <span className="verb" onClick={(e) => e.preventDefault()}><CommandButton id="stage.final.make" text label={making ? 'Splitting…' : 'Make the layers again…'} /></span>}</summary>
      <div className="step-body">
        {making && <div className="final-progress"><progress max={making.total} value={making.done} /><span className="hint">{making.what} · {making.done} / {making.total}</span></div>}
        {mine.map((f) => <FinalRow key={f.id} f={f} />)}
      </div>
    </details>
  )
}

/** D121 (proto01_animate 26 §5.3): Performance › Final shot's foot — the stage's newest final's next step (`stage.final.next`), or why it waits. */
export function FinalShotFoot() {
  const current = useStage((s) => s.current)
  useFinals((s) => s.finals); useFinals((s) => s.making); useFinals((s) => s.compositions)    // re-render as the final moves on
  useSession((s) => s.jobs)
  markUsed('stage.final.next')
  const step = nextFinalStep(current?.id ?? null)
  return (
    <div>
      <button className="primary" disabled={!step.run} onClick={() => runCommand('stage.final.next')} title="The final shot's next step: make it, the plate, each character, the assembly, the composition, then the Final level (Ctrl+Enter)">{step.label}</button>
      <div className="estimate">{step.why ? <span style={{ color: 'var(--fg3)' }}>{step.why}</span> : <span>{current ? `${current.name} · the next step` : ''}</span>}</div>
    </div>
  )
}

/** D238: some keys of a kept record (absent ones left to the defaults). */
function pick(o: Record<string, unknown> | null | undefined, keys: string[]): Record<string, number> {
  return Object.fromEntries(keys.filter((k) => typeof o?.[k] === 'number').map((k) => [k, o![k] as number]))
}
