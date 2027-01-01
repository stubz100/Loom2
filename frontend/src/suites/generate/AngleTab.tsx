// P14 (D82): the Angle tab — a new viewpoint of one Catalogue image. The five moves are E12's (D77): the rotations run the angles LoRA on
// Qwen-Image-Edit 2509, the framing moves run Klein with a strict-reference prompt; `auto` picks per move and the preview says which
// method runs and how long it took on the rig. Mouse-first (D32): every move is a button on the pad; the source arrives by drop, by the
// Catalogue's "New angle…" or by the loupe's hub.
import { DeclLabel } from '../../frame/DeclLabel'
import { User, X } from 'lucide-react'
import { useEffect } from 'react'
import './generateCommands'
import { api } from '../../api/client'
import { CommandButton } from '../../frame/CommandButton'
import { ModelCards } from '../../frame/ModelCards'
import { PresetIcons } from '../../frame/PresetIcons'
import { glyphFor } from '../../frame/presetGlyphs'
import { markUsed, runCommand } from '../../frame/commands'
import { onlyAssets, useDropTarget } from '../../frame/drag'
import { angleDrop } from '../../frame/dropRules'
import { useSession } from '../../store/session'
import { DeclField } from '../edit/DeclField'
import { AiRunButton } from '../edit/widgets'
import { Help } from '../../frame/Help'
import { say } from '../../frame/say'
import { angleWith, MOVES, type AngleSettings, useGenerate, type AngleMethod } from './generateStore'

type Angle = Pick<ReturnType<typeof useGenerate.getState>, 'anglePreview' | 'anglePreviewError'>
/** Why no new angle can be made with these settings, or null; a source is asked for elsewhere. */
const blocked = ({ anglePreview: pv, anglePreviewError: e }: Angle): string | null => e ? e : pv?.missing.length ? `weights missing: ${pv.missing.map((m) => m.model_id).join(', ')}` : pv?.estimate.vram_fit === 'over' ? 'VRAM estimate exceeds the budget' : null

/** The Panel's pinned action on the Angle tab: the verb, the missing-weights fetch, the estimate with the method that will run. */
export function AnglePrimary() {
  const g = useGenerate()
  const s = useSession()
  markUsed('gen.angle.generate'); for (const m of MOVES) markUsed(`gen.angle.${m.id}`)   // D90: the moves are icon tiles, not CommandButtons
  const pv = g.anglePreview
  const missing = pv?.missing ?? []
  const reason = !s.project?.open ? 'no project' : !g.angle.asset_id ? 'pick a source image' : g.anglePreviewError ?? (!pv ? 'preparing…' : blocked(g))
  return (
    <div>
      <button className="primary" disabled={!!reason} onClick={() => runCommand('gen.angle.generate')} title="Queue the new angle">New angle{g.angle.count > 1 ? ` ×${g.angle.count}` : ''} ▶</button>
      {missing.length > 0 && <div style={{ marginTop: 6 }}><button onClick={() => s.openModels({ missing: true })}>Fetch {missing.reduce((a, m) => a + (m.approx_gb ?? 0), 0).toFixed(0)} GB</button></div>}
      <div className="estimate">{reason ? <span style={{ color: 'var(--fg3)' }}>{reason}</span> : <><span className={`dot ${pv?.estimate.vram_fit ?? 'ok'}`} />≈ {Math.round((pv?.estimate.seconds ?? 0) * g.angle.count)} s · {String(pv?.params?.label ?? '')}</>}</div>
    </div>
  )
}

const SIDE = new Set(['turn', 'height', 'close'])
/** D305: round somebody or a thing, seen from above: they face down, their right side is at the left, as in a picture from the front. */
function Round({ turns, turn, onPick }: { turns: Record<string, string>; turn: number; onPick: (deg: number) => void }) {
  return <div className="angle-round" role="group" aria-label="from which side">
    <User size={22} aria-hidden />
    {Object.entries(turns).map(([d, w]) => { const deg = Number(d), a = (deg * Math.PI) / 180, name = w.replace(/ view$/, '')
      return <button key={d} type="button" className={deg === turn ? 'active' : ''} aria-pressed={deg === turn} aria-label={name} title={name} style={{ left: `${50 - 41 * Math.sin(a)}%`, top: `${50 + 41 * Math.cos(a)}%` }} onClick={() => onPick(deg)} /> })}
  </div>
}

