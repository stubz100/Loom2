// D90 (02 §9): Edit's AI runs as commands — the reasons the AI tab shows, the recipes it sends, and the `edit.ai.*` commands' `when`s
// mirroring those reasons (Ctrl+K, the keyboard map and the canvas menu never start a run the tab would refuse). Also the canvas
// menu's AI ▸ group, Merge visible and the dev-only flatten check (01 §11.6).
import { beforeEach, describe, expect, it } from 'vitest'
import type { Capabilities } from '../../api/types'
import { command, isEnabled, type MenuItem } from '../../frame/commands'
import { useSession } from '../../store/session'
import { AI_DEFAULT, CHANGE_DEFAULT, PAINT_DEFAULT, REFINE_DEFAULT, useAiPanel, type AiOp, type AiPanelState, type DocOp } from './aiPanelStore'
import { aiModels, aiReason, aiRecipe, aiSeeds, opCandidates, rerunRecipe, selectPlan, subjectPlan, type AiCtx } from './aiRecipes'
import { aiCtx, canvasMenu, layerMenu, MORE_TOOLS, TOOLS } from './editCommands'
import { useEditor, type DocumentStack, type Node } from './editorStore'

const CAPS = {
  models: {
    klein: { order: 0, label: 'Klein 4B', family: 'klein', recipes: { inpaint: ['fill', 'fill_match', 'remove', 'outpaint'], i2i: true }, tiled_refine: true, max_refs: 4 },
    hero: { order: 1, label: 'Hero', family: 'flux2', recipes: { inpaint: ['fill', 'outpaint'], inpaint_hero: true, i2i: true }, tiled_refine: true, max_refs: 10 },
    zimage: { order: 2, label: 'Z-Image', family: 'zimage', recipes: { i2i: true }, tiled_refine: false, max_refs: 0 },
  },
  tools: {
    matte: { order: 0, label: 'Subject', recipes: { segment: ['subject'] } },
    sam: { order: 1, label: 'SAM 3', recipes: { segment: ['text', 'points', 'box'] } },
    up: { order: 2, label: 'Upscaler', recipes: { upscale_factor: 4 } },
  },
  defaults: { inpaint: 'klein', i2i: 'klein', upscale: 'up', segment: 'matte' },
  content_aware: { available: false },
} as unknown as Capabilities

const OPS: AiOp[] = ['select', 'inpaint', 'refine', 'upscale', 'outpaint', 'angle']
const ctx = (over: Partial<AiCtx> = {}, p: Partial<AiPanelState> = {}): AiCtx => ({
  p: { ...AI_DEFAULT, ...p }, caps: CAPS, health: () => 'ok', doc: { w: 256, h: 256 }, hasSel: false, activeId: 'a', activeKind: 'raster',
  aiPrompt: { points: [], box: null }, refineParams: () => ({ radius: 2 }), ...over,
})

