// RS2c (D197 G2; Q13, Q16): the turn test's run form — the pose-driven model's tile (Wan Animate is the one today), its preset, the seed
// and the words of the turn, as the version keeps them (`ProfileVersion.anim_test`); a change is the version's draft until the test sends
// it. The frames, the rate and the size are the model's one window (fixed, said beside them). K1c: the rows are `AnimTestSettings`'
// declarations (orchestrator/loom2/story.py); the form hands in the model's presets and the placeholder with the name.
import { adjustKey, type Offer } from '../../frame/adjustLast'
import { CommandButton } from '../../frame/CommandButton'
import type { ReactNode } from 'react'
import type { Profile } from '../../api/types'
import { declaredDefaults, paramFields } from '../../frame/params'
import { RunForm, type RunField } from '../../frame/RunForm'
import { useSession } from '../../store/session'
import { meshKey, useStory, type AnimTestSettings } from './storyStore'

type Version = Profile['versions'][number]

export function AnimTestForm({ p, v, children }: { p: Profile; v: Version; children?: ReactNode }) {
  const caps = useSession((s) => s.capabilities?.stage?.animate)
  const draft = useStory((s) => s.testDraft[meshKey(p.id, v.id)])
  const params = useSession((s) => s.capabilities?.params?.anim_test)
  if (!caps) return <div className="run-form"><span className="hint">No pose-driven model in this build.</span><div className="run-foot">{children}</div></div>
  const t: AnimTestSettings = draft ?? { ...declaredDefaults<AnimTestSettings>(params), ...((v.anim_test ?? {}) as Partial<AnimTestSettings>) }
  const presets = (caps.presets?.length ? caps.presets : ['draft']) as string[]
  const frames = caps.frames_max ?? 77, fps = caps.fps ?? 16
  const [w, h] = (caps.size?.length ? caps.size : [832, 480]) as [number, number]
  const fields: RunField[] = [
    ...paramFields(params, ['preset', 'seed', 'prompt_text'], { preset: { options: presets.map((x) => ({ value: x, label: x })) },
      prompt_text: { placeholder: `${p.name} turns slowly on the spot, a full turn, arms relaxed, plain background` } }),
    { key: 'window', label: 'window', kind: 'text', fixed: "the model's one window: the turn is drawn to fit it" },   // not a setting: the model's
  ]
  const set = (key: string, value: number | string) => useStory.getState().setTestDraft(p.id, v.id, { ...t, [key]: value } as AnimTestSettings)
  const secs = caps.seconds ? `≈ ${caps.seconds < 90 ? `${Math.round(caps.seconds)} s` : `${Math.round(caps.seconds / 60)} min`}` : undefined
  const adjust: Offer = { key: adjustKey.turnTest(p.id, v.id), label: 'the turn test ▶', thing: p.name, Form: () => <LastTurnTest pid={p.id} vid={v.id} />,   // K9f
    redo: { label: 'Test again ▶', why: () => turnTestWhy(p.id, v.id), run: () => void import('./animTest').then((m) => m.testAnimRef({ pid: p.id, vid: v.id })) } }
  return <RunForm testId="anim-test-form" adjust={adjust} models={[{ id: caps.model_id, label: caps.label, health: caps.health, seconds: caps.seconds ?? null, measured: true }]} model={caps.model_id} onModel={() => undefined}
    fields={fields} values={{ preset: presets.includes(t.preset) ? t.preset : 'draft', seed: t.seed, prompt_text: t.prompt_text, window: `${frames} frames · ${fps} fps · ${w}×${h}` }}
    onChange={(k, x) => { if (k !== 'window' && typeof x !== 'boolean') set(k, x) }} cost={secs}>{children}</RunForm>
}

/** JF4 (review J12): why the turn test cannot run again now — the command's check (story.cast.testAnimRef) for that version. */
function turnTestWhy(pid: string, vid: string): string | null {
  const v = useStory.getState().profiles.find((x) => x.id === pid)?.versions.find((x) => x.id === vid)
  if (!v) return 'the version is gone'
  if (!v.anim_ref_asset_id) return 'make the animation reference first: the turn is performed from it'
  if (!useSession.getState().capabilities?.stage?.animate) return 'no pose-driven model in this build'
  return null
}

/** K9f (proto03 19 §4): the turn test's form at Properties' foot for the version it last tested — its ▶ (adjust.redo) tests it again. */
function LastTurnTest({ pid, vid }: { pid: string; vid: string }) {
  const p = useStory((s) => s.profiles.find((x) => x.id === pid))
  const v = p?.versions.find((x) => x.id === vid)
  if (!p || !v) return <span className="hint">The version is gone.</span>
  return <AnimTestForm p={p} v={v}><CommandButton id="adjust.redo" className="primary adjust-redo" text label={`Test ${p.name} again ▶`} /></AnimTestForm>
}
