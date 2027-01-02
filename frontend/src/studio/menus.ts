// proto05 wave 1 (03 §1, §6): the menu bar — every command of the new version by its name, in ten menus; one that cannot be used now is
// grey and says why. And the right-click menus: at most ten entries, only what can be used, never the only way to anything.
import { allCommands, command, isEnabled, sep, type MenuItem } from '../frame/commands'
import { adjustmentMenu, canvasMenu, filterMenu, TOOLS } from '../suites/edit/editCommands'
import { useSession } from '../store/session'
import { useEditor } from '../suites/edit/editorStore'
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
import { pickedFigure, withWalls } from './ownClayCommands'
import './memberClayCommands'
import { jointsShow } from './skeletonCommands'
import './runCommands'
import { addToShotItems } from './shotCommands'
import './clipCommands'
import './shotClayCommands'
import './stepCommands'
import { pickStep, useShotGraph } from './clipStore'
import { clayOpen, graphOpen, useShots } from './shotStore'
import { picked, runItems } from './runs'
import { KINDS } from './kinds'
import { bandOpen, sideNow, useStudio } from './studioStore'
import { clayOnScreen, PARTS, SLOTS, slotsOf, useMemberClay, type PartId, type SlotId } from './memberClay'
import { useClips } from './clipStore'
import { POSES, useOwnClay } from './ownClay'
import { isCalm } from '../suites/stage/calm'
import { KEY_WAYS } from '../suites/stage/partKeys'
import { useStage } from '../suites/stage/stageStore'
import type { GraphMenus } from '../ui2/clay/draftMenus'
import { useWall } from './wallStore'

export interface Menu { id: string; label: string; items: () => MenuItem[] }
const list = (ids: string[]): MenuItem[] => ids.map((id) => (id ? { cmd: id } : sep))
const S = () => useStudio.getState()
/** What the new version calls a tool of the editor, where that is another word. */
export const TOOL_NAMES: Partial<Record<string, string>> = { ai: 'Pick a thing' }

/** What the graph's editor can do, in the order it stands in the menu (graphCommands.ts; the ones today's version alone has are not here). */
const GRAPH = ['clay.draft.add', 'clay.draft.extend', '', 'clay.draft.group', 'clay.draft.open', 'clay.draft.up', 'clay.draft.toLibrary', 'clay.draft.copyAgain']
const given = new Set<string>()
/** The picture tools' commands were made for toolbars, so most say nothing when they cannot be used. In a menu bar each one does. */
export function giveReasons(): void {
  for (const c of GRAPH.map((id) => command(id))) if (c && !given.has(c.id)) { given.add(c.id); const its = c.why; c.why = () => (!S().on ? its?.() ?? null : !graphOpen() ? 'show the graph of a shot first' : its?.() ?? 'not possible with what is picked now') }
  for (const c of allCommands()) if (c.scope === 'stage' && !c.why) c.why = () => (!S().on ? null : clayShows() ? 'not possible with what is picked now' : 'show the clay of a keyframe or of a shot first')
  for (const c of allCommands()) if (c.scope === 'edit' && !c.why) c.why = () => (S().view === 'picture' ? 'not possible with what is picked now' : 'open a picture first')
}

// ---- a keyframe's own clay (D300), and a shot's (D304): the 3D view's commands, loaded with the first clay that is shown, by the names the new version has for them
const clayShows = (): boolean => (sideNow() !== 'picture' || clayOpen()) && !!command('stage.tool.select')
export const CLAY_NAMES: Partial<Record<string, string>> = {
  'stage.tool.select': 'Pick', 'stage.tool.move': 'Move', 'stage.tool.rotate': 'Turn', 'stage.tool.scale': 'Size', 'stage.tool.draw': 'Draw over it by hand', 'stage.tool.erase': 'Rub out what was drawn', 'stage.snap': 'In steps',
  'stage.sketch.layer.add': 'Another layer to draw on', 'stage.add.prop.block': 'Block', 'stage.add.ground': 'Ground', 'stage.add.sky': 'Sky', 'stage.add.scatter': 'Many of one thing', 'stage.add.light': 'Light', 'stage.camera.add': 'Another camera',
  'stage.object.hide': 'Hide or show', 'stage.object.lock': 'Hold it, or let it be moved', 'stage.object.reset': 'Back to where it began', 'stage.object.standHere': 'Put what is picked here', 'stage.scatter.things': 'Strew them about',
  'stage.pose.mode': 'Pose somebody', 'stage.pose.save': 'Save the pose…', 'stage.view.camera': 'Through the camera', 'stage.view.free': 'Freely', 'stage.camera.setFromView': 'The camera goes where you look from', 'stage.guides': 'Thirds and middle',
  'stage.tool.path': 'Draw the way somebody walks', 'stage.path.clear': 'Take the way out', 'stage.anim.keyCamera': 'Key the camera here', 'stage.anim.keyObject': 'Key what is picked here', 'stage.anim.removeKey': 'Take the keys at this frame out',
  ...Object.fromEntries([25, 50, 75].map((n) => [`stage.anim.between.${n}`, `${n} % of the way`])), 'stage.timeline.curves': 'Curves in the place of the lanes', 'stage.motion.apply': 'Put the picked motion on them, after their last', 'stage.motion.applyHere': 'Put it on them from the playhead', 'stage.bar.own': 'Begin a motion of its own here', 'stage.bar.up': 'The picked motion a row up', 'stage.bar.down': 'The picked motion a row down', 'stage.bar.keys': 'The picked motion into keys of its own', 'stage.motion.refresh': 'Look for motion files again',
  'stage.trail.picked': 'The joint that is picked', 'stage.trail.r_hand': 'The right hand', 'stage.trail.l_hand': 'The left hand', 'stage.trail.r_foot': 'The right foot', 'stage.trail.l_foot': 'The left foot', 'stage.trail.hips': 'The hips', 'stage.trail.head': 'The head', 'stage.trail.camera': 'The camera', 'stage.trail.hide': 'None',
  'stage.view.pip': 'Small picture of what it sees', 'stage.frameAll': 'Show everything', 'stage.frameSel': 'Show what is picked' }