describe('aiReason: why the AI tab refuses a run', () => {
  it('says "no document" for every operation without one', () => {
    for (const op of OPS) expect(aiReason(ctx({ doc: null }), op)).toBe('no document')
  })
  it('inpaint needs a selection; refine on the selection too; outpaint a side', () => {
    expect(aiReason(ctx(), 'inpaint')).toMatch(/^select the region/)
    expect(aiReason(ctx({ hasSel: true }), 'inpaint')).toBeNull()
    expect(aiReason(ctx({}, { refineSource: 'selection' }), 'refine')).toBe('no selection')
    expect(aiReason(ctx(), 'refine')).toBeNull()
    expect(aiReason(ctx({}, { pad: { left: 0, top: 0, right: 0, bottom: 0 } }), 'outpaint')).toBe('set at least one side')
    expect(aiReason(ctx(), 'outpaint')).toBeNull()
  })
  it('refine / upscale on the active layer need a raster layer; upscale needs its weights', () => {
    expect(aiReason(ctx({ activeKind: 'group' }, { refineSource: 'active' }), 'refine')).toBe('the active layer is not a raster layer')
    expect(aiReason(ctx({ activeKind: 'adjustment' }, { upscaleSource: 'active' }), 'upscale')).toBe('the active layer is not a raster layer')
    expect(aiReason(ctx({ health: (id) => (id === 'up' ? 'missing' : 'ok') }), 'upscale')).toBe('weights missing: fetch up in Models')
    expect(aiReason(ctx({ caps: { ...CAPS, tools: {}, defaults: {} } as unknown as Capabilities }), 'upscale')).toBe('no upscaler offered')
  })
  it('select follows the panel\'s tool and prompt mode', () => {
    expect(aiReason(ctx(), 'select')).toBeNull()                                         // the subject matte needs nothing
    expect(aiReason(ctx({}, { selModel: 'sam', selMode: 'text', selText: ' ' }), 'select')).toBe('type what to select in find')
    expect(aiReason(ctx({}, { selModel: 'sam', selMode: 'points' }), 'select')).toMatch(/^click the subject/)
    expect(aiReason(ctx({ aiPrompt: { points: [{ x: 1, y: 2, label: 1 }], box: null } }, { selModel: 'sam', selMode: 'points' }), 'select')).toBeNull()
    expect(aiReason(ctx({}, { selModel: 'sam', selMode: 'box' }), 'select')).toBe('drag a box on the canvas')
    expect(aiReason(ctx({ health: () => 'missing' }), 'select')).toBe('weights missing: fetch matte in Models')
  })
})

describe('the recipes a run sends', () => {
  it('inpaint: the variant\'s inpaint model, one seed per candidate; the hero model picked on the card (D186: Fill Hero) halves the count', () => {
    const r = aiRecipe(ctx({ hasSel: true }, { candidates: 3, seedMode: 'fixed', seed: 7, prompt: 'a lamp' }), 'inpaint') as unknown as Record<string, unknown>
    expect(r).toMatchObject({ kind: 'inpaint', mode: 'fill', model_id: 'klein', seeds: [7, 8, 9], prompt_text: 'a lamp', prefill: false })
    expect(aiRecipe(ctx({ hasSel: true }, { inpaintModel: 'hero' }), 'inpaint')).toMatchObject({ mode: 'fill', model_id: 'hero' })
    expect(opCandidates(ctx({}, { inpaintModel: 'hero' }), 'inpaint')).toBe(2)
    expect(opCandidates(ctx(), 'inpaint')).toBe(4)
    expect(opCandidates(ctx(), 'upscale')).toBe(1)
    expect(aiModels(ctx()).inpaintIds).toEqual(['klein', 'hero'])                            // the FLUX.2 family's models that run the mode, the default first
    expect(aiModels(ctx({}, { inpaintModel: 'zimage' })).inpaintModel).toBe('klein')          // a model that cannot fill falls back to the default
  })
  it('outpaint uses the hero model only when picked on its card; refine and upscale carry the active layer', () => {
    expect(aiRecipe(ctx({}, { outpaintModel: 'hero' }), 'outpaint')).toMatchObject({ kind: 'inpaint', mode: 'outpaint', model_id: 'hero' })
    expect(aiRecipe(ctx(), 'outpaint')).toMatchObject({ model_id: 'klein' })
    expect(aiRecipe(ctx({}, { refineSource: 'active' }), 'refine')).toMatchObject({ kind: 'i2i', model_id: 'klein', source: 'active', layer_id: 'a' })
    expect(aiRecipe(ctx(), 'upscale')).toMatchObject({ kind: 'upscale', model_id: 'up', seeds: [0], refine: false })
  })
  it('select: the panel\'s tool; Select subject: the matte whatever the panel\'s mode', () => {
    const c = ctx({}, { selModel: 'sam', selMode: 'text', selText: 'the crates', selRefine: true })
    expect(selectPlan(c).recipe()).toMatchObject({ kind: 'segment', model_id: 'sam', mode: 'text', text: 'the crates', edge_refine: { radius: 2 } })
    expect(subjectPlan(c).recipe()).toMatchObject({ kind: 'segment', model_id: 'matte', mode: 'subject', text: '', points: [] })
    expect(subjectPlan(ctx({ caps: { ...CAPS, tools: {} } as unknown as Capabilities })).reason).toBe('no subject matte offered')
  })
  it('seeds count up from a fixed seed, at most 4; a re-run drops the per-run fields', () => {
    expect(aiSeeds({ ...AI_DEFAULT, candidates: 9, seedMode: 'fixed', seed: 3 })).toEqual([3, 4, 5, 6])
    expect(aiSeeds({ ...AI_DEFAULT, candidates: 2, seedMode: 'random' }, () => 0.5)).toEqual([2 ** 30, 2 ** 30])
    expect(rerunRecipe({ kind: 'inpaint', seed: 1, job_id: 'j', batch_id: 'b', region: [0, 0, 1, 1], document_id: 'd', prompt_text: 'x' }, 42)).toEqual({ kind: 'inpaint', prompt_text: 'x', seeds: [42] })
  })
})

