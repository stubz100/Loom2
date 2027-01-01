// D90 (02 §9): Edit's AI runs as commands. The AI tab's recipes and its disabled reasons live here, outside the component, so the
// `edit.ai.*` commands (Ctrl+K, the canvas menu's AI ▸, Settings › Keyboard) are enabled exactly when the tab's buttons are and send the
// same recipe. Pure: the caller hands in the panel settings, the capabilities and the document facts (aiCtx in editCommands.ts).
import type { Capabilities, DocumentRecipe } from '../../api/types'
import { byOrder, defaultFirst, heroModel, resolveModel, segmentTool } from '../../store/modelCaps'
import { say } from '../../frame/say'
import type { AiOp, AiPanelState, DocOp } from './aiPanelStore'

export interface AiCtx {
  p: AiPanelState
  caps: Capabilities | null | undefined
  /** a model's or tool's health ('missing' when the weights are not fetched or it is unknown) */
  health: (id: string) => string
  doc: { w: number; h: number } | null
  hasSel: boolean
  activeId: string | null
  activeKind: string | null
  aiPrompt: { points: { x: number; y: number; label: 1 | 0 }[]; box: [number, number, number, number] | null }
  /** D45: the Selection panel's Refine edge settings (AI Select's "refine edge") */
  refineParams: () => Record<string, unknown>
}

/** The operations with a run of their own (Select has its own controls); the label of the tab's run button. */
export const AI_OP_LABEL: Record<AiOp, string> = { select: 'Select', inpaint: 'Inpaint', refine: 'Refine', upscale: 'Upscale', outpaint: 'Outpaint', instruct: 'Instruct', angle: 'Angle', apart: 'Take apart' }

