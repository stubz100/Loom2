// proto05 wave 1 (03 §1, §6): the menu bar — every command of the new version by its name, in ten menus; one that cannot be used now is
// grey and says why. And the right-click menus: at most ten entries, only what can be used, never the only way to anything.
import { allCommands, command, isEnabled, sep, type MenuItem } from '../frame/commands'
import { adjustmentMenu, canvasMenu, filterMenu, TOOLS } from '../suites/edit/editCommands'
import { useSession } from '../store/session'
import * as act from './actions'
import { addItems, versionItems, whoItems } from './castActions'
import { shown } from './castStore'
import { useClay } from './clay'
import './lookCommands'
import { lookItems } from './looks'
import { makeThisItems, notPicked, thisIsItems, usePick } from './pick'
import './studioCommands'
import './castCommands'
import './clayCommands'
import './pickCommands'
import { KINDS } from './kinds'
import { bandOpen, useStudio } from './studioStore'
import { useWall } from './wallStore'

export interface Menu { id: string; label: string; items: () => MenuItem[] }
const list = (ids: string[]): MenuItem[] => ids.map((id) => (id ? { cmd: id } : sep))
const S = () => useStudio.getState()
/** What the new version calls a tool of the editor, where that is another word. */
export const TOOL_NAMES: Partial<Record<string, string>> = { ai: 'Pick a thing' }

/** The picture tools' commands were made for toolbars, so most say nothing when they cannot be used. In a menu bar each one does. */
export function giveReasons(): void {
  for (const c of allCommands()) if (c.scope === 'edit' && !c.why) c.why = () => (S().view === 'picture' ? 'not possible with what is picked now' : 'open a picture first')
}

const recent = (): MenuItem[] => useSession.getState().recents.map((r) => ({ label: r.split(/[\\/]/).pop() ?? r, run: () => void useSession.getState().openProject(r) }))
const piles = (): MenuItem[] => { const w = useWall.getState(), ids = act.pictures()
  return [...w.piles.map((p) => ({ label: p.name, disabled: !ids.length || p.id === w.pile, run: () => void act.intoPile(p.id, ids, p.name) })), ...(w.piles.length ? [sep] : []), { cmd: 'studio.pile.new' }] }

