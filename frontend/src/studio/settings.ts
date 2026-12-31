// The settings of a model in the band (D298): which of them differ from its own, and the way back.
import { DEFAULT_PANEL, useGenerate, type Panel } from '../suites/generate/generateStore'

const SAMPLING: (keyof Panel)[] = ['steps', 'guidance', 'cfg', 'sampler', 'scheduler', 'seed_mode', 'turbo', 'turbo_strength', 'loras', 'base_shift', 'max_shift', 'weight_dtype', 'te_id', 'te_device', 'tiled_vae', 'tile_size', 'ref_max_px', 'negative']
export const changed = (p: Panel): number => SAMPLING.filter((k) => JSON.stringify(p[k] ?? null) !== JSON.stringify(DEFAULT_PANEL[k] ?? null)).length
/** The settings as the model has them; words, basis pictures, model, shape and how many stay. */
export const asAtFirst = (): void => useGenerate.getState().set(Object.fromEntries(SAMPLING.map((k) => [k, structuredClone(DEFAULT_PANEL[k])])))