/** D152: the graphs that take reference images (`ReferenceLatent`): the FLUX.2 family — dev and Klein; the creative families take none. */
const FLUX_FAMILIES = ['flux2', 'klein']
/** C3 (D26) / D65: the models the AI tab offers and resolves — every one from /capabilities (open: Klein 4B, no hero, no SAM 3). */
export function aiModels({ p, caps }: Pick<AiCtx, 'p' | 'caps'>) {
  const capModels = caps?.models
  const contentAware = !!caps?.content_aware?.available                                  // D62: the native extension is installed
  const heroId = heroModel(caps)                                                          // the hero model (recipes.inpaint_hero): dev, slow, best detail — a card like any other (D186)
  const mode = !contentAware && p.mode === 'quick_remove' ? 'fill' : p.mode
  const flux = (id: string) => FLUX_FAMILIES.includes(capModels?.[id]?.family ?? '')      // the Edit graphs (LanPaint, ICM) are the FLUX.2 family's
  const paintCap = (id: string) => caps?.inpaint?.models?.[id]                            // D305: what it paints a marked part at, and whether a control model holds the rest (2.1)
  const fills = (m: string) => defaultFirst(byOrder(capModels).filter(([id, c]) => (flux(id) || paintCap(id)?.held) && Array.isArray(c.recipes.inpaint) && c.recipes.inpaint.includes(m)).map(([id]) => id), 'inpaint', caps)
  const inpaintIds = fills(mode === 'quick_remove' ? 'fill' : mode)                       // D186: the models that run this mode (ICM modes: the distilled Kleins; fill: dev too)
  const outpaintIds = fills('outpaint')
  const i2iIds = defaultFirst(byOrder(capModels).filter(([, m]) => m.recipes.i2i).map(([id]) => id), 'i2i', caps)
  const upIds = defaultFirst(byOrder(caps?.tools).filter(([, t]) => t.recipes.upscale_factor != null).map(([id]) => id), 'upscale', caps)
  const inpaintModel = resolveModel(p.inpaintModel, 'inpaint', (id) => inpaintIds.includes(id), caps)
  const outpaintModel = resolveModel(p.outpaintModel, 'inpaint', (id) => outpaintIds.includes(id), caps)
  const refineModel = resolveModel(p.refineModel, 'i2i', (id) => i2iIds.includes(id), caps)
  const tiledIds = i2iIds.filter((id) => capModels?.[id]?.tiled_refine)                 // D89: the creative families refine, they do not tile
  const tiledModel = resolveModel(p.tiledModel, 'i2i', (id) => tiledIds.includes(id), caps)
  const upscaleModel = resolveModel(p.upscaleModel, 'upscale', (id) => upIds.includes(id), caps)
  const kleinId = resolveModel(null, 'inpaint', () => false, caps)                       // the variant's inpaint default
  const isHero = (id: string) => !!capModels?.[id]?.recipes.inpaint_hero
  const heroFor = (op: AiOp) => op === 'inpaint' ? isHero(inpaintModel) : op === 'outpaint' ? isHero(outpaintModel) : op === 'refine' ? isHero(refineModel) : false
  const outpaintId = outpaintModel
  const teId = (mid: string) => (p.teId && capModels?.[mid]?.te_options?.some((o) => o.id === p.teId) ? p.teId : undefined)   // D31: only where it pairs
  /** K1f (T8): the encoder in use is a GGUF — it loads on the default device (CLIPLoaderGGUF has no device input): no device is sent. */
  const teGguf = (mid: string) => { const opts = capModels?.[mid]?.te_options ?? []; const t = teId(mid); return !!(opts.find((o) => (t ? o.id === t : o.default))?.gguf) }
  const teDevice = (mid: string) => (teGguf(mid) || p.teDevice == null ? undefined : p.teDevice)
  const refsMax = (mid: string) => (flux(mid) ? capModels?.[mid]?.max_refs ?? 0 : paintCap(mid)?.held ? paintCap(mid)!.max_refs : 0)      // D152: ReferenceLatent is the FLUX.2 family's; D305: 2.1's own node
  const refineCap = (id: string) => caps?.refine?.models?.[id]                             // D305: what it refines at with nothing set
  const instructIds = Object.keys(caps?.instruct?.models ?? {})
  const instructModel = (p.instructModel && instructIds.includes(p.instructModel) ? p.instructModel : caps?.instruct?.default) ?? null   // D151: the build's edit-by-instruction models; D186: a card
  const instructCap = instructModel ? caps?.instruct?.models?.[instructModel] : undefined
  const changeMax = instructCap?.max_refs ?? 0                                             // D305: basis pictures beside the picture itself
  const instructHealth = instructModel ? caps?.instruct?.models?.[instructModel]?.health ?? 'missing' : 'missing'
  const apartIds = Object.keys(caps?.take_apart?.models ?? {})                            // D306: the models that take a picture apart into layers
  const apartModel = (p.apart.model_id && apartIds.includes(p.apart.model_id) ? p.apart.model_id : caps?.take_apart?.default) ?? null
  const apartHealth = apartModel ? caps?.take_apart?.models?.[apartModel]?.health ?? 'missing' : 'missing'
  return { apartIds, apartModel, apartHealth, contentAware, heroId, mode, inpaintIds, outpaintIds, i2iIds, upIds, inpaintModel, outpaintModel, refineModel, tiledIds, tiledModel, upscaleModel, kleinId, isHero, heroFor, outpaintId, teId, teGguf, teDevice, instructIds, instructModel, instructCap, changeMax, instructHealth, paintCap, refineCap, refsMax }
}

/** The candidate count an operation starts with when the tab switches to it (hero models are slow: 2). */
export const opCandidates = (c: Pick<AiCtx, 'p' | 'caps'>, op: AiOp): number => op === 'inpaint' || op === 'outpaint' || op === 'refine' ? (aiModels(c).heroFor(op) ? 2 : 4) : op === 'instruct' ? 2 : 1   // D151: ≈ 32 s a candidate