export const MENUS: Menu[] = [
  { id: 'file', label: 'File', items: () => [{ cmd: 'global.project.new' }, { cmd: 'global.project.open' }, ...(recent().length ? [{ label: 'Recent projects', items: recent() }] : []), { cmd: 'global.project.notes' }, sep,
    { cmd: 'studio.bringIn' }, { cmd: 'studio.blank' }, sep, { cmd: 'edit.save' }, { cmd: 'studio.saveSketch' }, { cmd: 'edit.exportPng' }, { cmd: 'edit.exportPsd' }, sep, { cmd: 'studio.print' }, sep,
    { cmd: 'global.settings' }, { cmd: 'global.refresh' }, { cmd: 'studio.today' }] },
  { id: 'edit', label: 'Edit', items: () => list(['edit.undo', 'edit.redo', '', 'edit.cut', 'edit.copy', 'edit.copyMerged', 'edit.paste', 'edit.pasteInPlace', '', 'studio.pickAll', 'studio.pickNone', '', 'studio.takeOff', 'studio.trash']) },
  { id: 'image', label: 'Image', items: () => [...list(['studio.open', 'studio.view', 'studio.back', 'studio.previous', 'studio.next', '', 'studio.keep', 'studio.tag']), { label: 'Into a pile', items: piles() }, { cmd: 'studio.count' }, { cmd: 'studio.count.right' }, sep,
    { label: 'Framing', items: [{ cmd: 'studio.framing.show', checked: S().framing }, { cmd: 'studio.framing.move', checked: S().reframing }, { cmd: 'studio.framing.inside' }, { cmd: 'studio.framing.around' }, { cmd: 'studio.framing.extend' }] },
    { label: 'Transform', items: list(['edit.transform', 'edit.transform.mode.free', 'edit.transform.mode.skew', 'edit.transform.mode.distort', 'edit.transform.mode.perspective', '', 'edit.transform.apply', 'edit.transform.cancel', '', 'edit.layer.flipH', 'edit.layer.flipV', 'edit.layer.rot90', 'edit.layer.rot270', 'edit.layer.rot180']) },
    { label: 'Crop', items: list(['edit.sel.crop', 'edit.crop.apply', 'edit.crop.cancel']) },
    { label: 'Brush', items: list(['edit.brush.pick', 'edit.brush.line', '', 'edit.brush.larger', 'edit.brush.smaller', 'edit.brush.harder', 'edit.brush.softer', '', ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((n) => `edit.brush.opacity.${n}`), '', 'edit.colour.swap', 'edit.colour.default']) },
    { label: 'Tools', items: TOOLS.map(([t, label]) => ({ cmd: `edit.tool.${t}`, label: TOOL_NAMES[t] ?? label })) },
    { label: 'Work as if a key were held', items: [{ cmd: 'edit.latch.shift', label: 'Shift' }, { cmd: 'edit.latch.ctrl', label: 'Ctrl' }, { cmd: 'edit.latch.alt', label: 'Alt' }] }] },
  { id: 'layer', label: 'Layer', items: () => [...list(['edit.layer.new', 'edit.layer.newGroup']), { label: 'New adjustment', items: adjustmentMenu() }, { label: 'New filter', items: filterMenu() }, { cmd: 'studio.grade.into' }, sep,
    ...list(['edit.layer.rename', 'edit.layer.duplicate', 'edit.layer.viaCopy', 'edit.layer.viaCut', 'edit.layer.delete', '', 'edit.layer.visibility', 'edit.layer.solo', 'edit.layer.lock', 'edit.layer.lockAlpha', 'edit.layer.up', 'edit.layer.down']), sep,
    { label: 'Mask', items: list(['edit.mask.add', 'edit.mask.hideAll', 'edit.mask.fromSelection', 'edit.mask.hideSelection', 'edit.mask.fromTransparency', '', 'edit.mask.edit', 'edit.mask.view', 'edit.mask.invert', 'edit.mask.toggle', 'edit.mask.link', 'edit.mask.load', 'edit.mask.apply', 'edit.mask.remove']) },
    { label: 'Text', items: list(['edit.text.edit', 'edit.text.apply', 'edit.text.cancel', 'edit.text.rasterize']) }, { cmd: 'edit.layer.inkFromWhite' }, sep,
    ...list(['edit.layer.group', 'edit.layer.ungroup', 'edit.layer.mergeDown', 'edit.layer.mergeVisible', 'edit.layer.flatten'])] },
  { id: 'select', label: 'Select', items: () => [...list(['edit.sel.all', 'edit.sel.none', 'edit.sel.invert', '']), { cmd: 'edit.tool.ai', label: TOOL_NAMES.ai }, { cmd: 'studio.pick.look' }, ...list(['edit.ai.subject', 'edit.sel.fromLayer', '']),
    { label: 'What is picked', items: [{ label: 'This is', items: thisIsItems() }, { cmd: 'studio.pick.add' }, { label: 'Make this one', items: makeThisItems() }, ...list(['studio.pick.change', 'studio.pick.out']), { cmd: 'edit.layer.viaCopy', label: 'Onto its own layer' }] }, sep,
    { label: 'Change', items: list(['edit.sel.expand', 'edit.sel.contract', 'edit.sel.border', 'edit.sel.smooth', 'edit.sel.feather']) }, ...list(['edit.sel.refine', 'edit.sel.quickMask', 'edit.sel.quickToLayer', 'edit.sel.clear', '']),
    { label: 'Drawing one', items: list(['edit.sel.polyClose', 'edit.sel.magBack', 'edit.sel.polyCancel']) }] },
  { id: 'make', label: 'Make', items: () => [{ cmd: 'studio.make' }, { label: 'What to make', items: KINDS.map((k) => ({ cmd: `studio.kind.${k.id}`, checked: S().kind === k.id })) }, { cmd: 'studio.settings', checked: bandOpen() }, ...list(['studio.name', 'studio.clay', 'studio.look', 'studio.look.show', '', 'studio.moreLike', 'studio.changeWords', 'studio.angle', 'studio.basis']), sep,
    { label: 'Change this picture', items: list(['edit.ai.inpaint', 'edit.ai.refine', 'edit.ai.instruct', 'edit.ai.outpaint', 'edit.ai.upscale', '', 'edit.ai.stage', '', 'edit.ai.rerun', 'edit.ai.copyRecipe', 'edit.ai.angle']) },
    { cmd: 'edit.ai.clearRefs', label: 'Clear its basis pictures' },
    { label: 'Its settings', items: list(['edit.ai.show.inpaint', 'edit.ai.show.refine', 'edit.ai.show.instruct', 'edit.ai.show.outpaint', 'edit.ai.show.upscale']) }, sep,
    { label: 'What was made', items: [...[1, 2, 3, 4].map((n) => ({ cmd: `edit.cand.${n}`, label: `Use number ${n}` })), { cmd: 'edit.cand.keep', label: 'Use the one shown' }] }] },
  { id: 'board', label: 'Board', items: () => [...list(['studio.earlier', 'studio.later', '', 'studio.size.small', 'studio.size.normal', 'studio.size.large', '', 'studio.chapter.start', 'studio.chapter.rename', 'studio.chapter.remove']), sep,
    { label: 'Piles of sketches', items: list(['studio.pile.new', 'studio.pile.rename', 'studio.pile.remove']) }] },
  { id: 'cast', label: 'Cast', items: () => [...list(['studio.cast', '', 'studio.cast.new.character', 'studio.cast.new.prop', 'studio.cast.new.place']), { label: 'Add what is picked', items: addItems() }, sep,
    { cmd: 'studio.cast.use' }, { cmd: 'studio.cast.version.new' }, ...((shown()?.m.versions.length ?? 0) > 1 ? [{ label: 'Version', items: versionItems() }] : []), { cmd: 'studio.cast.version.mean' }, sep, { label: 'Looks', items: looksPart() },
    { label: 'Basis', items: list(['studio.cast.basis.sketches', 'studio.cast.basis.board', 'studio.cast.basis.bin', 'studio.cast.basis.disk', '', 'studio.earlier', 'studio.later', 'studio.cast.basis.first', 'studio.cast.basis.remove', '', 'studio.cast.basis.all']) },
    { label: 'In the keyframes', items: list(['studio.cast.pickOlder', 'studio.cast.redo', 'studio.cast.useNew', 'studio.cast.useNew.all', '', 'studio.cast.leave', 'studio.cast.mark', '', 'studio.cast.find', 'studio.cast.notThem', 'studio.cast.notThere']) },
    { label: 'Clay', items: [{ cmd: 'studio.cast.clay.show', checked: useClay.getState().open }, sep, ...list(['studio.clay.front', 'studio.clay.side', 'studio.clay.behind', 'studio.clay.above', 'studio.clay.closer', 'studio.clay.farther', '', 'studio.cast.clay.basis', 'studio.cast.clay.use'])] }, sep,
    ...list(['studio.cast.clay', 'studio.cast.today', '', 'studio.cast.remove'])] },
  { id: 'view', label: 'View', items: () => [...list(['studio.sketches', 'studio.board', 'studio.cast', 'studio.bin']), { cmd: 'studio.drawer', checked: S().drawer }, sep, { cmd: 'studio.larger' }, { cmd: 'studio.smaller' }, { cmd: 'studio.sketchesOnly', checked: S().sketchesOnly }, { cmd: 'studio.grade', checked: S().grade }, sep,
    ...list(['edit.view.zoomIn', 'edit.view.zoomOut', 'edit.view.fit', 'edit.view.100', 'edit.view.200', '', 'edit.view.before', 'edit.view.overlay', 'edit.view.grid', 'edit.compare', '', 'global.density', 'global.dock'])] },
  { id: 'help', label: 'Help', items: () => list(['global.palette', 'global.help', 'global.contextMenu', '', 'global.suite.models']) },
]

