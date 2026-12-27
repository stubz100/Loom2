// RS9 (D197 G2; proto02 05 A13): the Bin's *Make a 3D prop…* — its run form before it queues: the model tile, the resolution, the face
// count and the seed (ImageToMesh's declarations, the defaults the worker runs, T8) and the cost. A picture in the Bin has no version to keep
// them on (a prop's model and a character's shell keep theirs, MeshRunForm): the sheet remembers the last ones for the session.
import { X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { create } from 'zustand'
import { http, unwrap } from '../../api/client'
import { Help } from '../../frame/Help'
import { paramDefaults, paramFields } from '../../frame/params'
import { RunForm } from '../../frame/RunForm'
import { useSession } from '../../store/session'
import { meshCost, meshModels, meshRows } from '../../suites/story/MeshRunForm'
const ONE = meshRows(false)                                              // D282: one picture's rows

type Values = { model_id: string | null; resolution: number; faces: number; seed: number } & Record<string, number | string | boolean | null>   // D232: the graph's own values too

interface MeshSheetState {
  asset: string | null                 // the picture the prop is made from (the sheet is open while set)
  values: Partial<Values>              // what the author set this session; the rest the declared defaults
  busy: boolean
  open: (asset: string) => void
  close: () => void
  set: (key: string, value: number | string | boolean) => void
  queue: () => Promise<boolean>
}

/** What runs: the declared defaults under what the author set (the model: the build's when none is picked). */
export function meshValues(set: Partial<Values>): Values {
  const caps = useSession.getState().capabilities
  return { model_id: caps?.mesh?.model_id ?? null, ...(paramDefaults(caps?.params?.image_to_mesh, ONE) as Omit<Values, 'model_id'>), ...set } as Values
}

/** The recipe a run sends — every field the form shows, so the job runs what the form says. */
export function meshRecipe(asset: string, v: Values): Record<string, unknown> {
  const graph = Object.fromEntries(ONE.filter((k) => !['resolution', 'faces', 'seed'].includes(k)).map((k) => [k, typeof v[k] === 'boolean' ? v[k] : Number(v[k])]))   // D232
  return { kind: 'image_to_mesh', asset_id: asset, ...(v.model_id ? { model_id: v.model_id } : {}), resolution: Number(v.resolution), faces: Number(v.faces), seeds: [Number(v.seed)], ...graph }
}

export const useMeshSheet = create<MeshSheetState>((set, get) => ({
  asset: null, values: {}, busy: false,
  open: (asset) => set({ asset, busy: false }),
  close: () => { if (!get().busy) set({ asset: null }) },
  set: (key, value) => set((s) => ({ values: { ...s.values, [key]: value } })),
  queue: async () => {
    const { asset, values, busy } = get()
    if (!asset || busy) return false
    const caps = useSession.getState().capabilities?.mesh
    set({ busy: true })
    try {
      const v = meshValues(values)
      await unwrap(http.POST('/jobs', { body: { recipe: meshRecipe(asset, v) as never, stage: false, origin: { suite: 'catalogue', surface: 'mesh', ref: asset } } }))
      useSession.getState().toast(`Queued a 3D prop${caps?.seconds ? ` (≈ ${Math.round(caps.seconds / 60)} min)` : ''}`, 'success')
      set({ asset: null })
      return true
    } catch (e) {
      useSession.getState().toast(`Make a 3D prop failed: ${(e as { detail?: string }).detail ?? e}`, 'error')
      return false
    } finally { set({ busy: false }) }
  },
}))

export function MeshSheet() {
  const asset = useMeshSheet((s) => s.asset)
  return asset ? <Sheet /> : null
}

function Sheet() {
  const st = useMeshSheet()
  const caps = useSession((s) => s.capabilities?.mesh)
  const params = useSession((s) => s.capabilities?.params?.image_to_mesh)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.focus() }, [])
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape' && !useSession.getState().ask) { e.preventDefault(); e.stopImmediatePropagation(); useMeshSheet.getState().close() } }
    window.addEventListener('keydown', h, { capture: true })
    return () => window.removeEventListener('keydown', h, { capture: true })
  }, [])
  const v = meshValues(st.values)
  const missing = caps?.health === 'missing'
  return (
    <div className="modal-backdrop" onClick={() => st.close()}>
      <div ref={box} tabIndex={-1} className="modal ask mesh-sheet" role="dialog" aria-label="Make a 3D prop" data-testid="mesh-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="head">
          Make a 3D prop from this picture <Help text="The model cuts the object out of the picture and builds a textured 3D model (a GLB). It runs in the background, one GPU job at a time; the model lands in the Bin's Imports, where a World prop takes it as its model." />
          <span className="spacer" />
          <button className="quiet" onClick={() => st.close()} title="Close (Esc)" aria-label="Close" disabled={st.busy}><X size={16} /></button>
        </div>
        <div className="body">
          {caps?.model_id ? (
            <RunForm testId="mesh-run-form" models={meshModels(caps)} model={v.model_id} onModel={(id) => st.set('model_id', id)}
              fields={paramFields(params, meshRows(false))} values={Object.fromEntries(ONE.map((k) => [k, v[k] as number | string | boolean]))} onChange={st.set} cost={meshCost(caps, v.resolution)} />
          ) : <p className="hint">{caps?.why ?? 'No image → 3D model in this build.'}</p>}
          {missing ? <p className="hint">Its weights are missing (Models › Fetch).</p> : null}
        </div>
        <div className="foot">
          <button type="button" onClick={() => st.close()} disabled={st.busy}>Cancel</button>
          <button type="button" className="primary" data-testid="mesh-go" disabled={!caps?.model_id || st.busy} onClick={() => void st.queue()}>Queue it ▶</button>
        </div>
      </div>
    </div>
  )
}