const TRAILS = ['picked', 'r_hand', 'l_hand', 'r_foot', 'l_foot', 'hips', 'head'], EASES = ['linear', 'ease', 'smooth', 'hold']
const CLAY_ON: Partial<Record<string, () => boolean>> = { 'stage.view.camera': () => useStage.getState().view === 'camera', 'stage.view.free': () => useStage.getState().view === 'free', 'stage.guides': () => useStage.getState().guides,
  'stage.view.pip': () => useStage.getState().pip, 'stage.snap': () => useStage.getState().snap, 'stage.pose.mode': () => useStage.getState().posing, 'studio.ownClay.steer': () => useOwnClay.getState().steer, 'studio.ownClay.walls': () => !!withWalls()?.walls_open, 'studio.ownClay.calm': () => isCalm(pickedFigure()), 'studio.ownClay.limits': () => !!pickedFigure()?.curves?.stop,
  'stage.timeline.curves': () => useStage.getState().timelineView === 'curves', 'stage.trail.camera': () => useStage.getState().trail?.kind === 'camera',
  ...Object.fromEntries(TRAILS.map((end) => [`stage.trail.${end}`, () => { const { trail: t, selected } = useStage.getState(); return t?.kind === 'figure' && t.id === selected && t.end === end }])), ...Object.fromEntries(EASES.map((x) => [`stage.anim.way.${x}`, () => clayKeys.way?.() === x])),
  ...Object.fromEntries((['select', 'move', 'rotate', 'scale', 'path', 'draw', 'erase'] as const).map((t) => [`stage.tool.${t}`, () => useStage.getState().tool === t])) }
const clay = (items: MenuItem[]): MenuItem[] => items.map((i) => ('cmd' in i ? { ...i, label: i.label ?? CLAY_NAMES[i.cmd], checked: i.checked ?? CLAY_ON[i.cmd]?.() } : 'items' in i ? { ...i, items: clay(i.items) } : i))
/** What the clay's view gives the menus once it is loaded: whose hand can hold the thing picked. */
export const clayHands: { items?: () => MenuItem[] } = {}
/** How the key at the playhead is reached. */
export const clayKeys: { way?: () => string | null } = {}
/** The people of the picture whose pose the picked figure can take (readPeople.ts). */
export const clayPoses: { items?: () => MenuItem[] } = {}
const fromPicture = (): MenuItem[] => { const items = clayPoses.items?.() ?? []; return items.length ? [{ label: 'Pose from the picture', items }] : [] }
const clayAdd = (): MenuItem[] => [...list(['stage.add.prop.block', 'stage.add.ground', 'stage.add.sky', 'stage.add.scatter', 'stage.add.light', 'stage.camera.add', '']), { label: 'The cast, pictures and 3D models…', run: () => useStudio.setState({ clayTab: 'add', beside: null }) }]
const clayPose = (): MenuItem[] => [...fromPicture(), ...list(['stage.pose.mode', 'stage.pose.mirror', 'stage.pose.reset', 'stage.pose.save', 'stage.pose.saveForCharacter', '', 'stage.pose.pinFeet', 'stage.pose.pinHands', 'stage.pose.release', 'stage.pose.unpin', '', 'stage.pose.lookAtCamera', 'stage.pose.lookAway', 'stage.pose.finger.straighten'])]
/** What a shot's clay has beside a keyframe's (D304): the keys at the playhead, how they are reached, trails, the lanes, ways to walk and motions. */
/** S2c (D315): what a key of somebody holds: what was moved, its part of the body, or everything. */
export const keyHoldItems = (): MenuItem[] => KEY_WAYS.map(({ way, label }) => ({ cmd: `studio.shot.clay.keys.${way}`, label, checked: useStage.getState().keyHolds === way }))
const keyItems = (): MenuItem[] => [...list(['stage.anim.keyCamera', 'stage.anim.keyObject', 'stage.anim.removeKey', 'studio.shot.clay.keyOut', '']), { label: 'What a key holds', items: keyHoldItems() }, { label: 'How it is reached', items: list(EASES.map((x) => `stage.anim.way.${x}`)) }, { label: 'One between two', items: list([25, 50, 75].map((n) => `stage.anim.between.${n}`)) },
  { label: 'Trail', items: list([...TRAILS.map((x) => `stage.trail.${x}`), 'stage.trail.camera', '', 'stage.trail.hide']) }]
const keysPart = (): MenuItem[] => (!clayOpen() || !clayShows() ? [{ label: 'They are here while the clay of a shot shows', disabled: true, run: () => {} }] : clay([...keyItems(), { label: 'Lanes', items: list(['stage.lanes.collapseAll', 'stage.lanes.expandAll', 'stage.lanes.showHidden', '', 'stage.timeline.curves']) }, sep,
  ...list(['stage.tool.path', 'stage.path.clear', '']), { label: 'Motions…', run: () => useStudio.setState({ clayTab: 'motions', beside: null }) }, ...list(['stage.motion.apply', 'stage.motion.applyHere', 'stage.motion.refresh', '', 'stage.bar.own', 'stage.bar.up', 'stage.bar.down', 'stage.bar.keys'])]))
