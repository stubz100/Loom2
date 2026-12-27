// RS2 (D197 G2; Q13, Q16): the image → 3D run form — a character's shell, a prop's model. The model tile (Pixal3D is the one model today),
// the resolution, the face count and the seed, as the version keeps them (`ProfileVersion.mesh`); a change is the version's draft
// (`meshDraft`) until the run sends and keeps it, so the commands that make a shell from anywhere (the skeleton screen, a ghost figure)
// run what this form shows. K1b (D210, proto03 11): the rows — label, help, range, choices, default — are `ImageToMesh`'s declarations
// (orchestrator/loom2/recipes.py, served in /capabilities.params); E14's measured defaults are said there, behind each ?. D232: the frozen
// graph's own values too (each stage's steps and guidance, the remesh, the crop's padding, MoGe's refine, the texture on / off), behind *more*.
import type { Offer } from '../../frame/adjustLast'
import type { ReactNode } from 'react'
import type { ParamCaps, Profile } from '../../api/types'
import { paramDefaults, paramFields } from '../../frame/params'
import { RunForm } from '../../frame/RunForm'
import { useSession } from '../../store/session'
import { meshTiles, picturesOf, sidesSeconds } from './sidesStore'
import { meshKey, useStory, type MeshSettings } from './storyStore'

type Version = Profile['versions'][number]

export const MESH_PARAMS = ['resolution', 'faces', 'seed', 'texture', 'structure_steps', 'structure_cfg', 'shape_steps', 'shape_cfg', 'detail_steps',
  'detail_cfg', 'texture_steps', 'texture_cfg', 'remesh', 'pad', 'refine', 'sides_lens_deg'] as const   // D232: the template's own values, behind *more*
/** The rows a model reads: one picture's own (its crop, its lens read) or the lens of an object's sides (D282). */
export const meshRows = (sides: boolean): readonly (typeof MESH_PARAMS)[number][] => MESH_PARAMS.filter((k) => (sides ? k !== 'pad' && k !== 'refine' : k !== 'sides_lens_deg'))

/** What an image → 3D job runs when nothing is kept: the declared defaults (the model: the build's, `null`). */
export function meshDefaults(params: readonly ParamCaps[] | undefined): MeshSettings {
  return { model_id: null, ...paramDefaults(params, MESH_PARAMS) } as MeshSettings
}

type MeshCaps = NonNullable<ReturnType<typeof useSession.getState>['capabilities']>['mesh']

/** The image → 3D models as tiles. RS9: the Bin's Make a 3D prop shows them too. D282: the one that reads an object's sides only for a prop's own model. */
export function meshModels(caps: MeshCaps, sides = false) {
  return ((caps?.models ?? []) as { id: string; label: string; short?: string; hint?: string | null; seconds?: number | null; sides?: boolean; health?: string }[])
    .filter((x) => sides || !x.sides)
    .map((x) => ({ id: x.id, label: x.short ?? x.label, hint: x.hint, health: x.health ?? caps?.health, seconds: x.seconds, measured: true }))
}

/** What a run costs, said before the click: E14's at 1024; 1536 measured only after a 1024 of the same picture (RS2's rig, 2026-11-12). */
export function meshCost(caps: MeshCaps, resolution: number | string): string | undefined {
  const mins = caps?.seconds ? Math.round(caps.seconds / 60) : null
  return !mins ? undefined : Number(resolution) === 1024 ? `≈ ${mins} min warm${caps?.cold_seconds ? ` · ${Math.round(caps.cold_seconds / 60)} min cold` : ''}`
    : `${resolution}: 84 s measured right after the same picture's 1024 (its first stages reused), peak 9.2 GB; alone it is not measured yet`
}

/** The settings the next run of this version takes: its draft, else what it keeps, else the defaults. */
function useMeshSettings(p: Pick<Profile, 'id'>, v: Version): MeshSettings {
  const draft = useStory((s) => s.meshDraft[meshKey(p.id, v.id)])
  const params = useSession((s) => s.capabilities?.params?.image_to_mesh)
  return draft ?? { ...meshDefaults(params), ...(v.mesh ?? {}) }
}

export function MeshRunForm({ p, v, children, testId, kept, adjust, sides = false }: { p: Profile; v: Version; children?: ReactNode; testId?: string
  sides?: boolean                                                        // D282: a prop's own model: the one built from its sides is offered too
  kept?: boolean
  adjust?: Offer }) {                                                     // K9f: the shell's run, remembered for adjust last                                                       // RS2b: a change is kept at once (a place: its things' models have no run of their own here)
  const caps = useSession((s) => s.capabilities?.mesh)
  const params = useSession((s) => s.capabilities?.params?.image_to_mesh)
  const m = useMeshSettings(p, v)
  if (!caps?.model_id) return <div className="run-form" data-testid={testId}><span className="hint">{caps?.why ?? 'No image → 3D model in this build.'}</span><div className="run-foot">{children}</div></div>
  const models = meshModels(caps, sides)
  const set = (key: string, value: number | string | boolean) => { const next = { ...m, [key]: value } as MeshSettings
    if (kept) void useStory.getState().putMesh(p.id, v.id, next); else useStory.getState().setMeshDraft(p.id, v.id, next) }
  const four = sides ? meshTiles(useSession.getState().capabilities).find((x) => x.sides && x.id === m.model_id) : undefined
  const n = Object.keys(picturesOf(v)).length, secs = four ? sidesSeconds(four, n) : null
  const cost = four ? (secs ? `≈ ${Math.round(secs / 60)} min from ${Math.max(2, n)} sides at 1024` : undefined) : meshCost(caps, m.resolution)
  const rows = meshRows(!!four)
  return (
    <RunForm testId={testId} adjust={adjust} models={models} model={m.model_id ?? caps.model_id} onModel={(id) => set('model_id', id)}
      fields={paramFields(params, rows)}
      values={Object.fromEntries(rows.map((k) => [k, m[k as keyof MeshSettings] as number | string | boolean]))} onChange={set} cost={cost}>{children}</RunForm>
  )
}
