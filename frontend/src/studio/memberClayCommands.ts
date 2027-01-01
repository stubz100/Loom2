// proto05 wave 3 (D300, step 3d): the commands of somebody's clay — each part's own, by the new version's names, over today's jobs. Each
// starts the one job it names, or none; its settings stand in the part beside its button.
import { ArrowDownToLine, ArrowUpFromDot, Box, BrickWall, CloudOff, CloudSun, Crosshair, Eye, Globe, Image as ImageIcon, ImageDown, ImagePlus, Images, Mountain, Paintbrush, PersonStanding, Plus, Rainbow, RotateCw, Ruler, Shapes, Sparkles, X } from 'lucide-react'
import { command, isEnabled, registerCommands, runCommand, type Command } from '../frame/commands'
import { say } from '../frame/say'
import { isTauri, pickFiles } from '../shell/tauri'
import { askText, useSession } from '../store/session'
import { skyToRound } from '../suites/story/roundStore'
import { builtFromSides, frameSides, picturesOf, sidesModel, toModel } from '../suites/story/sidesStore'
import { fitBlocked, modelSource, shellBlocked, useStory } from '../suites/story/storyStore'
import { shown, useCast } from './castStore'
import { viewIntoBasis } from './clay'
import { ask, chosen, clayed, follow, going, jobOf, makeOne, needs, openPart, openSlot, partOfSlot, showClay, sidesMissing, SLOTS, slotsHere, take, turnTo, useMemberClay, type PartId, type SlotId } from './memberClay'
import { skeletonHow } from './skeletonStore'
import { useStudio } from './studioStore'

/** The Cast's 3D view is on the screen. */
const in3D = () => { const c = command('stage.frameAll'); return !!c && isEnabled(c) }

const project = () => !!useSession.getState().project?.open
const inCast = () => project() && useStudio.getState().room === 'storyboard' && useStudio.getState().view === 'cast' && !!shown()
const noOne = () => (!project() ? 'open a project first' : useStudio.getState().view !== 'cast' ? 'open the Cast first' : useCast.getState().onLook ? 'pick somebody in the list first' : 'nobody is in the cast yet')
type Cls = 'character' | 'prop' | 'place'
/** The one shown, when it is of this kind and can be changed. */
const mine = (cls: Cls) => { const c = inCast() ? clayed() : null; return c && c.p.cls === cls && c.v.state === 'open' ? c : null }
const notMine = (cls: Cls): string => (!inCast() ? noOne() : shown()!.m.cls !== cls ? `pick a ${cls} first` : shown()!.v.final ? 'the look of this version is fixed — make a new version' : 'show their clay first')
const busy = (part: PartId): boolean => { const c = clayed(); return !!c && going(jobOf(useSession.getState().jobs, part, c.p.id, c.v.id)) }
const mesh = () => !!useSession.getState().capabilities?.mesh?.model_id
const act = (fn: () => void) => () => { if (follow()) fn() }
const sy = () => useStory.getState()

