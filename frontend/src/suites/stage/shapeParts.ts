// D283: what a picture is cast onto, as triangles in the world — a block's faces, a ground's shape, a 3D model — and how a bake lies on it: on
// the texture layout it has (a face's, a ground's plan, a model's own), or a patch a triangle for a model with none, or with one whose parts
// share the same place. Pure (shapeParts.test.ts); shapeBake.ts draws it.
import * as THREE from 'three'
import type { StageObject } from '../../api/types'

/** Triangles to bake onto: `position` and `normal` in the world, `uvTo` where each lies in the bake, `uv` where it reads what it shows now. */
export interface ShapePart { geometry: THREE.BufferGeometry; map: THREE.Texture | null; colour: THREE.Color }
export type Layout = 'own' | 'triangles'

/** A thing's place in the world: its own transform, on its parent's. Null when a hand holds it, or something above it is held. */
export function worldMatrix(objects: readonly StageObject[], o: StageObject): THREE.Matrix4 | null {
  const m = new THREE.Matrix4(), seen = new Set<string>()
  for (let x: StageObject | undefined = o; x && !seen.has(x.id); x = x.parent ? objects.find((y) => y.id === x!.parent) : undefined) {
    if (x.parent_joint) return null
    seen.add(x.id)
    const t = x.transform, q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...t.rot.map((d) => (d * Math.PI) / 180) as [number, number, number]))
    m.premultiply(new THREE.Matrix4().compose(new THREE.Vector3(...t.pos as [number, number, number]), q, new THREE.Vector3(...t.scale as [number, number, number])))
  }
  return m
}

/** A mesh's geometry in the world by `m`, as it is drawn now (a skinned model's in the pose it came in); its own attributes kept. */
export function worldGeometry(mesh: THREE.Mesh, m: THREE.Matrix4): THREE.BufferGeometry {
  const src = mesh.geometry, g = new THREE.BufferGeometry(), n = src.getAttribute('position').count
  const pos = new Float32Array(n * 3), v = new THREE.Vector3()
  for (let i = 0; i < n; i++) { mesh.getVertexPosition(i, v).applyMatrix4(m); pos.set([v.x, v.y, v.z], i * 3) }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  if (src.index) g.setIndex(src.index)
  if (src.userData.patches) g.userData = { patches: true }
  for (const k of ['uv', 'uvOwn', 'color']) if (src.getAttribute(k)) g.setAttribute(k, src.getAttribute(k))
  const normal = src.getAttribute('normal')
  if (normal && !(mesh as THREE.SkinnedMesh).isSkinnedMesh) {
    const nm = new THREE.Matrix3().getNormalMatrix(m), out = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) { v.fromBufferAttribute(normal, i).applyMatrix3(nm).normalize(); out.set([v.x, v.y, v.z], i * 3) }
    g.setAttribute('normal', new THREE.BufferAttribute(out, 3))
  } else {
    g.computeVertexNormals()
    if (m.determinant() < 0) { const a = g.getAttribute('normal') as THREE.BufferAttribute; for (let i = 0; i < a.count; i++) a.setXYZ(i, -a.getX(i), -a.getY(i), -a.getZ(i)) }
  }
  return g
}

/** The attribute that holds a model's own texture layout — beside the patches of an earlier cast — or none. */
export const ownLayout = (g: THREE.BufferGeometry): 'uvOwn' | 'uv' | null => (g.getAttribute('uvOwn') ? 'uvOwn' : g.getAttribute('uv') && !g.userData.patches ? 'uv' : null)

export const triangles = (g: THREE.BufferGeometry): number => Math.floor((g.index ? g.index.count : g.getAttribute('position').count) / 3)

const IN = 0.08, OUT = 0.24                                                  // a patch's margins in its cell: two triangles a cell, a gap between them
const CORNERS = [[[IN, IN], [1 - OUT, IN], [IN, 1 - OUT]], [[1 - IN, 1 - IN], [OUT, 1 - IN], [1 - IN, OUT]]]
export const PATCH_MIN_PX = 8
/** How many cells a side `count` triangles take, two in each. */
export const patchColumns = (count: number): number => Math.max(1, Math.ceil(Math.sqrt(count / 2)))

/** A geometry's triangles each on a patch of its own: its corners no longer shared, `uv` the patches, `uvOwn` the layout it had. `first` is its
 *  first triangle's number among the model's, `total` how many the model has — the same model gives the same patches each time. */
export function onPatches(g: THREE.BufferGeometry, first: number, total: number): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g.clone(), count = triangles(out), cols = patchColumns(total), uv = new Float32Array(count * 6)
  for (let t = 0; t < count; t++) {
    const k = first + t, cell = k >> 1, x = cell % cols, y = Math.floor(cell / cols)
    CORNERS[k & 1].forEach(([a, b], c) => { uv[t * 6 + c * 2] = (x + a) / cols; uv[t * 6 + c * 2 + 1] = (y + b) / cols })
  }
  const own = ownLayout(g)
  if (own) out.setAttribute('uvOwn', out.getAttribute(own))
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  out.userData = { patches: true }
  return out
}

/** The triangles' area in the world (m²) and on an attribute's layout (of 1), and whether the layout stays within the picture. */
export function areas(g: THREE.BufferGeometry, layout: string | null): { world: number; flat: number; inside: boolean } {
  const p = g.getAttribute('position'), uv = layout ? g.getAttribute(layout) : undefined, n = triangles(g), at = (i: number) => (g.index ? g.index.getX(i) : i)
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  let world = 0, flat = 0, inside = !!uv
  for (let t = 0; t < n; t++) {
    const i = at(t * 3), j = at(t * 3 + 1), k = at(t * 3 + 2)
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, j).sub(a); c.fromBufferAttribute(p, k).sub(a)
    world += b.cross(c).length() / 2
    if (!uv) continue
    const [ux, uy, vx, vy, wx, wy] = [uv.getX(i), uv.getY(i), uv.getX(j), uv.getY(j), uv.getX(k), uv.getY(k)]
    flat += Math.abs((vx - ux) * (wy - uy) - (wx - ux) * (vy - uy)) / 2
    if (Math.min(ux, uy, vx, vy, wx, wy) < -0.001 || Math.max(ux, uy, vx, vy, wx, wy) > 1.001) inside = false
  }
  return { world, flat, inside }
}

/** The side in pixels of a model's square bake: `texel` metres a pixel on the whole, never less than the texture it has (`have`), at most `max`;
 *  for patches a whole number of pixels a cell. Null when `max` leaves a triangle too few pixels. */
export function bakeSide(world: number, flat: number, texel: number, have: number, max: number, columns = 0): { side: number; texel: number } | null {
  const across = Math.sqrt(world / Math.max(1e-9, flat))                      // the metres the whole picture's side stands for
  let side = Math.min(max, Math.max(256, have, Math.ceil(across / texel)))
  if (columns) {
    if (columns * PATCH_MIN_PX > max) return null
    side = columns * Math.min(Math.floor(max / columns), Math.max(PATCH_MIN_PX, Math.ceil(side / columns)))
  }
  return { side, texel: +Math.min(1, Math.max(1e-5, across / side)).toFixed(5) }
}

/** A flat face's or a ground's bake: its width × height in pixels at `texel` metres, the longer side at most `max`. */
export function facePixels(w: number, h: number, texel: number, max: number): { px: [number, number]; texel: number } {
  const t = Math.max(texel, Math.max(w, h) / max)
  return { px: [Math.max(1, Math.round(w / t)), Math.max(1, Math.round(h / t))], texel: +t.toFixed(5) }
}
