// RS4c (D197, proto02 01 §5.4; PG9): the forms a shot is made with, kept on its version — Clay's Still (the stage store's `shot`), the stage
// clip (its method, guide and start) and Image to video (the animate store's panel). When a shot opens on the bench its version's forms are put
// in the stores; a change made while the bench shows the shot is written back to the version, part by part, after a short pause. A version
// with nothing kept starts from the forms' defaults for what is the shot's own (its words, references, start and end frames, beats, camera
// move) and keeps the tools as they were (the model, the method, the size, the seeds) — the last shot's prompt never shows on the next one.
import { http, unwrap } from '../../api/client'
import type { components } from '../../api/schema'
import { useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'
import { useClay } from './clayStore'

type Settings = components['schemas']['ShotSettings']
type Still = components['schemas']['StillSettings']
type Clip = components['schemas']['ClipSettings']
type I2V = components['schemas']['I2VSettings']
type Part = 'still' | 'clip' | 'i2v'
type Snap = Record<Part, string>

const STILL_KEYS = ['method', 'model_id', 'te_id', 'prompt_text', 'refs', 'count', 'tier', 'use_as_is'] as const
const I2V_KEYS = ['start', 'end', 'prompt', 'negative', 'use_negative', 'model_id', 'preset', 'steps', 'cfg', 'shift', 'split', 'cfg_low', 'lora_high', 'lora_low', 'loras', 'tier', 'orientation', 'width', 'height', 'frames', 'fps',
  'seed_mode', 'seed', 'count', 'beats', 'camera'] as const

let applying = false
let at: { shot: string; version: string } | null = null                // the version the stores show
let kept: Snap | null = null                                            // what the stores held when they last matched the record
let timer: number | null = null
let pending: { shot: string; version: string; parts: Partial<Record<Part, unknown>> } | null = null

const stages = () => import('../../suites/stage/stageStore')
const animates = () => import('../../suites/animate/animateStore')

/** The three forms as the stores hold them now, in the record's shape. */
export function formsOf(shot: Record<string, unknown>, clip: { clipMethod: string; guideKind: string; shotStart: string | null; clipPreset?: string; clipStrength?: number; clipSeed?: number }, panel: Record<string, unknown>): { still: Still; clip: Clip; i2v: I2V } {
  const pick = <K extends string>(o: Record<string, unknown>, keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, o[k]])) as Record<K, unknown>
  const still = pick(shot, STILL_KEYS) as unknown as Still
  still.refs = ((shot.refs as { asset_id: string; note?: string | null }[]) ?? []).map((r) => ({ asset_id: r.asset_id, note: r.note ?? null }))
  return { still, clip: { method: clip.clipMethod as Clip['method'], guide: clip.guideKind as Clip['guide'], start: clip.shotStart,
    preset: clip.clipPreset ?? 'draft', strength: clip.clipStrength ?? 1, seed: clip.clipSeed ?? 0 }, i2v: pick(panel, I2V_KEYS) as unknown as I2V }
}
const snapOf = (f: { still: Still; clip: Clip; i2v: I2V }): Snap => ({ still: JSON.stringify(f.still), clip: JSON.stringify(f.clip), i2v: JSON.stringify(f.i2v) })

/** What a version with nothing kept for a part starts from: the shot's own content cleared, the tools kept; RS6c: image to video's start is
 *  the shot's still (from its clay) when it has one. */
export function startingForms(k: Settings | null | undefined, now: { still: Still; clip: Clip; i2v: I2V }, still: string | null = null): { still: Still; clip: Clip; i2v: I2V } {
  return {
    still: k?.still ?? { ...now.still, prompt_text: '', refs: [], use_as_is: false },
    clip: k?.clip ?? { ...now.clip, start: null },
    i2v: k?.i2v ?? { ...now.i2v, start: still, end: null, prompt: '', beats: [], camera: null },   // RS6c (G4): From the still starts from the shot's still
  }
}

async function current() {
  const [{ useStage }, { useAnimate }] = await Promise.all([stages(), animates()])
  const sg = useStage.getState()
  return formsOf(sg.shot as unknown as Record<string, unknown>, sg, useAnimate.getState().panel as unknown as Record<string, unknown>)
}

