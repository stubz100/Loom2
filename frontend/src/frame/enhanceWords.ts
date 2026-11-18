// D201 (E68h): Enhance words — LTX's prompt enhancer beside every words field of a run form whose model is LTX. The words are rewritten
// from the shot's start picture by a short job (the queue stops loom2's engine; the enhancer runs on its own engine, never inside loom2's)
// and the result replaces the field's text, which stays editable (G2); the words before can be put back. Which model enhances comes from the
// video model's spec (`recipes.enhancer`) and is offered while its weight is present (`caps.tools`).
import { Sparkles, Undo2 } from 'lucide-react'
import { create } from 'zustand'
import { http, unwrap } from '../api/client'
import type { JobOrigin } from '../api/types'
import { useSession } from '../store/session'
import { registerCommands } from './commands'

/** A words field the enhancer can act on: read and write its text; the start picture (required: without it the enhancer invents the
 *  subject's look) and the video model it is run with. */
export interface WordsTarget {
  key: string
  suite: JobOrigin['suite']
  words: () => string
  set: (text: string) => void
  start?: () => string | null
  modelId: () => string | null | undefined
}

interface EnhanceState {
  target: WordsTarget | null
  running: Record<string, string>                        // field key → job id
  before: Record<string, string>                         // field key → the words before the last enhance
  setTarget: (t: WordsTarget) => void
}

export const useEnhance = create<EnhanceState>((set) => ({
  target: null, running: {}, before: {},
  setTarget: (t) => set({ target: t }),
}))

type ToolCaps = { health?: string; label?: string }
/** The enhancer a video model names, while it is offered and its weight is present; null otherwise. */
export function enhancerFor(modelId: string | null | undefined): string | null {
  const caps = useSession.getState().capabilities
  const id = modelId ? caps?.i2v?.models?.[modelId]?.recipes?.enhancer : null
  const tool = id ? (caps?.tools as Record<string, ToolCaps> | undefined)?.[id] : undefined
  return id && tool && tool.health !== 'missing' && tool.health !== 'retired' ? id : null
}

const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms))

/** The job, its wait and the text in the field (the words before kept for Undo). */
export async function enhance(t: WordsTarget): Promise<void> {
  const s = useEnhance.getState()
  const words = t.words().trim()
  const model = enhancerFor(t.modelId())
  const start = t.start?.()
  if (!words || !model || !start || s.running[t.key]) return
  const toast = useSession.getState().toast
  const jobs = await useSession.getState().submitJob({ kind: 'enhance_words', model_id: model, words, asset_id: start },
    { suite: t.suite, surface: 'enhance_words', ref: t.key })
  const id = jobs[0]?.id
  if (!id) return
  useEnhance.setState((x) => ({ running: { ...x.running, [t.key]: id } }))
  try {
    for (let i = 0; i < 1200; i++) {                        // the queue may hold it behind other jobs: up to 10 minutes of waiting
      const j = await unwrap(http.GET('/jobs/{job_id}', { params: { path: { job_id: id } } }))
      if (j.status === 'failed' || j.status === 'cancelled') return
      if (j.status === 'done') {
        const text = (j.result as { text?: string } | null)?.text?.trim()
        if (!text) { toast('The enhancer returned no words', 'error'); return }
        useEnhance.setState((x) => ({ before: { ...x.before, [t.key]: t.words() } }))
        t.set(text)
        return
      }
      await sleep(500)
    }
  } finally {
    useEnhance.setState((x) => { const r = { ...x.running }; delete r[t.key]; return { running: r } })
  }
}

export function restoreWords(t: WordsTarget): void {
  const before = useEnhance.getState().before[t.key]
  if (before === undefined) return
  t.set(before)
  useEnhance.setState((x) => { const b = { ...x.before }; delete b[t.key]; return { before: b } })
}

/** Why this field cannot be enhanced now (null: it can). */
export function whyNot(t: WordsTarget | null): string | null {
  if (!t) return 'no words field'
  if (!enhancerFor(t.modelId())) return 'the enhancer is not installed (Models)'
  if (!t.words().trim()) return 'write some words first'
  if (!t.start?.()) return 'pick the start picture first — without it the enhancer makes up how the subject looks (the 2026-11-18 run)'
  if (useEnhance.getState().running[t.key]) return 'enhancing…'
  return null
}

const current = () => useEnhance.getState().target
registerCommands([
  { id: 'words.enhance', scope: 'global', label: 'Enhance words', icon: Sparkles, placement: ['panel'],
    when: () => whyNot(current()) === null,
    why: () => whyNot(current()),
    hint: 'rewrites the words from the start picture in the way LTX reads them best — the result stays editable (D201)',
    run: () => { const t = current(); if (t) void enhance(t) } },
  { id: 'words.enhanceUndo', scope: 'global', label: 'Words before enhancing', icon: Undo2, placement: ['panel'],
    when: () => { const t = current(); return !!t && useEnhance.getState().before[t.key] !== undefined },
    run: () => { const t = current(); if (t) restoreWords(t) } },
])