/** `here`: of the open picture (D314), which needs no source to be picked. */
export function AngleTab({ here = false }: { here?: boolean } = {}) {
  const g = useGenerate()
  const a = g.angle
  const caps = useSession((s) => s.capabilities)
  const rc = caps?.reangle
  const pv = g.anglePreview
  const { ref: dropRef, over } = useDropTarget((d) => onlyAssets(d) && angleDrop(d).ok, (d) => { const id = d.items.find((i) => i.kind === 'asset')?.id; if (id) g.setAngle({ asset_id: id }) }, angleDrop)
  const method = (pv?.params?.method ?? (a.method === 'auto' ? rc?.auto[a.move] : a.method)) as string | undefined
  const methodCap = method && rc ? rc.methods[method] : undefined
  const seconds = pv?.estimate?.seconds ?? methodCap?.seconds ?? null
  const around = !!rc?.methods[a.method]?.around, said = rc?.views[a.move], runs = (pv?.params ?? {}) as Record<string, number | string | null>
  const put = (k: keyof AngleSettings, v: unknown) => g.setAngle({ at: angleWith(a.at, k, v) })
  const decl = (k: keyof AngleSettings) => ({ kind: 'reangle', k, value: a.at[k] ?? null, onChange: (v: unknown) => put(k, v) })
  const turn = a.at.turn ?? said?.turn ?? 0
  return (
    <div className="angle-tab">
      {here ? <div className="angle-of">{say('the picture as it shows', 'The picture as it shows')} <Help text={say('All its layers that show, together, as one picture. It is saved first, as Save does, and nothing in it changes: the new angle is a picture of its own in the Bin.', 'All its layers that show, together, as one picture. It is saved first, as Save does, and nothing in it changes: what is made is a picture of its own, in the Sketches. A whole room seen from elsewhere comes out as a room like it, not as the same one.')} /></div>
      : <div ref={dropRef} className={`ref-slot source${over ? ' over' : ''}`} title={a.asset_id ? 'the source image' : 'drop a picture from the Bin here, or use "New angle…" on a tile'}>
        {a.asset_id ? <>
          <img src={api.thumbUrl(a.asset_id, 512)} alt="" />
          <CommandButton id="gen.angle.clear" className="quiet x" size={12} />
        </> : <span className="empty">source</span>}
      </div>}
      {/* D90 (02 §6.3): the five moves as drawn icons; the words are the tooltip */}
      {around && rc ? <div className="angle-pad around"><Round turns={rc.turns} turn={turn} onPick={(deg) => put('turn', deg)} /><b>{rc.turns[turn]?.replace(/ view$/, '')}</b>
        <div className="gen-form"><DeclField {...decl('height')} value={a.at.height ?? said?.height ?? null} plain /><DeclField {...decl('close')} value={a.at.close ?? said?.close ?? false} plain /></div></div>
      : <><div className="angle-pad"><PresetIcons label="Camera move" size={48} items={MOVES.map((m) => ({ id: m.id, label: m.label, icon: glyphFor('move', m.id), hint: m.hint }))} selected={a.move} onPick={(id) => runCommand(`gen.angle.${id}`)} /></div>
      <p className="disabled-why">{MOVES.find((m) => m.id === a.move)?.hint}</p></>}
      <div className="gen-form" style={{ gridTemplateColumns: '84px 1fr' }}>
        <DeclLabel kind="reangle" k="method" />{/* K1f: Reangle's declarations */}
        <div>
          {/* D186: the one card — Auto (the model E12 measured best for the move), then each method's model */}
          <ModelCards label="angle model" testId="angle-models" time value={a.method}
            items={[{ id: 'auto', label: `Auto · ${rc ? rc.methods[rc.auto[a.move] ?? '']?.short ?? rc.auto[a.move] ?? '…' : '…'}`, hint: 'the method E12 measured best for this move', health: rc ? rc.methods[rc.auto[a.move] ?? '']?.health : null, seconds: rc ? rc.methods[rc.auto[a.move] ?? '']?.seconds : null },
              ...(rc ? Object.entries(rc.methods).map(([id, m]) => ({ id, label: m.short, hint: m.around ? `${m.label} — all the way round somebody or a thing, on a plain ground; not a place` : `${m.label}${m.hint ? ` — ${m.hint}` : ''}${m.moves.includes(a.move) ? '' : ' (not measured for this move)'}`, health: m.health, seconds: m.seconds })) : [])]}
            onPick={(id) => g.setAngle({ method: id as AngleMethod })} />
          {methodCap && <span className="disabled-why"> {methodCap.around ? 'all the way round somebody or a thing, on a plain ground; not a place' : <>{methodCap.hint ?? methodCap.label}{methodCap.moves.includes(a.move) ? '' : ' — not measured for this move'}</>}</span>}
        </div>
        <DeclLabel kind="reangle" k="prompt_text" />
        <input value={a.prompt_text} onChange={(e) => g.setAngle({ prompt_text: e.target.value })} placeholder="optional: what the scene is, what must stay (one sentence)" />
        <label>count</label>
        <div className="angle-count"><button onClick={() => g.setAngle({ count: Math.max(1, a.count - 1) })} disabled={a.count <= 1} title="fewer">−</button><span>{a.count}</span><button onClick={() => g.setAngle({ count: Math.min(4, a.count + 1) })} disabled={a.count >= 4} title="more (up to 4)">+</button></div>
      </div>
      <details className="advanced"><summary>Settings{Object.keys(a.at).some((k) => !SIDE.has(k)) ? ' · changed' : ''}</summary><div className="gen-form">
        {methodCap?.turbo_steps ? <><DeclField {...decl('turbo')} />{!!a.at.turbo && <DeclField {...decl('turbo_strength')} />}</> : null}
        <DeclField {...decl('steps')} own={runs.steps} />
        <DeclField {...decl('cfg')} own={runs.cfg} />
        <DeclField {...decl('negative')} />
        {method !== 'klein_prompt' && <><DeclField {...decl('strength')} /><DeclField {...decl('max_pixels')} /></>}
        <DeclField {...decl('sampler')} choices={caps?.samplers ?? []} own={runs.sampler} />
        <DeclField {...decl('scheduler')} choices={caps?.schedulers ?? []} own={runs.scheduler} />
      </div></details>
      {!here && !a.asset_id && <p className="disabled-why">Pick a source: right-click a picture in the Bin → New angle…, or drop one on the slot.</p>}
      {g.anglePreviewError && <p className="disabled-why">{g.anglePreviewError}</p>}
      {pv && pv.missing.length > 0 && <p className="disabled-why">Weights missing for this method: {pv.missing.map((m) => m.model_id).join(', ')} — Models › Fetch.</p>}
      {pv && seconds != null && <p className="disabled-why">{pv.params?.label as string} · ≈ {Math.round(seconds)} s each</p>}
    </div>
  )
}