/** *Keys ▸* of what was clicked in the clay of a shot. */
const keysHere = (): MenuItem[] => (clayOpen() ? usable(keyItems().map((i) => ('items' in i ? { ...i, items: usable(i.items) } : i)).filter((i) => !('items' in i) || i.items.length > 0)) : [])
const clayPart = (): MenuItem[] => (!clayShows() ? [{ label: 'Its tools are here while the clay shows', disabled: true, run: () => {} }] : clay([
  { label: 'Add', items: clayAdd() }, { label: 'Tools', items: list(['stage.tool.select', 'stage.tool.move', 'stage.tool.rotate', 'stage.tool.scale', 'stage.snap', '', 'stage.tool.draw', 'stage.tool.erase', 'stage.sketch.layer.add']) },
  { label: 'What is picked', items: [...list(['stage.object.rename', 'stage.object.toSurface', 'stage.object.duplicate', 'stage.object.repeat', 'stage.object.hide', 'stage.object.lock', 'stage.object.reset', '', 'stage.arrange.align', 'stage.arrange.distribute', 'stage.scatter.things', '']), ...(clayHands.items?.() ?? []),
    ...list(['stage.object.letGo', 'stage.set.things', 'stage.ground.path', 'stage.place.apart', 'stage.place.back', '', 'studio.ownClay.member', 'stage.object.delete'])] },
  { label: 'Pose', items: clayPose() }, { label: 'Curves', items: list(['studio.ownClay.calm', 'studio.ownClay.limits']) },
  { label: 'Camera', items: list(['stage.view.camera', 'stage.view.free', 'studio.ownClay.steer', 'stage.camera.setFromView', 'stage.camera.middle', '', 'stage.camera.add', 'stage.camera.rename', 'stage.camera.delete', '', 'stage.guides', 'stage.view.pip', 'studio.ownClay.walls']) }, sep,
  ...list(['stage.frameAll', 'stage.frameSel', '', 'stage.undo', 'stage.redo'])]))

// ---- somebody's clay in the Cast (step 3d): the parts of the kind that is shown; of every kind while nobody is
const START_IDS = ['room', 'corridor', 'street', 'ground'].map((k) => `studio.member.set.${k}`)
const slotItems = (id: SlotId): MenuItem[] => ['choose', ...(SLOTS[id].make === false ? [] : ['make']), ...(SLOTS[id].turn ? ['turn'] : []), '', 'open', 'clear'].map((x) => (x ? { cmd: `studio.slot.${id}.${x}` } : sep))
const slotsIn = (part: PartId): MenuItem[] => slotsOf(part).map((id) => ({ label: SLOTS[id].label, items: slotItems(id) }))
const SKELETON = ['read', 'hands', 'begin', '', 'other', 'back', 'backAll', '', 'undo', 'redo', '', 'out'].map((x) => x && `studio.member.skeleton.${x}`)
const memberPoses = (): MenuItem[] => clay(list(['stage.pose.mode', 'stage.pose.mirror', 'stage.pose.reset', 'stage.pose.saveForCharacter', '', 'stage.pose.pinFeet', 'stage.pose.pinHands', 'stage.pose.release', '', 'stage.undo', 'stage.redo']))
function memberParts(): MenuItem[] {
  const cls = shown()?.m.cls, both = !cls
  return [
    ...(both || cls === 'character' ? [{ label: PARTS.character[0].label, items: slotsIn('standing') }, ...list(['studio.member.sizes.read', 'studio.member.sizes.again', 'studio.member.body.make']), { label: 'Skeleton', items: list(SKELETON) }, ...(clayOnScreen() && command('stage.pose.mode') ? [{ label: 'Poses', items: memberPoses() }] : [])] : []),
    ...(both || cls === 'prop' ? [{ label: SLOTS.model.label, items: slotItems('model') }, ...list(['studio.member.model.make', 'studio.member.model.file', 'studio.member.model.remove']), { label: 'Four sides', items: [...slotsIn('sides'), sep, ...list(['studio.member.sides.frame', 'studio.member.sides.build'])] }] : []),
    ...(both || cls === 'place' ? [{ label: 'Set', items: [{ label: SLOTS.set.label, items: slotItems('set') }, ...list(['studio.member.set.build']), { label: 'Without a picture', items: list(START_IDS) }, sep, ...list(['studio.member.set.paint', 'studio.member.set.cast', 'studio.member.set.things', 'studio.member.set.again', '', 'studio.member.set.clear'])] },
      { label: 'All round', items: [...slotsIn('round'), sep, ...list(['studio.member.round.words', 'studio.member.round.lens', 'studio.member.round.around', '', 'studio.member.round.band', 'studio.member.round.seam', 'studio.member.round.turn', '', 'studio.member.round.depth', 'studio.member.round.stand'])] },
      { label: 'Sky', items: [{ label: SLOTS.sky.label, items: slotItems('sky') }, ...list(['studio.member.sky.make', 'studio.member.sky.ends', '', 'studio.member.sky.dome', 'studio.member.sky.band', 'studio.member.sky.off'])] }, { cmd: 'studio.member.view.inside' }] : []), { cmd: 'studio.member.view.basis' }]
}
const recent = (): MenuItem[] => useSession.getState().recents.map((r) => ({ label: r.split(/[\\/]/).pop() ?? r, run: () => void useSession.getState().openProject(r) }))
const piles = (): MenuItem[] => { const w = useWall.getState(), ids = act.pictures()
  return [...w.piles.map((p) => ({ label: p.name, disabled: !ids.length || p.id === w.pile, run: () => void act.intoPile(p.id, ids, p.name) })), ...(w.piles.length ? [sep] : []), { cmd: 'studio.pile.new' }] }

