// proto01_UIcast CW6 (04 §2): a place's set — a few faces with sizes in one of four kinds. Pure: the faces' frames (a corner, two axes,
// a size) are what the engine draws, what the bake renders straight on (one texture a face) and what the picture view outlines. Every
// kind is centred on its own origin, as the fit (orchestrator/loom2/set_fit.py) centres it; each face's normal (u × v) looks into the
// space, so a camera inside sees its front.
// K8c (D215, proto03 18 §4.1): a set is blocks — each part a box (a floor slab, a wall, a row of fronts, a backdrop panel) whose side facing
// the space is the face, with the face's id and its frame to the millimetre (so every bake, Fill and material carries over). The kinds lay
// them (`blocksOf`) until a set keeps its own (`PlaceSetDoc.blocks`, K8d); a block is drawn whole, its other sides the set's grey, so a
// camera outside sees solid walls instead of a doll's house. D304 (4d): a doll's house again where the place says so (`open`): what closes the
// space — walls, ceiling, fronts, backdrop — is drawn by its face alone, which is seen from inside only; the ground and the kerbs stay whole.
import * as THREE from 'three'

export type SetKind = 'room' | 'street' | 'corridor' | 'ground'
/** D172 (E48): the faces walked on — outside a room filled from above, their grazing part too (place_sets.GROUND_FACES). */
export const GROUND_PARTS = ['floor', 'road', 'pavement']
export const isGround = (id: string, kind: SetKind): boolean => kind !== 'room' && GROUND_PARTS.includes(id.split('_')[0])
/** K8c: a box's side — ±x, ±y, ±z of the block before its turn. */
export type Side = 'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz'
/** K8c (D215): a block of a set — its bottom centre, its width × height × depth (metres), its turn about the vertical (radians) and the side
 *  that faces into the space: that side is the face `id`. */
export interface SetBlock { id: string; part: string; pos: number[]; size: number[]; yaw?: number; inner: Side }   // pos and size: three numbers each
export interface PlaceSetDoc { kind: SetKind; sizes: Record<string, number>; parts?: Record<string, boolean>; faces?: { id: string; texture_asset_id?: string | null; texel_m?: number }[]; blocks?: SetBlock[] | null }
export interface Face { id: string; origin: THREE.Vector3; u: THREE.Vector3; v: THREE.Vector3; w: number; h: number }

export const SET_KIND_SIZES: Record<SetKind, Record<string, number>> = {
  room: { width: 5, depth: 6, height: 2.8 },
  corridor: { width: 2, height: 2.6, length: 12 },
  street: { width: 12, length: 30, pavement: 2, height_l: 9, height_r: 9 },
  ground: { size: 40, backdrop: 30, height: 12 },
}
/** The parts a kind has, and which are on by default (a room's front wall off: the camera usually stands there). */
export const SET_KIND_PARTS: Record<SetKind, Record<string, boolean>> = {
  room: { floor: true, ceiling: true, wall_back: true, wall_left: true, wall_right: true, wall_front: false },
  corridor: { floor: true, ceiling: true, wall_left: true, wall_right: true, wall_back: true, wall_front: false },
  street: { road: true, pavement_left: true, pavement_right: true, facade_left: true, facade_right: true, end: true },
  ground: { floor: true, backdrop: true },
}
const KERB = 0.12
const BACKDROP_FACETS = 12
const SLAB = 0.2, WALL = 0.2, FRONT = 1, BACKDROP_DEPTH = 0.5       // K8c: how thick a set's blocks are behind their faces (drawn only)

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const face = (id: string, origin: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3, w: number, h: number): Face => ({ id, origin, u, v, w, h })