// ---- the commands, against the real stores ----------------------------------------------------------------------------------------
const raster = (id: string, extra: Partial<Node> = {}): Node => ({ kind: 'raster', id, name: id, opacity: 1, blend: 'normal', visible: true, locked: false, clip: false, mask: null, x: 0, y: 0, w: 64, h: 64, ...extra })
const stack = (layers: Node[]): DocumentStack => ({ schema_version: 1, id: 'doc_1', name: 'Doc', w: 256, h: 256, background: 'transparent', source_asset_id: null,
  created_at: '2026-10-16T08:00:00', saved_at: null, revision: 1, layers, has_selection: false, meta: {} }) as unknown as DocumentStack
const items = (m: MenuItem[]): MenuItem[] => m.flatMap((x) => ('items' in x ? [x, ...items(x.items)] : [x]))
const cmds = (m: MenuItem[]) => items(m).filter((x): x is { cmd: string } => 'cmd' in x).map((x) => x.cmd)

describe('edit.ai.* commands mirror the AI tab (D32, D90)', () => {
  beforeEach(() => {
    useSession.setState({ capabilities: CAPS, models: [] })
    useEditor.setState({ doc: null, selection: null, activeId: null, transform: null, candidates: null, tool: 'brush', lassoPoly: null, aiPrompt: { points: [], box: null } })
    useAiPanel.setState({ ...AI_DEFAULT })
  })

  it('each run command is enabled exactly when the tab would run it, in every state', () => {
    const states: [string, () => void][] = [
      ['no document', () => undefined],
      ['a document', () => useEditor.setState({ doc: stack([raster('a')]), activeId: 'a' })],
      ['a selection', () => useEditor.setState({ selection: {} as never })],
      ['weights fetched', () => useSession.setState({ models: [{ id: 'matte', health: 'ok' }, { id: 'up', health: 'ok' }] as never })],
      ['refine on the selection, no sides', () => { useEditor.setState({ selection: null }); useAiPanel.setState({ refineSource: 'selection', pad: { left: 0, top: 0, right: 0, bottom: 0 } }) }],
      ['SAM 3 points without a point', () => useAiPanel.setState({ selModel: 'sam', selMode: 'points' })],
    ]
    for (const [what, apply] of states) {
      apply()
      for (const op of OPS) expect(isEnabled(command(`edit.ai.${op}`)!), `${what}: edit.ai.${op}`).toBe(!aiReason(aiCtx(), op))
      useAiPanel.setState({ op: 'inpaint' }); expect(isEnabled(command('edit.ai.stage')!), `${what}: stage`).toBe(!aiReason(aiCtx(), 'inpaint'))
      expect(isEnabled(command('edit.ai.subject')!), `${what}: subject`).toBe(!subjectPlan(aiCtx()).reason)
    }
  })

  it('every AI command has a mouse home and the canvas menu carries AI ▸ beside the selection', () => {
    for (const id of ['edit.ai.select', 'edit.ai.inpaint', 'edit.ai.refine', 'edit.ai.upscale', 'edit.ai.outpaint', 'edit.ai.stage', 'edit.ai.subject', 'edit.ai.rerun', 'edit.ai.copyRecipe'])
      expect(command(id)?.placement.length, id).toBeGreaterThan(0)
    useEditor.setState({ doc: stack([raster('a')]), activeId: 'a' })
    const menu = canvasMenu()
    const ai = menu.find((x) => 'items' in x && x.label === 'AI') as { items: MenuItem[] } | undefined
    expect(ai && cmds(ai.items)).toEqual(['edit.ai.subject', 'edit.ai.show.inpaint', 'edit.ai.show.refine', 'edit.ai.show.upscale', 'edit.ai.show.outpaint', 'edit.ai.show.instruct', 'edit.ai.show.angle', 'edit.ai.show.apart'])   // D151, D314, D306
    expect(isEnabled(command('edit.ai.show.inpaint')!)).toBe(false)                           // "Inpaint the selection…" needs one
    useEditor.setState({ selection: {} as never })
    expect(isEnabled(command('edit.ai.show.inpaint')!)).toBe(true)
    command('edit.ai.show.refine')!.run()
    expect(useAiPanel.getState()).toMatchObject({ op: 'refine', candidates: 4 })
  })

  it('the re-run and copy-recipe commands follow the active layer\'s recipe, also in the layer menu', () => {
    useEditor.setState({ doc: stack([raster('a'), raster('b', { recipe: { kind: 'inpaint', seed: 3 } })]), activeId: 'a' })
    expect(isEnabled(command('edit.ai.rerun')!)).toBe(false)
    expect(cmds(layerMenu())).not.toContain('edit.ai.rerun')
    useEditor.setState({ activeId: 'b' })
    expect(isEnabled(command('edit.ai.rerun')!)).toBe(true)
    expect(cmds(layerMenu())).toEqual(expect.arrayContaining(['edit.ai.rerun', 'edit.ai.copyRecipe', 'edit.layer.mergeVisible']))
  })
})

