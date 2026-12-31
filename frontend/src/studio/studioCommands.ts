// proto05 wave 1 (D288): the new version's commands (D32: every action one, each with a place for the mouse — the menu bar names them all).
import { BookOpen, ChevronLeft, ChevronRight, CopyPlus, Crop, Expand, FilePlus2, Frame, GalleryVerticalEnd, Images, ImagePlus, ImageUp, Info, Layers2, LayoutGrid, Maximize, Minus, PanelRightOpen, PenLine, Play, Plus, Printer, RotateCw, SlidersHorizontal, Star, StarOff, Tag, Trash2, Undo2 } from 'lucide-react'
import { registerCommands, type Command } from '../frame/commands'
import { askText, useSession } from '../store/session'
import { http, unwrap } from '../api/client'
import { submitBlock, useGenerate } from '../suites/generate/generateStore'
import * as act from './actions'
import { useBoard } from './boardStore'
import { shiftBasis } from './castActions'
import { shown, tilesHere, useCast } from './castStore'
import { wholeFraming } from './framing'
import type { BoardSize } from './layout'
import { lookShown, shiftPicture } from './looks'
import { look } from '../frame/viewer'
import { KINDS, pickKind } from './kinds'
import { bandOpen, CELL, enter, ROW, setBand, show, sideNow, UNIT, useStudio } from './studioStore'
import { useWall } from './wallStore'

const st = () => useStudio.getState()
const project = () => !!useSession.getState().project?.open
const inView = (...v: ('sketches' | 'board' | 'cast' | 'picture')[]) => project() && st().room === 'storyboard' && v.includes(st().view)
/** A basis picture that may be moved about: the one picked in the Cast. */
const basisAt = () => { const s = inView('cast') ? shown() : null, i = s && !s.v.final ? s.v.basis.findIndex((b) => b.asset_id === useCast.getState().pick) : -1; return s && i >= 0 ? { i, n: s.v.basis.length } : null }
/** … or one of the pictures of the look on the screen. */
const lookAt = () => { const l = inView('cast') ? lookShown() : null, i = l ? l.pictures.findIndex((p) => p.asset_id === useCast.getState().pick) : -1; return l && i >= 0 ? { i, n: l.pictures.length } : null }
const movable = () => basisAt() ?? lookAt()
const noMove = () => (inView('cast') ? (useCast.getState().onLook ? 'pick one of its pictures first' : 'pick a basis picture first') : noKeyframe())
function open(): void {
  const s = inView('cast') && useCast.getState().pick ? shown() : null
  void act.openPicture(act.picture()!, kf()?.id ?? null, s ? { member: s.m.id, version: s.v.id } : null)
}
const some = () => project() && act.pictures().length > 0
const kf = () => act.keyframe()
const noPicture = () => (!project() ? 'open a project first' : 'pick a picture first')
const noKeyframe = () => (!project() ? 'open a project first' : 'pick a keyframe on the board first')
const noOpen = () => (!project() ? 'open a project first' : 'open a picture first')
const opened = () => inView('picture') && !!st().opened
/** The size of the picture a keyframe shows, as the board has it. */
const sizeOf = (id: string) => { const p = useBoard.getState().view?.pictures[id]; return p?.w && p.h ? { w: p.w, h: p.h } : null }
export const boardAspect = (): number => useBoard.getState().view?.aspect ?? 16 / 9
function reframe(fit: 'inside' | 'around'): void {
  const k = kf(), z = k && sizeOf(k.picture)
  if (k && z) void useBoard.getState().change(k.id, { framing: wholeFraming(z.w, z.h, boardAspect(), fit, k.framing.bars) }, true)
}
const past = () => { const k = kf(), z = k && sizeOf(k.picture); if (!k || !z) return null; const h = (k.framing.width * z.w) / boardAspect() / z.h, f = k.framing
  const m = (n: number) => Math.max(0, Math.ceil(n / 16) * 16)
  const p = { left: m(-f.x * z.w), top: m(-f.y * z.h), right: m((f.x + f.width - 1) * z.w), bottom: m((f.y + h - 1) * z.h) }
  return p.left + p.top + p.right + p.bottom > 0 ? p : null }
