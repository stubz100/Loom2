// proto05 4f (D304): the node editor's own words. Today's loom2 names a socket as the record does; the new version says what goes through it.
// Beside them, what the Shot room gives the editor: the pictures on its cards, and a picker for a setting that names a picture.
import { createContext, type ReactNode } from 'react'
import type { GraphNode, ParamCaps } from '../../api/types'
import { stateWord } from '../../frame/marks'
import { plainly } from '../../frame/say'

const TYPES: Record<string, string> = { frames: 'images', keys: 'keyframes', picture: 'picture', clip: 'clip', mask: 'mask', any: 'anything' }
const GIVES: Record<string, string> = { frames: 'images or a clip', keys: 'keyframes', picture: 'a picture', clip: 'a clip', mask: 'a mask' }
export const givesWord = (t: string): string => GIVES[t] ?? t
const INS: Record<string, string> = { start: 'begins with', end: 'ends on', more_keys: 'more keyframes', keys: 'keyframes', guide: 'follows', frames: 'images', shot: 'how long' }
export const typeWord = (t: string): string => (plainly() ? TYPES[t] ?? t : t)
/** A socket by its name in the record, or by what goes in there and comes out. */
export function socketWord(name: string, type: string, side: 'in' | 'out'): string {
  if (!plainly() || name === '+') return name
  if (name.startsWith('key:')) return `held at ${name.slice(4)}`
  if (side === 'out') return typeWord(type)
  // an opening of a group is named after what it led to when the steps were grouped, `frame_frames`: what goes in there, without the step
  return INS[name] ?? INS[Object.keys(INS).find((k) => name.replace(/\d+$/, '').endsWith(`_${k}`)) ?? ''] ?? (TYPES[type] && type !== 'any' ? typeWord(type) : name.replace(/_/g, ' '))
}
/** A model runs for this kind of step; a film of one's own waits in the same queue, and none does. */
export const modelRuns = (k: { name: string; gpu: boolean }): boolean => k.gpu && k.name !== 'film'
export const stepState = (s: string): string => (!plainly() ? stateWord(s) : s === 'stale' ? 'older' : s === 'waits' ? 'not finished' : stateWord(s))

/** Where the editor stands in the new version: the pictures a card shows of its step, by their ids, and what the step is called there. */
export const HereCtx = createContext<{ pictures: (n: GraphNode) => string[]; name: (n: GraphNode) => string } | null>(null)
/** A setting that has a picker of its own where the editor stands; null: it is drawn as declared. */
export const OwnPropCtx = createContext<((n: GraphNode, d: ParamCaps, set: (v: unknown) => void) => ReactNode | null) | null>(null)
