// RS2 (D197 G2; Q13, Q16): the image → 3D run form — a character's shell, a prop's model. The model tile (Pixal3D is the one model today),
// the resolution, the face count and the seed, as the version keeps them (`ProfileVersion.mesh`); a change is the version's draft
// (`meshDraft`) until the run sends and keeps it, so the commands that make a shell from anywhere (the skeleton screen, a ghost figure)
// run what this form shows. K1b (D210, proto03 11): the rows — label, help, range, choices, default — are `ImageToMesh`'s declarations
// (orchestrator/loom2/recipes.py, served in /capabilities.params); E14's measured defaults are said there, behind each ?.
import type { LastRun } from '../../frame/adjustLast'
import type { ReactNode } from 'react'
import type { ParamCaps, Profile } from '../../api/types'
import { paramDefaults, paramFields } from '../../frame/params'
import { RunForm } from '../../frame/RunForm'
import { useSession } from '../../store/session'
import { meshKey, useStory, type MeshSettings } from './storyStore'

type Version = Profile['versions'][number]

export const MESH_PARAMS = ['resolution', 'faces', 'seed'] as const

/** What an image → 3D job runs when nothing is kept: the declared defaults (the model: the build's, `null`). */
export function meshDefaults(params: readonly ParamCaps[] | undefined): MeshSettings {
  return { model_id: null, ...paramDefaults(params, MESH_PARAMS) } as MeshSettings
}

/** The settings the next run of this version takes: its draft, else what it keeps, else the defaults. */
function useMeshSettings(p: Pick<Profile, 'id'>, v: Version): MeshSettings {
  const draft = useStory((s) => s.meshDraft[meshKey(p.id, v.id)])
  const params = useSession((s) => s.capabilities?.params?.image_to_mesh)
  return draft ?? { ...meshDefaults(params), ...(v.mesh ?? {}) }
}

export function MeshRunForm({ p, v, children, testId, kept, adjust }: { p: Profile; v: Version; children?: ReactNode; testId?: string
  kept?: boolean
  adjust?: LastRun }) {                                                     // K9f: the shell's run, remembered for adjust last                                                       // RS2b: a change is kept at once (a place: its things' models have no run of their own here)
  const caps = useSession((s) => s.capabilities?.mesh)
  const params = useSession((s) => s.capabilities?.params?.image_to_mesh)
  const m = useMeshSettings(p, v)
  if (!caps?.model_id) return <div className="run-form" data-testid={testId}><span className="hint">{caps?.why ?? 'No image → 3D model in this build.'}</span><div className="run-foot">{children}</div></div>
  const models = ((caps.models ?? []) as { id: string; label: string; short?: string; hint?: string | null; seconds?: number | null }[])
    .map((x) => ({ id: x.id, label: x.short ?? x.label, hint: x.hint, health: caps.health, seconds: x.seconds, measured: true }))
  const set = (key: string, value: number | string) => { const next = { ...m, [key]: value } as MeshSettings
    if (kept) void useStory.getState().putMesh(p.id, v.id, next); else useStory.getState().setMeshDraft(p.id, v.id, next) }
  const mins = caps.seconds ? Math.round(caps.seconds / 60) : null            // E14's, measured at 1024
  const cost = !mins ? undefined : m.resolution === 1024 ? `≈ ${mins} min warm${caps.cold_seconds ? ` · ${Math.round(caps.cold_seconds / 60)} min cold` : ''}` : `${m.resolution}: 84 s measured right after the same picture's 1024 (its first stages reused), peak 9.2 GB; alone it is not measured yet`   // RS2's rig (journal 2026-11-12)
  return (
    <RunForm testId={testId} adjust={adjust} models={models} model={m.model_id ?? caps.model_id} onModel={(id) => set('model_id', id)}
      fields={paramFields(params, MESH_PARAMS)}
      values={{ resolution: m.resolution, faces: m.faces, seed: m.seed }} onChange={set} cost={cost}>{children}</RunForm>
  )
}
