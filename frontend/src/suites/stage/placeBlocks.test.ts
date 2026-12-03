// K8c (D215, proto03 18 §4.1): a set is blocks — every kind's blocks give the faces the kind gave before, to the millimetre (so every bake,
// Fill and material carries over); each block's inner side looks into the space and its other sides out; a set that keeps its own blocks
// (K8d) is read as them.
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { blocksOf, normalOf, placeSet, setBlocks, setFaces, SET_KIND_PARTS, SET_KIND_SIZES, sideFrame, SIDES, type Face, type PlaceSetDoc, type SetKind } from './placeSet'

// ---- the faces as the kinds laid them before K8c (placeSet.ts at 517694e), the reference ----
const KERB = 0.12
const BACKDROP_FACETS = 12

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const face = (id: string, origin: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3, w: number, h: number): Face => ({ id, origin, u, v, w, h })

/** A box's six faces looking in (a room, a corridor): x ∈ [−w/2, w/2], z ∈ [−d/2, d/2], y ∈ [0, h]. */
function box(w: number, d: number, h: number): Face[] {
  return [
    face('floor', V(-w / 2, 0, d / 2), V(1, 0, 0), V(0, 0, -1), w, d),
    face('ceiling', V(-w / 2, h, -d / 2), V(1, 0, 0), V(0, 0, 1), w, d),
    face('wall_back', V(-w / 2, 0, -d / 2), V(1, 0, 0), V(0, 1, 0), w, h),
    face('wall_front', V(w / 2, 0, d / 2), V(-1, 0, 0), V(0, 1, 0), w, h),
    face('wall_left', V(-w / 2, 0, d / 2), V(0, 0, -1), V(0, 1, 0), d, h),
    face('wall_right', V(w / 2, 0, -d / 2), V(0, 0, 1), V(0, 1, 0), d, h),
  ]
}

/** A set's faces that are on, each in its own frame (metres). */
function legacyFaces(ps: PlaceSetDoc): Face[] {
  const s = { ...SET_KIND_SIZES[ps.kind], ...ps.sizes }
  const on = { ...SET_KIND_PARTS[ps.kind], ...(ps.parts ?? {}) }
  let all: Face[]
  if (ps.kind === 'room') all = box(s.width, s.depth, s.height)
  else if (ps.kind === 'corridor') all = box(s.width, s.length, s.height)
  else if (ps.kind === 'street') {
    const W = s.width, L = s.length, p = Math.min(s.pavement, W / 2 - 0.5), road = W - 2 * p
    all = [
      face('road', V(-road / 2, 0, L / 2), V(1, 0, 0), V(0, 0, -1), road, L),
      face('pavement_left', V(-W / 2, KERB, L / 2), V(1, 0, 0), V(0, 0, -1), p, L),
      face('pavement_right', V(W / 2 - p, KERB, L / 2), V(1, 0, 0), V(0, 0, -1), p, L),
      face('facade_left', V(-W / 2, 0, L / 2), V(0, 0, -1), V(0, 1, 0), L, s.height_l),
      face('facade_right', V(W / 2, 0, -L / 2), V(0, 0, 1), V(0, 1, 0), L, s.height_r),
      face('end', V(-W / 2, 0, -L / 2), V(1, 0, 0), V(0, 1, 0), W, Math.max(s.height_l, s.height_r)),
    ]
  } else {
    const R = s.backdrop, n = BACKDROP_FACETS, side = 2 * R * Math.tan(Math.PI / n)
    all = [face('floor', V(-s.size / 2, 0, s.size / 2), V(1, 0, 0), V(0, 0, -1), s.size, s.size)]
    for (let k = 0; k < n; k++) {                                            // a ring of facets facing in (a cylinder's backdrop, bakeable flat)
      const a = (k / n) * Math.PI * 2, mid = V(Math.sin(a) * R, 0, -Math.cos(a) * R)
      const u = V(Math.cos(a), 0, Math.sin(a))                                 // along the ring; u × v points at the centre
      all.push(face(`backdrop_${k}`, mid.clone().addScaledVector(u, -side / 2), u, V(0, 1, 0), side, s.height))
    }
  }
  return all.filter((f) => on[f.id.replace(/_\d+$/, '')] !== false)
}

const frame = (f: Face) => [f.id, ...f.origin.toArray(), ...f.u.toArray(), ...f.v.toArray(), f.w, f.h].map((x) => (typeof x === 'number' ? +x.toFixed(6) || 0 : x))

describe('built sets as blocks (K8c, D215)', () => {
  const cases: PlaceSetDoc[] = [
    { kind: 'room', sizes: { width: 5, depth: 6, height: 2.8 } }, { kind: 'room', sizes: { width: 4.2, depth: 7.5, height: 3.1 }, parts: { wall_front: true, ceiling: false } },
    { kind: 'corridor', sizes: { width: 2, height: 2.6, length: 12 } }, { kind: 'street', sizes: { width: 12, length: 30, pavement: 2, height_l: 9, height_r: 6 } },
    { kind: 'street', sizes: { width: 11.863, length: 30, pavement: 2, height_l: 15.961, height_r: 15.961 }, parts: { end: false } },
    { kind: 'street', sizes: { width: 3, length: 10, pavement: 2, height_l: 4, height_r: 4 } }, { kind: 'ground', sizes: {} }, { kind: 'ground', sizes: { size: 60, backdrop: 25, height: 8 } },
    ...(Object.keys(SET_KIND_SIZES) as SetKind[]).map((kind) => ({ kind, sizes: {}, parts: Object.fromEntries(Object.keys(SET_KIND_PARTS[kind]).map((k) => [k, true])) })),
  ]
  it('lays every kind so its faces are the ones it had, to the millimetre', () => {
    for (const ps of cases) expect(setFaces(ps).map(frame)).toEqual(legacyFaces(ps).map(frame))
  })
  it("looks into the space with its inner side and out with the others; a set's own blocks are read as they are", () => {
    for (const b of blocksOf({ kind: 'room', sizes: { width: 5, depth: 6, height: 2.8 } })) {
      const c = new THREE.Vector3(b.pos[0], b.pos[1] + b.size[1] / 2, b.pos[2])                         // the block's middle
      for (const side of SIDES) {
        const f = sideFrame(b, side)
        const mid = f.origin.clone().addScaledVector(f.u, f.w / 2).addScaledVector(f.v, f.h / 2)
        expect(normalOf(f).dot(mid.clone().sub(c))).toBeGreaterThan(0)                                // every side's normal points out of its box
      }
    }
    const own: PlaceSetDoc = { kind: 'room', sizes: {}, blocks: [{ id: 'wall_back', part: 'wall', pos: [1, 0, -4], size: [2, 3, 0.2], inner: 'pz' }] }
    expect(setBlocks(own)).toHaveLength(1)
    expect(frame(setFaces(own)[0])).toEqual(['wall_back', 0, 0, -3.9, 1, 0, 0, 0, 1, 0, 2, 3])
    const g = placeSet(own, new THREE.MeshBasicMaterial())
    expect(g.children.filter((c) => c.userData.face === 'wall_back')).toHaveLength(1)
    expect(g.children.filter((c) => c.userData.block === 'wall_back').map((c) => c.userData.side).sort()).toEqual(['nx', 'ny', 'nz', 'px', 'py'])   // drawn whole
  })
})
