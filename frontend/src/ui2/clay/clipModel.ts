// D278 (KY6): Picture to clip's model — picked from the video models this build offers, not typed — and which of the clip's settings that model
// does not use, read from its capabilities (its spec), so the Inspector keeps them apart from the ones that change the clip (T8, D269).
import type { I2vModelCaps } from '../../api/types'
import { say } from '../../frame/say'
import { byOrder } from '../../store/modelCaps'

export interface ModelChoice { id: string; label: string; hint: string | null; off: boolean }

/** The models a clip can be made with, in the server's order; `holds`: the clip holds pictures at frames — a model that takes none is off. */
export function modelChoices(models: Record<string, I2vModelCaps> | null | undefined, holds: boolean): ModelChoice[] {
  return byOrder(models).map(([id, m]) => {
    const off = holds && !m.recipes.beats
    const rest = m.label.includes(' · ') ? ` · ${say(m.label.split(' · ').slice(1).join(' · '))}` : ''
    return { id, hint: m.hint ? say(m.hint) : null, off, label: `${m.short}${rest}${off ? ' — holds no keys' : ''}${m.health === 'missing' ? ' — not fetched' : ''}` }
  })
}

/** The settings this model leaves alone. */
export function unusedOn(m: I2vModelCaps | null | undefined): Set<string> {
  const out = new Set<string>()
  if (!m) return out
  const presets = Object.values(m.preset_params ?? {})
  const none = (k: 'cfg_high' | 'split' | 'shift') => !presets.some((p) => p[k] != null)
  if (m.takes_negative === false) out.add('negative')
  if (none('cfg_high')) out.add('cfg')
  if (none('split')) for (const k of ['split', 'cfg_low', 'lora_high', 'lora_low', 'lora_high_strength', 'lora_low_strength']) out.add(k)
  if (!m.recipes.animate) for (const k of ['turbo_strength', 'start_fit']) out.add(k)                     // S3b: Wan Animate's
  if (none('shift')) out.add('shift')
  if (!m.lora_slots) out.add('loras')
  if (!m.recipes.camera) out.add('camera')
  if (!m.recipes.beats || m.recipes.beat_strength === false) out.add('key_strength')
  if (m.geometry.fps_fixed) out.add('fps')
  return out
}

/** The preset the clip keeps when its model changes: its own where the new model has it, else none (the declared default, which every model has). */
export const presetFor = (m: I2vModelCaps | null | undefined, preset: unknown): string | null =>
  (typeof preset === 'string' && m?.presets && preset in m.presets ? preset : null)

export interface ClipRuns { model: string; width: number; height: number; frames: number; fps: number; seconds: number; steps?: number | null }
/** "H3: 124 frames at 24 fps (5.2 s) · 1024×576 · 8 steps" */
export const runsLine = (r: ClipRuns) => `${r.model}: ${r.frames} frames at ${r.fps} fps (${r.seconds.toFixed(1)} s) · ${r.width}×${r.height}${r.steps ? ` · ${r.steps} steps` : ''}`
