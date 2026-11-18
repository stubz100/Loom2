// D201: Enhance words — offered only where the video model names an enhancer that is installed; the job's text replaces the words, Undo
// puts the words before back.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const jobs = vi.hoisted(() => ({ statuses: [] as { status: string; result?: unknown }[], gets: 0 }))
vi.mock('../api/client', () => ({
  http: { GET: vi.fn(async () => { jobs.gets += 1; return jobs.statuses.shift() ?? { status: 'running' } }) },
  unwrap: async (x: unknown) => x,
}))

import { useSession } from '../store/session'
import { command, isEnabled } from './commands'
import { enhance, enhancerFor, restoreWords, useEnhance, whyNot, type WordsTarget } from './enhanceWords'

const caps = (health = 'present') => ({
  i2v: { models: { ltx: { recipes: { enhancer: 'enh' } }, wan: { recipes: { enhancer: null } } } },
  tools: { enh: { health, label: 'Enhance words · E2B' } },
}) as never

function field(model = 'ltx', start: string | null = 'ast_1') {
  const box = { text: 'she turns to the camera' }
  const t: WordsTarget = { key: `f-${model}`, suite: 'animate', words: () => box.text, set: (x) => { box.text = x }, start: () => start, modelId: () => model }
  return { t, box }
}

describe('enhance words (D201)', () => {
  let submitted: unknown[]
  beforeEach(() => {
    submitted = []
    jobs.statuses = []; jobs.gets = 0
    useEnhance.setState({ target: null, running: {}, before: {} })
    useSession.setState({ capabilities: caps(), toast: vi.fn(),
      submitJob: vi.fn(async (recipe: unknown, origin: unknown) => { submitted.push({ recipe, origin }); return [{ id: 'job_1' }] }) } as never)
  })

  it('is offered only for a model that names an installed enhancer', () => {
    expect(enhancerFor('ltx')).toBe('enh')
    expect(enhancerFor('wan')).toBeNull()
    expect(enhancerFor(null)).toBeNull()
    useSession.setState({ capabilities: caps('missing') } as never)
    expect(enhancerFor('ltx')).toBeNull()
    expect(whyNot(field().t)).toMatch(/not installed/)
  })

  it('sends the words and the start picture, puts the text in the field and keeps the words before', async () => {
    const { t, box } = field()
    jobs.statuses = [{ status: 'queued' }, { status: 'done', result: { text: '  A medium shot of a young woman turning to the camera.  ' } }]
    await enhance(t)
    expect(submitted).toEqual([{ recipe: { kind: 'enhance_words', model_id: 'enh', words: 'she turns to the camera', asset_id: 'ast_1' },
      origin: { suite: 'animate', surface: 'enhance_words', ref: 'f-ltx' } }])
    expect(box.text).toBe('A medium shot of a young woman turning to the camera.')
    expect(useEnhance.getState().running).toEqual({})
    useEnhance.getState().setTarget(t)
    expect(isEnabled(command('words.enhanceUndo')!)).toBe(true)
    restoreWords(t)
    expect(box.text).toBe('she turns to the camera')
    expect(isEnabled(command('words.enhanceUndo')!)).toBe(false)
  })

  it('leaves the words as they were when the job fails; sends nothing without words or without a start picture', async () => {
    const { t, box } = field()
    jobs.statuses = [{ status: 'failed' }]
    await enhance(t)
    expect(box.text).toBe('she turns to the camera')
    expect(submitted).toHaveLength(1)
    const bare = field('ltx', null).t                             // 2026-11-18: without the picture the enhancer made up another person
    expect(whyNot(bare)).toMatch(/start picture/)
    await enhance(bare)
    expect(submitted).toHaveLength(1)
    box.text = '   '
    useEnhance.getState().setTarget(t)
    expect(isEnabled(command('words.enhance')!)).toBe(false)
    await enhance(t)
    expect(submitted).toHaveLength(1)
  })
})