const Y = new THREE.Vector3(0, 1, 0)
/** K8c: a side of a block in its own frame (a corner, two axes, a size) before the block's turn: u × v looks out of the box. */
function localSide(w: number, h: number, d: number, side: Side): [THREE.Vector3, THREE.Vector3, THREE.Vector3, number, number] {
  switch (side) {
    case 'px': return [V(w / 2, 0, d / 2), V(0, 0, -1), V(0, 1, 0), d, h]
    case 'nx': return [V(-w / 2, 0, -d / 2), V(0, 0, 1), V(0, 1, 0), d, h]
    case 'py': return [V(-w / 2, h, d / 2), V(1, 0, 0), V(0, 0, -1), w, d]
    case 'ny': return [V(-w / 2, 0, -d / 2), V(1, 0, 0), V(0, 0, 1), w, d]
    case 'pz': return [V(-w / 2, 0, d / 2), V(1, 0, 0), V(0, 1, 0), w, h]
    case 'nz': return [V(w / 2, 0, -d / 2), V(-1, 0, 0), V(0, 1, 0), w, h]
  }
}
export const SIDES: Side[] = ['px', 'nx', 'py', 'ny', 'pz', 'nz']

/** K8c: a block's side as a face frame in the set (the inner side carries the block's id; another `id:side`). */
export function sideFrame(b: SetBlock, side: Side): Face {
  const [o, u, v, fw, fh] = localSide(b.size[0], b.size[1], b.size[2], side)
  const yaw = b.yaw ?? 0
  const at = (x: THREE.Vector3) => x.applyAxisAngle(Y, yaw)
  return face(side === b.inner ? b.id : `${b.id}:${side}`, at(o).add(V(b.pos[0], b.pos[1], b.pos[2])), at(u), at(v), fw, fh)
}

const block = (id: string, part: string, pos: [number, number, number], size: [number, number, number], inner: Side, yaw = 0): SetBlock => ({ id, part, pos, size, inner, ...(yaw ? { yaw } : {}) })

/** K8c (D215): the blocks a kind lays — each block's inner side where the kind's face is. A room's (or a corridor's) slabs and walls stand
 *  outside its space; a street's road slab, its pavements (KERB high: their inner edge and near end are the kerb, D209), its rows of fronts
 *  and its far end; open ground's floor slab and its ring of backdrop panels. */
export function blocksOf(ps: PlaceSetDoc): SetBlock[] {
  const s = { ...SET_KIND_SIZES[ps.kind], ...ps.sizes }
  const on = { ...SET_KIND_PARTS[ps.kind], ...(ps.parts ?? {}) }
  let all: SetBlock[]
  if (ps.kind === 'room' || ps.kind === 'corridor') {
    const w = s.width, d = ps.kind === 'room' ? s.depth : s.length, h = s.height
    all = [
      block('floor', 'floor', [0, -SLAB, 0], [w, SLAB, d], 'py'),
      block('ceiling', 'ceiling', [0, h, 0], [w, SLAB, d], 'ny'),
      block('wall_back', 'wall', [0, 0, -d / 2 - WALL / 2], [w, h, WALL], 'pz'),
      block('wall_front', 'wall', [0, 0, d / 2 + WALL / 2], [w, h, WALL], 'nz'),
      block('wall_left', 'wall', [-w / 2 - WALL / 2, 0, 0], [WALL, h, d], 'px'),
      block('wall_right', 'wall', [w / 2 + WALL / 2, 0, 0], [WALL, h, d], 'nx'),
    ]
  } else if (ps.kind === 'street') {
    const W = s.width, L = s.length, p = Math.min(s.pavement, W / 2 - 0.5), road = W - 2 * p
    all = [
      block('road', 'road', [0, -SLAB, 0], [road, SLAB, L], 'py'),
      block('pavement_left', 'pavement', [-W / 2 + p / 2, 0, 0], [p, KERB, L], 'py'),
      block('pavement_right', 'pavement', [W / 2 - p / 2, 0, 0], [p, KERB, L], 'py'),
      block('facade_left', 'facade', [-W / 2 - FRONT / 2, 0, 0], [FRONT, s.height_l, L], 'px'),
      block('facade_right', 'facade', [W / 2 + FRONT / 2, 0, 0], [FRONT, s.height_r, L], 'nx'),
      block('end', 'end', [0, 0, -L / 2 - FRONT / 2], [W, Math.max(s.height_l, s.height_r), FRONT], 'pz'),
    ]
  } else {
    const R = s.backdrop, n = BACKDROP_FACETS, side = 2 * R * Math.tan(Math.PI / n)
    all = [block('floor', 'floor', [0, -SLAB, 0], [s.size, SLAB, s.size], 'py')]
    for (let k = 0; k < n; k++) {                                            // a ring of panels facing in (a cylinder's backdrop, bakeable flat)
      const a = (k / n) * Math.PI * 2
      const inward = V(-Math.sin(a), 0, Math.cos(a)), mid = V(Math.sin(a) * R, 0, -Math.cos(a) * R)
      const c = mid.addScaledVector(inward, -BACKDROP_DEPTH / 2)
      all.push(block(`backdrop_${k}`, 'backdrop', [c.x, 0, c.z], [side, s.height, BACKDROP_DEPTH], 'pz', -a))
    }
  }
  return all.filter((b) => on[b.id.replace(/_\d+$/, '')] !== false)
}

