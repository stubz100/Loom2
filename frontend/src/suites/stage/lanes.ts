// D247: Clay's timeline in lanes — a group per thing (the camera, each figure, each other keyed thing, the sketches, the shot's lines), a
// lane per kind of key inside it. A group of one lane is one row; a group's ▸ folds it into one summary row whose ticks are every key of its
// lanes. Lanes can be hidden (their keys still play) or deleted with their keys; an empty lane can be added (a thing's clips, skeleton or a
// property before it has keys). The layout is kept with the scene (`Stage.lanes`), without an undo step.
import type { StageDoc } from '../../api/types'
import type { MouseEvent as ReactMouseEvent } from 'react'
import type { MenuItem } from '../../frame/commands'
import type { TLBar, TLKey, TLRow } from '../animate/Timeline'
import { keyframesOf, type Keyframes } from './anim'
import { partGone, type KeyPart } from './partKeys'
import { barsOf, close as settledRows, withBars } from './motionBars'
import { propKeysOf } from './propKeys'

export interface Lanes { hidden: string[]; collapsed: string[]; added: string[] }

export const lanesOf = (d: Pick<StageDoc, 'lanes'> | null | undefined): Lanes => {
  const l = (d as { lanes?: Partial<Lanes> } | null | undefined)?.lanes
  return { hidden: l?.hidden ?? [], collapsed: l?.collapsed ?? [], added: l?.added ?? [] }
}

const toggled = (xs: string[], id: string, on: boolean): string[] => (on ? (xs.includes(id) ? xs : [...xs, id]) : xs.filter((x) => x !== id))

export function withLanes(d: StageDoc, patch: Partial<Lanes>): StageDoc {
  return { ...d, lanes: { ...lanesOf(d), ...patch } } as StageDoc
}
export const withHidden = (d: StageDoc, id: string, on: boolean): StageDoc => withLanes(d, { hidden: toggled(lanesOf(d).hidden, id, on) })
export const withCollapsed = (d: StageDoc, id: string, on: boolean): StageDoc => withLanes(d, { collapsed: toggled(lanesOf(d).collapsed, id, on) })
export const withAdded = (d: StageDoc, id: string, on: boolean): StageDoc => withLanes(d, { added: toggled(lanesOf(d).added, id, on), ...(on ? { hidden: lanesOf(d).hidden.filter((x) => x !== id) } : {}) })

/** A lane: a timeline row with its kind (the part of its id before the colon) and whether it holds anything. */
export interface Lane extends TLRow { lane: string; empty: boolean; main?: boolean; readOnly?: boolean
  /** The lane's own entries on its right-click (the lane's Hide / Delete follow them). */
  menuItems?: (e: ReactMouseEvent) => MenuItem[] }
export interface LaneGroup { id: string; label: string; lanes: Lane[]; selected?: boolean; onSelect?: TLRow['onSelect']; onKey?: () => void; keyTitle?: string
  /** The group's header's right-click (the figure's menu with the group's fold and hide). */
  menu?: TLRow['onMenu'] }

/** Every group id a scene can have (Collapse all). */
export const groupIds = (d: StageDoc): string[] => ['g:cam', 'g:skt', 'g:lines', ...d.objects.map((o) => `g:${o.id}`)]

/** The rows the timeline draws: hidden lanes left out, a collapsed group one summary row, a group of one lane that lane (named by its
 *  group), a group of several a header then its lanes (indented). `fold` gives the header's ▸ / ▾ button. */
export function laneRows(groups: LaneGroup[], lanes: Lanes, fold: (g: LaneGroup, collapsed: boolean) => TLRow['label']): TLRow[] {
  const out: TLRow[] = []
  for (const g of groups) {
    if (lanes.hidden.includes(g.id)) continue
    const shown = g.lanes.filter((l) => !lanes.hidden.includes(l.id))
    if (!shown.length) continue
    if (shown.length === 1 && g.lanes.length === 1) {
      const l = shown[0]
      out.push({ ...l, label: l.main ? g.label : `${g.label} · ${typeof l.label === 'string' ? l.label : ''}`, data: { ...l.data, group: g.id } })
      continue
    }
    const collapsed = lanes.collapsed.includes(g.id)
    out.push({ id: `grp:${g.id}`, label: fold(g, collapsed), selected: g.selected, onSelect: g.onSelect, onMenu: g.menu, className: `tl-group${collapsed ? ' collapsed' : ''}`,
      data: { kind: 'grp', group: g.id }, ...(g.onKey ? { onKey: g.onKey, keyTitle: g.keyTitle } : {}),
      title: collapsed ? `${g.label}: ${shown.length} lanes folded into one row — the ▸ unfolds them` : undefined,
      ...(collapsed ? summary(shown) : {}) })
    if (collapsed) continue
    for (const l of shown) out.push({ ...l, className: `tl-sub${l.className ? ` ${l.className}` : ''}`, data: { ...l.data, group: g.id } })
  }
  return out
}

