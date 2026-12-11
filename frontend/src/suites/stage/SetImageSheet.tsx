// RS9 (D197 G2; proto02 05 A18): a set from any picture (the Bin's *set* verb, Clay's Sets › From an image) — its run form before the job:
// the picture's lens (a focal length or degrees, prefilled from what the picture knows, D123; empty: MoGe reads it), the relief and the
// decimation (the set fit's declarations, `SetRun`, T8). Kept for the session; the job runs what the sheet shows.
import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { Help } from '../../frame/Help'
import { paramFields, paramOf } from '../../frame/params'
import { RunForm } from '../../frame/RunForm'
import { useSession } from '../../store/session'
import { parseLens, type LensGuess } from './lens'

export interface SetFit { relief?: string; decimation?: number }

interface SetImageState {
  asset: string | null                 // the picture (the sheet is open while set)
  guess: LensGuess | null
  fit: SetFit                          // the relief and the decimation set this session (none: the declared defaults)
  open: (asset: string, guess: LensGuess | null) => void
  close: () => void
  setFit: (key: string, value: number | string) => void
}

export const useSetImage = create<SetImageState>((set) => ({
  asset: null, guess: null, fit: {},
  open: (asset, guess) => set({ asset, guess }),
  close: () => set({ asset: null }),
  setFit: (key, value) => set((s) => ({ fit: { ...s.fit, [key]: value } })),
}))

/** What the fit runs: the declared defaults under what the author set. */
export function setFitValues(fit: SetFit): { relief: string; decimation: number } {
  const ps = useSession.getState().capabilities?.params?.set_run
  return { relief: String(fit.relief ?? paramOf(ps, 'relief')?.default ?? 'cut'), decimation: Number(fit.decimation ?? paramOf(ps, 'decimation')?.default ?? 2) }
}

const HOW = "A focal length on a 36 mm sensor, or the horizontal angle in degrees; left empty, MoGe reads it from the picture (it wobbles by a few degrees — the set's row can rebuild with a corrected lens)."

export function SetImageSheet({ onMake }: { onMake: (asset: string, body: { lens_deg: number | null; relief: string; decimation: number }) => void }) {
  const asset = useSetImage((s) => s.asset)
  return asset ? <Sheet asset={asset} onMake={onMake} /> : null
}

function Sheet({ asset, onMake }: { asset: string; onMake: (asset: string, body: { lens_deg: number | null; relief: string; decimation: number }) => void }) {
  const st = useSetImage()
  const params = useSession((s) => s.capabilities?.params?.set_run)
  const caps = useSession((s) => s.capabilities?.set) as { fit_models?: { id: string; label: string; short?: string; hint?: string | null; seconds?: number | null }[] } | undefined
  const [lens, setLens] = useState(st.guess ? `${st.guess.mm} mm` : '')
  const [problem, setProblem] = useState('')
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.querySelector<HTMLInputElement>('input[aria-label="the picture\'s lens"]')?.focus() }, [])
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape' && !useSession.getState().ask) { e.preventDefault(); e.stopImmediatePropagation(); useSetImage.getState().close() } }
    window.addEventListener('keydown', h, { capture: true })
    return () => window.removeEventListener('keydown', h, { capture: true })
  }, [])
  const v = setFitValues(st.fit)
  const models = (caps?.fit_models ?? []).map((x) => ({ id: x.id, label: x.short ?? x.label, hint: x.hint, seconds: x.seconds ?? null }))
  const make = () => {
    const l = parseLens(lens)
    if (l === 'invalid') { setProblem(`"${lens}" is not a lens between 20° and 150° (about 5–100 mm).`); return }
    st.close()
    onMake(asset, { lens_deg: l, relief: v.relief, decimation: v.decimation })
  }
  return (
    <div className="modal-backdrop" onClick={() => st.close()}>
      <div ref={box} tabIndex={-1} className="modal ask set-image-sheet" role="dialog" aria-label="A set from this image" data-testid="set-image-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="head">
          A set from this image — the picture's lens <Help text={HOW} />
          <span className="spacer" />
          <button className="quiet" onClick={() => st.close()} title="Close (Esc)" aria-label="Close"><X size={16} /></button>
        </div>
        <div className="body">
          {st.guess ? <p className="ask-text">{st.guess.from} says {st.guess.mm} mm.</p> : null}
          <label className="kv"><span>lens</span>
            <input type="text" aria-label="the picture's lens" value={lens} placeholder="e.g. 35 mm or 70° — empty: MoGe reads it from the picture"
              onChange={(e) => { setLens(e.target.value); setProblem('') }} onKeyDown={(e) => { if (e.key === 'Enter') make() }} /></label>
          {problem ? <p className="ask-text set-image-problem" role="alert">{problem}</p> : null}
          <RunForm testId="set-image-form" models={models} model={models[0]?.id ?? null} onModel={() => undefined}
            fields={paramFields(params, ['relief', 'decimation'])} values={{ relief: v.relief, decimation: v.decimation }} onChange={st.setFit} cost="≈ 1 min" />
        </div>
        <div className="foot">
          <button type="button" onClick={() => st.close()}>Cancel</button>
          <button type="button" className="primary" data-testid="set-image-go" onClick={make}>Make the set</button>
        </div>
      </div>
    </div>
  )
}
