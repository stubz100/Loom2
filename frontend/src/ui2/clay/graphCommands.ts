// K3c (D210, proto03 13): what can be done with a graph in the node editor — steps added, wired, grouped, taken out, a take held. They act on
// what was right-clicked (`target`, flat ids), else the editor's selection, else the node picked, in the graph on the screen (`activeGraph`):
// Draft's and Post's in today's loom2, a shot's in the new version's Shot room (D304).
import { ArrowUpLeft, Diamond, Film, FolderOpen, Group, Library, Pin, PinOff, Plus, RefreshCw, Trash2, Unlink, X } from 'lucide-react'
import { registerCommands } from '../../frame/commands'
import { say } from '../../frame/say'
import { useSession } from '../../store/session'
import { GROUP } from './draftLayout'
import { activeGraph, flatOf, nodeAt, split } from './draftStore'
import { isKeyable, keysOf, nodeValueAt, whyNotKeyable } from './nodeKeys'

// K3c: Draft's targets — a right-clicked node or wire (`target`, flat ids), else the editor's selection (its level), else the node picked
const d = () => activeGraph().getState()
/** Whether today's Draft is on the screen is known there (clayCommands.ts); Post's graph and a shot's are while they are the active one. */
let draftShows = (): boolean => false
export const setDraftShows = (f: () => boolean): void => { draftShows = f }
export const drafting = () => !!useSession.getState().project?.open && !!d().graph && (d().role !== 'draft' || draftShows())   // K4b: Post's graph view too
export const nodeTarget = () => d().target?.node ?? d().selected
const chosenFlat = () => d().chosen.map((id) => flatOf(d().path, id))
export const removable = () => { const t = d().target?.node, ch = chosenFlat(); return t ? (ch.includes(t) ? ch : [t]) : ch.length ? ch : d().selected ? [d().selected!] : [] }
const groupable = () => { const ch = d().chosen, t = d().target?.node; return ch.length ? ch : t && split(t).path.join('/') === d().path.join('/') ? [split(t).id] : [] }
const libNode = () => { const t = nodeTarget(); return t ? nodeAt(d().graph, t) : null }
const libItem = () => { const s = libNode()?.source; return s ? d().library.find((x) => x.id === s.library_id) ?? null : null }
const keyT = () => d().keyTarget
const keyNode = () => { const t = keyT(); return t ? nodeAt(d().graph, t.node) : null }
const keyable = () => { const t = keyT(), n = keyNode(); return !!t && !!n && isKeyable(d().kinds, n.kind, t.prop) }
const groupTarget = () => { const t = nodeTarget(); return t && nodeAt(d().graph, t)?.graph ? t : null }