/** The Cast menu's own part for the looks. */
function looksPart(): MenuItem[] {
  return [...list(['studio.look.new', 'studio.look.copy', 'studio.look.board', 'studio.look.use', '']), { label: 'Add a picture', items: list(['studio.look.pictures.sketches', 'studio.look.pictures.board', 'studio.look.pictures.bin', 'studio.look.pictures.disk']) },
    ...list(['studio.look.pictures.remove', '', 'studio.look.pickOthers', 'studio.look.redo', 'studio.look.useNew', 'studio.look.useNew.all', '', 'studio.look.remove'])]
}
/** *Look ▸* of the picked keyframes: which one they have, and their pictures made again in it. */
const keyframeLookPart = (): MenuItem[] => [...lookItems(act.keyframes), ...usable([sep, { cmd: 'studio.look.redo' }, { cmd: 'studio.look.useNew' }])]

/** Picture commands the new version's menus leave out, each with its reason (the menu test reads it). */
export const LEFT_OUT: Record<string, string> = {
  'edit.ai.select': 'Pick a thing looks for the outline (Look for it), and says so on the picture',
  'edit.close': 'Back to where it was opened leaves the picture; its layers are kept',
  'edit.saveForShot': 'a shot takes keyframes, in the Shot room (wave 4)',
  'edit.frames.putBack': 'today’s Frames bench; the Shot room gets its own (wave 5)',
  'edit.shotKey.back': 'today’s Clay; the Shot room gets its own (wave 4)',
}

/** A right-click: what can be done now, and no more. */
const usable = (items: MenuItem[]): MenuItem[] => {
  const out = items.filter((i) => !('cmd' in i) || (!!command(i.cmd) && isEnabled(command(i.cmd)!)))
  return out.filter((i, n) => !('sep' in i) || (n > 0 && n < out.length - 1 && !('sep' in out[n - 1])))
}
export const sketchMenu = (): MenuItem[] => usable([{ cmd: 'studio.open' }, { cmd: 'studio.keep' }, sep, { cmd: 'studio.moreLike' }, { cmd: 'studio.changeWords' }, { cmd: 'studio.angle' }, { cmd: 'studio.basis' }, sep,
  { label: 'Add to the cast', items: addItems() }, { label: 'Into a pile', items: piles() }, { label: 'About it', items: usable([{ cmd: 'studio.view' }, { cmd: 'studio.tag' }, { cmd: 'studio.count' }, { cmd: 'studio.count.right' }]) }, sep, { cmd: 'studio.trash' }])
