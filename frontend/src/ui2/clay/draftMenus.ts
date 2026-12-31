// K3c (D210, proto03 13): Draft's right-click menus and the Add menu. The menus list commands (clayCommands.ts: Remove, Group…, Open the
// group, Remove the wire), each acting on what was right-clicked (`target`); the Add menu lists the kinds — all of them, or, when a wire
// is dropped on empty space, those with a socket it fits — and makes the node where the pointer is, wired.
import { showMenu, useMenu } from '../../frame/ContextMenu'
import type { MenuItem } from '../../frame/commands'
import { say } from '../../frame/say'
import { kindsFor } from './draftLayout'
import { activeGraph, type Pos } from './draftStore'
import { modelRuns, typeWord } from './graphWords'

type Screen = { clientX: number; clientY: number }
/** proto05 4f: what a right-click lists where the editor stands in the new version — its own commands and words (studio/menus.ts). */
export interface GraphMenus { node: (isGroup: boolean) => MenuItem[]; edge: () => MenuItem[]; pane: () => MenuItem[] }
let own: GraphMenus | null = null
export function setGraphMenus(m: GraphMenus | null): void { own = m }
/** The editor's screen → flow position (set by the editor while it is shown). */
let toFlow: ((p: { x: number; y: number }) => Pos) | null = null
export function setToFlow(f: typeof toFlow): void { toFlow = f }
/** Where the pane's menu was opened — its *Add a node…* makes the node there. */
let pending: { at: Screen; t: number } | null = null

/** A wire dropped on empty space: the node it starts at, its socket, which end it is and the socket's type. */
export interface LooseWire { node: string; socket: string; from: 'out' | 'in'; type: string }

/** The Add menu at the pointer (or the editor's middle when run from a button or the palette). */
export function openAddMenu(at?: Screen, wire?: LooseWire): void {
  if (!at && pending && Date.now() - pending.t < 30_000) at = pending.at
  pending = null
  const box = document.querySelector('[data-testid="draft-editor"]')?.getBoundingClientRect()
  const scr = at ?? (box ? { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 } : { clientX: 200, clientY: 200 })
  const pos = at ? toFlow?.({ x: at.clientX, y: at.clientY }) : undefined                 // from a button: laid out by depth beside the others
  const st = activeGraph().getState()
  const fits = kindsFor(st.kinds.filter((k) => k.offered !== false), wire && { from: wire.from, type: wire.type })   // FB6: a Frames bench node is the bench's
  const of = wire ? typeWord(wire.type) : ''
  const items: MenuItem[] = [{ heading: wire ? `Add — ${wire.from === 'out' ? 'takes' : 'gives'} ${of}` : 'Add' }]
  if (!fits.length) items.push({ label: `${say('No kind', 'No step')} ${wire?.from === 'in' ? 'gives' : 'takes'} ${of}`, run: () => undefined, disabled: true })
  for (const { kind, socket } of fits) {
    items.push({ label: `${kind.label}${say(kind.gpu ? ' · GPU' : '', modelRuns(kind) ? ' · a model runs' : '')}`, run: () => void st.addNode(kind.name, pos, wire ? { node: wire.node, socket: wire.socket, from: wire.from, mine: socket } : undefined) })
  }
  if (!wire && st.library.length) {                                                         // K8b (Q4): a copy of a Library item, remembering it
    items.push({ sep: true }, { heading: 'From the Library' })
    for (const x of st.library) items.push({ label: `${x.name} · ${x.nodes} ${say('node', 'step')}${x.nodes === 1 ? '' : 's'}`, run: () => void st.addFromLibrary(x.id, pos) })
  }
  useMenu.getState().show(scr.clientX, scr.clientY, items)
}

export function nodeMenu(e: Screen & { preventDefault?: () => void }, flat: string, isGroup: boolean): void {
  activeGraph().getState().setTarget({ node: flat })
  if (own) { showMenu(e as never, own.node(isGroup)); return }
  showMenu(e as never, [...(isGroup ? [{ cmd: 'clay.draft.open' }, { cmd: 'clay.draft.toLibrary' }, { cmd: 'clay.draft.copyAgain' }] : []), { cmd: 'clay.draft.frames' }, { cmd: 'clay.draft.extend' }, { cmd: 'clay.draft.windows' }, { cmd: 'clay.draft.output' }, { cmd: 'clay.draft.group' }, { sep: true }, { cmd: 'clay.draft.remove' }])
}

export function edgeMenu(e: Screen, node: string, input: string): void {
  activeGraph().getState().setTarget({ edge: { node, input } })
  if (own) { showMenu(e as never, own.edge()); return }
  showMenu(e as never, [{ cmd: 'clay.draft.unwire' }])
}

export function paneMenu(e: Screen): void {
  activeGraph().getState().setTarget(null)
  pending = { at: { clientX: e.clientX, clientY: e.clientY }, t: Date.now() }                 // Add a node… from this menu: where it was opened
  if (own) { showMenu(e as never, own.pane()); return }
  showMenu(e as never, [{ cmd: 'clay.draft.add' }, { cmd: 'clay.draft.group' }, { cmd: 'clay.draft.up' }])
}