registerCommands([
  // K3c (proto03 13): editing the draft — they act on what was right-clicked (`target`), else the editor's selection or the node picked
  { id: 'clay.draft.add', scope: 'clay', get label() { return say('Add a node…', 'Add a step…') }, icon: Plus, placement: ['panel', 'context'], when: drafting,
    get hint() { return say('a node of any kind, at the pointer — drag a wire from a socket onto empty space for the kinds that take it', 'where the pointer is; a line pulled out of a step and let go on empty space offers what it fits') },
    run: () => void import('./draftMenus').then((m) => m.openAddMenu()) },
  { id: 'clay.draft.remove', scope: 'clay', label: 'Remove', icon: Trash2, placement: ['context', 'inspector'], danger: true, when: () => drafting() && removable().length > 0,
    hint: 'the node and its wires (its takes go with it)', run: () => void d().remove(removable()) },
  // K7d (proto03 17 §2.3): keys on a node's settings — only those its kind declares keyable (made per frame); elsewhere greyed, with why
  { id: 'clay.draft.prop.key', scope: 'clay', label: 'Key it here', icon: Diamond, placement: ['inspector', 'context'], when: () => drafting() && keyable(),
    why: () => { const t = keyT(), n = keyNode(); return t && n ? whyNotKeyable(d().kinds, n.kind, t.prop) : null },
    hint: "the setting's value as it shows, keyed at the Inspector's frame — between keys it eases from one to the next",
    run: () => {
      const t = keyT(), n = keyNode()
      if (!t || !n) return
      const decl = d().kinds.find((k) => k.name === n.kind)?.props.find((x) => x.key === t.prop)
      void d().keyProp(t.node, t.prop, Number(nodeValueAt(n, t.prop, d().keyFrame, (n.props as Record<string, unknown>)[t.prop] ?? decl?.default ?? 0)))
    } },
  { id: 'clay.draft.prop.clear', scope: 'clay', label: 'Clear key', icon: X, placement: ['inspector', 'context'],
    when: () => { const t = keyT(); return drafting() && !!t && !!keysOf(keyNode())[t.prop]?.some((k) => k.frame === d().keyFrame) },
    hint: "the setting's key at the Inspector's frame taken away (its last key: the setting takes one value again)", run: () => { const t = keyT(); if (t) void d().clearKey(t.node, t.prop) } },
  // K8b (proto03 18 §3, Q4): the Library of groups — a group saved there; a copy (dropped in from Add ▾) copied again from it
  { id: 'clay.draft.toLibrary', scope: 'clay', get label() { return say('Save to the Library…', 'Keep in the Library…') }, icon: Library, placement: ['context', 'inspector'], when: () => drafting() && libNode()?.kind === GROUP,
    get hint() { return say("the group's nodes and settings kept in the project's Library — none of this shot's takes; Add ▾ › From the Library drops a copy of it into any graph; a copy saves over its own item", 'its steps and their settings, for any shot of this project; nothing it made') }, run: () => { const t = nodeTarget(); if (t) void d().saveToLibrary(t) } },
  { id: 'clay.draft.copyAgain', scope: 'clay', label: 'Copy again from the Library', icon: RefreshCw, placement: ['context', 'inspector'], when: () => drafting() && !!libItem(),
    why: () => (libNode()?.source && !libItem() ? 'its Library item was taken out — the copy stays as it is' : null),
    get hint() { return say("the copy replaced by its Library item as it is now — its wires kept by port name; what it made here goes with the old copy", 'as it is there now; its lines stay, what it made here goes with the old copy') }, run: () => { const t = nodeTarget(); if (t) void d().copyAgain(t) } },
  { id: 'clay.draft.unwire', scope: 'clay', label: 'Remove the wire', icon: Unlink, placement: ['context'], when: () => drafting() && !!d().target?.edge,
    run: () => { const e = d().target?.edge; if (e) void d().unwire(e.node, e.input) } },
  { id: 'clay.draft.group', scope: 'clay', label: 'Group…', icon: Group, placement: ['panel', 'context'], when: () => drafting() && groupable().length > 0 && !d().noGroup(groupable()),
    why: () => (drafting() ? d().noGroup(groupable()) ?? say('choose nodes first', 'pick steps first') : null),
    get hint() { return say("the chosen nodes into a group: the wires through it become its ports, nothing turns stale (shift-click or drag a box to choose several)", 'the picked steps in one card; Shift with a click picks several') },
    run: () => void d().pack(groupable()) },
  { id: 'clay.draft.open', scope: 'clay', label: 'Open the group', icon: FolderOpen, placement: ['context', 'inspector'], when: () => drafting() && !!groupTarget(),
    get hint() { return say('the node editor inside it — ◂ Up or the path above the editor goes back', 'what is in it; the path above the graph leads back') }, run: () => { const g = groupTarget(); if (g) { const { path, id } = split(g); activeGraph().setState({ path }); d().openGroup(id) } } },
  // D263 (proto04_UI UQ5): Process's Extend ▶ as a node — a clip node's next one, continuing it on its own model (experimental)
  { id: 'clay.draft.extend', scope: 'clay', get label() { return say('Extend this clip (experimental)', 'Go on from its end (experimental)') }, icon: Film, placement: ['context', 'inspector'],
    get hint() { return say("an Extend node after it: the clip continued past its end on its own model, rate and size — its frames read no clay", 'a step after it that begins with the end of this clip, on the same model and in the same size') },
    when: () => { const n = nodeTarget(); const node = n ? d().graph?.nodes.find((x) => x.id === n) : undefined
      return drafting() && d().role !== 'post' && !!node && d().kinds.some((k) => k.name === node.kind && Object.values(k.outputs).includes('clip')) },
    run: () => { const n = nodeTarget(); const node = n ? d().graph?.nodes.find((x) => x.id === n) : undefined
      if (!node) return
      const at = node.at ? { x: node.at[0] + 260, y: node.at[1] } : undefined
      void d().addNode('extend', at, { node: node.id, socket: 'out', from: 'out', mine: 'clip' }) } },
  { id: 'clay.draft.up', scope: 'clay', get label() { return say('Up', 'Out of the group') }, icon: ArrowUpLeft, placement: ['panel'], when: () => drafting() && d().path.length > 0,
    hint: 'out of the group, to the level that holds it', run: () => d().up() },
  { id: 'clay.draft.pick', scope: 'clay', label: 'Pick this take', icon: Pin, placement: ['inspector'], when: () => drafting() && d().target?.take != null && !!nodeTarget(),
    hint: 'the node holds this take: what it feeds reads it, whatever changes above it', run: () => { const n = nodeTarget(), t = d().target?.take; if (n && t != null) void d().pickTake(n, t) } },
  { id: 'clay.draft.follow', scope: 'clay', label: 'Follow the settings', icon: PinOff, placement: ['inspector'], when: () => drafting() && nodeAt(d().graph, nodeTarget())?.picked != null,
    hint: 'no take held: the node is made again when its settings or what feeds it change', run: () => { const n = nodeTarget(); if (n) void d().pickTake(n, null) } },
])
