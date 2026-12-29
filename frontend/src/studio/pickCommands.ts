// proto05 wave 2, step 2c (D295): the commands for a thing picked in the open picture — in the Select menu, on the bar at the picture's foot
// or above the picture, and in the right-click (D32).
import { Brush, Eraser, ScanSearch, UserPlus } from 'lucide-react'
import { registerCommands, type Command } from '../frame/commands'
import { selectPlan } from '../suites/edit/aiRecipes'
import { aiCtx } from '../suites/edit/editCommands'
import { addForm, changeIt, look, noCast, notPicked, usePick } from './pick'
import { useStudio } from './studioStore'

const C = (c: Omit<Command, 'scope'>): Command => ({ scope: 'studio', ...c })
const noLook = (): string | null => (useStudio.getState().view !== 'picture' ? 'open a picture first' : selectPlan(aiCtx()).reason)
registerCommands([
  C({ id: 'studio.pick.look', label: 'Look for it', icon: ScanSearch, placement: ['toolbar', 'topbar'], when: () => !noLook() && !usePick.getState().looking, why: () => noLook() ?? 'it is looking', hint: 'the outline of what was clicked, boxed or said in words, with the settings above the picture', run: () => void look() }),
  C({ id: 'studio.pick.add', label: 'Add to the cast…', icon: UserPlus, placement: ['toolbar', 'context', 'topbar'], when: () => !noCast(), why: () => noCast() ?? '', hint: 'cut out of the picture: somebody new, a new version of somebody, or one more basis picture', run: addForm }),
  C({ id: 'studio.pick.change', label: 'Change it…', icon: Brush, placement: ['toolbar', 'context', 'topbar'], when: () => !notPicked(), why: () => notPicked() ?? '', hint: 'the settings for painting something else there open at the right; nothing runs yet', run: () => changeIt('fill') }),
  C({ id: 'studio.pick.out', label: 'Take it out…', icon: Eraser, placement: ['toolbar', 'context', 'topbar'], when: () => !notPicked(), why: () => notPicked() ?? '', hint: 'the settings for painting what is behind it open at the right; nothing runs yet', run: () => changeIt('remove') }),
])
