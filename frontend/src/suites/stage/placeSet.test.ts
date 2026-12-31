// proto01_UIcast CW6 (04 §2): a set's faces — each kind's parts, every face's normal looking into the space, a room's faces closing the box.
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { isGround, normalOf, placeSet, setFaces } from './placeSet'
import { coverageShares, FACADE_COS, GROUND_COS, UNSEEN_COS, unseenCos } from './setBake'

describe("a place's set (CW6)", () => {
  it("builds a room's faces looking in, the front wall off by default", () => {
    const faces = setFaces({ kind: 'room', sizes: { width: 5, depth: 6, height: 2.8 } })
    expect(faces.map((f) => f.id).sort()).toEqual(['ceiling', 'floor', 'wall_back', 'wall_left', 'wall_right'])
    for (const f of faces) {
      const centre = f.origin.clone().addScaledVector(f.u, f.w / 2).addScaledVector(f.v, f.h / 2)
      const inside = new THREE.Vector3(0, 1.4, 0).sub(centre)
      expect(normalOf(f).dot(inside)).toBeGreaterThan(0)                                   // each face looks at the room's middle
    }
    const back = faces.find((f) => f.id === 'wall_back')!
    expect([back.w, back.h]).toEqual([5, 2.8])
    expect(back.origin.z).toBeCloseTo(-3, 6)
  })
  it("lays out a street, a corridor and open ground; a part turned off is left out", () => {
    const street = setFaces({ kind: 'street', sizes: { width: 12, length: 30, pavement: 2, height_l: 9, height_r: 6 }, parts: { end: false } })
    expect(street.map((f) => f.id)).toEqual(['road', 'pavement_left', 'pavement_right', 'facade_left', 'facade_right'])
    expect(street.find((f) => f.id === 'road')!.w).toBe(8)
    expect(street.find((f) => f.id === 'facade_right')!.h).toBe(6)
    const corridor = setFaces({ kind: 'corridor', sizes: { width: 2, height: 2.6, length: 12 } })
    expect(corridor.find((f) => f.id === 'wall_left')!.w).toBe(12)
    const ground = setFaces({ kind: 'ground', sizes: {} })
    expect(ground.filter((f) => f.id.startsWith('backdrop_'))).toHaveLength(12)
    for (const f of ground.filter((x) => x.id.startsWith('backdrop_'))) expect(normalOf(f).dot(f.origin.clone().negate().setY(0).normalize())).toBeGreaterThan(0.9)
  })
  it('draws each face where its frame says', () => {
    const g = placeSet({ kind: 'room', sizes: { width: 4, depth: 4, height: 3 } }, new THREE.MeshBasicMaterial())
    g.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(g)
    expect(box.min.toArray().map((v) => +v.toFixed(3) || 0)).toEqual([-2.2, -0.2, -2.2])                // K8c: the walls and slabs stand 0.2 m outside
    expect(box.max.toArray().map((v) => +v.toFixed(3))).toEqual([2.2, 3.2, 2])                         // the front wall off by default: nothing at +z
    const back = g.children.find((c) => c.userData.face === 'wall_back')!
    expect(new THREE.Vector3(0, 0, 1).applyQuaternion(back.quaternion).z).toBeCloseTo(1, 6)    // facing in (+Z)
  })
  it("W55: open ground's floor is drawn out to its backdrop and the backdrop up past the picture, their textures carried on", () => {
    const g = placeSet({ kind: 'ground', sizes: { size: 40, backdrop: 30, height: 12 } }, new THREE.MeshBasicMaterial())
    g.updateMatrixWorld(true)
    const floor = g.children.find((c) => c.userData.face === 'floor') as THREE.Mesh
    const fb = new THREE.Box3().setFromObject(floor)
    expect(fb.max.x).toBeGreaterThanOrEqual(30 / Math.cos(Math.PI / 12))                       // the ring's corners: no gap to the backdrop
    const back = g.children.find((c) => c.userData.face === 'backdrop_0') as THREE.Mesh
    const bb = new THREE.Box3().setFromObject(back)
    expect(bb.max.y).toBeCloseTo(30 * Math.tan(Math.PI / 3), 3)                                 // up to 60° from the middle
    expect(bb.min.y).toBeCloseTo(0, 6)
    // the face's own frame keeps its texture's 0..1: a vertex at the floor's far-left corner of the face reads (0, 1) wherever the plane ends
    const uv = floor.geometry.attributes.uv, pos = floor.geometry.attributes.position
    const at = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(floor.matrixWorld)
    const i0 = [0, 1, 2, 3].reduce((a, i) => (at(i).x < at(a).x || at(i).z < at(a).z ? i : a), 0)
    const p = at(i0), u = (p.x + 20) / 40, v = (20 - p.z) / 40                                  // the face: origin (−20, 0, 20), u +x, v −z
    expect([uv.getX(i0), uv.getY(i0)].map((x) => +x.toFixed(4))).toEqual([+u.toFixed(4), +v.toFixed(4)])
    const room = placeSet({ kind: 'room', sizes: { width: 4, depth: 4, height: 3 } }, new THREE.MeshBasicMaterial())
    expect(Math.max(...(room.children[0] as THREE.Mesh).geometry.attributes.uv.array)).toBe(1)  // other kinds as they were
  })
})

