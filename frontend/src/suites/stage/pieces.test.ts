// PW3 (D275): a place's pieces in a scene — stood with the set that carries them, one thing to pick, taken apart and put back unchanged
import { describe, expect, it } from 'vitest'
import type { StageDoc, StageObject } from '../../api/types'
import { asPiece, canBePiece, inScene, inSet, isPieceId, originOf, piecesOf } from './pieces'
import { useStory } from '../story/storyStore'
import { middleOfPlace, named } from './placePieces'
import { REPEAT_START } from './repeat'
import { expanded } from './scatter'

const thing = (id: string, extra: Partial<StageObject> = {}): StageObject => ({ id, kind: 'prop', name: id, preset: 'block', asset_id: null, transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] },
  visible: true, locked: false, parent: null, parent_joint: null, view_layer: null, repeat: null, surfaces: {}, pieces: [], pieces_out: false, piece_of: null, ground: null, sky: null, ...extra }) as unknown as StageObject
const at = (pos: number[], yaw = 0) => ({ pos, rot: [0, yaw, 0], scale: [1, 1, 1] })
const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 3))

describe('a place of several pieces (PW3)', () => {
  it('stands its pieces with the set, turned and moved with it', () => {
    const place = thing('set1', { kind: 'set', preset: 'built', transform: at([10, 0, 0], 90) as never, pieces: [thing('wall', { transform: at([0, 0, -2]) as never })] })
    const [w] = piecesOf(place)
    near(w.transform.pos, [8, 0, 0])
    expect(w.transform.rot[1]).toBeCloseTo(90)
    expect([w.id, w.locked, isPieceId(w.id), w.id.split('~')[0]]).toEqual(['set1~pwall', true, true, 'set1'])
  })

  it('comes back from the scene to where it was, whatever the set stands at', () => {
    const set = { pos: [3, 0.5, -4], rot: [0, 37, 0], scale: [1, 1, 1] } as never
    const t = { pos: [1.2, 0.3, -0.7], rot: [10, 65, 0], scale: [2, 1, 0.4] } as never
    const back = inSet(set, inScene(set, t)) as unknown as { pos: number[]; rot: number[]; scale: number[] }
    near(back.pos, [1.2, 0.3, -0.7]); near(back.rot, [10, 65, 0]); near(back.scale, [2, 1, 0.4])
    const o = thing('b', { transform: inScene(set, t) })
    near(asPiece(o, set).transform.scale, [2, 1, 0.4])
  })

  it('is read with the scene, a repeated piece with its copies, hidden with its place, gone while taken apart', () => {
    const lamp = thing('lamp', { repeat: { ...REPEAT_START, count: 3, step: [2, 0, 0] } })
    const place = thing('set1', { kind: 'set', preset: 'built', pieces: [lamp] })
    const doc = (o: StageObject) => ({ objects: [o], cameras: [], tracks: {}, range: { start: 0, end: 10 }, size: { fps: 24 } }) as unknown as StageDoc
    expect(expanded(doc(place)).objects.map((o) => o.id)).toEqual(['set1', 'set1~plamp', 'set1~plamp~r1', 'set1~plamp~r2'])
    expect(expanded(doc({ ...place, visible: false })).objects.slice(1).every((o) => !o.visible)).toBe(true)
    expect(expanded(doc({ ...place, pieces_out: true })).objects.length).toBe(1)
  })

  it('gives the middle of a place made all round, wherever it stands (D279)', () => {
    const round = thing('r', { kind: 'set', preset: 'image', floor_y: -0.8, transform: { pos: [1, 0, 0], rot: [0, 30, 0], scale: [2, 2, 2] } as never })
    const place = (id: string, pid: string, x: number, more: Partial<StageObject> = {}) => thing(id, { kind: 'set', preset: 'built', profile_id: pid, version: null, transform: at([x, 0.5, 0], 90) as never, pieces: [round], ...more })
    const world = (id: string, piece_id: string | null) => ({ id, cls: 'place', name: id, current: 'v1', versions: [{ id: 'v1', pano: piece_id ? { piece_id } : null }] })
    useStory.setState({ profiles: [world('p1', 'r'), world('p2', 'r'), world('plain', null)] as never })
    const doc = (...objects: StageObject[]) => ({ objects }) as unknown as StageDoc
    near(middleOfPlace(doc(place('a', 'p1', 10)), null)!, [10, 2.1, -1])                                    // 1.6 over its floor, the piece's metre aside turned with the place
    near(middleOfPlace(doc(place('a', 'p1', 10), place('b', 'p2', 20)), 'b')!, [20, 2.1, -1])               // the picked one's
    expect(middleOfPlace(doc(place('c', 'plain', 0), thing('x')), null)).toBeNull()
    expect(middleOfPlace(doc(place('a', 'p1', 10, { pieces_out: true })), null)).toBeNull()                 // taken apart: its pieces stand where the scene put them
  })

  it('names pieces apart', () => {
    expect(named([thing('a', { name: 'Prop 1' }), thing('b', { name: 'Prop 2' }), thing('c', { name: 'Prop 1' }), thing('d', { name: 'Oak' }), thing('e', { name: 'Oak' })]).map((o) => o.name)).toEqual(['Prop 1', 'Prop 2', 'Prop 3', 'Oak', 'Oak 2'])
  })

  it('takes scenery only, and puts a new place in the middle of its things on the floor', () => {
    expect(['set', 'prop', 'mesh', 'plane'].every((kind) => canBePiece(thing('x', { kind: kind as never })))).toBe(true)
    expect(['mannequin', 'light', 'scatter'].some((kind) => canBePiece(thing('x', { kind: kind as never })))).toBe(false)
    expect(canBePiece(thing('cup', { parent_joint: 'r_hand' as never }))).toBe(false)
    expect(canBePiece(thing('town', { kind: 'set', pieces: [thing('a')] }))).toBe(false)
    expect(originOf([thing('a', { transform: at([2, 1, -4]) as never }), thing('b', { transform: at([6, 0, -8]) as never })]).pos).toEqual([4, 0, -6])
  })
})
