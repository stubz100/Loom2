// proto05 wave 2 (D295): the cast's commands — each in the Cast menu, most of them on the screen or in a right-click as well (D32).
import { ArrowLeftRight, ArrowLeftToLine, AtSign, Box, Check, GalleryVerticalEnd, HardDriveUpload, Images, LayoutGrid, MapPin, Package, RefreshCw, RotateCcw, ScanSearch, Sparkles, SquareCheck, Trash2, UserMinus, UserPlus, Users, X } from 'lucide-react'
import { registerCommands, type Command } from '../frame/commands'
import { useSession } from '../store/session'
import * as act from './castActions'
import { pickedPlaces, plain, shown, useCast, whereIs } from './castStore'
import { enterKind } from './kinds'
import { showClay } from './memberClay'
import { askName, nobody } from './names'
import { lookIn, newest, openForm, takeNew, useRedo } from './redo'
import { show, useStudio } from './studioStore'

const st = () => useStudio.getState()
const project = () => !!useSession.getState().project?.open
const here = () => project() && st().room === 'storyboard' && st().view === 'cast' && !!shown()
const noOne = () => (!project() ? 'open a project first' : st().view !== 'cast' ? 'open the Cast first' : useCast.getState().onLook ? 'pick somebody in the list first' : 'nobody is in the cast yet')
const open = () => here() && !shown()!.v.final
const notOpen = () => (here() ? 'the look of this version is fixed — make a new version' : noOne())
const basis = () => here() && !!useCast.getState().pick
const noBasis = () => (here() ? 'pick a basis picture first' : noOne())
const at = () => (here() ? shown()!.v.basis.findIndex((b) => b.asset_id === useCast.getState().pick) : -1)
const older = () => (here() ? whereIs(shown()!.m.id).filter((p) => p.who.older.length) : [])
const fresh = () => (here() ? newest(whereIs(shown()!.m.id)) : [])
const offer = (o: 'sketches' | 'board') => useCast.setState({ offer: useCast.getState().offer === o ? null : o })