const C = (c: Omit<Command, 'scope' | 'placement'> & { placement?: Command['placement'] }): Command => ({ scope: 'studio', placement: ['panel', 'topbar'], ...c })
const NAMES: Partial<Record<SlotId, string>> = { model: 'The model', set: 'The set', round: 'The picture all round', sky: 'The sky' }
const slot = (id: SlotId): Command[] => {
  const s = SLOTS[id], cls = (['character', 'prop', 'place'] as const).find((c) => partOfSlot(c, id))!, ok = () => !!mine(cls) && slotsHere().includes(id), has = () => { const c = mine(cls); return !!c && !!s.get(c.v) }, own = () => { const c = mine(cls); return !!c && chosen(id, c.v) }
  const name = NAMES[id] ?? s.label
  return [
    C({ id: `studio.slot.${id}.choose`, label: `${name}: choose a picture`, icon: Images, placement: ['panel', 'context', 'topbar'], when: ok, why: () => notMine(cls), hint: s.shows, run: act(() => ask(id)) }),
    ...(s.make === false ? [] : [C({ id: `studio.slot.${id}.make`, label: `${name}: make one`, icon: Sparkles, placement: ['panel', 'context', 'topbar'], when: ok, why: () => notMine(cls), hint: id === 'sky' ? 'the band opens on a wide sky, without the place; Make there starts it' : 'the band opens on one shown this way, with their name in the words; Make there starts it', run: act(() => makeOne(id)) })]),
    ...(s.turn ? [C({ id: `studio.slot.${id}.turn`, label: s.turn.says, icon: RotateCw, placement: ['panel', 'context', 'topbar'], when: () => { const c = mine(cls); return !!c && !!SLOTS[s.turn!.from].get(c.v) }, why: () => (mine(cls) ? `choose the ${SLOTS[s.turn!.from].label.toLowerCase()} first` : notMine(cls)),
      hint: 'a quarter turn, with its model and settings; what is made lies among the Sketches to choose from', run: act(() => turnTo(id)) })] : []),
    C({ id: `studio.slot.${id}.open`, label: `${name}: edit the picture`, icon: ImageIcon, placement: ['context', 'topbar'], when: has, why: () => (mine(cls) ? 'there is none yet' : notMine(cls)), run: () => openSlot(id) }),
    C({ id: `studio.slot.${id}.clear`, label: `${name}: take the picture out`, icon: X, placement: ['panel', 'context', 'topbar'], when: own, why: () => (!mine(cls) ? notMine(cls) : has() ? 'it is the first of their pictures, which stands in as long as none is chosen' : 'there is none yet'), hint: 'the picture is kept', run: act(() => void take(id, null)) }),
  ]
}
/** A place's: today's command does it, on the one shown here; `first` says what it waits for. Those of these are in a right-click menu, too. */
const CONTEXT = ['set.build', 'set.paint', 'set.cast', 'set.things', 'round.band', 'round.seam', 'round.turn', 'round.depth', 'round.stand', 'sky.dome', 'sky.band', 'sky.off']
const over = (id: string, today: string, label: string, icon: Command['icon'], hint: string, first?: () => string): Command => C({ id: `studio.member.${id}`, label, icon, hint, placement: CONTEXT.includes(id) ? ['panel', 'context', 'topbar'] : ['panel', 'topbar'],
  when: () => { const c = mine('place') && command(today); return !!c && isEnabled(c) }, why: () => (!mine('place') ? notMine('place') : say(command(today)?.why?.() ?? first?.() ?? 'something is being made on it')), run: act(() => void runCommand(today)) })
const placeSet = () => mine('place')?.v.place_set ?? null
const onSet = (else_: string) => (): string => (!placeSet() ? 'there is no set yet' : busy('set') ? 'something is being made on it' : else_)
const START: [kind: string, label: string][] = [['room', 'A room'], ['corridor', 'A corridor'], ['street', 'A street'], ['ground', 'Open ground']]
/** Something was cast on the place in a keyframe's clay. */
const castAgainable = () => { const v = mine('place')?.v, on = (s: object | null | undefined) => Object.values(s ?? {}).some((x) => (x as { casts?: { in_place?: boolean }[] }).casts?.some((c) => c.in_place)); return !!v && (on(v.place_set?.surfaces) || !!v.pieces?.some((p) => on(p.surfaces))) }
async function takeSetOut(): Promise<void> {
  const was = placeSet()
  if (!was) return
  const { saveSet } = await import('../suites/story/setBuilder')
  if (await saveSet(null)) useSession.getState().toast('The set is taken out', 'info', { label: 'Undo', run: () => { if (!follow()) return; if (placeSet()) useSession.getState().toast('There is another set by now: take that out first', 'info'); else void saveSet(was) } })
}
/** The path of a 3D model on the disk: the system's own window, or the path typed where there is none. */
async function modelFile(): Promise<string | null> {
  if (isTauri()) return (await pickFiles('A 3D model', [{ name: '3D models', extensions: ['glb'] }]))[0] ?? null
  return (await askText({ title: 'A 3D model from a file', text: 'The full path of a .glb file. It stands in the clay as it is.', placeholder: 'D:\\models\\cup.glb', okLabel: 'Bring in' }))?.trim() || null
}
const sizesWhy = (): string => { const c = mine('character'); return !c ? notMine('character') : !c.v.anim_ref_asset_id ? 'choose a picture from the front first' : busy('sizes') ? 'they are being read' : 'the picture from the front does not suit: see beside it' }
const bodyWhy = (): string => { const c = mine('character'); return !c ? notMine('character') : needs('body', c.v)?.says ?? (busy('body') ? 'it is being made' : 'no model here makes one') }
const modelWhy = (): string => { const c = mine('prop'); return !c ? notMine('prop') : busy('model') ? 'it is being made' : builtFromSides(useSession.getState().capabilities, c.p.id, c.v) ? sidesMissing(c.v) ?? 'no model here makes one' : modelSource(c.v) ? 'no model here makes one' : 'choose its picture first' }
const canModel = (): boolean => { const c = mine('prop'); return !!c && mesh() && !busy('model') && (builtFromSides(useSession.getState().capabilities, c.p.id, c.v) ? !sidesMissing(c.v) : !!modelSource(c.v)) }