/** The set's blocks: its own (K8d), else the ones its kind lays. */
export const setBlocks = (ps: PlaceSetDoc): SetBlock[] => ps.blocks ?? blocksOf(ps)

/** A set's faces that are on, each in its own frame (metres) — K8c: its blocks' inner sides. */
export function setFaces(ps: PlaceSetDoc): Face[] {
  return setBlocks(ps).map((b) => sideFrame(b, b.inner))
}

/** A face's outward normal into the space (u × v). */
export const normalOf = (f: Face) => new THREE.Vector3().crossVectors(f.u, f.v).normalize()

/** W55: an open ground's backdrop is drawn up to this elevation from the ground's middle — the picture's sky carried on above it. */
const BACKDROP_REACH_DEG = 60

/** W55: how far a face is drawn past its own frame, in metres along its u (before, after) and its v (below, above). An open ground's
 *  floor (`size`, 40 m) stopped 10 m short of its backdrop's ring (`backdrop`, 30 m) and its backdrop 12 m up: a low camera saw black
 *  between them, a raised one black above (the Harbour pier's plates, 5–30 % of the frame). The floor is drawn out to the ring and the
 *  backdrop up to BACKDROP_REACH_DEG, their textures' edges carried on (clamped); the faces themselves — what is baked and filled — stay. */
export function drawnPast(ps: PlaceSetDoc, f: Face): [number, number, number, number] {
  if (ps.kind !== 'ground') return [0, 0, 0, 0]
  const s = { ...SET_KIND_SIZES.ground, ...ps.sizes }
  if (f.id === 'floor') { const out = Math.max(0, s.backdrop / Math.cos(Math.PI / BACKDROP_FACETS) - s.size / 2) + 0.5; return [out, out, out, out] }
  if (f.id.startsWith('backdrop_')) return [0, 0, 0, Math.max(0, s.backdrop * Math.tan(THREE.MathUtils.degToRad(BACKDROP_REACH_DEG)) - s.height)]
  return [0, 0, 0, 0]
}

/** The set drawn: a plane mesh per face (its own UVs 0..1 across the face; W55: past its frame where drawnPast says, the UVs running on
 *  past 0..1 so a texture's edge is carried on), named by the face (`userData.face`). K8c: each block whole — its other sides planes of the
 *  set's grey (`userData.block`, `userData.side`), a pavement's kerb and near end its texture folded down (D209, `userData.kerb`). */
