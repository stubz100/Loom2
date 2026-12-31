// proto05 (D302): the commands of the runs — the small pictures beside the band's selector. They act on the one a right click was on, else on
// the one the fields hold.
import { Expand, History, ListRestart, Pin, RotateCcw, Tag, X } from 'lucide-react'
import { registerCommands, type Command } from '../frame/commands'
import { useSession } from '../store/session'
import { useGenerate } from '../suites/generate/generateStore'
import { asAtFirst, changed } from './settings'
import { fill, inFront, lookAt, nameIt, offRow, openSheet, picked, useRuns } from './runs'
import { useStudio } from './studioStore'

const project = () => !!useSession.getState().project?.open
const why = () => (project() ? 'right-click one of the small pictures beside Picture, Place, Character and Prop' : 'open a project first')
const has = () => project() && !!picked()
const C = (c: Omit<Command, 'scope' | 'placement' | 'why'> & Partial<Pick<Command, 'placement' | 'why'>>): Command => ({ scope: 'studio', placement: ['context', 'topbar'], when: has, why, ...c })
registerCommands([
  C({ id: 'studio.run.fill', label: 'Fill the fields with it', icon: ListRestart, hint: 'words, names, basis pictures, model, settings, look and clay as they were made', run: () => void fill(picked()!.id) }),
  C({ id: 'studio.run.look', label: 'Look at its pictures', icon: Expand, when: () => has() && !!picked()!.picture, why: () => (picked() ? 'its pictures are thrown away' : why()), run: () => lookAt(picked()!) }),
  C({ id: 'studio.run.name', label: 'Name it…', icon: Tag, run: () => void nameIt(picked()!) }),
  C({ id: 'studio.run.front', label: 'Keep it in front', icon: Pin, hint: 'before the others, also when its pictures are deleted', when: () => has() && !picked()!.off, run: () => inFront(picked()!) }),
  C({ id: 'studio.run.off', label: 'Take it off the row', icon: X, hint: 'its pictures stay', when: () => has() && !picked()!.off, why: () => (picked() ? 'it is off the row' : why()), run: () => offRow(picked()!) }),
  C({ id: 'studio.run.on', label: 'Put it back on the row', icon: RotateCcw, when: () => has() && picked()!.off, why: () => (picked() ? 'it is on the row' : 'show the ones taken off the row first'), run: () => offRow(picked()!, false) }),
  C({ id: 'studio.runs', label: 'All that was made before…', icon: History, placement: ['toolbar', 'topbar'], when: () => { const l = useRuns.getState().of[useStudio.getState().kind]; return project() && !!l && l.total + l.off + l.thrown > 0 }, why: () => (project() ? 'nothing was made yet' : 'open a project first'), run: () => openSheet() }),
  C({ id: 'studio.settings.first', label: 'Settings as the model has them', icon: RotateCcw, placement: ['panel', 'topbar'], when: () => changed(useGenerate.getState().panel) > 0, why: () => 'they are', hint: 'the words, the pictures, the model and the shape stay', run: asAtFirst }),
])
