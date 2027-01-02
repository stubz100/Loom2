// S4 (D315, .docs/proto05/23 §3): where an edit goes when motions lie over one another. What was moved goes to the uppermost motion that moves
// it and counts for at least half there (the picked one first): a motion with keys of its own gets a key, a recorded one a correction at that
// moment. What no motion takes goes to the figure's own keys, as it always did. The value written is the one that shows what was asked for
// through everything that lies above and as strongly as the motion counts. Pure.
import type { StageObject } from '../../api/types'
import { angleOf, beneath, HOW, rowsAt, withKey, type BlockRun, type Ease, type ObjectKey } from './anim'
import type { MotionBlock } from './blocks'
import { PLACE, type Held } from './jointKeys'
import { isJoint, partOf, SKELETON, type SkeletonJoint } from './jointNames'
import { inOrder } from './jointTurns'
import { aloneAt, movedBy, partOfHeld, turnBeneath, turnWanted, weightAt } from './motionRows'
import { everything, keyWith, only, widened, type KeyWay } from './partKeys'

export type State = Pick<StageObject, 'transform' | 'pose'>
/** What goes into one motion: those joints (and the spot), in the state it has to hold them in. */
export interface Share { id: string; /** a recorded motion: kept as a correction */ correction: boolean; held: Held[]; state: State }
export interface Shares { bars: Share[]; /** what goes to the figure's own keys */ base: { state: StageObject; held: Held[] }; /** motions that move somebody from their spot by themselves: it cannot be set there */ stuck: BlockRun[] }

type Pose = NonNullable<StageObject['pose']>
type Row = { run: BlockRun; under: StageObject; at: StageObject; w: number; moved: Held[]; alone: StageObject | null; first: StageObject | null }
const empty = (p: StageObject['pose'] | undefined): Pose => ({ preset: 'stand', joints: {}, extra: {}, ground: 0, pins: {}, contacts: {}, gaze: null, ...(p ?? {}) })
const ENDS = { r_hand: 'r_arm', l_hand: 'l_arm', r_foot: 'r_leg', l_foot: 'l_leg' } as const

/** Does a motion have room for it: one with keys of its own for all it moves, a recorded one for what it says something of. */
const has = (r: Row, h: Held): boolean => (r.run.over!.own ? !r.run.over!.parts || r.run.over!.parts.includes(partOfHeld(h)) : r.moved.includes(h))
const counts = (r: Row, h: Held, picked: string | null): boolean => r.w >= 0.5 && has(r, h) && (r.run.over!.own || (h !== PLACE && (r.run.over!.lies === 'instead' || r.run.id === picked)))

/** The transform that has to be said (`back` false) or to stand beneath (`back` true) for `want` to come of it. */
function spot(r: Row, want: StageObject['transform'], back: boolean): StageObject['transform'] {
  const top = r.run.over!.lies === 'on_top', w = r.w, u = r.under.transform, a = r.alone?.transform ?? u, round = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180
  const one = (x: number, under: number, own: number, turn: boolean) => top ? (back ? x - own * w : (x - under) / w) : back ? (turn ? x - (round(own - x) * w) / (1 - w) : (x - own * w) / (1 - w)) : under + (turn ? round(x - under) : x - under) / w
  return { pos: want.pos.map((x, i) => one(x, u.pos[i], a.pos[i], false)), rot: want.rot.map((x, i) => one(x, u.rot[i], a.rot[i], true)), scale: top ? want.scale : want.scale.map((x, i) => one(x, u.scale[i], a.scale[i], false)) }
}

/** An edit shared out over the motions at a frame. `want`: the figure as it is to stand; `held`: what of it was moved; `picked`: the motion that
 *  is picked. */
