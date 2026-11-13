// RS2c (D197 G2; Q13, Q16): the turn test's run form — the pose-driven model's tile (Wan Animate is the one today), its preset, the seed
// and the words of the turn, as the version keeps them (`ProfileVersion.anim_test`); a change is the version's draft until the test sends
// it. The frames, the rate and the size are the model's one window (fixed, said beside them).
import type { ReactNode } from 'react'
import type { Profile } from '../../api/types'
import { RunForm, type RunField } from '../../frame/RunForm'
import { useSession } from '../../store/session'
import { ANIM_TEST_DEFAULTS, meshKey, useStory, type AnimTestSettings } from './storyStore'

type Version = Profile['versions'][number]

export function AnimTestForm({ p, v, children }: { p: Profile; v: Version; children?: ReactNode }) {
  const caps = useSession((s) => s.capabilities?.stage?.animate)
  const draft = useStory((s) => s.testDraft[meshKey(p.id, v.id)])
  if (!caps) return <div className="run-form"><span className="hint">No pose-driven model in this build.</span><div className="run-foot">{children}</div></div>
  const t: AnimTestSettings = draft ?? { ...ANIM_TEST_DEFAULTS, ...((v.anim_test ?? {}) as Partial<AnimTestSettings>) }
  const presets = (caps.presets?.length ? caps.presets : ['draft']) as string[]
  const frames = caps.frames_max ?? 77, fps = caps.fps ?? 16
  const [w, h] = (caps.size?.length ? caps.size : [832, 480]) as [number, number]
  const fields: RunField[] = [
    { key: 'preset', label: 'preset', kind: 'choice', options: presets.map((x) => ({ value: x, label: x })), help: "The model's preset. Draft is CA0's: the test shows whether the reference animates, not a final look." },
    { key: 'seed', label: 'seed', kind: 'number', min: 0, max: 2147483647, step: 1, help: 'The seed of the test. 0 is what every test so far ran with.' },
    { key: 'prompt_text', label: 'words', kind: 'text', placeholder: `${p.name} turns slowly on the spot, a full turn, arms relaxed, plain background`,
      help: 'What the turn is told. Blank: the words shown in the field, with the name.' },
    { key: 'window', label: 'window', kind: 'text', fixed: "the model's one window: the turn is drawn to fit it" },
  ]
  const set = (key: string, value: number | string) => useStory.getState().setTestDraft(p.id, v.id, { ...t, [key]: value } as AnimTestSettings)
  const secs = caps.seconds ? `≈ ${caps.seconds < 90 ? `${Math.round(caps.seconds)} s` : `${Math.round(caps.seconds / 60)} min`}` : undefined
  return <RunForm testId="anim-test-form" models={[{ id: caps.model_id, label: caps.label, health: caps.health, seconds: caps.seconds ?? null, measured: true }]} model={caps.model_id} onModel={() => undefined}
    fields={fields} values={{ preset: presets.includes(t.preset) ? t.preset : 'draft', seed: t.seed, prompt_text: t.prompt_text, window: `${frames} frames · ${fps} fps · ${w}×${h}` }}
    onChange={(k, x) => { if (k !== 'window') set(k, x) }} cost={secs}>{children}</RunForm>
}
