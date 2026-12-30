// proto05 wave 2, step 2f (D295): the commands of the clay behind a picture, of one member's clay turned to a side, and of the count.
import { ArrowDownToLine, Box, ChevronsDown, Eye, FlipHorizontal2, PersonStanding, RotateCcw, Sparkles, UserCheck, Users, ZoomIn, ZoomOut } from 'lucide-react'
import { registerCommands, type Command } from '../frame/commands'
import { useSession } from '../store/session'
import { FRONT, REACH } from '../suites/stage/around'
import { pictures } from './actions'
import { shown } from './castStore'
import { hasClay, inHand, memberBehind, memberIntoBasis, nearer, openClay, sideways, turnClay, useClay } from './clay'
import { noteOn, thatIsRight } from './counts'
import { useStudio } from './studioStore'

const st = () => useStudio.getState()
const project = () => !!useSession.getState().project?.open
const room = () => project() && st().room === 'storyboard'
const own = () => { const s = room() && st().view === 'cast' ? shown() : null; return s && hasClay(s.m, s.v) ? s : null }
const noOwn = () => (!project() ? 'open a project first' : st().view !== 'cast' ? 'open the Cast first' : shown() ? 'there is no clay of them yet: it is made in today’s loom2' : 'nobody is in the cast yet')
const turning = () => room() && !!inHand()
const notTurning = () => 'show somebody’s clay first, in the Cast or behind a picture'

const C = (c: Omit<Command, 'scope' | 'placement'> & { placement?: Command['placement'] }): Command => ({ scope: 'studio', placement: ['topbar'], ...c })
registerCommands([
  C({ id: 'studio.clay', label: 'Clay behind it…', icon: Box, placement: ['panel', 'topbar'], when: room, why: () => (project() ? 'open the Storyboard first' : 'open a project first'), hint: 'the next picture follows an arrangement in the clay, or somebody’s own clay', run: openClay }),
  C({ id: 'studio.cast.clay.show', label: 'Show their clay', icon: Eye, placement: ['panel', 'topbar'], when: () => !!own(), why: noOwn, run: () => useClay.setState({ open: !useClay.getState().open, hand: 'cast' }) }),
  C({ id: 'studio.cast.clay.basis', label: 'This side into the basis', icon: ArrowDownToLine, placement: ['panel', 'topbar'], when: () => !!own() && !own()!.v.final, why: () => (own() ? 'the look of this version is fixed — make a new version' : noOwn()), hint: 'a picture of their clay as it is turned now', run: () => void memberIntoBasis() }),
  C({ id: 'studio.cast.clay.use', label: 'Behind a new picture…', icon: Sparkles, placement: ['panel', 'topbar'], when: () => !!own(), why: noOwn, hint: 'the next picture shows them from this side', run: memberBehind }),
  C({ id: 'studio.clay.front', label: 'Clay from the front', icon: PersonStanding, placement: ['panel', 'topbar'], when: turning, why: notTurning, run: () => turnClay({ ...FRONT, reach: inHand()?.view.reach ?? 1 }) }),
  C({ id: 'studio.clay.side', label: 'Clay from the side', icon: FlipHorizontal2, placement: ['panel', 'topbar'], when: turning, why: notTurning, hint: 'once more for the other side', run: sideways }),
  C({ id: 'studio.clay.behind', label: 'Clay from behind', icon: RotateCcw, placement: ['panel', 'topbar'], when: turning, why: notTurning, run: () => turnClay({ turn: 180, tilt: FRONT.tilt }) }),
  C({ id: 'studio.clay.above', label: 'Clay from above', icon: ChevronsDown, placement: ['panel', 'topbar'], when: turning, why: notTurning, run: () => turnClay({ tilt: 60 }) }),
  C({ id: 'studio.clay.closer', label: 'Clay closer', icon: ZoomIn, placement: ['panel', 'topbar'], when: () => turning() && inHand()!.view.reach > REACH.min, why: () => (turning() ? 'it is as close as it goes' : notTurning()), run: () => nearer(1) }),
  C({ id: 'studio.clay.farther', label: 'Clay farther away', icon: ZoomOut, placement: ['panel', 'topbar'], when: () => turning() && inHand()!.view.reach < REACH.max, why: () => (turning() ? 'it is as far as it goes' : notTurning()), run: () => nearer(-1) }),
  C({ id: 'studio.count', label: 'Count the people…', icon: Users, placement: ['context', 'topbar'], when: () => room() && (pictures().length > 0 || st().beside === 'count'), why: () => (project() ? 'pick a picture first' : 'open a project first'), hint: 'a note on a picture that shows more people than its words name', run: () => st().set({ beside: st().beside === 'count' ? null : 'count' }) }),
  C({ id: 'studio.count.right', label: 'That many people is right', icon: UserCheck, placement: ['context', 'topbar'], when: () => room() && pictures().some((x) => noteOn(x)), why: () => 'pick a picture with a note about its people', run: () => { for (const x of pictures()) if (noteOn(x)) void thatIsRight(x) } }),
])
