// B1 (D159): what the Bin's layer and its drawer share besides the tile — the Bin's own verbs on the selection as a menu, the grid's keys,
// and a file dropped from Windows landing in the open home.
import { useEffect, useState } from 'react'
import type { Asset, BinThing } from '../../api/types'
import { handleKeyFor, sep, type MenuItem } from '../../frame/commands'
import { fieldKeeps } from '../../frame/fieldKeys'
import { listenFileDrop } from '../../shell/tauri'
import { belongs, importInto, moveTargets } from './binCommands'
import { selectedThings, shownItems, TRASH, useBin } from './binStore'
import { useSession } from '../../store/session'
import { worldItems } from './verbs'
import { forShotMenu, isFilm } from '../forShot'

/** The Bin's own verbs on the selection, as a menu (the drawer puts the verbs of where you are before them). */
/** C6 (D181, 04 §4.7): a kind's own verb — it opens or queues where the thing belongs (05 §2.3: the Bin makes nothing of its own): a pass →
 *  Render the passes again (the shot's Clay › Scene), a take or a still → Re-take (Clay › Draft), a Post render → its Post (D204), Clay's
 *  assembly → Assemble again (Clay › Draft's Final shot tab), an animatic → Record again (Clay's Record mode), a set thing → the set builder, a body thing →
 *  the body, a model → the model (the Library on the version), a voice → the version in World. Null for a kind with no home of making. */
export function kindVerb(it: BinThing): { label: string; run: () => void } | null {
  const [top, a, c, d] = it.path.split('/')
  const shot = top === 'shots' && a ? a : null
  const vers = top === 'world' && c ? { profile: c, version: d || null } : null
  const openShot = (level: 'clay' | 'performance' | 'final', then?: 'record') => () => {
    void Promise.all([import('../shots/shotsStore'), import('../../suites/story/storyStore')]).then(async ([m, s]) => {
      if (!s.useStory.getState().shots.some((x) => x.id === shot)) await s.useStory.getState().loadShots()
      m.useShots.getState().open(shot!, level)
      if (then === 'record') await m.recordInClay()
    })
  }
  const openLib = (_kind: 'figure' | 'prop' | 'set') => () => void import('../world/worldStore').then((m) => m.useWorld.getState().openClay(vers!.profile, vers!.version, 'build'))   // RS1 (D197): World › Clay
  switch (it.shelf) {
    case 'passes': return shot ? { label: 'Render the passes again ▸', run: openShot('clay') } : null
    case 'takes': case 'stills': return shot ? { label: 'Re-take ▸', run: openShot('performance') } : null
    case 'composition': return shot ? { label: 'Its Post ▸', run: openShot('final') } : null                    // D204: the Post's render
    case 'final': return shot ? { label: 'Assemble again ▸', run: openShot('performance') } : null             // D204: Clay's assembly, the draft
    case 'animatic': return shot ? { label: 'Record again ▸', run: openShot('performance', 'record') } : null
    case 'set': case 'life': return vers ? { label: 'The set builder ▸', run: openLib('set') } : null
    case 'body': case 'poses': return vers ? { label: 'The body ▸', run: openLib('figure') } : null
    case 'model': return vers ? { label: 'The model ▸', run: openLib('prop') } : null
    case 'voice': return vers ? { label: 'The voice ▸', run: () => belongs(it.path)?.open() } : null
    default: return null
  }
}