export const MENUS: Menu[] = [
  { id: 'file', label: 'File', items: () => [{ cmd: 'global.project.new' }, { cmd: 'global.project.open' }, ...(recent().length ? [{ label: 'Recent projects', items: recent() }] : []), { cmd: 'global.project.notes' }, sep,
    { cmd: 'studio.bringIn' }, { cmd: 'studio.blank' }, sep, { cmd: 'edit.save' }, { cmd: 'studio.saveSketch' }, { cmd: 'edit.exportPng' }, { cmd: 'edit.exportPsd' }, sep, { cmd: 'studio.print' }, sep,
    { cmd: 'global.settings' }, { cmd: 'global.refresh' }, { cmd: 'studio.today' }] },
  { id: 'edit', label: 'Edit', items: () => list([...(S().room === 'shot' ? ['studio.shot.undo', 'studio.shot.redo'] : jointsShow() ? ['studio.member.skeleton.undo', 'studio.member.skeleton.redo'] : clayShows() ? ['stage.undo', 'stage.redo'] : ['edit.undo', 'edit.redo']), '', 'edit.cut', 'edit.copy', 'edit.copyMerged', 'edit.paste', 'edit.pasteInPlace', '', 'studio.pickAll', 'studio.pickNone', '', 'studio.takeOff', 'studio.trash']) },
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
  { id: 'select', label: 'Select', items: () => [...list(['edit.sel.all', 'edit.sel.none', 'edit.sel.invert', '']), { cmd: 'edit.tool.ai', label: TOOL_NAMES.ai }, { cmd: 'studio.pick.look' }, ...list(['edit.ai.subject', 'edit.sel.fromLayer', 'edit.sel.grey', '']),
    { label: 'What is picked', items: [{ label: 'This is', items: thisIsItems() }, { cmd: 'studio.pick.add' }, { label: 'Make this one', items: makeThisItems() }, ...list(['studio.pick.change', 'studio.pick.out']), { cmd: 'edit.layer.viaCopy', label: 'Onto its own layer' }] }, sep,
    { label: 'Change', items: list(['edit.sel.expand', 'edit.sel.contract', 'edit.sel.border', 'edit.sel.smooth', 'edit.sel.feather']) }, ...list(['edit.sel.refine', 'edit.sel.quickMask', 'edit.sel.quickToLayer', 'edit.sel.clear', '']),
    { label: 'Drawing one', items: list(['edit.sel.polyClose', 'edit.sel.magBack', 'edit.sel.polyCancel']) }] },
  { id: 'make', label: 'Make', items: () => [{ cmd: 'studio.make' }, { label: 'What to make', items: KINDS.map((k) => ({ cmd: `studio.kind.${k.id}`, checked: S().kind === k.id })) }, { cmd: 'studio.settings', checked: bandOpen() }, { label: 'Made before', items: [...runItems(), ...list(['studio.runs', '', 'studio.run.fill', 'studio.run.look', 'studio.run.name', 'studio.run.front', 'studio.run.off', 'studio.run.on'])] }, { cmd: 'studio.settings.first' }, ...list(['studio.name', 'studio.clay', 'studio.look', 'studio.look.show', '', 'studio.moreLike', 'studio.changeWords', 'studio.angle', 'studio.basis']), sep,
    { label: 'Change this picture', items: list(['edit.ai.inpaint', 'edit.ai.refine', 'edit.ai.instruct', 'edit.ai.outpaint', 'edit.ai.upscale', 'edit.ai.angle', 'edit.ai.apart', '', 'edit.ai.stage', '', 'edit.ai.rerun', 'edit.ai.copyRecipe']) },
    { cmd: 'edit.ai.clearRefs', label: 'Clear its basis pictures' },
    { label: 'Its settings', items: list(['edit.ai.show.inpaint', 'edit.ai.show.refine', 'edit.ai.show.instruct', 'edit.ai.show.outpaint', 'edit.ai.show.upscale', 'edit.ai.show.angle', 'edit.ai.show.apart']) }, sep,
    { label: 'What was made', items: [{ cmd: 'edit.cand.strip', label: 'Side by side', checked: !!useEditor.getState().candidates }, sep, ...[1, 2, 3, 4].map((n) => ({ cmd: `edit.cand.${n}` })), sep, { cmd: 'edit.cand.keep' }] }] },
  { id: 'board', label: 'Board', items: () => [...list(['studio.earlier', 'studio.later', '', 'studio.size.small', 'studio.size.normal', 'studio.size.large', '', 'studio.chapter.start', 'studio.chapter.rename', 'studio.chapter.remove']), sep,
    { label: 'Piles of sketches', items: list(['studio.pile.new', 'studio.pile.rename', 'studio.pile.remove']) }] },
  { id: 'cast', label: 'Cast', items: () => [...list(['studio.cast', '', 'studio.cast.new.character', 'studio.cast.new.prop', 'studio.cast.new.place']), { label: 'Add what is picked', items: addItems() }, sep,
    { cmd: 'studio.cast.use' }, { cmd: 'studio.cast.version.new' }, ...((shown()?.m.versions.length ?? 0) > 1 ? [{ label: 'Version', items: versionItems() }] : []), { cmd: 'studio.cast.version.mean' }, sep, { label: 'Looks', items: looksPart() },
    { label: 'Basis', items: list(['studio.cast.basis.sketches', 'studio.cast.basis.board', 'studio.cast.basis.bin', 'studio.cast.basis.disk', '', 'studio.earlier', 'studio.later', 'studio.cast.basis.first', 'studio.cast.basis.remove', '', 'studio.cast.basis.all']) },
    { label: 'In the keyframes', items: list(['studio.cast.pickOlder', 'studio.cast.redo', 'studio.cast.useNew', 'studio.cast.useNew.all', '', 'studio.cast.leave', 'studio.cast.mark', '', 'studio.cast.find', 'studio.cast.notThem', 'studio.cast.notThere']) },
    { label: 'Clay', items: [{ cmd: 'studio.cast.clay', checked: useMemberClay.getState().on }, { cmd: 'studio.cast.pictures', checked: !useMemberClay.getState().on }, sep, ...memberParts()] },
    { label: 'A picture from the clay', items: [{ cmd: 'studio.cast.clay.show', checked: useClay.getState().open }, sep, ...list(['studio.clay.front', 'studio.clay.side', 'studio.clay.behind', 'studio.clay.above', 'studio.clay.closer', 'studio.clay.farther', '', 'studio.cast.clay.basis', 'studio.cast.clay.use'])] }, sep,
    ...list(['studio.cast.today', '', 'studio.cast.remove'])] },
  { id: 'clay', label: 'Clay', items: () => [...(['picture', 'clay', 'both'] as const).map((x) => ({ cmd: `studio.side.${x}`, checked: !!S().opened?.keyframe && sideNow() === x })), sep, ...list(['studio.ownClay.begin', 'studio.ownClay.remove', 'studio.ownClay.draw', 'studio.ownClay.lines', '', 'studio.ownClay.cast', 'studio.ownClay.castNow', 'studio.ownClay.basis', '']),
    { label: 'Openpose', items: [{ cmd: 'studio.ownClay.poses', checked: useOwnClay.getState().poses }, sep, ...POSES.map(([how]) => ({ cmd: `studio.ownClay.poses.${how}`, checked: useOwnClay.getState().poses && useOwnClay.getState().posesHow === how }))] }, ...clayPart(),
    ...(clayShows() ? [] : [{ label: 'Camera', items: list(['studio.ownClay.steer', 'studio.ownClay.walls']) }, { label: 'Curves', items: list(['studio.ownClay.calm', 'studio.ownClay.limits']) }, { cmd: 'studio.ownClay.member' }])] },
  { id: 'motion', label: 'Motion', items: () => [...list(['studio.shot.make', 'studio.shot.open', 'studio.shot.add']), ...(addToShotItems().length ? [{ label: 'Add to a shot', items: addToShotItems() }] : []), sep,
    ...list(['studio.shot.rename', 'studio.shot.apart', '', 'studio.shot.picture', 'studio.shot.out', '', 'studio.shot.times', 'studio.shot.endHere', '', 'studio.shot.undo', 'studio.shot.redo']), sep,
    { label: 'Ways to a clip', items: list(['studio.clip.fromKeyframes', 'studio.clip.fromClay', 'studio.clip.fromOne', 'studio.clip.fromCast', 'studio.clip.fromFilm', '', 'studio.clip.another', 'studio.clip.drawClay', 'studio.clip.moveClay', 'studio.clip.inThisPose', 'studio.clip.remove']) }, { cmd: 'studio.clip.make' }, { label: 'The clip', items: [...list(['studio.clip.use', 'studio.clip.letGo', 'studio.clip.settings', '']), { cmd: 'studio.clip.beside', checked: useClips.getState().beside }, { cmd: 'studio.clip.keepFrame' }] },
    { label: 'In the middle', items: [...([['showKeyframes', 'keyframes'], ['showClay', 'clay'], ['showClip', 'clip']] as const).map(([c, l]) => ({ cmd: `studio.shot.${c}`, checked: !graphOpen() && useShots.getState().shows === l })), { cmd: 'studio.shot.showGraph', checked: graphOpen() }] },
    { label: 'Its steps', items: list([...GRAPH, '', 'studio.step.make', 'studio.step.look', '', 'studio.step.unwire', 'studio.step.remove']) }, sep,
    { label: 'Its clay', items: list(['studio.shot.clay.take', 'studio.shot.clay.takeAll', 'studio.shot.clay.open', '', 'studio.shot.clay.record', '', 'studio.shot.clay.begin', 'studio.shot.clay.away']) }, { label: 'Keys and motions', items: keysPart() }, sep,
    { label: 'Play', items: [...list(['studio.shot.play', 'studio.shot.playBack']), { cmd: 'studio.shot.loop', checked: useShots.getState().loop }, sep, ...([['full', 1], ['half', 0.5], ['quarter', 0.25]] as const).map(([p, n]) => ({ cmd: `studio.shot.pace.${p}`, checked: useShots.getState().pace === n })), sep, ...list(['studio.shot.start', 'studio.shot.keyBefore', 'studio.shot.back', 'studio.shot.on', 'studio.shot.keyAfter', 'studio.shot.end'])] }] },
  { id: 'view', label: 'View', items: () => [...list(['studio.sketches', 'studio.board', 'studio.cast', 'studio.shot', 'studio.bin']), { cmd: 'studio.drawer', checked: S().drawer }, { cmd: 'studio.info', checked: S().column === 'info' }, sep, { cmd: 'studio.larger' }, { cmd: 'studio.smaller' }, { cmd: 'studio.sketchesOnly', checked: S().sketchesOnly }, { cmd: 'studio.grade', checked: S().grade }, sep,
    ...list(['edit.view.zoomIn', 'edit.view.zoomOut', 'edit.view.fit', 'edit.view.100', 'edit.view.200', '', 'edit.view.before', 'edit.view.overlay', 'edit.view.grid', 'edit.compare', '', 'global.density', 'global.dock'])] },
  { id: 'help', label: 'Help', items: () => list(['global.palette', 'global.help', 'global.contextMenu', '', 'global.suite.models', 'global.models.missing']) },
]

