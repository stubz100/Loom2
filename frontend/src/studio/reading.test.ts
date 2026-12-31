// proto05 wave 3, 3b (D300): a reading of a picture's people turned into an arrangement. The reading is a real one (fixtures/people_read.json): two
// people of a picture made from a clay whose camera is known (1.55 m high, 9.5° down, 28 mm), a face on a portrait, and somebody who points.
import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import real from '../../../orchestrator/tests/fixtures/people_read.json'
import { DEFAULT_BODY } from '../suites/stage/body'
import { mannequin, type Joint } from '../suites/stage/builders'
import { arrange, heightOf, lines, poseAsRead, sizeOf, small, tiltOf, whereIn, whoIsWho, type Chosen, type PeopleRead } from './reading'

const kept = real as unknown as PeopleRead & { pointing: PeopleRead['people'] }
const pointing = { ...kept, people: kept.pointing }
const WHOLE = { x: 0, y: 0, width: 1 }, OPEN = { tilt: null, height: null, floor: true }
const who = (n: number, member: string | null = null): Chosen => ({ n, member, version: member && 'v1', body: null })
const both = [who(0, 'walter'), who(1, 'mara')]
/** loom2's own figure in a pose as it was read. */
function figure(p: ReturnType<typeof poseAsRead>) { const m = mannequin(new THREE.MeshBasicMaterial(), undefined, p.joints as Record<Joint, number[]>, null, p.ground ?? 0); m.root.updateMatrixWorld(true); return m.joints }
const facing = (yaw: number) => [Math.sin(THREE.MathUtils.degToRad(yaw)), Math.cos(THREE.MathUtils.degToRad(yaw))]

describe('the camera', () => {
  it('looks down and stands as high as the one the picture was made with', () => {
    const tilt = tiltOf(kept, both)
    expect(Math.abs(tilt - 9.5)).toBeLessThan(3)
    expect(Math.abs(heightOf(kept, both, tilt) - 1.55)).toBeLessThan(0.25)
  })
  it('is where the author says, when they say it', () => {
    const a = arrange(kept, both, { tilt: 30, height: 2.5, floor: true }, WHOLE, 16 / 9, 16 / 9)
    expect(a.pos[1]).toBe(2.5)
    const [x, y, z] = a.target.map((v, i) => v - a.pos[i])
    expect(THREE.MathUtils.radToDeg(Math.atan2(-y, Math.hypot(x, z)))).toBeCloseTo(30, 0)
    expect(a.people.every((p) => p.pos[1] === 0)).toBe(true)
  })
  it('sees through the framing: closer, and turned to its middle', () => {
    const whole = arrange(kept, both, OPEN, WHOLE, 16 / 9, 16 / 9), right = arrange(kept, both, OPEN, { x: 0.5, y: 0.25, width: 0.5 }, 16 / 9, 16 / 9)
    expect([whole.lens_mm, right.lens_mm]).toEqual([28, 56])
    expect(right.pos).toEqual(whole.pos)                                                                            // it stays where it is
    expect(right.target[0]).toBeGreaterThan(0.5); expect(whole.target[0]).toBeCloseTo(0, 5)
    expect(right.people).toEqual(whole.people)
  })
})