/** K1e (D210, G2): the declared fields a run sends only when the author set them — absent, the server runs the declared default. */
const set = <T,>(v: T | null | undefined) => (v == null ? undefined : v)
const segTuning = (p: AiPanelState) => ({ refine_iterations: set(p.selRefineIter), max_size: set(p.selMaxSize) })

/** AI Select with the panel's tool and prompt (D63 / D65): the subject matte by default, a prompted tool (text / points / box) where offered. */
export function selectPlan(c: AiCtx) {
  const { p, caps, aiPrompt } = c
  const subjectId = segmentTool('subject', caps), promptId = segmentTool('text', caps)
  const toolId = resolveModel(p.selModel, 'segment', (id) => !!caps?.tools[id]?.recipes.segment?.length, caps) || subjectId || ''
  const toolModes = caps?.tools[toolId]?.recipes.segment ?? []
  const sam = toolModes.some((m) => m !== 'subject')                                      // a prompted tool: text / points / box
  const pos = aiPrompt.points.filter((q) => q.label === 1).length
  const reason = !c.doc ? 'no document' : !toolId ? 'no AI Select model offered' : c.health(toolId) === 'missing' ? `weights missing: fetch ${toolId} in Models`
    : sam && p.selMode === 'text' && !p.selText.trim() ? 'type what to select in find' : sam && p.selMode === 'points' && !pos ? 'click the subject on the canvas (Alt-click excludes)'
    : sam && p.selMode === 'box' && !aiPrompt.box ? 'drag a box on the canvas' : null
  const recipe = (): DocumentRecipe => ({ kind: 'segment', model_id: toolId, mode: sam ? p.selMode : 'subject', text: p.selText, points: aiPrompt.points, box: aiPrompt.box,
    threshold: p.selThreshold, op: p.selOp, expand: p.selExpand, feather: p.selFeather, edge_refine: p.selRefine ? c.refineParams() : null, seeds: [0], ...segTuning(p), most: sam && p.selMode === 'text' ? set(p.selMost) : undefined }) as DocumentRecipe
  return { subjectId, promptId, toolId, toolModes, sam, reason, recipe }
}

/** "Select subject" (02 §8.1): the subject matte whatever the panel's prompt mode, joined with the panel's combine / expand / feather. */
export function subjectPlan(c: AiCtx) {
  const { p } = c
  const toolId = segmentTool('subject', c.caps) ?? ''
  const reason = !c.doc ? 'no document' : !toolId ? 'no subject matte offered' : c.health(toolId) === 'missing' ? `weights missing: fetch ${toolId} in Models` : null
  const recipe = (): DocumentRecipe => ({ kind: 'segment', model_id: toolId, mode: 'subject', text: '', points: [], box: null,
    threshold: p.selThreshold, op: p.selOp, expand: p.selExpand, feather: p.selFeather, edge_refine: p.selRefine ? c.refineParams() : null, seeds: [0], ...segTuning(p) }) as DocumentRecipe
  return { toolId, reason, recipe }
}