describe('the first screen and the developer items (D90 02 §10, 01 §11.6)', () => {
  it('Magic wand, Spot healing and Eyedropper sit behind More tools; every tool stays in Tool ▸ with its key', () => {
    expect(TOOLS.filter(([t]) => !MORE_TOOLS.includes(t)).map(([, l]) => l)).toEqual(['Move', 'Marquee', 'Lasso', 'Quick selection', 'AI select', 'Brush', 'Eraser', 'Fill / gradient', 'Text', 'Crop / canvas', 'Hand', 'Zoom'])
    useEditor.setState({ doc: stack([raster('a')]), activeId: 'a' })
    const tool = canvasMenu().find((x) => 'items' in x && x.label === 'Tool') as { items: MenuItem[] }
    expect(cmds(tool.items)).toHaveLength(TOOLS.length)
    expect(command('edit.tool.wand')?.keys).toBe('W')
  })
  it('Compare with the exact flatten is a dev-build command, not in the Document menu', () => {
    useEditor.setState({ doc: stack([raster('a')]), activeId: 'a' })
    expect(cmds(canvasMenu())).not.toContain('edit.compare')
    expect(command('edit.compare')?.placement).toEqual(['inspector'])                       // Vitest runs as a dev build
  })
  it('Merge visible needs two visible layers and merges pixel layers only', () => {
    const toasts: string[] = []
    useSession.setState({ toast: ((t: string) => { toasts.push(t) }) as never })
    useEditor.setState({ doc: stack([raster('a'), raster('b', { visible: false })]), activeId: 'a' })
    expect(isEnabled(command('edit.layer.mergeVisible')!)).toBe(false)
    useEditor.setState({ doc: stack([raster('a'), { ...raster('g'), kind: 'group', children: [] } as Node]) })
    expect(isEnabled(command('edit.layer.mergeVisible')!)).toBe(true)
    command('edit.layer.mergeVisible')!.run()
    expect(toasts[0]).toMatch(/^Merge visible merges pixel layers only/)
  })
})

