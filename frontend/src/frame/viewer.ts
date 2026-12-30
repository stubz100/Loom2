// D299: which picture is looked at large, and the ones before and after it. A leaf: whatever shows a picture opens it (`look`, or the small
// icon `Eye` of PictureViewer.tsx); the viewer itself knows nothing of the place it is opened from.
import { create } from 'zustand'

interface ViewerState { id: string | null; among: string[]; facts: boolean }
export const useViewer = create<ViewerState>()(() => ({ id: null, among: [], facts: true }))
/** Look at a picture, among the ones it stands with. */
export function look(id: string, among: string[] = []): void { const row = [...new Set(among)]; useViewer.setState({ id, among: row.includes(id) ? row : [id] }) }
export const lookNoMore = (): void => { useViewer.setState({ id: null, among: [] }) }
/** The one before (-1) or after (1); null at either end. */
export function beside(d: 1 | -1, s: Pick<ViewerState, 'id' | 'among'> = useViewer.getState()): string | null {
  const i = s.id ? s.among.indexOf(s.id) : -1
  return i < 0 ? null : s.among[i + d] ?? null
}
export function step(d: 1 | -1): void { const id = beside(d); if (id) useViewer.setState({ id }) }