/** Why the operation cannot run now (the tab shows it under its buttons), or null. */
export function aiReason(c: AiCtx, op: AiOp): string | null {
  if (op === 'select') return selectPlan(c).reason
  const { p } = c
  const m = aiModels(c)
  return !c.doc ? 'no document' : op === 'inpaint' && !c.hasSel ? say('select the region to repaint first (M, L, W, Q or AI select)', 'mark the part to change first: Marquee, Lasso, Pick a thing or the quick mask')
    : op === 'refine' && p.refineSource === 'selection' && !c.hasSel ? 'no selection'
    : (op === 'refine' || op === 'upscale') && (op === 'refine' ? p.refineSource : p.upscaleSource) === 'active' && c.activeKind !== 'raster' ? 'the active layer is not a raster layer'
    : op === 'upscale' && !m.upscaleModel ? 'no upscaler offered' : op === 'upscale' && c.health(m.upscaleModel) === 'missing' ? `weights missing: fetch ${m.upscaleModel} in Models`
    : op === 'outpaint' && !Object.values(p.pad).some((v) => v > 0) ? 'set at least one side'
    : op === 'instruct' && !m.instructModel ? 'no edit-by-instruction model in this build'                                              // D151
    : op === 'instruct' && m.instructHealth === 'missing' ? `weights missing: fetch ${m.instructModel} in Models`
    : op === 'instruct' && p.instructSource === 'active' && c.activeKind !== 'raster' ? 'the active layer is not a raster layer'
    : op === 'instruct' && p.instructSource === 'selection' && !c.hasSel ? 'select the part to change'                             // D305
    : op === 'instruct' && !p.prompt.trim() ? 'say what to change'
    : op === 'apart' && !m.apartModel ? 'no model that takes a picture apart in this build'                                             // D306
    : op === 'apart' && m.apartHealth === 'missing' ? `weights missing: fetch ${m.apartModel} in Models`
    : op === 'apart' && p.apart.source === 'active' && c.activeKind !== 'raster' ? 'the active layer has no picture of its own' : null
}

/** The seeds of one run: `candidates` of them, random or counting up from the fixed seed. */
export function aiSeeds(p: AiPanelState, random: () => number = Math.random): number[] {
  const n = Math.max(1, Math.min(4, p.candidates))
  return Array.from({ length: n }, (_, i) => (p.seedMode === 'random' ? Math.floor(random() * 2 ** 31) : p.seed + i))
}

/** proto05 2e (D295): who the words of a change name — the new version's cast says so while a picture is open there; today's loom2 names nobody. */
export const aiNames: { of: ((words: string) => { group_id: string; name: string }[]) | null } = { of: null }

