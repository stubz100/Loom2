// D283: a bake's layout — a patch a triangle that no other lies on, the same each time; the sizes in pixels
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { areas, bakeSide, facePixels, onPatches, ownLayout, patchColumns, triangles, worldGeometry } from './shapeParts'

const inside = (p: number[], t: number[][]) => {
  const s = (a: number[], b: number[]) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
  const d = [s(t[0], t[1]), s(t[1], t[2]), s(t[2], t[0])]
  return d.every((x) => x >= 0) || d.every((x) => x <= 0)
}

describe('a patch a triangle (D283)', () => {
  const box = new THREE.BoxGeometry(1, 2, 3), n = triangles(box)
  it('gives every triangle a place of its own, within the picture, and keeps the layout it had', () => {
    const g = onPatches(box, 0, n), uv = g.getAttribute('uv')
    expect([n, triangles(g), patchColumns(n)]).toEqual([12, 12, 3])
    const tri = Array.from({ length: n }, (_, t) => [0, 1, 2].map((c) => [uv.getX(t * 3 + c), uv.getY(t * 3 + c)]))
    expect(tri.flat(2).every((v) => v > 0 && v < 1)).toBe(true)
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j) for (const p of tri[i]) expect(inside(p, tri[j])).toBe(false)
    expect(g.getAttribute('uvOwn').count).toBe(36)
  })
  it('is the same however often it is made, and by parts', () => {
    const once = onPatches(box, 0, 24), again = onPatches(once, 0, 24), second = onPatches(box, 12, 24)
    expect([...again.getAttribute('uv').array]).toEqual([...once.getAttribute('uv').array])
    expect([...again.getAttribute('uvOwn').array]).toEqual([...once.getAttribute('uvOwn').array])       // the model's own layout, not the patches
    expect([...second.getAttribute('uv').array]).not.toEqual([...once.getAttribute('uv').array])
  })
})

describe("a model's own layout (D283)", () => {
  it("is never an earlier cast's patches: a model with none has none, however often it is cast onto", () => {
    const bare = new THREE.BoxGeometry(1, 1, 1); bare.deleteAttribute('uv')
    const once = onPatches(bare, 0, 12), drawn = worldGeometry(new THREE.Mesh(once), new THREE.Matrix4()), again = onPatches(drawn, 0, 12)
    expect([ownLayout(bare), ownLayout(once), ownLayout(drawn), ownLayout(again)]).toEqual([null, null, null, null])
    expect([...again.getAttribute('uv').array]).toEqual([...once.getAttribute('uv').array])
    expect(ownLayout(new THREE.BoxGeometry())).toBe('uv')
    expect(ownLayout(worldGeometry(new THREE.Mesh(onPatches(new THREE.BoxGeometry(), 0, 12)), new THREE.Matrix4()))).toBe('uvOwn')
  })
})

describe('a bake on a model or a face (D283)', () => {
  it('reads a mesh where it stands: its size, its normals outward', () => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(0, 5, 0), new THREE.Quaternion(), new THREE.Vector3(2, 1, 1))
    const g = worldGeometry(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)), m)
    expect(areas(g, 'uv')).toMatchObject({ world: 10, inside: true })
    g.computeBoundingBox()
    expect(g.boundingBox!.min.toArray()).toEqual([-1, 4.5, -0.5])
    expect(g.getAttribute('normal').getX(0)).toBe(1)
  })
  it('knows a layout that leaves the picture, and one that is not there', () => {
    const g = new THREE.PlaneGeometry(1, 1), uv = g.getAttribute('uv') as THREE.BufferAttribute
    uv.setXY(0, 0, 3)
    expect(areas(g, 'uv').inside).toBe(false)
    g.deleteAttribute('uv')
    expect(areas(g, 'uv').inside).toBe(false)
  })
  it('sizes a model by its texel, never under the texture it has nor over the largest side', () => {
    expect(bakeSide(4, 1, 0.002, 0, 2048)).toEqual({ side: 1000, texel: 0.002 })
    expect(bakeSide(4, 1, 0.01, 1024, 2048)!.side).toBe(1024)
    expect(bakeSide(4, 1, 0.0005, 0, 2048)!.side).toBe(2048)
  })
  it('gives patches whole pixels, and says when they have no room', () => {
    const cols = patchColumns(49_279)
    expect(bakeSide(1, 0.4, 0.01, 0, 2048, cols)!.side % cols).toBe(0)
    expect(bakeSide(1, 0.4, 0.01, 0, 2048, patchColumns(1_000_000))).toBeNull()
  })
  it('sizes a ground by its texel, coarser when it is too wide', () => {
    expect(facePixels(10, 5, 0.01, 2048)).toEqual({ px: [1000, 500], texel: 0.01 })
    expect(facePixels(40, 40, 0.01, 2048).px).toEqual([2048, 2048])
  })
})
