// proto04_world PW3 (D273, D275): a place of several pieces — the blocks, 3D models, picture reliefs, image planes and other places' sets that
// stand with a World place's own built set (or without one), each where it was put, and are laid into a scene as ONE background. They are
// ordinary scene things, kept on the place's version (`ProfileVersion.pieces`) and copied onto the set that stands for it in a scene
// (`StageObject.pieces`, following World as its built set does). `expanded` (scatter.ts) adds them wherever the scene is read, as it does a
// Repeat's copies: locked, a pick on one picks the place, and a final keeps them on its plate. They are put together in Clay with its own
// tools: *Make a place of them…*, *Add them to the place*, *Take its pieces apart* and *Put its pieces back*. Pure (pieces.test.ts).
import * as THREE from 'three'
import type { StageObject } from '../../api/types'
import { copiesOf } from './repeat'
import { plainTurn } from './turn'
import { say } from '../../frame/say'

type T = StageObject['transform']
export const PIECE_KINDS: readonly StageObject['kind'][] = ['set', 'prop', 'mesh', 'plane']
/** What may be a piece: scenery — not a figure, a light, a scatter, a thing held in a hand, nor a place that has pieces of its own. */
export const canBePiece = (o: StageObject): boolean => (PIECE_KINDS.includes(o.kind) || (o.kind === 'scatter' && o.scatter?.what === 'things')) && o.preset !== 'lineup' && !o.parent_joint && !o.pieces?.length && !o.pieces_out
export const isPieceId = (id: string): boolean => id.includes('~p')

const matrix = (t: T) => new THREE.Matrix4().compose(new THREE.Vector3(t.pos[0], t.pos[1], t.pos[2]),
  new THREE.Quaternion().setFromEuler(new THREE.Euler(...t.rot.map((d) => (d * Math.PI) / 180) as [number, number, number])), new THREE.Vector3(t.scale[0], t.scale[1], t.scale[2]))
const r4 = (v: number) => +v.toFixed(4) + 0
function transformOf(m: THREE.Matrix4): T {
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3()
  m.decompose(p, q, s)
  const e = new THREE.Euler().setFromQuaternion(q)
  return { pos: p.toArray().map(r4), rot: plainTurn([e.x, e.y, e.z].map((r) => (r * 180) / Math.PI)).map(r4), scale: s.toArray().map(r4) } as T
}
/** A piece's place in the scene, its set standing at `set`; and the other way round, a thing's place in the set's frame. */
export const inScene = (set: T, piece: T): T => transformOf(matrix(set).multiply(matrix(piece)))
export const inSet = (set: T, thing: T): T => transformOf(matrix(set).invert().multiply(matrix(thing)))

/** PW4: a scatter's place is its points on the floor, not its transform: they go through the set's. */
const pointsThrough = (o: StageObject, f: (t: T) => T): Partial<StageObject> => (o.kind === 'scatter' && o.scatter
  ? { scatter: { ...o.scatter, points: o.scatter.points.map((q) => { const p = f({ pos: [q[0], 0, q[1]], rot: [0, 0, 0], scale: [1, 1, 1] } as T).pos; return [p[0], p[2]] }) }, transform: o.transform } : {})

/** The things a place's pieces are in the scene (none while they are taken apart there), a repeated piece with its copies. */
export function piecesOf(o: StageObject): StageObject[] {
  if (!o.pieces?.length || o.pieces_out) return []
  return o.pieces.flatMap((p) => {
    const at: StageObject = { ...p, id: `${o.id}~p${p.id}`, locked: true, parent: null, parent_joint: null, visible: o.visible && p.visible, view_layer: o.view_layer, pieces: [], pieces_out: false,
      piece_of: null, transform: inScene(o.transform, p.transform), ...pointsThrough(p, (t) => inScene(o.transform, t)) }
    return [{ ...at, repeat: null }, ...copiesOf(at)]
  })
}

/** A scene thing as a piece of the set standing at `set`. */
export const asPiece = (o: StageObject, set: T): StageObject => ({ ...o, transform: inSet(set, o.transform), parent: null, parent_joint: null, locked: false, view_layer: null, piece_of: null, pieces: [], pieces_out: false, ...pointsThrough(o, (t) => inSet(set, t)) })

/** Where a new place made of these things has its origin: on the floor, in the middle of them. */
export function originOf(things: readonly StageObject[]): T {
  const at = things.flatMap((o) => (o.kind === 'scatter' ? o.scatter?.points ?? [] : [[o.transform.pos[0], o.transform.pos[2]]]))
  const xs = at.map((q) => q[0]), zs = at.map((q) => q[1])
  const mid = (v: number[]) => (v.length ? r4((Math.min(...v) + Math.max(...v)) / 2) : 0)
  return { pos: [mid(xs), 0, mid(zs)], rot: [0, 0, 0], scale: [1, 1, 1] } as T
}

const KIND: Record<string, string> = { prop: 'block', mesh: '3D model', plane: 'image plane', scatter: 'scatter' }
export const pieceKind = (p: StageObject): string => (p.ground ? 'ground' : p.sky ? 'sky' : p.kind === 'set' ? (p.preset === 'image' ? say("a picture's relief", 'a picture in depth') : "a place's set") : p.kind === 'plane' ? say(KIND.plane, 'picture') : p.kind === 'scatter' ? say(KIND.scatter, 'many of one thing') : KIND[p.kind] ?? p.kind)
