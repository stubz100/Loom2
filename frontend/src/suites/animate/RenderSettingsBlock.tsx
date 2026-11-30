// AE5 (03 §AE5, proto01_animate 31 §4a): the finished shot's render settings and output modules in Animate › Final › Output. K1d (D210,
// proto03 11): every row's label, choices and help are RenderSettings' declarations (orchestrator/loom2/recipes.py); the block keeps its
// own widgets (lists and ticks) and adds only what it knows at run time — the Post's size beside Full, the rates it offers, the shot's rate.
import type { Final, ParamCaps, RenderSettings } from '../../api/types'
import { Help } from '../../frame/Help'
import { paramOf } from '../../frame/params'
import { useSession } from '../../store/session'
import { useFinals } from '../stage/finalShot'
import { useStage } from '../stage/stageStore'
import { postSize, useComposition } from './compositionStore'

type Opt = { value: string | number; label: string }
const opts = (d: ParamCaps | undefined) => (d?.options ?? []) as unknown as Opt[]

function Label({ d, fallback, note }: { d: ParamCaps | undefined; fallback: string; note?: string }) {
  const help = d?.help ? (note ? `${d.help} ${note}` : d.help) : note
  return <span>{d?.label ?? fallback}{help ? <> <Help text={help} /></> : null}</span>
}

/** AE5 (03 §AE5): the render settings and the output modules of the finished shot — EffectCraft's render queue item and what is written
 *  beside the take's PNG master. The defaults are AE1's render (Best, Full, the composition's switches, 8-bit, no alpha, no ProRes). */
export function RenderSettingsBlock({ f }: { f: Final }) {
  const r = f.render
  const set = (patch: Partial<RenderSettings>) => void useFinals.getState().setRender(f.id, patch)
  const scene = useStage((s) => s.current)
  const shotFps = scene && scene.id === f.stage_id ? scene.size.fps ?? 24 : 24
  const comp = useComposition((s) => (s.finalId === f.id ? s.comp : null))
  const ps = postSize(f, comp)                                             // D206: the Post renders at its own (grown) size
  const params = useSession((s) => s.capabilities?.params?.render_settings)
  const d = (k: string) => paramOf(params, k)
  const choice = <K extends 'quality' | 'resolution' | 'motion_blur' | 'frame_blending' | 'depth'>(k: K, aria: string, suffix?: (v: Opt['value']) => string) => <>
    <Label d={d(k)} fallback={k.replace('_', ' ')} />
    <select value={String(r[k])} aria-label={aria} onChange={(e) => set({ [k]: (k === 'depth' ? Number(e.target.value) : e.target.value) } as Partial<RenderSettings>)}>
      {opts(d(k)).map((o) => <option key={String(o.value)} value={String(o.value)}>{o.label}{suffix ? suffix(o.value) : ''}</option>)}</select></>
  const tick = (k: 'alpha' | 'prores', aria: string) => {
    const dk = d(k)
    return <label className="chk"><input type="checkbox" checked={r[k]} aria-label={aria} onChange={(e) => set({ [k]: e.target.checked } as Partial<RenderSettings>)} /> {dk?.label ?? k}{dk?.help ? <> <Help text={dk.help} /></> : null}</label>
  }
  return (
    <div className="render-settings" data-render-settings>
      <h4>Render settings <Help text="EffectCraft's render queue: quality and resolution of the composition, motion blur and frame blending (the composition's own switches, or off for every layer), the colour depth it works at. The PNG master is the take; its H.264 proxy is made beside it." /></h4>
      <div className="kv">
        {choice('quality', 'render quality')}
        {choice('resolution', 'render resolution', (v) => (v === 'full' ? ` · ${ps.w}×${ps.h}` : ''))}
        {choice('motion_blur', 'render motion blur')}
        {choice('frame_blending', 'render frame blending')}
        <Label d={d('rate')} fallback="rate" note={`The shot's is its scene's (${shotFps} fps); this final is made at ${f.rate} fps.`} />
        <select value={(r as { rate?: number | null }).rate ?? ''} aria-label="render rate" onChange={(e) => set({ rate: e.target.value ? Number(e.target.value) : null } as Partial<RenderSettings>)}>
          <option value="">the shot's · {shotFps} fps</option>{[16, 24, 25, 30].map((x) => <option key={x} value={x}>{x} fps{x === f.rate ? ' · as made' : ''}</option>)}</select>
        {choice('depth', 'render depth')}
      </div>
      <h4>Output <Help text="The PNG master is always written (the take). Keep its alpha where the layers leave the frame open; a ProRes 4444 beside it for finishing elsewhere." /></h4>
      {tick('alpha', 'keep the alpha')}
      {tick('prores', 'ProRes 4444 beside it')}
    </div>
  )
}