export function sharedOut(o: StageObject, layer: ObjectKey[] | undefined, runs: BlockRun[], frame: number, want: State, held: Held[], way: KeyWay, picked: string | null): Shares {
  const rows: Row[] = rowsAt(o, layer, runs, frame).map((r) => { const moved = movedBy(r.run), top = r.run.over!.lies === 'on_top'
    return { ...r, w: weightAt(r.run, frame), moved, alone: moved.length ? aloneAt(o, r.run, frame, HOW) : null, first: moved.length && top && !r.run.over!.own ? HOW.sample(o, r.run.keys, r.run.start) : null } })
  const at = beneath(o, layer, runs, frame), stuck = new Set<BlockRun>()
  const through = (h: Held, r: Row | null): { turn?: number[]; transform?: StageObject['transform'] } => {
    let turn = h === PLACE ? [] : angleOf(want.pose, h), place = want.transform
    for (const x of [...rows].reverse()) {
      const top = x.run.over!.lies === 'on_top', from = h === PLACE || !x.first ? null : angleOf(x.first.pose, h)
      if (x === r) return h === PLACE ? { transform: spot(x, place, false) } : { turn: turnWanted(h, angleOf(x.under.pose, h), from, turn, x.w, top) }
      if (!x.moved.includes(h) || x.w <= 0 || (!top && x.w >= 1)) continue
      if (h === PLACE) place = spot(x, place, true); else turn = turnBeneath(h, from, angleOf(x.alone!.pose, h), turn, x.w, top)
    }
    return h === PLACE ? { transform: place } : { turn }
  }
  const into = new Map<Row, Held[]>(), rest: Held[] = []
  for (const h of held) {
    const r = rows.find((x) => x.run.id === picked && counts(x, h, picked)) ?? [...rows].reverse().find((x) => counts(x, h, picked))
    if (r) { into.set(r, [...(into.get(r) ?? []), h]); continue }
    const moves = h === PLACE ? [...rows].reverse().find((x) => !x.run.over!.own && x.moved.includes(PLACE) && x.w >= 0.5 && x.run.over!.lies === 'instead') : undefined
    if (moves) stuck.add(moves.run); else rest.push(h)
  }
  const wanted = empty(want.pose)
  const bars = [...into].map(([r, hs]): Share => {
    const own = r.run.over!.own, more = !own || way === 'moved' ? hs : ([PLACE, ...SKELETON] as Held[]).filter((h) => hs.includes(h) || (has(r, h) && (way === 'all' || widened(hs).includes(h))))
    const joints: Record<string, number[]> = {}
    let transform = r.under.transform
    for (const h of more) { const v = through(h, r); if (v.turn) joints[h] = v.turn; if (v.transform) transform = v.transform }
    const was = r.under.pose?.ground ?? 0, down = ((wanted.ground ?? 0) - was) / r.w
    return { id: r.run.id, correction: !own, held: more, state: { transform, pose: { ...wanted, joints: inOrder(joints), extra: {}, ground: r.run.over!.lies === 'on_top' ? down : was + down } } }
  })
  // what goes to the figure's own keys: as it stands beneath, with what was moved
  const mine = new Set<string>(rest.filter((h) => h !== PLACE).map((h) => partOf(h as SkeletonJoint))), base = empty(at.pose), pins = { ...base.pins } as Record<string, unknown>, contacts = { ...base.contacts } as Record<string, unknown>
  for (const [end, part] of Object.entries(ENDS)) if (mine.has(part)) for (const [all, now] of [[pins, wanted.pins], [contacts, wanted.contacts]] as [Record<string, unknown>, Record<string, unknown>][]) { if (now?.[end]) all[end] = now[end]; else delete all[end] }
  const turned = Object.fromEntries(rest.filter((h): h is SkeletonJoint => isJoint(h)).map((h) => [h, through(h, null).turn!]))
  const shown = rows.length ? rows[rows.length - 1].at : at
  const state: StageObject = { ...at, transform: rest.includes(PLACE) ? through(PLACE, null).transform! : at.transform, pose: !at.pose && !want.pose ? at.pose : { ...base, joints: inOrder({ ...base.joints, ...turned }), pins: pins as never, contacts: contacts as never,
    gaze: mine.has('head') ? wanted.gaze : base.gaze, ground: mine.has('r_leg') || mine.has('l_leg') ? (base.ground ?? 0) + (wanted.ground ?? 0) - (shown.pose?.ground ?? 0) : base.ground } }
  return { bars, base: { state, held: rest }, stuck: [...stuck] }
}

/** A share of an edit written into its motion: a key of it, or a correction, at a frame of the scene. */
export function keyedIn(b: MotionBlock, frame: number, ease: Ease, s: Share): MotionBlock {
  const at = frame - b.start, keys = b.keys as unknown as ObjectKey[], there = keys.find((k) => k.frame === at), had = there && !there.holds ? only(there, everything(there)) : there
  const now = only({ frame: at, ease, transform: s.state.transform, pose: s.state.pose as ObjectKey['pose'] }, s.held)
  const key = JSON.parse(JSON.stringify({ ...keyWith(now, had), ...(s.correction ? { correction: true } : {}) })) as ObjectKey          // what it held before stays
  return { ...b, keys: withKey(keys, key) as unknown as MotionBlock['keys'] }
}