const CLOSES = new Set(['wall', 'ceiling', 'facade', 'end', 'backdrop'])
export function placeSet(ps: PlaceSetDoc, mat: THREE.Material, textured?: (id: string) => THREE.Material | null, open = false): THREE.Group {
  const g = new THREE.Group()
  for (const b of setBlocks(ps)) {
    const f = sideFrame(b, b.inner)
    const [l, r, bl, a] = drawnPast(ps, f)
    const m = planeOf(f, textured?.(f.id) ?? mat, [l, r, bl, a])
    m.userData.face = f.id
    g.add(m)
    const kerb = b.part === 'pavement' ? (b.pos[0] < 0 ? ['px', 'pz'] : ['nx', 'pz']) : []                // drawn as the pavement folded down
    if (!open || !CLOSES.has(b.part)) for (const side of SIDES) {
      if (side === b.inner || kerb.includes(side)) continue
      const o = planeOf(sideFrame(b, side), mat, [0, 0, 0, 0])
      o.userData.block = b.id
      o.userData.side = side
      g.add(o)
    }
    if (b.part === 'pavement') for (const k of kerbOf(f)) g.add(foldMesh(k, m.material as THREE.Material, f.id))
  }
  return g
}

/** A face's plane (W55: drawn past its frame by [before, after, below, above] metres, the UVs running on past 0..1). */
function planeOf(f: Face, mat: THREE.Material, [l, r, b, a]: [number, number, number, number]): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(f.w + l + r, f.h + b + a)
  const cx = (f.w + r - l) / 2, cy = (f.h + a - b) / 2                       // the drawn plane's middle in the face's frame
  if (l || r || b || a) {
    const pos = geo.attributes.position, uv = geo.attributes.uv
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + cx) / f.w, (pos.getY(i) + cy) / f.h)
    uv.needsUpdate = true
  }
  const m = new THREE.Mesh(geo, mat)
  const n = normalOf(f)
  m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f.u, f.v, n))   // the plane's +X along u, +Y along v, facing n
  m.position.copy(f.origin).addScaledVector(f.u, cx).addScaledVector(f.v, cy)
  return m
}

/** D209 (E76): a raised pavement's sides drawn closed — the kerb along its inner edge (looking at the road) and its near end (looking out
 *  of the street; the far end meets the end wall). Each carries the pavement's texture folded down over that edge: `uv(s, t)` maps the
 *  strip's along (s) and down (t, 0 at the top, in metres) to the pavement's own 0..1. Drawn only — what is baked and filled stays. */
interface Fold { origin: THREE.Vector3; u: THREE.Vector3; w: number; h: number; uv: (s: number, t: number) => [number, number] }
export function kerbOf(f: Face): Fold[] {
  const p = f.w, L = f.h, base = f.origin.clone().setY(f.origin.y - KERB)
  return [
    f.id === 'pavement_left'                                                   // the kerb: along the pavement's inner edge
      ? { origin: base.clone().setX(f.origin.x + p), u: V(0, 0, -1), w: L, h: KERB, uv: (s, t) => [1 - t / p, s / L] }
      : { origin: base.clone().setZ(f.origin.z - L), u: V(0, 0, 1), w: L, h: KERB, uv: (s, t) => [t / p, 1 - s / L] },
    { origin: base.clone(), u: V(1, 0, 0), w: p, h: KERB, uv: (s, t) => [s / p, t / L] },   // the near end (z = L/2), looking +z
  ]
}
function foldMesh(k: Fold, mat: THREE.Material, id: string): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(k.w, k.h)
  const pos = geo.attributes.position, uv = geo.attributes.uv
  for (let i = 0; i < pos.count; i++) uv.setXY(i, ...k.uv(pos.getX(i) + k.w / 2, k.h / 2 - pos.getY(i)))
  uv.needsUpdate = true
  const m = new THREE.Mesh(geo, mat)
  const v = V(0, 1, 0)
  m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(k.u, v, new THREE.Vector3().crossVectors(k.u, v)))
  m.position.copy(k.origin).addScaledVector(k.u, k.w / 2).addScaledVector(v, k.h / 2)
  m.userData.face = id
  m.userData.kerb = true
  return m
}
