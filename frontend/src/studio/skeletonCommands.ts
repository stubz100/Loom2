// S3 (D316, D317): the commands of the joints in somebody's 3D body. Reading starts the one job it names; everything else is a change that is kept
// at once, with a way back.
import { Crosshair, Eraser, FlipHorizontal2, Hand, PersonStanding, Redo2, RotateCcw, Ruler, Undo2 } from 'lucide-react'
import { registerCommands, type Command } from '../frame/commands'
import { useSession } from '../store/session'
import { clayOnScreen, going, jobOf, partNow } from './memberClay'
import { sideOf } from './modelJoints'
import { alike, asRead, beginFromSizes, readOf, readSkeleton, skeletonOf, skeletonOut, skeletonPart, somebody, stepSkeleton, useSkeleton } from './skeletonStore'

const C = (c: Omit<Command, 'scope' | 'placement'> & { placement?: Command['placement'] }): Command => ({ scope: 'studio', placement: ['panel', 'topbar'], ...c })
/** The one whose clay shows, when they can be changed. */
const mine = () => { const c = clayOnScreen() ? somebody() : null; return c && c.v.state === 'open' ? c : null }
const notMine = (): string => (!somebody() ? 'pick a character in the Cast first' : !clayOnScreen() ? 'show their clay first' : 'the look of this version is fixed: make a new version')
/** The joints themselves are on the screen. */
export const jointsShow = (): boolean => { const c = mine(); return !!c && !!c.v.shell_asset_id && partNow('character', c.v) === 'skeleton' && skeletonPart(c.v, useSkeleton.getState().part) === 'joints' }
const notShown = (): string => (!mine() ? notMine() : !mine()!.v.shell_asset_id ? 'there is no 3D body yet' : 'open Skeleton in their clay first')
const busy = (): boolean => { const c = mine(); return !!c && going(jobOf(useSession.getState().jobs, 'skeleton', c.p.id, c.v.id)) }
const body = () => !!mine()?.v.shell_asset_id
const model = () => !!(useSession.getState().capabilities?.keypoints as { model_id?: string | null } | undefined)?.model_id
const readWhy = (): string => (!mine() ? notMine() : !body() ? 'there is no 3D body yet' : busy() ? 'they are being read' : 'no model here reads joints')
const have = () => { const c = mine(); return c ? skeletonOf(c.v) : null }
const picked = (): string | null => { const s = have(), n = useSkeleton.getState().sel; return s && n && s.joints[n] && jointsShow() ? n : null }
/** What the last reading of this very 3D body knows of these joints. */
const known = (n: string): boolean => { const c = mine(), r = c && readOf(c.v); return !!r?.joints?.[n] && r.of === have()?.of }
const pickFirst = (): string => (!jointsShow() ? notShown() : have() ? 'pick a joint first' : 'there are no joints yet')

registerCommands([
  C({ id: 'studio.member.skeleton.read', label: 'Read the joints from the 3D body', icon: PersonStanding, when: () => body() && model() && !busy(), why: readWhy, hint: 'loom2 looks at it from many sides; what was set by hand stays: about a minute', run: () => void readSkeleton('body') }),
  C({ id: 'studio.member.skeleton.hands', label: 'Read the hands again', icon: Hand, when: () => body() && model() && !busy() && have()?.of === mine()!.v.shell_asset_id, why: () => (mine() && body() && !busy() ? 'read all the joints from this 3D body first' : readWhy()), hint: 'from close up, around the wrists as they stand now', run: () => void readSkeleton('hands') }),
  C({ id: 'studio.member.skeleton.begin', label: 'Begin from the sizes', icon: Ruler, when: () => body() && !busy(), why: readWhy, hint: 'every joint where somebody of these sizes has it, to be pulled into place', run: () => void beginFromSizes() }),
  C({ id: 'studio.member.skeleton.other', label: 'The same on the other side', icon: FlipHorizontal2, placement: ['panel', 'context', 'topbar'], when: () => { const n = picked(); return !!n && !!sideOf(n) }, why: () => (picked() ? 'this one is in the middle' : pickFirst()), hint: 'the other side gets this joint, and what hangs on it, mirrored', run: () => void alike(picked()!) }),
  C({ id: 'studio.member.skeleton.back', label: 'Back as it was read', icon: RotateCcw, placement: ['panel', 'context', 'topbar'], when: () => { const n = picked(); return !!n && have()!.by_hand.includes(n) && known(n) }, why: () => { const n = picked(); return !n ? pickFirst() : known(n) ? 'it stands as it was read' : 'it was never read from this 3D body' }, run: () => void asRead([picked()!]) }),
  C({ id: 'studio.member.skeleton.backAll', label: 'All back as they were read', icon: Crosshair, when: () => jointsShow() && !!have()?.by_hand.length && have()!.by_hand.every(known), why: () => (!jointsShow() ? notShown() : !have()?.by_hand.length ? 'nothing was set by hand' : 'they were not read from this 3D body'), run: () => void asRead([]) }),
  C({ id: 'studio.member.skeleton.undo', label: 'Undo on the skeleton', icon: Undo2, keys: 'Ctrl+Z', placement: ['toolbar', 'topbar'], when: () => jointsShow() && useSkeleton.getState().back.length > 0, why: () => (jointsShow() ? 'nothing was changed yet' : notShown()), run: () => void stepSkeleton('back') }),
  C({ id: 'studio.member.skeleton.redo', label: 'Redo on the skeleton', icon: Redo2, keys: 'Ctrl+Y', alt: ['Ctrl+Shift+Z'], placement: ['toolbar', 'topbar'], when: () => jointsShow() && useSkeleton.getState().forth.length > 0, why: () => (jointsShow() ? 'nothing was undone' : notShown()), run: () => void stepSkeleton('forth') }),
  C({ id: 'studio.member.skeleton.out', label: 'Take the skeleton out', icon: Eraser, when: () => !!have() && !busy(), why: () => (!mine() ? notMine() : busy() ? 'they are being read' : 'there is none'), hint: 'the 3D body bends by the sizes again, as before', run: () => void skeletonOut() }),
])