describe('Instruct (D151): an edit by instruction', () => {
  const model = { label: 'Qwen', short: 'Qwen', health: 'present', missing: [], seconds: 32, vram_gb: 15, approx_gb: 20 }
  const withModel = { ...CAPS, instruct: { models: { 'qwen-edit-x': model }, default: 'qwen-edit-x' } } as unknown as Capabilities
  const noModel = { ...CAPS, instruct: { models: {}, default: null } } as unknown as Capabilities
  const missing = { ...CAPS, instruct: { models: { 'qwen-edit-x': { ...model, health: 'missing', missing: ['a.safetensors'] } }, default: 'qwen-edit-x' } } as unknown as Capabilities
  it('needs a document, a model with its weights, an instruction, and a raster layer when it edits the active one', () => {
    expect(aiReason(ctx({ caps: withModel, doc: null }, { prompt: 'make it dusk' }), 'instruct')).toBe('no document')
    expect(aiReason(ctx({ caps: noModel }, { prompt: 'make it dusk' }), 'instruct')).toBe('no edit-by-instruction model in this build')
    expect(aiReason(ctx({ caps: missing }, { prompt: 'make it dusk' }), 'instruct')).toMatch(/weights missing/)
    expect(aiReason(ctx({ caps: withModel }, { prompt: '  ' }), 'instruct')).toBe('say what to change')
    expect(aiReason(ctx({ caps: withModel, activeKind: 'group' }, { prompt: 'make it dusk', instructSource: 'active' }), 'instruct')).toBe('the active layer is not a raster layer')
    expect(aiReason(ctx({ caps: withModel }, { prompt: 'make it dusk' }), 'instruct')).toBeNull()
  })
  it('sends the kind with the model, what it edits and the instruction; two candidates by default', () => {
    const c = ctx({ caps: withModel, activeId: 'lyr_1' }, { prompt: 'snow on the street', instructSource: 'active', seedMode: 'fixed', seed: 5, candidates: 2 })
    expect(aiRecipe(c, 'instruct')).toEqual({ kind: 'instruct', model_id: 'qwen-edit-x', source: 'active', layer_id: 'lyr_1', seeds: [5, 6], prompt_text: 'snow on the street' })
    expect(opCandidates(c, 'instruct')).toBe(2)
  })
  it('D305: sends what was set and what the model takes, nothing else', () => {
    const big = { ...model, max_refs: 9, turbo: true, turbo_steps: 8, steps: 25 }
    const two = { ...CAPS, instruct: { models: { 'qwen-edit-x': { ...model, max_refs: 0, turbo: false }, 'qwen-21-x': big }, default: 'qwen-edit-x' } } as unknown as Capabilities
    const change = { ...CHANGE_DEFAULT, turbo: true, turbo_strength: 0.8, steps: 12, feather: 4, negative: 'fog' }
    const p = { prompt: 'dusk', refs: [{ asset_id: 'a', note: 'a lamp' }], refMaxPx: 768, change, seedMode: 'fixed' as const, seed: 5, candidates: 1 }
    const base = { kind: 'instruct', layer_id: 'a', seeds: [5], prompt_text: 'dusk', steps: 12, negative: 'fog' }
    expect(aiRecipe(ctx({ caps: two }, p), 'instruct')).toEqual({ ...base, model_id: 'qwen-edit-x', source: 'visible' })      // no basis pictures, no fast LoRA
    const asked = { ...p, instructModel: 'qwen-21-x', instructSource: 'selection' as const }
    expect(aiRecipe(ctx({ caps: two }, asked), 'instruct')).toEqual({ ...base, model_id: 'qwen-21-x', source: 'selection', turbo: true, turbo_strength: 0.8, feather: 4, refs: [{ asset_id: 'a', note: 'a lamp' }], ref_max_px: 768 })
    expect(aiReason(ctx({ caps: two, hasSel: false }, asked), 'instruct')).toBe('select the part to change')
    expect(aiReason(ctx({ caps: two, hasSel: true }, asked), 'instruct')).toBeNull()
  })

  it('D305: a marked part is painted at what was set; what only a control model knows goes to a model that has one', () => {
    const own = { steps: 4, guidance: 1 }, caps = { ...CAPS, models: { ...CAPS.models, 'qwen-21-x': { ...CAPS.models.klein, family: 'qwen21', order: 9, recipes: { inpaint: ['fill', 'outpaint'] } } },
      inpaint: { models: { klein: { held: false, max_refs: 4, modes: { fill: own } }, 'qwen-21-x': { held: true, turbo_steps: 8, max_refs: 9, modes: { fill: { ...own, steps: 25 } } } } } } as unknown as Capabilities
    const p = { prompt: 'a clock', paint: { ...PAINT_DEFAULT, steps: 12, guidance: 2, hold: 0.7, turbo: true, negative: 'fog' }, refs: [{ asset_id: 'a' }], seedMode: 'fixed' as const, seed: 5, candidates: 1 }
    const plain = aiRecipe(ctx({ caps, hasSel: true }, { ...p, inpaintModel: 'klein' }), 'inpaint')
    expect(plain).toMatchObject({ model_id: 'klein', steps: 12, guidance: 2 }); expect(plain).not.toHaveProperty('hold'); expect(plain).not.toHaveProperty('turbo')
    expect(aiModels({ caps, p: ctx().p }).inpaintIds).toContain('qwen-21-x')
    expect(aiRecipe(ctx({ caps, hasSel: true }, { ...p, inpaintModel: 'qwen-21-x' }), 'inpaint')).toMatchObject({ model_id: 'qwen-21-x', steps: 12, hold: 0.7, turbo: true, negative: 'fog', refs: [{ asset_id: 'a', note: null }] })
    expect(aiRecipe(ctx({ caps }, { prompt: 'x' }), 'inpaint')).not.toHaveProperty('steps')                              // nothing set, nothing sent
  })

  it('D305: a refine runs at what was set; the fast LoRA goes only to a model that has one to switch', () => {
    const at = { steps: 20, guidance: 4, sampler: 'euler', scheduler: 'simple' }
    const caps = { ...CAPS, refine: { models: { klein: { ...at, negative: 'blurry' }, zimage: { ...at, turbo_steps: 8 } } } } as unknown as Capabilities
    const p = { refining: { ...REFINE_DEFAULT, guidance: 2.5, negative: 'fog', sampler: 'dpmpp_2m', turbo: true, turbo_strength: 0.7 }, seedMode: 'fixed' as const, seed: 5, candidates: 1 }
    const plain = aiRecipe(ctx({ caps }, { ...p, refineModel: 'klein' }), 'refine')
    expect(plain).toMatchObject({ kind: 'i2i', model_id: 'klein', guidance: 2.5, negative: 'fog', sampler: 'dpmpp_2m' }); expect(plain).not.toHaveProperty('turbo'); expect(plain).not.toHaveProperty('scheduler')
    expect(aiRecipe(ctx({ caps }, { ...p, refineModel: 'zimage' }), 'refine')).toMatchObject({ turbo: true, turbo_strength: 0.7 })
    for (const k of ['guidance', 'negative', 'turbo', 'sampler']) expect(aiRecipe(ctx({ caps }), 'refine')).not.toHaveProperty(k)
  })
})

