// proto04_world PW3 (D275): putting a place together in Clay — the picked things made a World place, or added to one that stands here; its
// pieces taken apart in this scene (each a thing again, every tool on it) and put back. The place's version keeps them; every scene that shows
// the place follows. The scene's own part is one undo step; the place's record is World's.
import * as THREE from 'three'
import { http, unwrap, type ApiError } from '../../api/client'
import type { StageDoc, StageObject } from '../../api/types'
import { askText, useSession } from '../../store/session'
import { storeProfile, useStory } from '../story/storyStore'
import { matrixOf } from './held'
import { asPiece, canBePiece, inScene, originOf, piecesOf } from './pieces'
import { newId, st, thingOf } from './stageStore'

const toast = (t: string, kind: 'info' | 'error' = 'error') => useSession.getState().toast(t, kind)
let chain: Promise<unknown> = Promise.resolve()

/** The pieces of a place's version edited — from what they are when the edit runs, one after another (as the set's edits, K78). */
export function savePieces(pid: string, vid: string, edit: (cur: StageObject[]) => StageObject[]): Promise<boolean> {
  const run = chain.then(async () => {
    const p = useStory.getState().profiles.find((x) => x.id === pid), v = p?.versions.find((x) => x.id === vid)
    if (!p || !v) return false
    const cur = (v.pieces ?? []) as StageObject[], next = edit(cur)
    if (next === cur) return true
    try {
      storeProfile(await unwrap(http.PUT('/story/profiles/{pid}/versions/{vid}/pieces', { params: { path: { pid, vid } }, body: { revision: p.revision, pieces: next as never } })))
      return true
    } catch (e) {
      if ((e as ApiError).status === 409) { await useStory.getState().loadProfiles(); toast('The place changed meanwhile — shown as it is now; edit again', 'info') }
      else toast(`The place's pieces: ${(e as ApiError).detail ?? e}`)
      return false
    }
  })
  chain = run.catch(() => false)
  return run
}

/** The World place a scene's set stands for, and its version. */
export function placeOf(o: StageObject | undefined): { pid: string; vid: string; name: string } | null {
  if (o?.kind !== 'set' || o.preset !== 'built' || !o.profile_id) return null
  const p = useStory.getState().profiles.find((x) => x.id === o.profile_id)
  return p?.cls === 'place' ? { pid: p.id, vid: o.version ?? p.current, name: p.name } : null
}
const keyed = (d: StageDoc, id: string): boolean => { const k = d.keyframes as { objects?: Record<string, unknown[]>; props?: Record<string, object> } | undefined
  return !!k?.objects?.[id]?.length || !!Object.keys(k?.props?.[id] ?? {}).length }

/** D279: the middle of a place made all round that stands in this scene — where its picture was seen from, the one point it looks right from.
 *  The picked place's, else the first one's; null: none stands here whole. */
export function middleOfPlace(d: StageDoc | null | undefined, picked: string | null): number[] | null {
  for (const o of [...(d?.objects ?? [])].sort((a, b) => Number(b.id === picked) - Number(a.id === picked))) {
    const at = placeOf(o), v = at && useStory.getState().profiles.find((x) => x.id === at.pid)?.versions.find((x) => x.id === at.vid)
    const piece = !o.pieces_out && v?.pano?.piece_id ? o.pieces?.find((x) => x.id === v.pano!.piece_id) : undefined
    if (piece) return new THREE.Vector3(0, -(piece.floor_y ?? 0), 0).applyMatrix4(matrixOf(inScene(o.transform, piece.transform))).toArray().map((x) => +x.toFixed(4))
  }
  return null
}

/** Why these things cannot be a place's pieces — in a few words; null when they can. */
export function whyNotPieces(d: StageDoc, things: readonly StageObject[]): string | null {
  if (!things.length) return 'nothing picked'
  const no = things.find((o) => !canBePiece(o))
  if (no) return no.pieces?.length || no.pieces_out ? `${no.name} has pieces of its own — take them apart first` : `${no.name} is no scenery (a place is background)`
  const moves = things.find((o) => keyed(d, o.id))
  return moves ? `${moves.name} moves (it has keys) — a place is background` : null
}

