// KY5 (D251): the *Make in one pass…* sheet — the pass's form (the model, its size, the inner keys' strength, the windows' limits, the seed),
// then each pass as the server split it: its shots in order (each starting from its first key or its still, its length), its held pictures,
// and its screenplay to edit; the shots left out and why. *Make ×n ▶* queues one job per pass.
import { X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Help } from '../../frame/Help'
import type { ModelCardItem } from '../../frame/modelCardItems'
import { RunForm, type RunField } from '../../frame/RunForm'
import { useSession } from '../../store/session'
import { STRENGTHS, setKeyStrength } from '../../suites/stage/keyStrength'
import { DEFAULTS, useMultishot, type MultishotSettings } from './multishot'
import './multishot.css'

const HELP = 'The shots ticked are made in one generation, so the same face, clothes and room carry across the cuts. Each shot starts from its '
  + 'first key (or its still); its later keys are held at the inner keys\' strength. A longer range is split into passes that meet at a cut. '
  + 'Each shot gets its piece as a take beside its own — pick it in the shot\'s takes for the cut to use it. Name each shot\'s framing in the '
  + 'words (wide · from her left · close on her face): with it the cuts land; without, the camera may glide from one shot into the next. '
  + 'A key\'s own strength (its right-click in Clay, or here) overrides the inner keys\' strength; a shot\'s first key is held at 1. '
  + 'Several passes run one after another: each starts from the last frames of the one before, so the look carries across.'

const FIELDS: RunField[] = [
  { key: 'tier', label: 'size', kind: 'choice', options: [{ value: 'draft', label: 'Draft', hint: '1024 × 576' }, { value: 'hd', label: 'HD', hint: '1280 × 704' }] },
  { key: 'inner_strength', label: "inner keys' strength", kind: 'number', min: 0, max: 1, step: 0.1,
    help: "How strongly each shot's keys after its first are held. 0.6: clear cuts and every key followed when the keys agree (E89; where they "
      + "disagree the pass jumps between them, E88). 0: only the first keys at the cuts — the shots' own movement from the words. Full strength loses the cuts." },
  { key: 'max_shots', label: 'shots a pass', kind: 'number', min: 2, max: 6, step: 1, help: 'The most shots one pass makes; a longer range is split into passes that meet at a cut.' },
  { key: 'max_seconds', label: 'seconds a pass', kind: 'number', min: 2, max: 20, step: 1, help: 'The longest pass. 10 s is measured (3 shots, about 9.5 GB); longer is unmeasured.' },
  { key: 'last_gap', label: 'last key before a cut', kind: 'number', min: 0, max: 24, step: 1, more: true,
    help: "A shot's last key is kept this many frames before the next cut — the cut lands about 2 frames early (E88)." },
  { key: 'seed', label: 'seed', kind: 'number', min: 0, max: 2147483647, step: 1, more: true, help: '0: a new seed each run.' },
]

export function MultishotSheet() {
  const open = useMultishot((s) => s.open)
  return open ? <Sheet /> : null
}

function Sheet() {
  const st = useMultishot()
  const caps = useSession((s) => s.capabilities)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.focus() }, [])
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape' && !useSession.getState().ask) { e.preventDefault(); e.stopImmediatePropagation(); useMultishot.getState().close() } }
    window.addEventListener('keydown', h, { capture: true })
    return () => window.removeEventListener('keydown', h, { capture: true })
  }, [])
  const plan = st.plan
  const id = plan?.model_id ?? null
  const cap = id ? caps?.i2v?.models?.[id] : undefined
  const models: ModelCardItem[] = id ? [{ id, label: cap?.label ?? id, hint: cap?.hint, license: cap?.license, seconds: plan?.seconds_each ?? null, measured: true }] : []
  const values = { ...DEFAULTS, ...st.settings } as Record<string, number | string | boolean>
  const n = plan?.passes.length ?? 0
  const each = plan?.seconds_each ?? null
  const cost = n && each ? `≈ ${Math.round((n * each) / 60)} min for ${n} pass${n === 1 ? '' : 'es'}${n > 1 ? ', one after another (each led in by the one before)' : ''}` : undefined
  return (
    <div className="modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget) st.close() }}>
      <div className="modal ms-sheet" role="dialog" aria-label="Make in one pass" tabIndex={-1} ref={box} data-testid="multishot-sheet">
        <div className="ms-head"><h3>Make in one pass <Help text={HELP} /></h3>
          <button className="icon" title="Close (Esc)" aria-label="Close" onClick={st.close}><X size={14} /></button></div>
        <RunForm testId="multishot-form" models={models} model={id} onModel={() => {}} fields={FIELDS} values={values} cost={cost}
          onChange={(k, v) => { void st.set(k as keyof MultishotSettings, v as number | string) }} />
        {st.error && <div className="ms-error" role="alert">{st.error}</div>}
        {!plan && !st.error && <div className="w-empty">Splitting the shots…</div>}
        {plan && <ol className="ms-passes" data-testid="multishot-passes">
          {plan.passes.map((p, i) => (
            <li key={i} data-pass={i}>
              <div className="ms-pass-head"><b>Pass {i + 1}</b> · {p.window.pieces.length} shots · {p.window.seconds} s · {(p.recipe.beats as unknown[] | undefined)?.length ?? 0} held{p.window.lead ? ` · led in by pass ${i}` : ''}</div>
              <ol className="ms-pieces">{p.window.pieces.map((x, k) => (
                <li key={x.shot_id} data-id={x.shot_id} title={`starts at frame ${p.window.starts[k]} of the pass · ${x.inner.length} later key${x.inner.length === 1 ? '' : 's'}`}>
                  {x.name} <span className="ms-from">{x.start_kind === 'key' ? 'from its first key (held at 1)' : 'from its still'} · {x.frames} f</span>
                  {x.inner.length > 0 && <span className="ms-keys">{x.inner.map((key) => (
                    <label key={key.key_id ?? key.frame} className="ms-key" title={`the key ${key.frame} frames in: how strongly the pass holds it (D252) — default: the inner keys' strength`}>
                      {key.frame} f <select aria-label={`${x.name}: the key ${key.frame} frames in, its strength`} value={key.strength == null ? '' : String(key.strength)}
                        onChange={(e) => { if (key.key_id) void setKeyStrength(x.shot_id, x.version, key.key_id, e.target.value ? Number(e.target.value) : null).then((ok) => { if (ok) void st.replan() }) }}>
                        <option value="">default</option>{STRENGTHS.map((v) => <option key={v} value={String(v)}>{v}</option>)}</select></label>))}</span>}</li>))}</ol>
              <textarea className="ms-words" aria-label={`Pass ${i + 1}'s words`} rows={3} value={st.words[i] ?? p.window.screenplay}
                onChange={(e) => st.setWords(i, e.target.value)} />
            </li>))}
        </ol>}
        {plan && plan.skipped.length > 0 && <ul className="ms-skipped" data-testid="multishot-skipped" aria-label="left out">
          {plan.skipped.map((x) => <li key={x.shot_id} data-id={x.shot_id}><b>{x.name}</b> — left out: {x.problem}</li>)}</ul>}
        <div className="ms-foot">
          <button className="primary" disabled={!n || st.busy} onClick={() => void st.run()} data-testid="multishot-run">Make ×{n} ▶</button>
        </div>
      </div>
    </div>
  )
}
