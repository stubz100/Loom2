// proto04_world PW2b (D273, D269): a picture cast from a camera onto blocks' faces and baked into them — the bookshop photo onto the shelf
// blocks standing where its shelves are. Every setting is the author's (Properties' Project fold): the camera it is cast from, which faces it
// reaches (those facing the camera, or every one), the texel, lit or as the picture is, what shows where the picture does not reach (the
// face's own colour). The bake is the set builder's (setBake.bakeFaces), on the CPU's side of the GPU queue: no job. The baked faces become
// Bin pictures (lineage surface-bake ← the picture) and the blocks' `projected` surfaces, which name the picture and the camera so a cast can
// be made again.
import * as THREE from 'three'
import { create } from 'zustand'
import { api, http, sha256Hex, unwrap } from '../../api/client'
import type { StageCamera, StageObject } from '../../api/types'
import { useSession } from '../../store/session'
import type { Face } from './placeSet'
import { BOX_FACES, surfaceOf, type BlockFace, type Surface } from './surface'

/** A unit box face's centre and its u, v directions (three's BoxGeometry UVs: u × v is the outward normal). */
const LOCAL: Record<BlockFace, { c: [number, number, number]; u: [number, number, number]; v: [number, number, number] }> = {
  right: { c: [0.5, 0, 0], u: [0, 0, -1], v: [0, 1, 0] }, left: { c: [-0.5, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  top: { c: [0, 0.5, 0], u: [1, 0, 0], v: [0, 0, -1] }, bottom: { c: [0, -0.5, 0], u: [1, 0, 0], v: [0, 0, 1] },
  front: { c: [0, 0, 0.5], u: [1, 0, 0], v: [0, 1, 0] }, back: { c: [0, 0, -0.5], u: [-1, 0, 0], v: [0, 1, 0] },
}

/** A block's world matrix: its foot at `pos`, turned (degrees, XYZ), scaled to its size, the unit box standing on its foot. */
export function blockMatrix(o: Pick<StageObject, 'transform'>): THREE.Matrix4 {
  const t = o.transform
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...t.rot.map((d) => (d * Math.PI) / 180) as [number, number, number]))
  return new THREE.Matrix4().compose(new THREE.Vector3(...t.pos as [number, number, number]), q, new THREE.Vector3(...t.scale as [number, number, number]))
    .multiply(new THREE.Matrix4().makeTranslation(0, 0.5, 0))
}

/** A block's six faces as world frames (origin at a corner, u and v along its sides, w × h metres), named by face. */
export function blockFaces(o: Pick<StageObject, 'transform'>): Face[] {
  const m = blockMatrix(o)
  return BOX_FACES.map((id) => {
    const l = LOCAL[id]
    const c = new THREE.Vector3(...l.c).applyMatrix4(m)
    const hu = new THREE.Vector3(...l.c).addScaledVector(new THREE.Vector3(...l.u), 0.5).applyMatrix4(m).sub(c)
    const hv = new THREE.Vector3(...l.c).addScaledVector(new THREE.Vector3(...l.v), 0.5).applyMatrix4(m).sub(c)
    const w = hu.length() * 2, h = hv.length() * 2
    const u = hu.normalize(), v = hv.normalize()
    return { id, origin: c.clone().addScaledVector(u, -w / 2).addScaledVector(v, -h / 2), u, v, w, h }
  })
}

/** The faces a camera sees the front of (their outward normal towards it). */
export function facingFaces(faces: Face[], camPos: readonly number[]): Face[] {
  const p = new THREE.Vector3(...camPos as [number, number, number])
  return faces.filter((f) => {
    const centre = f.origin.clone().addScaledVector(f.u, f.w / 2).addScaledVector(f.v, f.h / 2)
    return new THREE.Vector3().crossVectors(f.u, f.v).dot(p.clone().sub(centre)) > 1e-6
  })
}

export type Reach = 'facing' | 'all'
/** The Project fold's settings (D269: every one the author's). `camera` null: the scene's active camera. */
export const useProjection = create<{ camera: string | null; reach: Reach; texel: number; lit: boolean; set: (p: Partial<{ camera: string | null; reach: Reach; texel: number; lit: boolean }>) => void }>()(
  (set) => ({ camera: null, reach: 'facing', texel: 0.01, lit: false, set: (p) => set(p) }))

/** The cast: `assetId` from `cam` onto each block's faces (per the settings), baked, uploaded, and the surfaces the blocks take. */
export async function castOnto(stageId: string, blocks: StageObject[], assetId: string, cam: StageCamera,
                               opts: { reach: Reach; texel: number; lit: boolean }): Promise<Record<string, Record<string, Surface>>> {
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.src = api.assetUrl(assetId)
  await img.decode()
  const { bakeFaces } = await import('./setBake')
  const up = async (b: Blob) => { const sha = await sha256Hex(await b.arrayBuffer()); await api.putBlob(sha, b); return sha }
  const source = { pos: [...cam.pos], target: [...cam.target], roll: cam.roll, focal_mm: cam.focal_mm, sensor_mm: cam.sensor_mm }
  const out: Record<string, Record<string, Surface>> = {}
  for (const o of blocks) {
    const all = blockFaces(o)
    const faces = opts.reach === 'all' ? all : facingFaces(all, cam.pos)
    if (!faces.length) continue
    const baked = []
    for (const f of faces) {
      const own = surfaceOf(o.surfaces, f.id as BlockFace)                            // where the picture does not reach: the face's own colour
      const [b] = await bakeFaces([f], img, source, opts.texel, 2048, own?.kind === 'colour' ? own.colour : '#9a9a9a')
      baked.push({ face: f.id as BlockFace, image: await up(b.texture), texel_m: b.texel_m })
    }
    const r = await unwrap(http.POST('/stages/{st_id}/surface-bake', { params: { path: { st_id: stageId } }, body: { object_id: o.id, source_asset_id: assetId, faces: baked } }))
    const next: Record<string, Surface> = { ...(o.surfaces ?? {}) }
    for (const b of baked) {
      const id = r.faces[b.face]
      if (id) next[b.face] = { kind: 'projected', colour: '#ffffff', asset_id: id, tile_m: [1, 1], offset_m: [0, 0], rotation_deg: 0, lit: opts.lit,
        source_asset_id: assetId, camera: source, texel_m: b.texel_m, words: '', paint_job_id: null }
    }
    out[o.id] = next
  }
  if (!Object.keys(out).length) useSession.getState().toast('No face of the picked faces the camera — cast onto every face, or another camera', 'info')
  return out
}