/** The picture made larger until it fills its framing: the sides set in the picture's own tools, run from there. */
async function extend(): Promise<void> {
  const p = past()
  if (!p) return
  const { useAiPanel } = await import('../suites/edit/aiPanelStore')
  useAiPanel.getState().set({ op: 'outpaint', pad: p })
  st().set({ making: 'this', reframing: false })
}
const sizeNow = (): BoardSize | null => { const k = kf(); return k ? ((useBoard.getState().view?.board.sizes[k.id] as BoardSize | undefined) ?? 'normal') : null }
const setSize = (s: BoardSize) => { const sizes = { ...useBoard.getState().view?.board.sizes } as Record<string, BoardSize>; for (const k of act.keyframes()) sizes[k] = s; void useBoard.getState().arrange({ sizes }) }
const shift = (d: 1 | -1) => { const o = useBoard.getState().view?.board.order ?? [], ids = act.keyframes(), at = d < 0 ? o[o.indexOf(ids.reduce((a, b) => (o.indexOf(a) < o.indexOf(b) ? a : b))) - 1] : o[o.indexOf(ids.reduce((a, b) => (o.indexOf(a) > o.indexOf(b) ? a : b))) + 1]
  if (at) void useBoard.getState().move(ids, at, d > 0) }
const scale = (d: 1 | -1) => (st().view === 'cast' ? st().set({ cell: Math.min(CELL.max, Math.max(CELL.min, st().cell + d * CELL.step)) }) : st().view === 'board' ? st().set({ unit: Math.min(UNIT.max, Math.max(UNIT.min, st().unit + d * UNIT.step)) }) : st().set({ row: Math.min(ROW.max, Math.max(ROW.min, st().row + d * ROW.step)) }))
async function tag(): Promise<void> {
  const t = await askText({ title: 'Add a tag', text: 'Several with commas between them.', okLabel: 'Add' }), words = (t ?? '').split(',').map((x) => x.trim()).filter(Boolean)
  if (!words.length) return
  for (const id of act.pictures()) { const a = await unwrap(http.GET('/assets/{asset_id}', { params: { path: { asset_id: id } } })); await unwrap(http.PATCH('/assets/bulk', { body: { ids: [id], changes: { tags: [...new Set([...a.tags, ...words])] } } })) }
  await useWall.getState().reload(true)
}