/** The Cast menu's own part for the looks. */
function looksPart(): MenuItem[] {
  return [...list(['studio.look.new', 'studio.look.copy', 'studio.look.board', 'studio.look.use', '']), { label: 'Add a picture', items: list(['studio.look.pictures.sketches', 'studio.look.pictures.board', 'studio.look.pictures.bin', 'studio.look.pictures.disk']) },
    ...list(['studio.look.pictures.remove', '', 'studio.look.pickOthers', 'studio.look.redo', 'studio.look.useNew', 'studio.look.useNew.all', '', 'studio.look.remove'])]
}
/** *Shot ▸* of the picked keyframes on the board. */
const shotPart = (): MenuItem[] => usable([{ cmd: 'studio.shot.make' }, { cmd: 'studio.shot.open' }, ...addToShotItems().map((i) => ('label' in i ? { ...i, label: `Add to ${i.label}` } : i))])
/** *Look ▸* of the picked keyframes: which one they have, and their pictures made again in it. */
const keyframeLookPart = (): MenuItem[] => [...lookItems(act.keyframes), ...usable([sep, { cmd: 'studio.look.redo' }, { cmd: 'studio.look.useNew' }])]

/** Picture commands the new version's menus leave out, each with its reason (the menu test reads it). */
export const LEFT_OUT: Record<string, string> = {
  'studio.shot.clay.keys.moved': 'in Keys, while the clay of a shot shows', 'studio.shot.clay.keys.part': 'the same', 'studio.shot.clay.keys.all': 'the same', 'studio.shot.clay.keyOut': 'the same',
  'edit.ai.select': 'Pick a thing looks for the outline (Look for it), and says so on the picture',
  'edit.close': 'Back to where it was opened leaves the picture; its layers are kept',
  'edit.saveForShot': 'a shot takes keyframes, in the Shot room',
  'edit.frames.putBack': 'today’s Frames bench; the Shot room gets its own (wave 5)',
  'edit.shotKey.back': 'today’s Clay: in the Shot room a keyframe’s picture opens by itself',
}