export const keyframeMenu = (): MenuItem[] => usable([{ cmd: 'studio.open' }, { cmd: 'studio.moreLike' }, { cmd: 'studio.changeWords' }, sep, { cmd: 'studio.earlier' }, { cmd: 'studio.later' },
  { label: 'Size and chapter', items: usable([{ cmd: 'studio.size.small' }, { cmd: 'studio.size.normal' }, { cmd: 'studio.size.large' }, sep, { cmd: 'studio.chapter.start' }, { cmd: 'studio.chapter.rename' }, { cmd: 'studio.chapter.remove' }]) }, sep,
  { label: 'Who is in it', items: whoItems(act.keyframe()?.picture ?? null, act.keyframe()?.id ?? null) }, { label: 'Look', items: keyframeLookPart() }, { label: 'Add to the cast', items: addItems() }, sep, { cmd: 'studio.takeOff' }])
/** In the open picture: what is picked first, then the picture's own, each group one entry. */
export const pictureMenu = (): MenuItem[] => {
  const own = canvasMenu(true).filter((i) => !('label' in i && ['Document', 'Tool'].includes(i.label ?? '')))          // File and the column at the left have those
  if (notPicked()) return usable(own)
  return usable([{ label: 'This is', items: thisIsItems() }, { cmd: 'studio.pick.add', checked: usePick.getState().form }, { label: 'Make this one', items: makeThisItems() }, { cmd: 'studio.pick.change' }, { cmd: 'studio.pick.out' }, { cmd: 'edit.layer.viaCopy', label: 'Onto its own layer' }, sep,
    ...own.filter((i) => 'items' in i)])
}
export const pileMenu = (): MenuItem[] => usable([{ cmd: 'studio.pile.rename' }, { cmd: 'studio.pile.remove' }, { cmd: 'studio.pile.new' }])
/** Somebody in the Cast's list. */
export const memberMenu = (): MenuItem[] => usable([{ cmd: 'studio.cast.use' }, { cmd: 'studio.cast.version.new' }, sep, { cmd: 'studio.cast.clay' }, { cmd: 'studio.cast.today' }, sep, { cmd: 'studio.cast.remove' }])
/** A keyframe they are in, side by side. */
export const castTileMenu = (): MenuItem[] => usable([{ cmd: 'studio.open' }, { cmd: 'studio.moreLike' }, { cmd: 'studio.changeWords' }, { label: 'Add to the cast', items: addItems() }, sep, { cmd: 'studio.cast.redo' }, { cmd: 'studio.cast.useNew' }, { cmd: 'studio.cast.leave' }, { cmd: 'studio.cast.mark' }, sep,
  { label: 'Their outline', items: usable([{ cmd: 'studio.cast.find' }, { cmd: 'studio.cast.notThem' }]) }, { cmd: 'studio.cast.notThere' }])
/** A basis picture. */
export const basisMenu = (): MenuItem[] => usable([{ cmd: 'studio.open' }, { cmd: 'studio.view' }, { cmd: 'studio.changeWords' }, { cmd: 'studio.angle' }, sep, { cmd: 'studio.earlier' }, { cmd: 'studio.later' }, { cmd: 'studio.cast.basis.first' }, sep, { cmd: 'studio.cast.basis.remove' }])
/** A look in the Cast's list. */
export const lookMenu = (): MenuItem[] => usable([{ cmd: 'studio.look.use' }, { cmd: 'studio.look.board' }, { cmd: 'studio.look.copy' }, sep, { cmd: 'studio.look.remove' }])
/** A keyframe on a look's page. */
export const lookTileMenu = (): MenuItem[] => usable([{ cmd: 'studio.open' }, { cmd: 'studio.view' }, { cmd: 'studio.moreLike' }, sep, { cmd: 'studio.look.redo' }, { cmd: 'studio.look.useNew' }, { label: 'Look', items: lookItems(act.keyframes) }, sep, { label: 'Add to the cast', items: addItems() }])
/** A picture of a look. */
export const lookPictureMenu = (): MenuItem[] => usable([{ cmd: 'studio.open' }, { cmd: 'studio.view' }, { cmd: 'studio.changeWords' }, sep, { cmd: 'studio.earlier' }, { cmd: 'studio.later' }, sep, { cmd: 'studio.look.pictures.remove' }])