/** D314: *Angle* beside the other kinds of change of an open picture: the same settings, and a run that saves the picture first. `of`: what the open
 *  picture was made from, for the time it takes; `reason`: why nothing can run on it. */
export function AngleHere({ of, reason }: { of: string | null; reason: string | null }) {
  const g = useGenerate(), sheet = g.angleOpen, now = g.angle.asset_id, n = g.angle.count
  useEffect(() => { if (!sheet && now !== of) useGenerate.getState().setAngle({ asset_id: of }) }, [of, sheet, now])
  const why = reason ?? blocked(g)
  return <div className="angle-here" data-testid="angle-here"><AngleTab here />
    <div className="angle-run"><AiRunButton id="edit.ai.angle" reason={why} className="primary">AI ▶ Angle{n > 1 ? ` ×${n}` : ''}</AiRunButton><AiRunButton id="edit.ai.stage" reason={why} title="add to the queue and run it later — Run now in the Dock">Queue</AiRunButton></div>
    {why && <p className="hint" style={{ marginTop: 6 }}>{why}</p>}</div>
}

/** D90 (02 §6.1): New angle as a sheet over whatever is open — opened by "New angle…" on an image (the Catalogue's tile menu, Inspector
 *  card and loupe hub); queueing closes it, the candidates land in Generate's "this batch". */
export function AngleSheet() {
  const open = useGenerate((g) => g.angleOpen)
  const close = () => useGenerate.setState({ angleOpen: false })
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape' && !useSession.getState().ask) { e.preventDefault(); e.stopImmediatePropagation(); useGenerate.setState({ angleOpen: false }) } }
    window.addEventListener('keydown', h, { capture: true })
    return () => window.removeEventListener('keydown', h, { capture: true })
  }, [open])
  if (!open) return null
  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal angle-sheet" role="dialog" aria-label="New angle" onClick={(e) => e.stopPropagation()}>
        <div className="head">New angle<span className="spacer" /><button className="quiet" onClick={close} title="Close (Esc)" aria-label="Close"><X size={16} /></button></div>
        <div className="body"><AngleTab /></div>
        <div className="foot"><AnglePrimary /></div>
      </div>
    </div>
  )
}