/** A right-click: what can be done now, and no more. */
const usable = (items: MenuItem[]): MenuItem[] => {
  const out = items.filter((i) => !('cmd' in i) || (!!command(i.cmd) && isEnabled(command(i.cmd)!)))
  return out.filter((i, n) => !('sep' in i) || (n > 0 && n < out.length - 1 && !('sep' in out[n - 1])))
}
/** On one of the small pictures beside the band's selector. */
export const runMenu = (): MenuItem[] => usable([{ cmd: 'studio.run.fill' }, { cmd: 'studio.run.look' }, sep, { cmd: 'studio.run.name' }, { cmd: 'studio.run.front', checked: !!picked()?.front }, sep, { cmd: 'studio.run.off' }, { cmd: 'studio.run.on' }, { cmd: 'studio.runs' }])
export const sketchMenu = (): MenuItem[] => usable([{ cmd: 'studio.open' }, { cmd: 'studio.keep' }, sep, { cmd: 'studio.moreLike' }, { cmd: 'studio.changeWords' }, { cmd: 'studio.angle' }, { cmd: 'studio.basis' }, sep,
  { label: 'Add to the cast', items: addItems() }, { label: 'Into a pile', items: piles() }, { label: 'About it', items: usable([{ cmd: 'studio.view' }, { cmd: 'studio.tag' }, { cmd: 'studio.count' }, { cmd: 'studio.count.right' }]) }, sep, { cmd: 'studio.trash' }])
export const keyframeMenu = (): MenuItem[] => usable([{ cmd: 'studio.open' }, { cmd: 'studio.moreLike' }, { cmd: 'studio.changeWords' }, sep,
  { label: 'Shot', items: shotPart() }, { label: 'Place, size and chapter', items: usable([{ cmd: 'studio.earlier' }, { cmd: 'studio.later' }, sep, { cmd: 'studio.size.small' }, { cmd: 'studio.size.normal' }, { cmd: 'studio.size.large' }, sep, { cmd: 'studio.chapter.start' }, { cmd: 'studio.chapter.rename' }, { cmd: 'studio.chapter.remove' }]) }, sep,
  { label: 'Who is in it', items: whoItems(act.keyframe()?.picture ?? null, act.keyframe()?.id ?? null) }, { label: 'Look', items: keyframeLookPart() }, { label: 'Add to the cast', items: addItems() }, sep, { cmd: 'studio.takeOff' }])