describe('the reference deck (D152)', () => {
  it('rides inpaint, outpaint and refine where the model takes references, with the downscale; not Remove, not a family without ReferenceLatent', () => {
    const refs = [{ asset_id: 'ast_hero', note: 'the hero' }, { asset_id: 'ast_coat' }]
    const want = { refs: [{ asset_id: 'ast_hero', note: 'the hero' }, { asset_id: 'ast_coat', note: null }], ref_max_px: 768 }
    expect(aiRecipe(ctx({ hasSel: true }, { refs, refMaxPx: 768, seedMode: 'fixed', seed: 1, candidates: 1 }), 'inpaint')).toMatchObject(want)
    expect(aiRecipe(ctx({}, { refs, refMaxPx: 768, mode: 'remove', seedMode: 'fixed', seed: 1, candidates: 1 }), 'inpaint')).not.toHaveProperty('refs')
    expect(aiRecipe(ctx({}, { refs, pad: { left: 0, top: 0, right: 128, bottom: 0 }, seedMode: 'fixed', seed: 1, candidates: 1 }), 'outpaint')).toMatchObject({ refs: want.refs })
    expect(aiRecipe(ctx({}, { refs, refineModel: 'klein', seedMode: 'fixed', seed: 1, candidates: 1 }), 'refine')).toMatchObject({ refs: want.refs })
    expect(aiRecipe(ctx({}, { refs, refineModel: 'zimage', seedMode: 'fixed', seed: 1, candidates: 1 }), 'refine')).not.toHaveProperty('refs')
    expect(aiRecipe(ctx({ hasSel: true }, { seedMode: 'fixed', seed: 1, candidates: 1 }), 'inpaint')).not.toHaveProperty('refs')
  })
  it('the store adds in order without doubles, moves, removes and clears; the command follows the deck', () => {
    useAiPanel.setState({ refs: [] })
    useAiPanel.getState().addRefs(['a', 'b', 'a'])
    useAiPanel.getState().addRefs(['b', 'c'])
    expect(useAiPanel.getState().refs.map((r) => r.asset_id)).toEqual(['a', 'b', 'c'])
    useAiPanel.getState().moveRef(2, 0)
    expect(useAiPanel.getState().refs.map((r) => r.asset_id)).toEqual(['c', 'a', 'b'])
    useAiPanel.getState().setRefNote('a', 'the hero')
    useAiPanel.getState().removeRef('b')
    expect(useAiPanel.getState().refs).toEqual([{ asset_id: 'c' }, { asset_id: 'a', note: 'the hero' }])
    expect(isEnabled(command('edit.ai.clearRefs')!)).toBe(true)
    useAiPanel.getState().clearRefs()
    expect(useAiPanel.getState().refs).toEqual([])
    expect(isEnabled(command('edit.ai.clearRefs')!)).toBe(false)
  })
})

