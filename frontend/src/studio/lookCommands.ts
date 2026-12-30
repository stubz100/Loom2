// proto05 wave 2, step 2g (D295): the looks' commands — each in a menu, most of them on the screen or in a right-click as well (D32).
import { ArrowLeftRight, Blend, Check, Copy, Eye, GalleryVerticalEnd, HardDriveUpload, Images, Layers2, LayoutGrid, Palette, Plus, RefreshCw, Sparkles, SquareCheck, Star, Trash2, X } from 'lucide-react'
import { registerCommands, type Command } from '../frame/commands'
import { useSession } from '../store/session'
import { useGenerate } from '../suites/generate/generateStore'
import { keyframes, toWords } from './actions'
import { useCast } from './castStore'
import { forBoard, gradeHere, gradeIntoPicture, lookFromDisk, lookShown, newLook, nextLook, notIn, openLook, outOfLook, removeLook, showLook, someGrade, takeLook, useLooks, usualLook } from './looks'
import { newestOf, openLookRedo, takeRedone } from './lookRedo'
import { useStudio } from './studioStore'

const st = () => useStudio.getState()
const project = () => !!useSession.getState().project?.open
const room = () => project() && st().room === 'storyboard'
const here = () => room() && !!lookShown()
const noLook = () => (!project() ? 'open a project first' : st().view !== 'cast' ? 'open a look in the Cast first' : 'pick a look in the list first')
const any = () => !!useLooks.getState().view?.looks.length
const picture = () => here() && lookShown()!.pictures.some((p) => p.asset_id === useCast.getState().pick)
const offer = (o: 'sketches' | 'board') => useCast.setState({ offer: useCast.getState().offer === o ? null : o })
const redoable = () => room() && any() && (keyframes().length > 0 || st().beside === 'lookRedo')
/** The keyframes that can have new pictures here: the picked ones, or all. */
const all = () => (room() ? (useLooks.getState().view?.keyframes ?? []).map((k) => k.keyframe) : [])

const C = (c: Omit<Command, 'scope' | 'placement'> & { placement?: Command['placement'] }): Command => ({ scope: 'studio', placement: ['topbar'], ...c })
registerCommands([
  C({ id: 'studio.look', label: 'Look of the picture…', icon: Palette, placement: ['panel', 'topbar'], when: room, why: () => (project() ? 'open the Storyboard first' : 'open a project first'), hint: 'which look the next picture gets, and what of it', run: openLook }),
  C({ id: 'studio.look.show', label: 'Change the look itself', icon: Eye, placement: ['panel', 'topbar'], when: () => room() && !!nextLook(useGenerate.getState().panel), why: () => (project() ? 'the next picture has no look' : 'open a project first'), run: () => { showLook(nextLook(useGenerate.getState().panel)!.id); st().set({ beside: null }) } }),
  C({ id: 'studio.look.new', label: 'New look…', icon: Plus, placement: ['toolbar', 'topbar'], when: project, why: () => 'open a project first', run: () => void newLook() }),
  C({ id: 'studio.look.copy', label: 'A copy of this look…', icon: Copy, placement: ['context', 'panel', 'topbar'], when: here, why: noLook, run: () => void newLook(lookShown()) }),
  C({ id: 'studio.look.board', label: 'The board’s look', icon: Star, placement: ['context', 'toolbar', 'topbar'], when: here, why: noLook, hint: 'every keyframe has it that has none of its own; once more: the board has no look', run: () => { const l = lookShown()!; void forBoard(useLooks.getState().view?.board === l.id ? null : l.id) } }),
  C({ id: 'studio.look.use', label: 'Make a picture in this look', icon: Sparkles, placement: ['context', 'toolbar', 'topbar'], when: here, why: noLook, run: () => { const l = lookShown()!; takeLook(l.id === usualLook()?.id ? undefined : l.id); st().set({ making: 'new' }); toWords() } }),
  C({ id: 'studio.look.remove', label: 'Delete the look…', icon: Trash2, danger: true, placement: ['context', 'panel', 'topbar'], when: here, why: noLook, run: () => void removeLook(lookShown()!) }),
  // its pictures
  C({ id: 'studio.look.pictures.sketches', label: 'From the Sketches', icon: Images, placement: ['toolbar', 'topbar'], when: here, why: noLook, run: () => offer('sketches') }),
  C({ id: 'studio.look.pictures.board', label: 'From the board', icon: LayoutGrid, placement: ['toolbar', 'topbar'], when: here, why: noLook, run: () => offer('board') }),
  C({ id: 'studio.look.pictures.bin', label: 'From the Bin', icon: GalleryVerticalEnd, placement: ['toolbar', 'topbar'], when: here, why: noLook, hint: 'drag a picture from there onto its pictures', run: () => st().set({ drawer: true }) }),
  C({ id: 'studio.look.pictures.disk', label: 'From the disk…', icon: HardDriveUpload, placement: ['toolbar', 'topbar'], when: here, why: noLook, run: () => void lookFromDisk() }),
  C({ id: 'studio.look.pictures.remove', label: 'Take out of the look', icon: X, keys: 'Delete', placement: ['context', 'topbar'], when: picture, why: () => (here() ? 'pick one of its pictures first' : noLook()), run: () => void outOfLook(useCast.getState().pick!) }),
  // the board in it
  C({ id: 'studio.look.pickOthers', label: 'Pick those not made with it', icon: SquareCheck, placement: ['toolbar', 'topbar'], when: () => here() && notIn(lookShown()!).length > 0, why: () => (here() ? 'all of them are' : noLook()), run: () => useCast.setState({ tiles: notIn(lookShown()!), pick: null }) }),
  C({ id: 'studio.look.redo', label: 'Redo in this look…', icon: RefreshCw, placement: ['context', 'toolbar', 'panel', 'topbar'], when: redoable, why: () => (!project() ? 'open a project first' : !any() ? 'there is no look yet' : 'pick keyframes first'), hint: 'as whole pictures; each new one stands beside the old', run: openLookRedo }),
  C({ id: 'studio.look.useNew', label: 'Use the new picture', icon: ArrowLeftRight, placement: ['context', 'topbar'], when: () => room() && newestOf(keyframes()).length > 0, why: () => 'pick a keyframe that was made again in its look', run: () => void takeRedone(newestOf(keyframes())) }),
  C({ id: 'studio.look.useNew.all', label: 'Use all the new ones', icon: Check, placement: ['toolbar', 'panel', 'topbar'], when: () => newestOf(all()).length > 0, why: () => (project() ? 'no keyframe has a new picture in its look' : 'open a project first'), hint: 'in each keyframe the newest', run: () => void takeRedone(newestOf(all())) }),
  // the grade
  C({ id: 'studio.grade', label: 'Grade over the board', icon: Blend, placement: ['toolbar', 'topbar'], when: () => room() && someGrade(), why: () => (project() ? 'no look has a grade yet' : 'open a project first'), hint: 'the pictures themselves are not changed', run: () => st().set({ grade: !st().grade }) }),
  C({ id: 'studio.grade.into', label: 'Put the grade into the picture', icon: Layers2, placement: ['panel', 'topbar'], when: () => room() && !!gradeHere(), why: () => (st().view === 'picture' && st().opened?.keyframe ? 'its look has no grade' : 'open a keyframe first'), hint: 'as layers on top of it, to be changed like any other', run: () => void gradeIntoPicture() }),
])