export function binMenu(it: BinThing): MenuItem[] {
  const s = useBin.getState()
  if (s.open === TRASH || it.asset.trashed_at) return [{ cmd: 'bin.item.restore' }, { cmd: 'bin.item.purge' }, sep, { cmd: 'bin.trash.empty' }]
  const many = selectedThings().length > 1
  const made = !!it.asset.params?.recipe
  const world = many ? [] : worldItems(it.asset)
  const pic = it.asset.kind === 'image' && !many
  const starts: MenuItem[] = pic ? [sep, { cmd: 'bin.item.edit' }, { cmd: 'bin.item.selectSubject' }, { cmd: 'bin.item.upscale' }, { cmd: 'bin.item.angle' },
    ...(useSession.getState().capabilities?.mesh?.model_id ? [{ cmd: 'bin.item.mesh' }] : [])] : []
  const kind = many ? null : kindVerb(it)
  const frames: MenuItem[] = !many && it.asset.kind === 'video' ? (isFilm(it.asset) ? [{ cmd: 'bin.item.filmClip' }] : [{ cmd: 'bin.item.frames' }]) : []   // FB6; D287: a film's frames are read into a clip first
  const shot = forShotMenu(many ? selectedThings().map((t) => t.asset) : [it.asset])                  // D259: a picture or clip into a shot, several into several
  return [{ cmd: 'bin.item.open' }, ...(kind ? [kind] : []), { cmd: 'bin.item.view' }, ...frames, { label: 'Move to', items: moveTargets(s.homes, it.home_id ?? null) }, { cmd: 'bin.item.tag' },
    { cmd: 'bin.item.duplicate' }, { cmd: 'bin.item.pin', label: s.pins.some((a) => a.id === it.asset.id) ? 'Unpin' : undefined },
    ...(s.pins.length >= 2 ? [{ cmd: 'bin.compare' }] : []),
    ...starts,
    ...(shot ? [sep, shot] : []),
    ...(world.length ? [sep, ...world] : []),
    ...(made && !many ? [sep, { cmd: 'bin.item.rerun' }, ...((it.asset.params!.recipe as { kind?: string }).kind === 'film_clip' ? [] : [{ cmd: 'bin.item.variations' }])] : []),
    sep, { cmd: 'bin.item.reveal' }, { cmd: 'bin.selectAll' }, sep, { cmd: 'bin.item.trash' }]
}

/** proto04_UI WF4 (WD1): one menu per kind of thing — a place's own verbs first (`here`), then the Bin's for the thing, the same wherever it
 *  is right-clicked; `drop`: the Bin's entries the place has its own of (World's Trash keeps the hero, its Edit is the entity's). The thing
 *  of another place is adopted by the Bin's store first, so the Bin's commands act on it (`adopt`). */
export function thingMenu(it: BinThing, here: MenuItem[], drop: string[] = []): MenuItem[] {
  if (useBin.getState().selected !== it.asset.id || !selectedThings().some((x) => x.asset.id === it.asset.id)) useBin.getState().adopt(it)
  // a thing of another place: the Bin's own page verbs mean nothing there (Select all), nor *Open where it belongs* when its home is unknown
  const outside = useBin.getState().adopted?.asset.id === it.asset.id ? ['bin.selectAll', ...(it.path ? [] : ['bin.item.open'])] : []
  const shared = binMenu(it).filter((m) => !('cmd' in m && m.cmd && (drop.includes(m.cmd) || outside.includes(m.cmd))))
  const out: MenuItem[] = [...here, ...(here.length ? [sep] : []), ...shared]
  const isSep = (m: MenuItem | undefined) => !!m && 'sep' in m && !!(m as { sep?: boolean }).sep
  return out.filter((m, i) => !(isSep(m) && (i === 0 || i === out.length - 1 || isSep(out[i - 1]))))   // no doubled or end separators
}

/** WD1: a thing of World or the Sketches as the Bin knows it (its home unknown there: no home verbs). */
export function asBinThing(a: Asset, roles: string[] = []): BinThing {
  return { asset: a, roles, home_id: null, path: '', shelf: a.kind === 'video' ? 'clips' : a.kind === 'mesh' ? 'models' : 'pictures' }
}

/** The Bin's keys on its grid: the arrows move the selection (Shift: a range), the rest run the Bin's commands (handleKeyFor('bin')). */
export function gridKeys(e: React.KeyboardEvent, cols: number): void {
  if (fieldKeeps(e)) return
  const s = useBin.getState()
  const order = shownItems(s).map((x) => x.asset.id), i = order.indexOf(s.selected ?? '')   // review K70: the arrows walk what is shown
  const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key]
  if (d !== undefined && !e.ctrlKey && !e.altKey) {
    e.preventDefault()
    const j = i < 0 ? 0 : Math.max(0, Math.min(order.length - 1, i + d))
    if (order[j]) s.select(order[j], e.shiftKey ? 'range' : 'single')
    return
  }
  if (handleKeyFor('bin', e.nativeEvent)) e.preventDefault()
}

/** OS files dropped on an element go into the open home (R9). */
export function useFileDrop(el: () => HTMLElement | null): boolean {
  const [over, setOver] = useState(false)
  useEffect(() => listenFileDrop({ over: (inside) => setOver(inside), drop: (paths) => { setOver(false); void importInto(paths) }, within: el }), [el])
  return over
}
