// D284: a 3D model is read once for every engine that shows it, and freed with the last of them.
import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { freeSharedGlbs, sharedGlb } from './glbCache'

const model = () => {
  const g = new THREE.Group(), tex = new THREE.Texture(), mat = new THREE.MeshStandardMaterial({ map: tex }), geo = new THREE.BoxGeometry()
  g.add(new THREE.Mesh(geo, mat))
  const freed = { geo: vi.fn(), mat: vi.fn(), tex: vi.fn() }
  geo.addEventListener('dispose', freed.geo); mat.addEventListener('dispose', freed.mat); tex.addEventListener('dispose', freed.tex)
  return { g, freed }
}
const mesh = (o: THREE.Object3D) => o.children[0] as THREE.Mesh

describe('the shared models', () => {
  it('reads a model once for two engines, each with a clone of its own on the same geometry and material', async () => {
    const { g, freed } = model(), read = vi.fn(async () => g), view = {}, jobs = {}
    const [a, b] = await Promise.all([sharedGlb(view, 'one', read), sharedGlb(jobs, 'one', read)])
    expect(read).toHaveBeenCalledTimes(1)
    expect(a).not.toBe(b)
    expect(mesh(a).geometry).toBe(mesh(b).geometry)
    expect(mesh(a).material).toBe(mesh(b).material)
    freeSharedGlbs(jobs); await Promise.resolve(); await Promise.resolve()
    expect(freed.geo).not.toHaveBeenCalled()                                         // the view still shows it
    await sharedGlb(jobs, 'one', read)
    expect(read).toHaveBeenCalledTimes(1)
    freeSharedGlbs(jobs); freeSharedGlbs(view)
    await vi.waitFor(() => expect(freed.geo).toHaveBeenCalledTimes(1))
    expect(freed.mat).toHaveBeenCalledTimes(1); expect(freed.tex).toHaveBeenCalledTimes(1)
    await sharedGlb(view, 'one', read)
    expect(read).toHaveBeenCalledTimes(2)                                            // gone with its last holder: read again
    freeSharedGlbs(view)
  })
  it('tries a failed read again', async () => {
    const { g } = model(), read = vi.fn<() => Promise<THREE.Object3D>>().mockRejectedValueOnce(new Error('no file')).mockResolvedValue(g), view = {}
    await expect(sharedGlb(view, 'two', read)).rejects.toThrow('no file')
    await expect(sharedGlb(view, 'two', read)).resolves.toBeTruthy()
    expect(read).toHaveBeenCalledTimes(2)
    freeSharedGlbs(view)
  })
})
