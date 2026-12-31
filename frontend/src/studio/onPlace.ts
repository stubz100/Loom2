// proto05 wave 3 (D300, step 3e): a keyframe's picture onto the place it shows — which picture, which part of it, and who has an outline in it.
// The casting is suites/story/placeCast.ts, loaded when it is asked for; its settings stand in the form (CastOn.tsx).
import { create } from 'zustand'
import { http, unwrap } from '../api/client'
import type { StageObject } from '../api/types'
import { useStage } from '../suites/stage/stageStore'
import type { CastFrom } from '../suites/story/placeCast'
import { memberOf } from './castStore'
import { framingHeight, wholeFraming } from './framing'
import { itsInView, openKeyframe } from './ownClay'
import { useStudio } from './studioStore'

/** `other`: a picture instead of the keyframe's own; `open`: the form is unfolded. */
export const useOnPlace = create<{ other: string | null; open: boolean; asked: number }>()(() => ({ other: null, open: false, asked: 0 }))
const stage = () => useStage.getState()
const isPlace = (o: StageObject | null | undefined): o is StageObject => !!o && o.kind === 'set' && memberOf(o.profile_id)?.cls === 'place'
/** The place picked in the keyframe's clay, else the only one that stands there. */
export function placeHere(): StageObject | null {
  const d = itsInView(), o = d && stage().object(stage().selected), all = d?.objects.filter(isPlace) ?? []
  return isPlace(o) ? o : all.length === 1 ? all[0] : null
}
/** *Cast a picture on it…*: the place is picked and its form stands open; nothing is cast yet. */
export function askCast(): void {
  const o = placeHere()
  if (!o) return
  stage().select(o.id)
  useStudio.getState().set({ clayTab: 'picked', beside: null })
  useOnPlace.setState((s) => ({ open: true, asked: s.asked + 1 }))
}
/** What is cast now: the keyframe's picture, the part its framing shows — another one as the board would frame it — from the arrangement's camera. */
export async function castFrom(o: StageObject): Promise<CastFrom | null> {
  const k = openKeyframe(), doc = itsInView(), other = useOnPlace.getState().other, picture = other ?? k?.picture
  if (!k || !doc || !picture) return null
  const [a, cast] = await Promise.all([unwrap(http.GET('/assets/{asset_id}', { params: { path: { asset_id: picture } } })), unwrap(http.GET('/cast/pictures/{aid}', { params: { path: { aid: picture } } }))])
  const { w, h } = a, aspect = doc.size.w / doc.size.h
  if (!w || !h) return null
  const f = other ? wholeFraming(w, h, aspect) : k.framing
  return { picture, part: { x: f.x, y: f.y, width: f.width, height: framingHeight(f.width, w, h, aspect) }, who: cast.who.filter((x) => x.box && memberOf(x.member)?.cls !== 'place').map((x) => x.id), doc, place: o, camera: null }
}
/** *Cast it*, with the settings as they stand. */
export async function castNow(): Promise<void> {
  const o = placeHere()
  if (!o) return
  await stage().flush()
  const [from, { castOnPlace }] = await Promise.all([castFrom(o), import('../suites/story/placeCast')])
  if (from) await castOnPlace(from)
}