describe('Take apart (D306): a picture into layers', () => {
  const model = { label: 'Layered', short: 'Layered', health: 'verified', missing: [], approx_gb: 50, seconds: 150 }
  const caps = { ...CAPS, take_apart: { models: { layered: model, other: model }, default: 'layered' } } as unknown as Capabilities
  const gone = { ...CAPS, take_apart: { models: { layered: { ...model, health: 'missing' } }, default: 'layered' } } as unknown as Capabilities
  it('needs a picture and a model with its files, no words; the active layer must hold a picture', () => {
    expect(aiReason(ctx({ caps, doc: null }), 'apart')).toBe('no document')
    expect(aiReason(ctx(), 'apart')).toBe('no model that takes a picture apart in this build')
    expect(aiReason(ctx({ caps: gone }), 'apart')).toBe('weights missing: fetch layered in Models')
    expect(aiReason(ctx({ caps }), 'apart')).toBeNull()
    expect(aiReason(ctx({ caps, activeKind: 'group' }, { apart: { ...AI_DEFAULT.apart, source: 'active' } }), 'apart')).toMatch(/no picture of its own/)
  })
  it('sends what was set and nothing else; words typed for another change stay out', () => {
    expect(aiRecipe(ctx({ caps }, { prompt: 'a red coat' }), 'apart', [7])).toEqual({ kind: 'take_apart', model_id: 'layered', source: 'visible', layer_id: 'a', seeds: [7] })
    const apart = { ...AI_DEFAULT.apart, model_id: 'other', source: 'active' as const, parts: 3, size: 1280, keep_place: false, edge: 0, prompt_text: 'a man at a counter', steps: 30, cfg: 4, sampler: 'euler' }
    expect(aiRecipe(ctx({ caps }, { apart }), 'apart', [1, 2])).toEqual({ kind: 'take_apart', model_id: 'other', source: 'active', layer_id: 'a', seeds: [1, 2], parts: 3, size: 1280, keep_place: false, edge: 0, prompt_text: 'a man at a counter',
      steps: 30, cfg: 4, sampler: 'euler' })
    expect(opCandidates(ctx({ caps }), 'apart')).toBe(1)
  })
})