/** A folded group's row: every key of its lanes once (fixed ticks), every bar faint and still. */
export function summary(ls: Lane[]): { keys: TLKey[]; bars: TLBar[] } {
  const frames = [...new Set(ls.flatMap((l) => (l.keys ?? []).map((k) => k.frame)))].sort((a, b) => a - b)
  return {
    keys: frames.map((f) => ({ frame: f, fixed: true, className: 'summary', title: `${ls.filter((l) => l.keys?.some((k) => k.frame === f)).map((l) => (typeof l.label === 'string' ? l.label : l.lane)).join(', ')} at frame ${f}` })),
    bars: ls.flatMap((l) => (l.bars ?? []).map((b) => ({ id: `${l.id}/${b.id}`, from: b.from, to: b.to, className: `summary${b.className ? ` ${b.className}` : ''}`, title: b.title }))),
  }
}

/** The lane's keys gone — the lane's own kind of key only (a figure's corrections are not its pose keys); an added lane goes with them. */
export function withoutLane(d: StageDoc, id: string): StageDoc {
  const at = id.indexOf(':'), kind = at < 0 ? id : id.slice(0, at), rest = at < 0 ? '' : id.slice(at + 1)
  const k: Keyframes = keyframesOf(d)
  let next: StageDoc = d
  const setK = (kk: Keyframes) => { next = { ...next, keyframes: kk as unknown as StageDoc['keyframes'] } }
  if (kind === 'cam') { const cam = { ...k.camera }; delete cam[rest]; setK({ ...k, camera: cam }) }
  else if (kind === 'obj' || kind === 'cor') {
    const keep = (k.objects[rest] ?? []).filter((x) => (kind === 'obj' ? !!(x as { correction?: boolean }).correction : !(x as { correction?: boolean }).correction))
    const objs = { ...k.objects }; if (keep.length) objs[rest] = keep; else delete objs[rest]
    setK({ ...k, objects: objs })
  } else if (kind === 'prt') {                                                    // S2 (D315): a part of a figure's body — its keys' share of it
    const [oid, part] = rest.split('|'), left = partGone(k.objects[oid] ?? [], part as KeyPart), objs = { ...k.objects }
    if (left.length) objs[oid] = left; else delete objs[oid]
    setK({ ...k, objects: objs })
  } else if (kind === 'skl') { const s = { ...(k.skeleton ?? {}) }; delete s[rest]; setK({ ...k, skeleton: s }) }
  else if (kind === 'prp') {
    const [oid, path] = rest.split('|')
    const p = { ...propKeysOf(d) }
    if (p[oid]) { const ps = { ...p[oid] }; delete ps[path]; if (Object.keys(ps).length) p[oid] = ps; else delete p[oid] }
    setK({ ...k, props: p } as Keyframes)
  } else if (kind === 'clp') {                                                    // S4: one row of a figure's motions
    const [oid, row] = rest.split('|'); next = withBars(next, oid, settledRows(barsOf(d, oid).filter((b) => (b.row ?? 0) !== Number(row ?? 0)))) }
  else if (kind === 'skt') { next = { ...next, sketch: ((d as { sketch?: { id: string }[] }).sketch ?? []).filter((l) => l.id !== rest) } as StageDoc }
  else return d
  const l = lanesOf(next)
  return withLanes(next, { added: l.added.filter((x) => x !== id), hidden: l.hidden.filter((x) => x !== id) })
}

/** Lanes the timeline only reads (the shot's lines, a figure's back to the camera): hidden, never deleted here. */
export const readOnlyLane = (id: string): boolean => id === 'lines' || id.startsWith('away:')