describe('D304: walls seen from behind', () => {
  const mat = new THREE.MeshBasicMaterial(), sides = (open: boolean, kind: 'room' | 'street') => placeSet({ kind, sizes: {} }, mat, undefined, open).children.filter((c) => c.userData.side).map((c) => c.userData.block as string)
  it('are there, grey on their outside, unless the place says they are left out', () => {
    expect(new Set(sides(false, 'room'))).toEqual(new Set(['floor', 'ceiling', 'wall_back', 'wall_left', 'wall_right']))
    expect(new Set(sides(true, 'room'))).toEqual(new Set(['floor']))
    expect(new Set(sides(true, 'street'))).toEqual(new Set(['road', 'pavement_left', 'pavement_right']))
  })
  it('keeps every face as it is seen from inside', () => {
    const faces = (open: boolean) => placeSet({ kind: 'room', sizes: {} }, mat, undefined, open).children.filter((c) => c.userData.face).map((c) => c.userData.face as string)
    expect(faces(true)).toEqual(faces(false))
  })
})

describe("D209: a street's raised pavements are drawn closed", () => {
  it('draws each kerb at the road edge looking at the road, and each near end looking out, with the pavement texture folded down', () => {
    const ps = { kind: 'street' as const, sizes: { width: 10, length: 60, pavement: 2.5, height_l: 7, height_r: 7 } }
    const mat = new THREE.MeshBasicMaterial()
    const g = placeSet(ps, mat)
    g.updateMatrixWorld(true)
    const folds = g.children.filter((c) => c.userData.kerb) as THREE.Mesh[]
    expect(folds.map((c) => c.userData.face)).toEqual(['pavement_left', 'pavement_left', 'pavement_right', 'pavement_right'])
    expect(setFaces(ps).some((f) => f.id.startsWith('kerb'))).toBe(false)                         // drawn only: the faces stay
    const box = (m: THREE.Object3D) => new THREE.Box3().setFromObject(m)
    const facing = (m: THREE.Object3D) => new THREE.Vector3(0, 0, 1).applyQuaternion(m.quaternion)
    const [kl, el, kr] = folds
    expect([box(kl).min.x, box(kl).max.x, box(kl).min.y, box(kl).max.y, box(kl).min.z, box(kl).max.z].map((v) => +v.toFixed(3))).toEqual([-2.5, -2.5, 0, 0.12, -30, 30])
    expect(facing(kl).x).toBeCloseTo(1, 6)                                                         // left kerb looks at the road (+x)
    expect(box(kr).min.x).toBeCloseTo(2.5, 6)
    expect(facing(kr).x).toBeCloseTo(-1, 6)
    expect(facing(el).z).toBeCloseTo(1, 6)                                                         // the near end looks out (+z)
    expect(box(el).max.z).toBeCloseTo(30, 6)
    expect(kl.material).toBe(mat)                                                                  // the pavement's own material
    // the left kerb's top edge carries the pavement's inner edge (u = 1), its bottom 0.12 m further in
    const uv = kl.geometry.attributes.uv, pos = kl.geometry.attributes.position
    const ys = [0, 1, 2, 3].map((i) => [pos.getY(i), uv.getX(i)] as const)
    for (const [y, u] of ys) expect(u).toBeCloseTo(y > 0 ? 1 : 1 - 0.12 / 2.5, 6)
    expect(placeSet({ ...ps, parts: { pavement_right: false } }, mat).children.filter((c) => c.userData.kerb)).toHaveLength(2)
  })
})

describe("D170: a street's fronts seen off square are the Fill's (place_sets.unseen_cos's twin)", () => {
  it('counts a facade texel under a cosine of 0.7 as unseen, every other face under 0.05', () => {
    expect(unseenCos('facade_left')).toBe(FACADE_COS)
    expect(FACADE_COS).toBe(0.7)
    expect([unseenCos('road'), unseenCos('wall_left'), unseenCos('floor'), unseenCos('end')]).toEqual([UNSEEN_COS, UNSEEN_COS, UNSEEN_COS, UNSEEN_COS])
    const px = new Uint8Array([10, 0, 0, 255, 100, 0, 0, 255, 160, 0, 0, 255, 230, 0, 0, 255])   // cosines 0.04, 0.39, 0.63, 0.90; every pixel fine
    expect(coverageShares(px)).toEqual({ seen: 0.75, bad: 0.25 })
    expect(coverageShares(px, unseenCos('facade_right'))).toEqual({ seen: 0.75, bad: 0.75 })    // the picture saw it, the Fill takes it
  })
})

describe("D172: the ground outside a room is the Fill's when seen at a slant (place_sets.unseen_cos's twin)", () => {
  it("cuts a road, a pavement and a non-room floor at 0.35, a room's floor at 0.05", () => {
    expect(GROUND_COS).toBe(0.35)
    expect([unseenCos('road', 'street'), unseenCos('pavement_left', 'street'), unseenCos('floor', 'corridor'), unseenCos('floor', 'ground')]).toEqual([GROUND_COS, GROUND_COS, GROUND_COS, GROUND_COS])
    expect([unseenCos('floor', 'room'), unseenCos('floor'), unseenCos('end', 'street')]).toEqual([UNSEEN_COS, UNSEEN_COS, UNSEEN_COS])
    expect(unseenCos('facade_left', 'street')).toBe(FACADE_COS)
    expect([isGround('pavement_right', 'street'), isGround('floor', 'room'), isGround('facade_left', 'street')]).toEqual([true, false, false])
    const px = new Uint8Array([10, 0, 0, 255, 51, 0, 0, 255, 100, 0, 0, 255, 230, 0, 0, 255])   // cosines 0.04, 0.20, 0.39, 0.90
    expect(coverageShares(px, unseenCos('road', 'street'))).toEqual({ seen: 0.75, bad: 0.5 })
    expect(coverageShares(px, unseenCos('floor', 'room'))).toEqual({ seen: 0.75, bad: 0.25 })
  })
})