/** The recipe a run sends — the same object the tab's preview plans (D64). */
export function aiRecipe(c: AiCtx, op: DocOp, seeds: number[] = aiSeeds(c.p)): DocumentRecipe {
  if (op === 'select') return selectPlan(c).recipe()
  const { p, activeId } = c
  const m = aiModels(c)
  const base = { seeds, prompt_text: p.prompt }
  const deck = (mid: string) => (m.refsMax(mid) > 0 && p.refs.length ? { refs: p.refs.map((r) => ({ asset_id: r.asset_id, note: r.note ?? null })), ref_max_px: p.refMaxPx } : {})   // D152
  const named = () => { const mentions = aiNames.of?.(p.prompt) ?? []; return mentions.length ? { mentions } : {} }
  const lora = (l: AiPanelState['inpaintLoras']) => (l.length ? { loras: l } : {})                     // K1e: the AI tab's LoRA slots
  const paint = (mid: string) => {                                                                     // D305: what is not set is left to the server; the rest counts only where a control model holds what stands around
    const { steps, guidance, turbo, turbo_strength, ...rest } = p.paint, cap = m.paintCap(mid)
    const mine = { steps, guidance, ...(cap?.held ? { ...rest, ...(cap.turbo_steps && turbo ? { turbo, turbo_strength } : {}) } : {}) }
    return Object.fromEntries(Object.entries(mine).filter(([, v]) => v != null && v !== ''))
  }
  if (op === 'inpaint') return { kind: 'inpaint', mode: m.mode, model_id: m.inpaintModel, te_id: m.teId(m.inpaintModel), te_device: m.teDevice(m.inpaintModel), max_pixels: set(p.inpaintMaxPx), ...(m.mode === 'quick_remove' ? {} : { ...lora(p.inpaintLoras), ...paint(m.inpaintModel) }), margin_pct: p.margin, min_size: p.minSize, feather: p.feather, expand: p.expand, blend: p.blend, prompt_mode: p.promptMode, prefill: m.mode === 'remove' && p.prefill && m.contentAware, ...(m.mode === 'remove' || m.mode === 'quick_remove' ? {} : { ...deck(m.inpaintModel), ...named() }), ...base } as DocumentRecipe   // D186: the card's model (the hero picked is Fill Hero)
  if (op === 'outpaint') return { kind: 'inpaint', mode: 'outpaint', model_id: m.outpaintId, te_id: m.teId(m.outpaintId), te_device: m.teDevice(m.outpaintId), max_pixels: set(p.inpaintMaxPx), ...lora(p.inpaintLoras), ...paint(m.outpaintId), outpaint: p.pad, feather: p.feather, prompt_mode: p.promptMode, ...deck(m.outpaintId), ...base } as DocumentRecipe
  if (op === 'refine') {                                                                                                                  // D305: what is not set is left to the server
    const { turbo, turbo_strength, ...rest } = p.refining
    const mine = { ...rest, ...(m.refineCap(m.refineModel)?.turbo_steps && turbo ? { turbo, turbo_strength } : {}) }
    return { kind: 'i2i', model_id: m.refineModel, te_id: m.teId(m.refineModel), te_device: m.teDevice(m.refineModel), steps: set(p.refineSteps), ...lora(p.refineLoras), source: p.refineSource, layer_id: activeId, strength: p.strength, margin_pct: p.margin, feather: p.feather, match_colour: p.matchColour,
      ...Object.fromEntries(Object.entries(mine).filter(([, v]) => v != null && v !== '')), ...deck(m.refineModel), ...base } as DocumentRecipe
  }
  if (op === 'instruct') {                                                                                                                // D151; D305: what is not set is left to the server
    const { turbo, turbo_strength, margin_pct, feather, ...rest } = p.change, part = p.instructSource === 'selection'
    const mine = { ...rest, ...(m.instructCap?.turbo && turbo ? { turbo, turbo_strength } : {}), ...(part ? { margin_pct, feather } : {}) }
    return { kind: 'instruct', model_id: m.instructModel ?? '', source: p.instructSource, layer_id: activeId, max_pixels: set(p.instructMaxPx), te_device: set(p.teDevice), ...lora(p.changeLoras),
      ...Object.fromEntries(Object.entries(mine).filter(([, v]) => v != null && v !== '')),
      ...(m.changeMax > 0 && p.refs.length ? { refs: p.refs.map((r) => ({ asset_id: r.asset_id, note: r.note ?? null })), ref_max_px: p.refMaxPx } : {}), ...(m.changeMax > 0 ? named() : {}), ...base } as DocumentRecipe
  }
  if (op === 'apart') {                                                                                                                   // D306: what is not set is left to the server
    const { model_id: _m, source, ...rest } = p.apart
    return { kind: 'take_apart', model_id: m.apartModel ?? '', source, layer_id: activeId, seeds, ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v != null && v !== '')) } as DocumentRecipe
  }
  return { kind: 'upscale', model_id: m.upscaleModel, source: p.upscaleSource, layer_id: activeId, as_layer: p.asLayer, seeds: p.refineTiled ? seeds.slice(0, 1) : [0],
    refine: p.refineTiled, refine_model_id: m.tiledModel, te_id: p.refineTiled ? m.teId(m.tiledModel) : undefined,
    te_device: p.refineTiled ? m.teDevice(m.tiledModel) : undefined, steps: p.refineTiled ? set(p.upscaleSteps) : undefined, strength: p.tiledStrength, tile: p.tile, overlap: p.overlap, prompt_text: p.prompt } as DocumentRecipe
}

/** An AI layer's recipe made runnable again with a new seed (Properties › AI recipe › Re-run): the per-run fields are dropped. */
export function rerunRecipe(recipe: Record<string, unknown>, seed: number): DocumentRecipe {
  const r = { ...recipe }
  delete r.seed; delete r.job_id; delete r.batch_id; delete r.region; delete r.document_id
  return { ...r, seeds: [seed] } as unknown as DocumentRecipe
}