const C = (c: Omit<Command, 'scope' | 'placement'> & { placement?: Command['placement'] }): Command => ({ scope: 'studio', placement: ['topbar'], ...c })
registerCommands([
  // rooms
  C({ id: 'studio.sketches', label: 'Sketches', icon: Images, when: project, why: () => 'open a project first', run: () => show('sketches') }),
  C({ id: 'studio.board', label: 'Board', icon: LayoutGrid, when: project, why: () => 'open a project first', run: () => show('board') }),
  C({ id: 'studio.bin', label: 'Bin', icon: GalleryVerticalEnd, when: project, why: () => 'open a project first', run: () => enter('bin') }),
  C({ id: 'studio.drawer', label: 'Bin beside the room', icon: PanelRightOpen, when: () => project() && st().room !== 'bin', why: () => 'the Bin is open', run: () => st().set({ drawer: !st().drawer }) }),
  C({ id: 'studio.today', label: 'Back to today’s loom2', icon: Undo2, run: () => st().set({ on: false }) }),
  // files
  C({ id: 'studio.bringIn', label: 'Bring in pictures…', icon: ImageUp, when: project, why: () => 'open a project first', run: () => void act.bringIn() }),
  C({ id: 'studio.blank', label: 'New blank picture…', icon: FilePlus2, when: project, why: () => 'open a project first', run: () => void act.blankPicture() }),
  C({ id: 'studio.print', label: 'Board on paper…', icon: Printer, when: () => project() && !!useBoard.getState().view?.board.order.length, why: () => 'keep a picture first', run: () => st().set({ printing: true }) }),
  // a picture
  C({ id: 'studio.open', label: 'Edit the picture', icon: PenLine, keys: 'Enter', placement: ['context', 'topbar'], when: () => inView('sketches', 'board', 'cast') && some(), why: noPicture, run: open }),
  C({ id: 'studio.view', label: 'Look at it large', icon: Expand, keys: 'L', placement: ['context', 'topbar'], when: some, why: noPicture, hint: 'zoom, move, and what is known about it', run: () => look(act.picture()!, act.amongHere()) }),
  C({ id: 'studio.info', label: 'How it was made', icon: Info, placement: ['panel', 'topbar'], when: () => inView('board', 'cast', 'picture') && sideNow() === 'picture', why: () => (inView('sketches') ? 'it stands at the right already' : inView('picture') ? 'show the picture first' : 'open the Storyboard first'), hint: 'words, model, seed, settings and what it was made from, at the right', run: () => st().set({ column: st().column === 'info' ? 'about' : 'info', making: 'new', beside: null }) }),
  C({ id: 'studio.back', label: 'Back to where it was opened', icon: ChevronLeft, placement: ['toolbar', 'topbar'], when: () => inView('picture'), why: noOpen, run: act.backFromPicture }),
  C({ id: 'studio.previous', label: 'Previous picture', icon: ChevronLeft, keys: 'PageUp', placement: ['toolbar', 'topbar'], when: () => !!act.neighbour(-1), why: () => 'there is none before it', run: () => act.neighbour(-1)?.() }),
  C({ id: 'studio.next', label: 'Next picture', icon: ChevronRight, keys: 'PageDown', placement: ['toolbar', 'topbar'], when: () => !!act.neighbour(1), why: () => 'there is none after it', run: () => act.neighbour(1)?.() }),
  C({ id: 'studio.keep', label: 'Keep on the board', icon: Star, keys: 'K', placement: ['context', 'toolbar', 'topbar'], when: () => inView('sketches', 'picture') && some() && !(st().view === 'picture' && st().opened?.keyframe), why: () => (st().opened?.keyframe ? 'it is on the board' : noPicture()), run: () => void act.keep(act.pictures()) }),
  C({ id: 'studio.takeOff', label: 'Take off the board', icon: StarOff, keys: 'Delete', placement: ['context', 'topbar'], when: () => inView('board') && !!kf(), why: noKeyframe, run: () => void useBoard.getState().takeOff(act.keyframes()) }),
  C({ id: 'studio.moreLike', label: 'More like this', icon: CopyPlus, placement: ['context', 'topbar'], when: some, why: noPicture, hint: 'its words, model and shape in the bar again', run: () => void act.moreLikeThis(act.picture()!) }),
  C({ id: 'studio.changeWords', label: 'Change by words', icon: PenLine, placement: ['context', 'topbar'], when: some, why: noPicture, hint: 'the picture as the basis, and empty words for what should be different', run: () => void act.changeByWords(act.picture()!) }),
  C({ id: 'studio.angle', label: 'Another angle…', icon: RotateCw, placement: ['context', 'topbar'], when: some, why: noPicture, run: () => act.anotherAngle(act.picture()!) }),
  C({ id: 'studio.basis', label: 'Use as a basis', icon: ImagePlus, placement: ['context', 'topbar'], when: some, why: noPicture, run: () => act.useAsBasis(act.pictures()) }),
  C({ id: 'studio.tag', label: 'Add a tag…', icon: Tag, placement: ['context', 'topbar'], when: some, why: noPicture, run: () => void tag() }),
  C({ id: 'studio.trash', label: 'Move to the Trash', icon: Trash2, danger: true, placement: ['context', 'topbar'], when: () => inView('sketches', 'picture') && some(), why: () => (st().view === 'board' ? 'take it off the board first' : noPicture()), run: () => void act.trash(act.pictures()) }),
  C({ id: 'studio.saveSketch', label: 'Save as another sketch', icon: Layers2, when: () => opened() && !!st().opened?.keyframe, why: () => (opened() ? 'only a keyframe has sketches' : noOpen()), hint: 'the keyframe goes on showing what it shows', run: () => void act.saveAsSketch() }),
  // picking, piles, the wall
  C({ id: 'studio.pickAll', label: 'Pick all', keys: 'Ctrl+A', when: () => inView('sketches', 'board', 'cast'), why: () => 'open the Sketches, the board or the Cast', run: () => (st().view === 'cast' ? useCast.setState({ tiles: tilesHere(), pick: null }) : st().view === 'board' ? useBoard.setState({ picked: [...(useBoard.getState().view?.board.order ?? [])] }) : useWall.getState().pickAll()) }),
  C({ id: 'studio.pickNone', label: 'Pick none', keys: 'Escape', when: () => inView('sketches', 'board', 'cast') && some(), why: () => 'nothing is picked', run: () => { if (st().view === 'cast') useCast.setState({ tiles: [], pick: null }); else { useWall.getState().pick(null); useBoard.getState().pick(null) } } }),
  C({ id: 'studio.sketchesOnly', label: 'Only what is not on the board', when: () => inView('sketches'), why: () => 'open the Sketches first', run: () => st().set({ sketchesOnly: !st().sketchesOnly }) }),
  C({ id: 'studio.pile.new', label: 'New pile…', icon: Plus, placement: ['context', 'topbar'], when: project, why: () => 'open a project first', run: () => void act.newPile(inView('sketches') ? act.pictures() : []) }),
  C({ id: 'studio.pile.rename', label: 'Rename the pile…', placement: ['context', 'topbar'], when: () => inView('sketches') && !!useWall.getState().pile, why: () => 'show a pile first', run: () => void act.renamePile() }),
  C({ id: 'studio.pile.remove', label: 'Remove the pile…', placement: ['context', 'topbar'], when: () => inView('sketches') && !!useWall.getState().pile, why: () => 'show a pile first', run: () => void act.removePile() }),
  C({ id: 'studio.larger', label: 'Larger pictures', icon: Plus, keys: 'Ctrl++', alt: ['Ctrl+='], placement: ['toolbar', 'topbar'], when: () => inView('sketches', 'board', 'cast'), why: () => 'open the Sketches, the board or the Cast', run: () => scale(1) }),
  C({ id: 'studio.smaller', label: 'Smaller pictures', icon: Minus, keys: 'Ctrl+-', placement: ['toolbar', 'topbar'], when: () => inView('sketches', 'board', 'cast'), why: () => 'open the Sketches, the board or the Cast', run: () => scale(-1) }),
  // the board
  ...(['small', 'normal', 'large'] as const).map((s) => C({ id: `studio.size.${s}`, label: `${s[0].toUpperCase()}${s.slice(1)} on the board`, placement: ['context', 'topbar'], when: () => inView('board') && !!kf() && sizeNow() !== s, why: () => (sizeNow() === s ? 'it is' : noKeyframe()), run: () => setSize(s) })),
  C({ id: 'studio.earlier', label: 'Earlier', icon: ChevronLeft, keys: 'Alt+ArrowLeft', placement: ['context', 'topbar'], when: () => (inView('board') && !!kf()) || (movable()?.i ?? 0) > 0, why: noMove, run: () => (lookAt() ? shiftPicture(-1) : inView('cast') ? shiftBasis(-1) : shift(-1)) }),
  C({ id: 'studio.later', label: 'Later', icon: ChevronRight, keys: 'Alt+ArrowRight', placement: ['context', 'topbar'], when: () => { const b = movable(); return (inView('board') && !!kf()) || (!!b && b.i < b.n - 1) }, why: noMove, run: () => (lookAt() ? shiftPicture(1) : inView('cast') ? shiftBasis(1) : shift(1)) }),
  C({ id: 'studio.chapter.start', label: 'Start a chapter here…', icon: BookOpen, placement: ['context', 'topbar'], when: () => inView('board') && !!kf() && !act.chapterAt(kf()!.id), why: () => (kf() ? 'one starts here' : noKeyframe()), run: () => void act.startChapter(kf()!.id) }),
  C({ id: 'studio.chapter.rename', label: 'Rename the chapter…', placement: ['context', 'topbar'], when: () => inView('board') && !!act.chapterAt(kf()?.id), why: () => 'pick the keyframe a chapter starts with', run: () => void act.renameChapter(kf()!.id) }),
  C({ id: 'studio.chapter.remove', label: 'Remove the chapter', placement: ['context', 'topbar'], when: () => inView('board') && !!act.chapterAt(kf()?.id), why: () => 'pick the keyframe a chapter starts with', run: () => void act.removeChapter(kf()!.id) }),
  // the framing
  C({ id: 'studio.framing.show', label: 'Show the framing', icon: Frame, placement: ['toolbar', 'topbar'], when: () => opened() && !!kf(), why: () => 'open a keyframe first', run: () => st().set({ framing: !st().framing, reframing: false }) }),
  C({ id: 'studio.framing.move', label: 'Move the framing', icon: Crop, placement: ['toolbar', 'topbar'], when: () => opened() && !!kf(), why: () => 'open a keyframe first', run: () => st().set({ reframing: !st().reframing, framing: true }) }),
  C({ id: 'studio.framing.inside', label: 'Framing as large as fits', icon: Maximize, when: () => !!kf(), why: noKeyframe, run: () => reframe('inside') }),
  C({ id: 'studio.framing.around', label: 'Framing around the whole picture', icon: Frame, when: () => !!kf(), why: noKeyframe, run: () => reframe('around') }),
  C({ id: 'studio.framing.extend', label: 'Extend the picture to its framing…', icon: Maximize, placement: ['panel', 'topbar'], when: () => opened() && !!past(), why: () => (!kf() ? 'open a keyframe first' : 'the framing lies inside the picture'), run: () => void extend() }),
  // making
  C({ id: 'studio.make', label: 'Make', icon: Play, keys: 'Ctrl+Enter', placement: ['panel', 'topbar'], when: () => st().room === 'storyboard' && !submitBlock(useGenerate.getState(), project()), why: () => submitBlock(useGenerate.getState(), project()) ?? 'open the Storyboard first', run: () => void act.make() }),
  C({ id: 'studio.settings', label: 'The making, open or folded', icon: SlidersHorizontal, placement: ['panel', 'topbar'], when: () => project() && st().room === 'storyboard', why: () => 'open the Storyboard first', run: () => setBand(!bandOpen()) }),
  ...KINDS.map((k) => C({ id: `studio.kind.${k.id}`, label: k.label, icon: k.icon, placement: ['panel', 'topbar'], when: () => project() && st().room === 'storyboard', why: () => 'open the Storyboard first', hint: k.hint, run: () => pickKind(k.id, false) })),
])