const C = (c: Omit<Command, 'scope' | 'placement'> & { placement?: Command['placement'] }): Command => ({ scope: 'studio', placement: ['topbar'], ...c })
registerCommands([
  C({ id: 'studio.cast', label: 'Cast', icon: Users, when: project, why: () => 'open a project first', run: () => show('cast') }),
  C({ id: 'studio.cast.new.character', label: 'New character…', icon: UserPlus, placement: ['toolbar', 'topbar'], when: project, why: () => 'open a project first', run: () => void act.newMember('character') }),
  C({ id: 'studio.cast.new.prop', label: 'New prop…', icon: Package, placement: ['toolbar', 'topbar'], when: project, why: () => 'open a project first', run: () => void act.newMember('prop') }),
  C({ id: 'studio.cast.new.place', label: 'New place…', icon: MapPin, placement: ['toolbar', 'topbar'], when: project, why: () => 'open a project first', run: () => void act.newMember('place') }),
  C({ id: 'studio.cast.use', label: 'Make a picture with them', icon: Sparkles, placement: ['context', 'toolbar', 'topbar'], when: here, why: noOne, hint: 'their name goes into the words below, and they are drawn from their basis', run: () => { enterKind('picture'); act.startWith(shown()!.m, shown()!.v.id) } }),
  C({ id: 'studio.name', label: 'Somebody from the cast into the words', icon: AtSign, placement: ['panel', 'topbar'], when: () => !nobody(), why: () => nobody() ?? '', hint: 'typing @ does the same; their basis pictures come along', run: askName }),
  C({ id: 'studio.cast.version.new', label: 'New version…', icon: UserPlus, placement: ['context', 'toolbar', 'topbar'], when: here, why: noOne, hint: 'another coat, another age: a copy of the words and the basis to change', run: () => void act.newVersion() }),
  C({ id: 'studio.cast.version.mean', label: 'Their name means this version', icon: Check, placement: ['toolbar', 'topbar'], when: () => here() && shown()!.v.id !== shown()!.m.current, why: () => (here() ? 'it does' : noOne()), hint: 'in the words of a new picture', run: () => { const s = shown()!; void useCast.getState().write(s.m.id, { current: s.v.id }, undefined, true) } }),
  C({ id: 'studio.cast.remove', label: 'Take out of the cast…', icon: UserMinus, danger: true, placement: ['context', 'topbar'], when: here, why: noOne, run: () => void act.removeMember() }),
  // the basis
  C({ id: 'studio.cast.basis.sketches', label: 'Add from the Sketches', icon: Images, placement: ['toolbar', 'topbar'], when: open, why: notOpen, run: () => offer('sketches') }),
  C({ id: 'studio.cast.basis.board', label: 'Add from the board', icon: LayoutGrid, placement: ['toolbar', 'topbar'], when: open, why: notOpen, run: () => offer('board') }),
  C({ id: 'studio.cast.basis.bin', label: 'Add from the Bin', icon: GalleryVerticalEnd, placement: ['toolbar', 'topbar'], when: open, why: notOpen, hint: 'drag a picture from there onto the basis', run: () => st().set({ drawer: true }) }),
  C({ id: 'studio.cast.basis.disk', label: 'Add from the disk…', icon: HardDriveUpload, placement: ['toolbar', 'topbar'], when: open, why: notOpen, run: () => void act.basisFromDisk() }),
  C({ id: 'studio.cast.basis.first', label: 'Make it the first', icon: ArrowLeftToLine, placement: ['context', 'topbar'], when: () => open() && at() > 0, why: () => (basis() ? (shown()!.v.final ? notOpen() : 'it is the first') : noBasis()), hint: 'a model that takes only a few pictures gets the first ones', run: () => act.shiftBasis('first') }),
  C({ id: 'studio.cast.basis.remove', label: 'Take out of the basis', icon: X, keys: 'Delete', placement: ['context', 'topbar'], when: () => open() && basis(), why: () => (basis() ? notOpen() : noBasis()), run: () => void act.outOfBasis(useCast.getState().pick!) }),
  C({ id: 'studio.cast.basis.all', label: 'Use all their pictures again', icon: RotateCcw, when: () => open() && shown()!.v.chosen, why: () => (here() && !shown()!.v.chosen ? 'nobody has chosen a basis: all of them are used' : notOpen()), run: () => { const s = shown()!, was = s.v.basis.map(plain)
    void useCast.getState().setBasis(s.m.id, s.v.id, null).then((ok) => { if (ok) useSession.getState().toast('All their pictures are used again', 'info', { label: 'Undo', run: () => void useCast.getState().setBasis(s.m.id, s.v.id, was) }) }) } }),
  // side by side
  C({ id: 'studio.cast.pickOlder', label: 'Pick those made with an older one', icon: SquareCheck, placement: ['toolbar', 'topbar'], when: () => older().length > 0, why: () => (here() ? 'none of them is' : noOne()), run: () => useCast.setState({ tiles: older().map((p) => p.keyframe), pick: null }) }),
  C({ id: 'studio.cast.leave', label: 'Leave them as they are', icon: Check, placement: ['context', 'toolbar', 'topbar'], when: () => here() && pickedPlaces().some((p) => p.who.older.length), why: () => (here() ? 'pick keyframes made with an older one first' : noOne()), hint: 'the mark comes back when something else changes', run: () => void useCast.getState().leave(pickedPlaces().filter((p) => p.who.older.length), true) }),
  C({ id: 'studio.cast.mark', label: 'Mark them as older again', icon: RotateCcw, placement: ['context', 'topbar'], when: () => here() && pickedPlaces().some((p) => p.who.left), why: () => (here() ? 'pick keyframes that were left as they are' : noOne()), run: () => void useCast.getState().leave(pickedPlaces().filter((p) => p.who.left), false) }),
  C({ id: 'studio.cast.notThere', label: 'They are not in it', icon: Trash2, placement: ['context', 'topbar'], when: () => here() && pickedPlaces().length > 0, why: () => (here() ? 'pick a keyframe first' : noOne()), hint: 'the picture is not changed', run: () => { for (const p of pickedPlaces()) void useCast.getState().notThere(p.picture, p.who.id) } }),
  C({ id: 'studio.cast.notThem', label: 'That is not them', icon: X, placement: ['context', 'panel', 'topbar'], when: () => here() && pickedPlaces().some((p) => p.who.box), why: () => (here() ? 'pick a keyframe with their outline first' : noOne()), hint: 'they stay in the picture, but the outline there is not theirs and goes', run: () => void useCast.getState().noOutline(pickedPlaces().filter((p) => p.who.box).map((p) => ({ picture: p.picture, who: p.who.id }))) }),
  C({ id: 'studio.cast.redo', label: 'Redo in the picked keyframes…', icon: RefreshCw, placement: ['context', 'toolbar', 'topbar'], when: () => here() && (pickedPlaces().length > 0 || useRedo.getState().form === 'redo'), why: () => (here() ? 'pick keyframes first' : noOne()), hint: 'the settings for painting them again from their basis open at the right; nothing runs yet', run: () => openForm('redo') }),
  C({ id: 'studio.cast.find', label: 'Find them…', icon: ScanSearch, placement: ['context', 'toolbar', 'panel', 'topbar'], when: () => here() && (lookIn().length > 0 || useRedo.getState().form === 'find'), why: () => (here() ? 'pick a keyframe first: where they are is known in all of them' : noOne()), hint: 'their outline in the picked keyframes, or in those where it is not known; the settings open at the right', run: () => openForm('find') }),
  C({ id: 'studio.cast.useNew', label: 'Use the new picture', icon: ArrowLeftRight, placement: ['context', 'topbar'], when: () => here() && newest(pickedPlaces()).length > 0, why: () => (here() ? 'pick a keyframe with a new picture first' : noOne()), hint: 'the newest one goes onto the board; the old one stays among the keyframe’s sketches', run: () => void takeNew(shown()!.m.id, newest(pickedPlaces())) }),
  C({ id: 'studio.cast.useNew.all', label: 'Use all the new ones', icon: Check, placement: ['toolbar', 'topbar'], when: () => here() && fresh().length > 0, why: () => (here() ? 'there are no new ones' : noOne()), hint: 'in each keyframe the newest', run: () => void takeNew(shown()!.m.id, fresh()) }),
  // their clay
  C({ id: 'studio.cast.clay', label: 'Their clay', icon: Box, placement: ['toolbar', 'context', 'panel', 'topbar'], when: here, why: noOne, hint: 'what they are made of in 3D: their body, their model, the set of a place', run: () => showClay() }),
  // what today's loom2 does
  C({ id: 'studio.cast.today', label: 'All about them, in today’s loom2', icon: Users, placement: ['context', 'panel', 'topbar'], when: here, why: noOne, run: () => act.inToday() }),
])