registerCommands([
  C({ id: 'studio.cast.pictures', label: 'Their pictures', icon: ImageIcon, placement: ['toolbar', 'topbar'], when: () => inCast() && useMemberClay.getState().on, why: () => (inCast() ? 'they are shown' : noOne()), run: () => showClay(false) }),
  // a character
  C({ id: 'studio.member.sizes.read', label: 'Read the sizes from the picture', icon: Ruler, when: () => { const c = mine('character'); return !!c && !fitBlocked(c.v) && !busy('sizes') }, why: sizesWhy, hint: 'from the picture from the front; the height and the build stay as they are', run: act(() => void sy().fitBody()) }),
  C({ id: 'studio.member.sizes.again', label: 'Work them out again', icon: RotateCw, when: () => { const c = mine('character'); return !!c && !fitBlocked(c.v) && !!c.v.body_points }, why: () => (mine('character') ? 'read them from the picture first' : notMine('character')), hint: 'from the points read before, with the settings as they are now; no model runs',
    run: act(() => { const c = clayed(); void import('../suites/stage/benchState').then((b) => { const pts = (b.ui.forVersion === `${c!.p.id}/${c!.v.id}` ? b.bench.points() : null) ?? c!.v.body_points; if (pts) void sy().refitBody(pts as never) }) }) }),
  C({ id: 'studio.member.body.make', label: 'Make the 3D body', icon: PersonStanding, when: () => { const c = mine('character'); return !!c && mesh() && !busy('body') && !shellBlocked(c.v) }, why: bodyWhy, hint: 'from the picture from the front, with the settings beside it: some minutes', run: act(() => void sy().makeShell(null, skeletonHow(clayed()?.v).after_model)) }),
  // a prop
  C({ id: 'studio.member.model.make', label: 'Make the 3D model', icon: Box, when: canModel, why: modelWhy, hint: 'from its picture, or from its sides when the model for them is picked: some minutes', run: act(() => void sy().makeModel()) }),
  C({ id: 'studio.member.model.file', label: 'A 3D model from a file…', icon: ArrowUpFromDot, when: () => !!mine('prop') && !busy('model'), why: () => (mine('prop') ? 'one is being made' : notMine('prop')), hint: 'a .glb of your own', run: act(() => void modelFile().then((f) => { if (f) void sy().importModel(f) })) }),
  C({ id: 'studio.member.model.remove', label: 'Take the 3D model out', icon: X, when: () => !!mine('prop')?.v.model_asset_id, why: () => (mine('prop') ? 'there is none' : notMine('prop')), hint: 'it stays in the Bin',
    run: act(() => { const was = clayed()!.v.model_asset_id!; void sy().setModel(null).then(() => useSession.getState().toast('The 3D model is taken out', 'info', { label: 'Undo', run: () => { if (follow()) void sy().setModel(was) } })) }) }),
  C({ id: 'studio.member.sides.frame', label: 'Cut out and frame alike', icon: Crosshair, when: () => { const c = mine('prop'); return !!c && Object.keys(picturesOf(c.v)).length > 0 && !busy('sides') }, why: () => (!mine('prop') ? notMine('prop') : busy('sides') ? 'on its way' : 'choose a picture for a side first'), run: act(() => void frameSides()) }),
  C({ id: 'studio.member.sides.build', label: 'To the 3D model, from these', icon: Shapes, when: () => { const c = mine('prop'); return !!c && !sidesMissing(c.v) && !!sidesModel(useSession.getState().capabilities) }, why: () => (mine('prop') ? sidesMissing(clayed()!.v) ?? 'no model here reads sides' : notMine('prop')), hint: 'its settings and its button are there; nothing starts yet',
    run: act(() => void toModel().then(() => openPart('prop', 'model'))) }),
  // a place: its set …
  over('set.build', 'cast.place.build', 'Build the set from its picture', BrickWall, 'its depth is read, a room, a corridor, a street or open ground is fitted to it, and the picture is cast on the faces', () => (mine('place') && !SLOTS.set.get(mine('place')!.v) ? 'choose its picture first' : 'something is being made on it')),
  ...START.map(([kind, label]) => over(`set.${kind}`, `cast.place.starter.${kind}`, label, Plus, 'laid out of blocks, without a picture: each can be moved and sized, and its faces painted from words', () => (placeSet() ? 'there is a set already: take it out first' : 'something is being made on it'))),
  over('set.paint', 'cast.place.fill', 'Paint what the picture does not show', Paintbrush, 'face after face, the largest gaps first, each as what is written beside it', onSet('nothing is missing on its faces')),
  over('set.cast', 'cast.place.bake', 'Cast its picture on the faces again', ImageDown, 'after the set or its camera changed; what was painted has to be painted again after it', onSet('something is being made on it')),
  over('set.things', 'cast.place.things', 'Pick a thing that moves…', Crosshair, 'a part of the set that should be a thing of its own: a ferry, a cart, a door', onSet('it needs a picture')),
  C({ id: 'studio.member.set.again', label: 'Cast them all again', icon: RotateCw, when: () => !!mine('place') && !!castAgainable(), why: () => (mine('place') ? 'no picture was cast on it yet' : notMine('place')), hint: 'after the place was changed: every picture anew, on what stands there now',
    run: act(() => { const c = clayed()!; void import('../suites/story/placeCast').then((x) => x.makeAgain(c.p.id, c.v.id)) }) }),
  C({ id: 'studio.member.set.clear', label: 'Take the set out', icon: X, placement: ['panel', 'context', 'topbar'], when: () => !!placeSet() && !busy('set'), why: () => (mine('place') ? onSet('')() : notMine('place')), hint: 'its pictures stay in the Bin', run: act(() => void takeSetOut()) }),
  // … all round …
  over('round.words', 'cast.place.round.words', 'Make it from words', Sparkles, 'the whole circle painted from the words; a new picture beside the others'),
  over('round.lens', 'cast.place.round.lens', 'Read its lens', Ruler, 'how wide the camera of the photograph saw; it can be typed too'),
  over('round.around', 'cast.place.round.around', 'Paint round it', ImagePlus, 'the rest of the circle; the photograph is kept'),
  over('round.band', 'cast.place.round.band', 'Take the middle', Crosshair, 'the band is painted where the picture is dragged to'),
  over('round.seam', 'cast.place.round.seam', 'Paint the band', Paintbrush, 'from what stands on either side of it; the rest stays as it is'),
  over('round.turn', 'cast.place.round.turn', 'Turn it so', RotateCw, 'what stands on the line becomes the middle: a new picture beside the old one, nothing is painted'),
  over('round.depth', 'cast.place.round.depth', 'Read its depth', Mountain, 'how far everything stands from the middle, made into a surface with the picture on it'),
  over('round.stand', 'cast.place.round.stand', 'Stand it in the place', Globe, 'the surface as one of the pieces of the place, sized by the eye height'),
  // … and its sky
  over('sky.make', 'cast.place.sky.make', 'Make one all round', Sparkles, 'a sky painted from words as a picture all round; it is not on the place yet'),
  over('sky.dome', 'cast.place.sky.dome', 'Put it on, all round', Globe, 'the whole sky, from a picture twice as wide as high'),
  over('sky.band', 'cast.place.sky.band', 'Put it on, as a wide picture', Rainbow, 'a part of the sky, its edges fading into three colours'),
  over('sky.off', 'cast.place.sky.off', 'Take the sky off', CloudOff, 'its picture stays', () => 'there is none on it'),
  C({ id: 'studio.member.sky.ends', label: 'Paint where its ends meet', icon: CloudSun, placement: ['panel', 'context', 'topbar'], when: () => { const c = mine('place'); return !!c && !!SLOTS.sky.get(c.v) }, why: () => (mine('place') ? 'choose its picture first' : notMine('place')),
    hint: 'opens All round on this picture, turned to where its two ends meet; the band can be painted there', run: act(() => void skyToRound().then((ok) => { if (ok) { showClay(); openPart('place', 'round') } })) }),
  C({ id: 'studio.member.view.basis', label: 'This view into the basis', icon: ArrowDownToLine, placement: ['panel', 'context', 'topbar'], when: () => inCast() && useMemberClay.getState().on && in3D() && !shown()!.v.final,
    why: () => (!inCast() ? noOne() : shown()!.v.final ? 'the look of this version is fixed: make a new version' : 'show it in 3D first'), hint: 'exactly what is in view, without whoever stands beside it for size', run: act(() => void viewIntoBasis()) }),
  C({ id: 'studio.member.view.inside', label: 'From inside', icon: Eye, placement: ['panel', 'context', 'topbar'], when: () => !!mine('place') && !!command('stage.frameAll') && isEnabled(command('stage.frameAll')!), why: () => (mine('place') ? 'show it in 3D first' : notMine('place')), hint: 'from where its picture was taken', run: () => void import('./clayParts').then((m) => m.fromInside()) }),
  ...(Object.keys(SLOTS) as SlotId[]).flatMap(slot),
])