const without = (d: StageDoc, ids: ReadonlySet<string>): StageDoc => ({ ...d, objects: d.objects.filter((o) => !ids.has(o.id)).map((o) => (o.parent && ids.has(o.parent) ? { ...o, parent: null } : o)) })
/** Pieces named apart: "Prop 1" beside another "Prop 1" is "Prop 2". */
export function named(pieces: StageObject[]): StageObject[] {
  const taken = new Set<string>()
  return pieces.map((o) => {
    let name = o.name
    for (let n = 2; taken.has(name); n++) name = `${o.name.replace(/ \d+$/, '')} ${n}`
    taken.add(name)
    return name === o.name ? o : { ...o, name }
  })
}
const worldOf = (o: StageObject): StageObject => { const t = st().worldOf?.(o.id); return t ? { ...o, transform: t } : o }        // a parented thing where it stands

export async function makePlaceOf(things: StageObject[]): Promise<void> {
  const d = st().current
  if (!d) return
  const why = whyNotPieces(d, things)
  if (why) { toast(why, 'info'); return }
  const name = (await askText({ title: 'Make a place of them', placeholder: 'place name', text: `${things.length} thing${things.length === 1 ? '' : 's'} become the pieces of a new World place, which stands here in their stead.` }))?.trim()
  if (!name) return
  const at = things.map(worldOf), origin = originOf(at)
  const p = await useStory.getState().createProfile(name, 'place', null)
  if (!p || !(await savePieces(p.id, p.current, () => named(at.map((o) => asPiece(o, origin)))))) return
  if (st().current?.id !== d.id) return
  const id = newId('set'), ids = new Set(things.map((o) => o.id))
  const pieces = useStory.getState().profiles.find((x) => x.id === p.id)?.versions.find((v) => v.id === p.current)?.pieces ?? []
  st().apply((x) => ({ ...without(x, ids), objects: [...without(x, ids).objects, thingOf('set', { id, name, preset: 'built', locked: true, profile_id: p.id, transform: origin, pieces })] }), 'make a place')
  st().select(id)
}

export async function addToPlace(set: StageObject, things: StageObject[]): Promise<void> {
  const d = st().current, pl = placeOf(set)
  if (!d || !pl) return
  const why = set.pieces_out ? `${pl.name}'s pieces are apart here — put them back first` : whyNotPieces(d, things)
  if (why) { toast(why, 'info'); return }
  if (!(await savePieces(pl.pid, pl.vid, (cur) => named([...cur, ...things.map((o) => asPiece(worldOf(o), set.transform))])))) return
  if (st().current?.id !== d.id) return
  st().apply((x) => without(x, new Set(things.map((o) => o.id))), `add to ${pl.name}`)
  st().select(set.id)
}

/** The pieces as things of this scene — its place keeps them until they are put back, and other scenes show it as it is. */
export function takeApart(set: StageObject): void {
  if (!set.pieces?.length || set.pieces_out) return
  const out = set.pieces.map((p, k) => ({ ...p, id: newId(p.kind), transform: inScene(set.transform, p.transform), ...(p.kind === 'scatter' ? { ...piecesOf({ ...set, pieces: [p] })[0], id: newId('scatter'), locked: false } : {}), piece_of: set.id, colour_id: ((st().current!.objects.length + k) % 12) + 1 }))
  st().apply((d) => ({ ...d, objects: [...d.objects.map((o) => (o.id === set.id ? { ...o, pieces_out: true } : o)), ...out] }), 'take the pieces apart')
}

export const apartOf = (d: StageDoc, set: StageObject): StageObject[] => d.objects.filter((o) => o.piece_of === set.id)
/** What came of them (moved, painted, copied, removed) is the place's pieces now. */
export async function putBack(set: StageObject): Promise<void> {
  const d = st().current, pl = placeOf(set)
  if (!d || !pl || !set.pieces_out) return
  const things = apartOf(d, set), why = things.length ? whyNotPieces(d, things) : null
  if (why) { toast(why, 'info'); return }
  if (things.some((o) => Object.values(o.surfaces ?? {}).some((s) => s.paint_job_id))) { toast('A face is still being painted — put the pieces back when it has landed', 'info'); return }
  if (!(await savePieces(pl.pid, pl.vid, () => named(things.map((o) => asPiece(worldOf(o), set.transform)))))) return
  if (st().current?.id !== d.id) return
  const pieces = (useStory.getState().profiles.find((x) => x.id === pl.pid)?.versions.find((v) => v.id === pl.vid)?.pieces ?? []) as StageObject[]
  st().apply((x) => { const y = without(x, new Set(things.map((o) => o.id))); return { ...y, objects: y.objects.map((o) => (o.id === set.id ? { ...o, pieces, pieces_out: false } : o)) } }, 'put the pieces back')
  st().select(set.id)
}
