// proto05 wave 3, 3c (D300): the basis pictures that fit the side somebody is seen from. A picture that shows their face pulls the face
// towards the camera, also where the clay has them turned away, and one from behind can put them there a second time, from behind (12 §5).
// Said and offered; nothing is left out by itself.
import type { MenuItem } from '../frame/commands'
import type { Basis } from './castStore'

export type Side = 'front' | 'side' | 'behind'
export const SIDES: Side[] = ['front', 'side', 'behind']
/** As the words say it: *Mara is seen from behind*. */
export const seenWords: Record<Side, string> = { front: 'from the front', side: 'from the side', behind: 'from behind' }
/** What a basis picture taken from there says it shows. */
export const showsFrom: Record<Side, 'front' | 'side' | 'back'> = { front: 'front', side: 'side', behind: 'back' }
const OTHERS: Record<Side, string[]> = { front: ['side', 'back'], side: ['face', 'front', 'back'], behind: ['face', 'front', 'side'] }

type Some = Pick<Basis, 'asset_id' | 'shows' | 'state'>
const here = (b: Some) => b.state === 'here'
/** Those that show them from somewhere else. A detail, and what the author named in words of their own, fits every side. */
export const others = <B extends Some>(side: Side, basis: B[]): B[] => basis.filter((b) => here(b) && OTHERS[side].includes(b.shows))
/** Whether one of them shows this side. */
export const hasSide = (side: Side, basis: Some[]): boolean => basis.some((b) => here(b) && (b.shows === showsFrom[side] || (side === 'front' && b.shows === 'face')))
/** What stays out when only those that fit a side go (null: all go). What fits comes along again; the ones that fit every side stay as they were set. */
export function outFor(side: Side | null, basis: Some[], out: string[]): string[] {
  if (!side) return []
  const go = basis.filter((b) => here(b) && (b.shows === showsFrom[side] || (side === 'front' && b.shows === 'face'))).map((b) => b.asset_id), no = others(side, basis).map((b) => b.asset_id)
  return [...out.filter((id) => !go.includes(id) && !no.includes(id)), ...no]
}
/** How many would go. */
export const goFor = (side: Side, basis: Some[], out: string[]): number => { const no = outFor(side, basis, out); return basis.filter((b) => here(b) && !no.includes(b.asset_id)).length }
/** *Only those from … (2)*: the entries of a menu, whether there is clay or only words. A side that would leave nothing out is grey. */
export const sideItems = (basis: Some[], out: string[], pick: (out: string[]) => void): MenuItem[] => SIDES.map((side) => {
  const next = outFor(side, basis, out)
  return { label: `${seenWords[side]} (${goFor(side, basis, out)})`, disabled: !others(side, basis).length, checked: next.length > 0 && next.length === out.length && next.every((id) => out.includes(id)), run: () => pick(next) }
})