/** What shows in the Shot room: a keyframe at its moment, on the timeline and in the middle. */
export const shotKeyMenu = (): MenuItem[] => usable([{ cmd: 'studio.shot.picture' }, { cmd: 'studio.shot.out' }, sep, { cmd: 'studio.shot.endHere' }, { cmd: 'studio.shot.times' }, sep, { cmd: 'studio.shot.rename' }, { cmd: 'studio.shot.apart' }])
/** The clip that is looked at: in the middle, on the timeline, among the clips made. */
export const clipMenu = (): MenuItem[] => usable([{ cmd: 'studio.clip.use' }, { cmd: 'studio.clip.letGo' }, { cmd: 'studio.clip.settings' }, { cmd: 'studio.clip.beside' }, { cmd: 'studio.clip.keepFrame' }, sep, { cmd: 'studio.shot.showKeyframes' }, { cmd: 'studio.shot.showClip' }, sep, { cmd: 'studio.shot.rename' }])
/** A way to a clip, in the column at the left. */
export const wayMenu = (): MenuItem[] => usable([{ cmd: 'studio.clip.make' }, { cmd: 'studio.clip.another' }, sep, { cmd: 'studio.clip.remove' }])
/** A step in the graph; a way to a clip is one of them. */
export const stepMenu = (): MenuItem[] => usable([{ cmd: 'studio.step.make' }, { cmd: 'studio.clip.make' }, { cmd: 'studio.step.look' }, { cmd: 'studio.clip.another' }, { cmd: 'clay.draft.extend' }, sep,
  { cmd: 'clay.draft.group' }, { cmd: 'clay.draft.open' }, { cmd: 'clay.draft.toLibrary' }, { cmd: 'clay.draft.copyAgain' }, sep, { cmd: 'studio.step.remove' }])
/** A line between two steps. */
export const lineMenu = (): MenuItem[] => usable([{ cmd: 'studio.step.unwire' }])
/** The graph beside its steps. */
export const graphMenu = (): MenuItem[] => usable([{ cmd: 'clay.draft.add' }, { cmd: 'clay.draft.group' }, { cmd: 'clay.draft.up' }, sep, { cmd: 'studio.shot.showKeyframes' }, { cmd: 'studio.shot.showClay' }, { cmd: 'studio.shot.showClip' }])
/** What was clicked is picked first, so that the form at the right is about it as well. */
export const graphMenus: GraphMenus = { node: () => { const t = useShotGraph.getState().target?.node ?? null; pickStep(t); if (t) useShotGraph.getState().setTarget({ node: t }); return stepMenu() }, edge: lineMenu, pane: graphMenu }
/** The timeline beside its keyframes. */
export const shotMenu = (): MenuItem[] => usable([{ cmd: 'studio.shot.endHere' }, { cmd: 'studio.shot.times' }, sep, { cmd: 'studio.shot.rename' }, { cmd: 'studio.shot.apart' }])
/** A keyframe in the strip at the foot of the Shot room. */
export const stripMenu = (): MenuItem[] => usable([{ cmd: 'studio.shot.make' }, { cmd: 'studio.shot.add' }, ...addToShotItems().map((i) => ('label' in i ? { ...i, label: `Add to ${i.label}` } : i)), sep, { cmd: 'studio.shot.picture' }, { cmd: 'studio.shot.out' }])
/** In the open picture: what is picked first, then the picture's own, each group one entry. */
export const pictureMenu = (): MenuItem[] => {
  const own = canvasMenu(true).filter((i) => !('label' in i && ['Document', 'Tool'].includes(i.label ?? '')))          // File and the column at the left have those
  if (notPicked()) return usable(own)
  return usable([{ label: 'This is', items: thisIsItems() }, { cmd: 'studio.pick.add', checked: usePick.getState().form }, { label: 'Make this one', items: makeThisItems() }, { cmd: 'studio.pick.change' }, { cmd: 'studio.pick.out' }, { cmd: 'edit.layer.viaCopy', label: 'Onto its own layer' }, sep,
    ...own.filter((i) => 'items' in i)])
}
const clayMore = (): MenuItem[] => usable([...(clayOpen() ? [{ cmd: 'studio.ownClay.calm' }] : []), ...list(['stage.object.hide', 'stage.object.lock', 'stage.frameSel', 'stage.object.repeat', 'stage.object.reset', 'stage.arrange.align', 'stage.arrange.distribute', '']), ...(clayHands.items?.() ?? []), ...list(['stage.object.letGo', 'stage.set.things'])])
/** Somebody or something in a keyframe's clay or a shot's, the floor there, and its camera. */
export const clayThingMenu = (): MenuItem[] => clay(usable([{ cmd: 'stage.object.rename' }, { cmd: 'stage.pose.mode' }, ...fromPicture(), { cmd: 'stage.object.toSurface' }, { cmd: 'stage.object.duplicate' }, { cmd: 'studio.ownClay.cast' }, { cmd: 'studio.ownClay.basis' }, { cmd: 'studio.ownClay.member' },
  { label: 'Keys', items: keysHere() }, { label: 'More', items: clayMore() }, sep, { cmd: 'stage.object.delete' }].filter((i) => !('items' in i) || i.items!.length > 0)))
