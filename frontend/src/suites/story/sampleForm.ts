// RS9 (D197 G2; proto02 05 A5): a style sample's run form — the model (Settings › Samples' the default), the size (the model's own, D91)
// and the seed (the first sample of every style 90 so samples compare across styles, D90; a later one new each run). What the author sets
// here is kept for the style while the app runs; the sample itself keeps the recipe it ran with.
import { create } from 'zustand'
import type { SampleModelCaps } from '../../api/types'
import { SAMPLE_SEED } from './styleSamples'

export interface SampleRun { model_id?: string; px?: number; seed?: number }

export const useSampleForm = create<{ byStyle: Record<string, SampleRun>; set: (styleId: string, key: keyof SampleRun, value: number | string) => void }>((set) => ({
  byStyle: {},
  set: (styleId, key, value) => set((s) => ({ byStyle: { ...s.byStyle, [styleId]: { ...s.byStyle[styleId], [key]: value } } })),
}))

/** What the next sample runs: the author's settings over the defaults — the model given (Settings' or the default), its size, the seed by
 *  whether the style has a sample yet. */
export function sampleRun(styleId: string, models: readonly Pick<SampleModelCaps, 'id' | 'style_px'>[], fallback: Pick<SampleModelCaps, 'id' | 'style_px'> | null, first: boolean):
    { model: Pick<SampleModelCaps, 'id' | 'style_px'> | null; px: number; seed: number } {
  const r = useSampleForm.getState().byStyle[styleId] ?? {}
  const model = (r.model_id && models.find((m) => m.id === r.model_id)) || fallback
  return { model, px: r.px ?? model?.style_px ?? 768, seed: r.seed ?? (first ? SAMPLE_SEED : 0) }
}