describe('the people', () => {
  const a = arrange(kept, both, OPEN, WHOLE, 16 / 9, 16 / 9)
  it('stand where they are in the picture', () => {
    // each one's hips, seen by the arrangement's own camera, are where the reading saw them
    const cam = new THREE.PerspectiveCamera(); cam.position.fromArray(a.pos); cam.lookAt(new THREE.Vector3().fromArray(a.target)); cam.updateMatrixWorld()
    a.people.forEach((p, i) => {
      const v = new THREE.Vector3(p.pos[0], 0.95, p.pos[2]).applyMatrix4(cam.matrixWorldInverse), h = kept.people[i].now.hips
      expect(v.x / v.z).toBeCloseTo(h[0] / h[2], 1); expect(Math.abs(v.y / v.z - h[1] / h[2])).toBeLessThan(0.06)
    })
    expect([a.people[0].member, a.people[1].member]).toEqual(['walter', 'mara'])
  })
  it('face each other, as they do in it', () => {
    const [w, m] = a.people, way = [m.pos[0] - w.pos[0], m.pos[2] - w.pos[2]], l = Math.hypot(way[0], way[1]), towards = (yaw: number) => (facing(yaw)[0] * way[0] + facing(yaw)[1] * way[1]) / l
    expect(towards(w.yaw!)).toBeGreaterThan(0.6); expect(towards(m.yaw!)).toBeLessThan(-0.6)
  })
  it('do not stoop: the reading leans at rest, the figure does not', () => {
    for (const p of a.people) {
      const joints = figure(p), lean = (k: Joint) => { const up = new THREE.Vector3(0, 1, 0).applyQuaternion(joints[k].getWorldQuaternion(new THREE.Quaternion())); return THREE.MathUtils.radToDeg(Math.acos(Math.min(1, up.y))) }
      expect(lean('spine')).toBeLessThan(10); expect(lean('head')).toBeLessThan(16)
    }
  })
  it('hold their arms as they do in it', () => {
    const tilt = tiltOf(pointing, [who(0), who(1)]), up = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -THREE.MathUtils.degToRad(tilt))
    let highest = -1
    kept.pointing.forEach(({ now }, n) => {
      const p = poseAsRead(pointing, who(n), tilt), j = figure(p), turn = up.clone().premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -THREE.MathUtils.degToRad(p.yaw!)))
      for (const s of ['r', 'l'] as const) {
        const read = new THREE.Vector3(...(now[`${s}_lower`].slice(0, 3) as [number, number, number])).sub(new THREE.Vector3(...(now[`${s}_upper`].slice(0, 3) as [number, number, number]))).normalize().applyQuaternion(turn)
        const made = j[`${s}_elbow`].getWorldPosition(new THREE.Vector3()).sub(j[`${s}_shoulder`].getWorldPosition(new THREE.Vector3())).normalize()
        expect(THREE.MathUtils.radToDeg(made.angleTo(read))).toBeLessThan(3)
        highest = Math.max(highest, read.y)
      }
    })
    expect(highest).toBeGreaterThan(-0.6)                                                                            // … and one of the four does point
  })
  it('are as tall as the floor under their feet makes them, where nobody said how tall they are', () => {
    const tall = { ...DEFAULT_BODY, height_m: 1.75 }, foot = ['x', 'y', 'z'].map((_, i) => (kept.people[1].now.r_foot[i] + kept.people[1].now.l_foot[i]) / 2)
    const child = { ...kept.people[1], now: Object.fromEntries(Object.entries(kept.people[1].now).map(([k, v]) => [k, [...v.slice(0, 3).map((x, i) => foot[i] + 0.6 * (x - foot[i])), ...v.slice(3)]])) }
    const sizes = (p: PeopleRead['people'][number], floor = true) => arrange({ ...kept, people: [kept.people[0], p] }, [{ ...who(0), body: tall }, who(1)], { ...OPEN, tilt: 9.5, floor }, WHOLE, 16 / 9, 16 / 9).people.map((x) => x.size!)
    expect(sizes(kept.people[1])[0]).toBe(1); expect(sizes(kept.people[1])[1]).toBeGreaterThan(0.85); expect(sizes(kept.people[1])[1]).toBeLessThan(1.15)
    expect(sizes(child)[1] / sizes(kept.people[1])[1]).toBeCloseTo(0.6, 1)
    expect(sizes(child, false)[1]).toBe(1)                                                                          // not on the floor: nothing says how tall
  })
  it('stand farther away when they are taller than they were taken for', () => {
    const tall = { ...who(0), body: { height_m: 2.1 } as Chosen['body'] }, small_ = { ...who(0), body: { height_m: 1.2 } as Chosen['body'] }
    expect(sizeOf(kept, tall) / sizeOf(kept, small_)).toBeCloseTo(2.1 / 1.2, 5)
  })
})

describe('who they are', () => {
  it('tells a face on a portrait from somebody of the scene', () => {
    expect([...small(kept, 0.4)]).toEqual([2])
    expect([...small({ ...kept, people: [...kept.people.slice(0, 1), { ...kept.people[1], box: [0.1, 0.4, 0.2, 0.68] }] }, 0.4)]).toEqual([])    // far back, but a quarter of the picture
  })
  it('goes by the outlines, one person each', () => {
    const at = (n: number) => kept.people[n].box!.map((v) => Math.min(1, v))
    const known = whoIsWho(kept, [{ member: 'mara', version: 'v2', box: at(1) }, { member: 'walter', version: 'v1', box: at(0) }, { member: 'lamp', version: 'v1', box: [0.4, 0.8, 0.5, 0.9] }])
    expect([...known]).toEqual(expect.arrayContaining([[0, { member: 'walter', version: 'v1' }], [1, { member: 'mara', version: 'v2' }]])); expect(known.size).toBe(2)
  })
  it('is drawn over them', () => {
    const [x0, y0, x1, y1] = kept.people[1].box!
    for (const [x, y] of lines(kept, 1, 16 / 9).flat()) { expect(x).toBeGreaterThan(x0 - 0.02); expect(x).toBeLessThan(x1 + 0.02); expect(y).toBeGreaterThan(y0 - 0.02); expect(y).toBeLessThan(y1 + 0.02) }
  })
})

describe('where they stand, in words', () => {
  const at = (...xs: (number | null)[]) => ({ ...kept, people: xs.map((x) => ({ ...kept.people[0], box: x == null ? null : [x, 0.2, x + 0.1, 0.9] })) }) as PeopleRead
  it('goes from the left to the right, whatever the order they were read in', () => {
    expect([...whereIn(at(0.7, 0.1), [0, 1])].sort()).toEqual([[0, 'at the right'], [1, 'at the left']])
    expect(whereIn(at(0.7, 0.1, 0.4), [0, 1, 2]).get(2)).toBe('in the middle')
    expect([...whereIn(at(0.1, 0.3, 0.5, 0.7), [0, 1, 2, 3]).values()]).toEqual(['at the left', '2nd from the left', '3rd from the left', 'at the right'])
  })
  it('says nothing of one alone, nor of somebody left out', () => {
    expect(whereIn(at(0.7), [0]).size).toBe(0)
    expect(whereIn(at(0.7, 0.1), [0]).size).toBe(0)
    expect(whereIn(at(0.7, null), [0, 1]).size).toBe(0)
  })
})