export const clayFloorMenu = (): MenuItem[] => clay(usable([{ cmd: 'stage.object.standHere' }, { label: 'Add', items: clayAdd() }, sep, { cmd: 'stage.view.camera' }, { cmd: 'studio.ownClay.steer' }, { cmd: 'stage.camera.setFromView' }, { cmd: 'stage.frameAll' }, { cmd: 'studio.ownClay.walls' }, sep, { cmd: 'studio.ownClay.draw' }, sep, { cmd: 'stage.undo' }, { cmd: 'stage.redo' }]))
export const clayCameraMenu = (): MenuItem[] => clay(usable([{ cmd: 'stage.view.camera' }, { cmd: 'studio.ownClay.steer' }, { cmd: 'stage.camera.setFromView' }, { cmd: 'stage.camera.middle' }, sep, { cmd: 'stage.camera.rename' }, { cmd: 'stage.camera.add' }, { cmd: 'studio.ownClay.draw' }, { label: 'Keys', items: keysHere() }, sep, { cmd: 'stage.camera.delete' }].filter((i) => !('items' in i) || i.items!.length > 0)))
export const pileMenu = (): MenuItem[] => usable([{ cmd: 'studio.pile.rename' }, { cmd: 'studio.pile.remove' }, { cmd: 'studio.pile.new' }])
/** Somebody in the Cast's list. */
export const memberMenu = (): MenuItem[] => usable([{ cmd: 'studio.cast.use' }, { cmd: 'studio.cast.version.new' }, sep, { cmd: 'studio.cast.clay' }, { cmd: 'studio.cast.today' }, sep, { cmd: 'studio.cast.remove' }])
/** A keyframe they are in, side by side. */
export const castTileMenu = (): MenuItem[] => usable([{ cmd: 'studio.open' }, { cmd: 'studio.moreLike' }, { cmd: 'studio.changeWords' }, { label: 'Add to the cast', items: addItems() }, sep, { cmd: 'studio.cast.redo' }, { cmd: 'studio.cast.useNew' }, { cmd: 'studio.cast.leave' }, { cmd: 'studio.cast.mark' }, sep,
  { label: 'Their outline', items: usable([{ cmd: 'studio.cast.find' }, { cmd: 'studio.cast.notThem' }]) }, { cmd: 'studio.cast.notThere' }])
/** A basis picture. */
export const basisMenu = (): MenuItem[] => usable([{ cmd: 'studio.open' }, { cmd: 'studio.view' }, { cmd: 'studio.changeWords' }, { cmd: 'studio.angle' }, sep, { cmd: 'studio.earlier' }, { cmd: 'studio.later' }, { cmd: 'studio.cast.basis.first' }, sep, { cmd: 'studio.cast.basis.remove' }])
/** A picture of somebody's clay: another, one made for it, out. */
export const slotMenu = (id: SlotId): MenuItem[] => usable(slotItems(id))
/** The 3D view of somebody's clay, and a figure there while its poses are made. */
export const memberViewMenu = (): MenuItem[] => clay(usable([{ cmd: 'studio.member.view.basis' }, { cmd: 'studio.member.view.inside' }, { cmd: 'stage.frameAll' }, { cmd: 'studio.cast.pictures' }, sep, { cmd: 'studio.member.body.make' }, { cmd: 'studio.member.model.make' }, { cmd: 'studio.member.set.paint' }, { cmd: 'studio.member.set.cast' }]))
/** The set drawn over its picture, one of its faces, the sky, the picture all round. */
export const memberSetMenu = (): MenuItem[] => usable([{ cmd: 'studio.member.set.build' }, { cmd: 'studio.member.set.paint' }, { cmd: 'studio.member.set.cast' }, { cmd: 'studio.member.set.things' }, sep, ...slotItems('set').filter((i) => 'cmd' in i && !i.cmd.endsWith('.clear')), sep, { cmd: 'studio.member.set.clear' }])
export const memberFaceMenu = (paint: (() => void) | null): MenuItem[] => [...(paint ? [{ label: 'Paint this one', run: paint }] : []), ...usable([{ cmd: 'studio.member.set.paint' }, { cmd: 'studio.member.set.cast' }])]
export const memberSkyMenu = (): MenuItem[] => usable([{ cmd: 'studio.slot.sky.choose' }, { cmd: 'studio.slot.sky.make' }, { cmd: 'studio.slot.sky.open' }, sep, { cmd: 'studio.member.sky.dome' }, { cmd: 'studio.member.sky.band' }, { cmd: 'studio.member.sky.ends' }, sep, { cmd: 'studio.member.sky.off' }, { cmd: 'studio.slot.sky.clear' }])
export const memberRoundMenu = (): MenuItem[] => usable([{ cmd: 'studio.slot.round.choose' }, { cmd: 'studio.slot.round.open' }, sep, { cmd: 'studio.member.round.band' }, { cmd: 'studio.member.round.seam' }, { cmd: 'studio.member.round.turn' }, sep, { cmd: 'studio.member.round.depth' }, { cmd: 'studio.member.round.stand' }, sep, { cmd: 'studio.slot.round.clear' }])
export const memberPoseMenu = (): MenuItem[] => usable([...memberPoses().slice(0, 4), sep, ...memberPoses().slice(-2), { cmd: 'stage.frameAll', label: 'Show everything' }])
/** A joint in somebody's 3D body. */
export const memberJointMenu = (): MenuItem[] => usable([{ cmd: 'studio.member.skeleton.other' }, { cmd: 'studio.member.skeleton.back' }, sep, { cmd: 'studio.member.skeleton.undo' }, { cmd: 'studio.member.skeleton.redo' }])
/** A look in the Cast's list. */
export const lookMenu = (): MenuItem[] => usable([{ cmd: 'studio.look.use' }, { cmd: 'studio.look.board' }, { cmd: 'studio.look.copy' }, sep, { cmd: 'studio.look.remove' }])
/** A keyframe on a look's page. */
export const lookTileMenu = (): MenuItem[] => usable([{ cmd: 'studio.open' }, { cmd: 'studio.view' }, { cmd: 'studio.moreLike' }, sep, { cmd: 'studio.look.redo' }, { cmd: 'studio.look.useNew' }, { label: 'Look', items: lookItems(act.keyframes) }, sep, { label: 'Add to the cast', items: addItems() }])
/** A picture of a look. */
export const lookPictureMenu = (): MenuItem[] => usable([{ cmd: 'studio.open' }, { cmd: 'studio.view' }, { cmd: 'studio.changeWords' }, sep, { cmd: 'studio.earlier' }, { cmd: 'studio.later' }, sep, { cmd: 'studio.look.pictures.remove' }])