/** The open shot's forms into the stores (Clay's openShot calls it once the scene is open — opening a stage clears its references). */
export async function applyShotSettings(): Promise<void> {
  await flushShotSettings()
  const f = useClay.getState().from
  const v = f ? useStory.getState().shots.find((x) => x.id === f.shot)?.versions.find((y) => y.id === f.version) : undefined
  if (!f || !v) { at = null; kept = null; return }
  const [{ useStage }, { useAnimate }] = await Promise.all([stages(), animates()])
  const want = startingForms(v.settings, await current(), v.frame_asset_id ?? null)
  applying = true
  try {
    useStage.getState().setShot({ ...want.still, refs: want.still.refs.map((r) => ({ asset_id: r.asset_id, note: r.note })) })
    useStage.getState().setClipMethod(want.clip.method)
    useStage.getState().setGuideKind(want.clip.guide)
    useStage.getState().setShotStart(want.clip.start ?? null)
    useStage.getState().setClipRun({ clipPreset: want.clip.preset ?? 'draft', clipStrength: want.clip.strength ?? 1, clipSeed: want.clip.seed ?? 0 })   // RS6g
    useAnimate.getState().set(want.i2v as never)
  } finally { applying = false }
  at = { shot: f.shot, version: f.version }
  kept = snapOf(await current())
}

/** A change waiting to be written goes now (another shot is opening, the bench is leaving). */
export async function flushShotSettings(): Promise<void> {
  if (timer != null) { window.clearTimeout(timer); timer = null }
  const p = pending
  pending = null
  if (!p || !Object.keys(p.parts).length) return
  try {
    const s = await unwrap(http.PUT('/story/shots/{sid}/versions/{vid}/settings', { params: { path: { sid: p.shot, vid: p.version } }, body: p.parts as never }))
    useStory.setState({ shots: useStory.getState().shots.map((x) => (x.id === s.id ? s : x)) })
  } catch (e) { useSession.getState().toast(`The shot's forms: ${(e as { detail?: string }).detail ?? e}`, 'error') }
}

async function changed(): Promise<void> {
  if (applying || !at || !kept) return
  const c = useClay.getState()
  if (c.rail !== 'shot' || c.from?.shot !== at.shot || c.from.version !== at.version) return
  if ((await import('../layers')).useLayer.getState().layer !== 'clay') return        // RS6c: only while the bench shows it (Sketches' motion test uses the same form)
  const v = useStory.getState().shots.find((x) => x.id === at!.shot)?.versions.find((y) => y.id === at!.version)
  if (!v || v.state !== 'open') return                                                  // a final version keeps its own
  const now = await current(), snap = snapOf(now)
  const parts: Partial<Record<Part, unknown>> = {}
  for (const k of ['still', 'clip', 'i2v'] as const) if (snap[k] !== kept[k]) parts[k] = now[k]
  if (!Object.keys(parts).length) return
  kept = snap
  pending = { shot: at.shot, version: at.version, parts: { ...(pending?.shot === at.shot && pending.version === at.version ? pending.parts : {}), ...parts } }
  if (timer != null) window.clearTimeout(timer)
  timer = window.setTimeout(() => void flushShotSettings(), 600)
}

/** Mounted with Clay's layer: the stores' changes followed while the bench shows a shot. Returns the cleanup. */
export function startShotSettings(): () => void {
  let live = true
  const offs: (() => void)[] = []
  void Promise.all([stages(), animates()]).then(([{ useStage }, { useAnimate }]) => {
    if (!live) return
    offs.push(useStage.subscribe((x, p) => { if (x.shot !== p.shot || x.clipMethod !== p.clipMethod || x.guideKind !== p.guideKind || x.shotStart !== p.shotStart
      || x.clipPreset !== p.clipPreset || x.clipStrength !== p.clipStrength || x.clipSeed !== p.clipSeed) void changed() }))
    offs.push(useAnimate.subscribe((x, p) => { if (x.panel !== p.panel) void changed() }))
  })
  return () => { live = false; offs.forEach((f) => f()); void flushShotSettings() }
}