describe('K1e: the fields the AI tab owed, sent only when the author set them', () => {
  it('sends nothing new by default — the server runs the declared defaults', () => {
    const json = (op: DocOp, p: Partial<AiPanelState> = {}) => JSON.parse(JSON.stringify(aiRecipe(ctx({ hasSel: true }, p), op))) as Record<string, unknown>
    for (const op of ['inpaint', 'outpaint', 'refine', 'upscale', 'instruct'] as DocOp[]) {
      const r = json(op, { pad: { left: 0, top: 0, right: 64, bottom: 0 }, refineTiled: true })
      for (const k of ['te_device', 'steps', 'loras', 'max_pixels']) expect(r[k], `${op}.${k}`).toBeUndefined()
    }
    const s = JSON.parse(JSON.stringify(selectPlan(ctx()).recipe())) as Record<string, unknown>
    expect([s.refine_iterations, s.max_size]).toEqual([undefined, undefined])
  })

  it('sends each when set', () => {
    const lora = [{ model_id: 'my-lora', strength: 0.8 }]
    const inp = aiRecipe(ctx({ hasSel: true }, { teDevice: 'cpu', inpaintMaxPx: 2_097_152, inpaintLoras: lora }), 'inpaint') as unknown as Record<string, unknown>
    expect([inp.te_device, inp.max_pixels, inp.loras]).toEqual(['cpu', 2_097_152, lora])
    const ref = aiRecipe(ctx({}, { refineSteps: 12, refineLoras: lora }), 'refine') as unknown as Record<string, unknown>
    expect([ref.steps, ref.loras]).toEqual([12, lora])
    const up = aiRecipe(ctx({}, { refineTiled: true, upscaleSteps: 6, teDevice: 'cpu' }), 'upscale') as unknown as Record<string, unknown>
    expect([up.steps, up.te_device]).toEqual([6, 'cpu'])
    const upPlain = JSON.parse(JSON.stringify(aiRecipe(ctx({}, { refineTiled: false, upscaleSteps: 6 }), 'upscale'))) as Record<string, unknown>
    expect(upPlain.steps).toBeUndefined()                                                               // no detailed pass: no steps
    const ins = aiRecipe(ctx({}, { instructMaxPx: 524_288, prompt: 'dusk' }), 'instruct') as unknown as Record<string, unknown>
    expect(ins.max_pixels).toBe(524_288)
    const seg = selectPlan(ctx({}, { selRefineIter: 4, selMaxSize: 2048 })).recipe() as unknown as Record<string, unknown>
    expect([seg.refine_iterations, seg.max_size]).toEqual([4, 2048])
    const words = (mode: 'text' | 'points') => (selectPlan(ctx({}, { selModel: 'sam', selMode: mode, selText: 'chair', selMost: 8 })).recipe() as unknown as { most?: number }).most
    expect([words('text'), words('points')]).toEqual([8, undefined])                                     // how many: by words alone
    const ca = { ...CAPS, content_aware: { available: true } } as unknown as Capabilities                 // Quick remove exists only with the content-aware tool
    expect(aiRecipe(ctx({ hasSel: true, caps: ca }, { mode: 'quick_remove', inpaintLoras: lora }), 'inpaint')).not.toHaveProperty('loras')   // no model: no LoRA
  })
})

describe('K1f (T8): no device for a GGUF encoder', () => {
  it('sends the encoder device only where the encoder in use can move', () => {
    const withTe = (gguf: boolean) => ({ ...CAPS, models: { ...(CAPS as unknown as { models: Record<string, object> }).models,
      klein: { ...(CAPS as unknown as { models: Record<string, object> }).models.klein, te_options: [{ id: 'q4', label: 'Q4', name: 'q4', health: 'ok', gguf, default: true }] } } }) as unknown as Capabilities
    const r = (gguf: boolean) => aiRecipe(ctx({ caps: withTe(gguf) }, { teDevice: 'cpu' }), 'refine') as unknown as Record<string, unknown>
    expect(r(true).te_device).toBeUndefined()
    expect(r(false).te_device).toBe('cpu')
    expect(aiModels({ p: { ...AI_DEFAULT }, caps: withTe(true) }).teGguf('klein')).toBe(true)
  })
})
