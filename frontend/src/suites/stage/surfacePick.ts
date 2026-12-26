// proto04_world PW2a (D273): a face's picture picked in the Dock's Bin — a Surface fold's *Picture…* starts the pick (the tiles show its
// corner button, a double-click takes one) and the picture lands on the face it was started for. One pick at a time; Esc or ✕ ends it.
import { useSession } from '../../store/session'

let pending: { label: string; run: (assetId: string) => void; kind: 'image' | 'mesh' } | null = null

/** The pick's verb id (ui2/bin/verbs.ts lists it while a pick waits). */
export const SURFACE_PICK = 'surface.picture'

export function askPicture(label: string, run: (assetId: string) => void, what = 'it is tiled on the face', kind: 'image' | 'mesh' = 'image'): void {
  pending = { label, run, kind }
  useSession.getState().setUi({ dockTab: 'bin', dockOpen: true, pick: { verb: SURFACE_PICK, cmd: '', label } })
  useSession.getState().toast(`Pick a ${kind === 'mesh' ? '3D model' : 'picture'} in the Bin below (its corner button, or double-click) — ${what}`, 'info')
}

/** The waiting pick's label, while one waits. */
export const pendingPicture = (kind: string = 'image'): string | null => (pending && pending.kind === kind && useSession.getState().ui.pick?.verb === SURFACE_PICK ? pending.label : null)

export function takePicture(assetId: string): void {
  const p = pending
  pending = null
  p?.run(assetId)
}
