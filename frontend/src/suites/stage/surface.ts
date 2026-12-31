// proto04_world PW2a (D273, D269): what a face shows — a flat colour, or a Bin picture tiled on it (its tile's size in metres, its offset and
// turn), lit by the scene or as the picture is. A block's six faces (`StageObject.surfaces`, 'all' under the others) and a built set's
// faces (`PlaceSet.surfaces`, by face id, over its bake). Shown in the viewport and the beauty pass; the clay, depth and pose passes stay
// clay (their override material). The maths here is pure (surface.test.ts); `surfaceMaterial` makes the three.js material.
import * as THREE from 'three'
import type { StageObject } from '../../api/types'

export type Surface = NonNullable<StageObject['surfaces']>[string]
/** three's BoxGeometry groups, in order: +x −x +y −y +z −z. */
export const BOX_FACES = ['right', 'left', 'top', 'bottom', 'front', 'back'] as const
export type BlockFace = (typeof BOX_FACES)[number]
export const FACE_NAME: Record<'all' | BlockFace, string> = { all: 'all its faces', top: 'top', bottom: 'bottom', front: 'front', back: 'back', left: 'left', right: 'right' }

/** A picture made for its face (cast or painted): it covers the face once. */
export const baked = (s: Surface): boolean => s.kind === 'projected' || s.kind === 'painted'

/** What a new surface starts as — then every value the author's. */
export const SURFACE_START: Surface = { kind: 'colour', colour: '#9a9a9a', asset_id: null, tile_m: [1, 1], offset_m: [0, 0], rotation_deg: 0, lit: true, source_asset_id: null, camera: null, texel_m: null, words: '', paint_job_id: null, casts: [], layout: 'own', model_asset_id: null, under: null }
export const pictureSurface = (assetId: string, prev?: Surface | null): Surface =>
  ({ ...SURFACE_START, ...(prev ?? {}), kind: 'picture', asset_id: assetId, colour: prev?.kind === 'picture' ? prev.colour : '#ffffff',
    source_asset_id: null, camera: null, texel_m: null, words: '', paint_job_id: null, casts: [], under: null, ...(prev && baked(prev) ? { tile_m: [1, 1], offset_m: [0, 0], rotation_deg: 0 } : {}) })   // a cast's or a paint's record goes

/** D300 (3e): what a cast laid on this lies over — what the first cast of a projected surface was laid on, else the surface itself. */
export const underOf = (s: Surface | null | undefined): Surface | null => (!s ? null : s.kind === 'projected' ? s.under ?? null : s.asset_id || s.kind === 'colour' ? { ...s, under: null, paint_job_id: null } : null)

/** D283: the cast a 3D model shows — while it is the model the cast was baked for. */
export const castShown = (o: Pick<StageObject, 'kind' | 'asset_id' | 'surfaces'>): Surface | null => {
  const s = o.kind === 'mesh' ? o.surfaces?.all : null
  return s?.asset_id && s.model_asset_id === o.asset_id ? s : null
}

/** A face's own surface, else 'all''s, else none (clay). */
export function surfaceOf(surfaces: Record<string, Surface> | null | undefined, face: BlockFace): Surface | null {
  const own = surfaces?.[face]
  return (own && !(own.kind === 'painted' && !own.asset_id) ? own : null) ?? surfaces?.all ?? null      // PW2c: a first paint still running hides nothing
}

/** A block face's width × height in metres, for a block of size [w, h, d] (its scale). */
export function boxFaceSize(face: BlockFace, size: readonly number[]): [number, number] {
  const [w, h, d] = [Math.abs(size[0]), Math.abs(size[1]), Math.abs(size[2])]
  return face === 'right' || face === 'left' ? [d, h] : face === 'top' || face === 'bottom' ? [w, d] : [w, h]
}

/** The texture's repeat, offset (in repeats) and turn (radians) that lay tiles of `tile_m` on a face `w × h` metres whose UVs run 0..1. */
export function tiling(s: Surface, w: number, h: number): { repeat: [number, number]; offset: [number, number]; rotation: number } {
  const [tw, th] = s.tile_m
  return { repeat: [w / tw, h / th], offset: [s.offset_m[0] / tw, s.offset_m[1] / th], rotation: (s.rotation_deg * Math.PI) / 180 }
}

/** A short summary of a surface (a fold's line). */
export function surfaceLine(s: Surface | null): string {
  if (!s) return 'clay'
  if (s.paint_job_id) return 'being painted…'
  if (s.kind === 'projected') return `cast from a camera${s.casts.length > 1 ? ` · ${s.casts.length} casts` : ''}${s.texel_m ? ` · ${+(s.texel_m * 100).toFixed(2)} cm a texel` : ''}`
  if (s.kind === 'painted') return `painted: ${s.words}`
  return s.kind === 'colour' ? `colour ${s.colour}` : `picture · tile ${s.tile_m[0]}×${s.tile_m[1]} m${s.rotation_deg ? ` · ${s.rotation_deg}°` : ''}`
}

/** The three.js material for a surface on a face `w × h` metres; its picture is `load`'s (the engine's, which a render waits for). */
export function surfaceMaterial(s: Surface, w: number, h: number, load: (assetId: string) => THREE.Texture, side: THREE.Side = THREE.FrontSide): THREE.Material {
  const colour = new THREE.Color(s.colour)
  const mat = s.lit ? new THREE.MeshLambertMaterial({ color: colour, side }) : new THREE.MeshBasicMaterial({ color: colour, side })
  if ((s.kind === 'picture' || baked(s)) && s.asset_id) {
    const t = baked(s) ? { repeat: [1, 1], offset: [0, 0], rotation: 0 } : tiling(s, w, h)   // PW2b: a bake covers its face once
    const tex = load(s.asset_id)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.wrapS = tex.wrapT = baked(s) ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping   // D300: past an open ground's edge a bake's last colours go on, as the set's own do
    tex.repeat.set(t.repeat[0], t.repeat[1])
    tex.offset.set(t.offset[0], t.offset[1])
    tex.center.set(0.5, 0.5)
    tex.rotation = t.rotation
    if (s.layout === 'triangles') { tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter }   // D283: a smaller copy would mix one patch with the next
    mat.map = tex
  }
  return mat
}
