// PW2b (D273): a block's faces as world frames for the cast — sized and placed by its transform, u × v outward, those facing a camera
import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { blockFaces, facingFaces } from './project'

const at = (pos: number[], rot: number[], scale: number[]) => ({ transform: { pos, rot, scale } })
const centre = (f: ReturnType<typeof blockFaces>[number]) => f.origin.clone().addScaledVector(f.u, f.w / 2).addScaledVector(f.v, f.h / 2).toArray().map((x) => +x.toFixed(4))
const normal = (f: ReturnType<typeof blockFaces>[number]) => new THREE.Vector3().crossVectors(f.u, f.v).toArray().map((x) => Math.round(x) + 0)

describe('a block cast onto (PW2b)', () => {
  it('has six faces at its size, standing on its foot, each normal outward', () => {
    const f = Object.fromEntries(blockFaces(at([1, 0, -2], [0, 0, 0], [2, 1, 0.5])).map((x) => [x.id, x]))
    expect([f.front.w, f.front.h]).toEqual([2, 1])
    expect([f.left.w, f.left.h]).toEqual([0.5, 1])
    expect([f.top.w, f.top.h]).toEqual([2, 0.5])
    expect(centre(f.front)).toEqual([1, 0.5, -1.75])
    expect(centre(f.top)).toEqual([1, 1, -2])
    expect(normal(f.front)).toEqual([0, 0, 1])
    expect(normal(f.right)).toEqual([1, 0, 0])
    expect(normal(f.top)).toEqual([0, 1, 0])
    expect(normal(f.bottom)).toEqual([0, -1, 0])
  })

  it('turns its faces with it', () => {
    const f = Object.fromEntries(blockFaces(at([0, 0, 0], [0, 90, 0], [1, 1, 1])).map((x) => [x.id, x]))
    expect(normal(f.front)).toEqual([1, 0, 0])                                   // its front turned a quarter to +x
  })

  it('reaches the faces a camera sees the front of', () => {
    const ids = facingFaces(blockFaces(at([0, 0, 0], [0, 0, 0], [1, 1, 1])), [3, 2, 4]).map((f) => f.id).sort()
    expect(ids).toEqual(['front', 'right', 'top'])
  })
})
