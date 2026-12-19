// D262 (proto04_UI UQ4, WD3): Start — a sheet over the frame, opened by itself on an empty project and from *Project ▾ › Start…*: the ways
// into a project as tiles (make, bring in, shots), and *Continue* once the project has work. Every tile runs a command or a place's own
// verb, so the sheet adds no way of its own — it shows the ones there are (04 §2.1). Explanations stay behind the tiles' tooltips (rule 11).
import { Clapperboard, FileImage, Film, Images, MapPin, PenLine, Shapes, SquarePlus, Upload, User, Box, X } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { create } from 'zustand'
import { http, unwrap } from '../api/client'
import { command, isEnabled, runCommand } from '../frame/commands'
import { navigate } from '../frame/router'
import { useSession } from '../store/session'
import { LAYERS, useLayer } from './layers'

export const useStart = create<{ open: boolean; set: (open: boolean) => void }>()((set) => ({ open: false, set: (open) => set({ open }) }))

const close = () => useStart.getState().set(false)
const toast = (t: string) => useSession.getState().toast(t, 'info')

async function world(rail: 'character' | 'prop' | 'place' | 'sketches'): Promise<void> {
  navigate({ suite: 'generate', layer: 'world' })
  const w = await import('./world/worldStore')
  w.useWorld.getState().setRail(rail)
}

interface Tile { id: string; label: string; title: string; icon: ReactNode; run: () => void | Promise<void>; cmd?: string }

/** The tiles, in their groups. `cmd`: the command a tile runs (its enablement greys the tile). */
export function startTiles(): { group: string; tiles: Tile[] }[] {
  return [
    { group: 'Make', tiles: [
      { id: 'picture', label: 'A picture from words', title: "World › Sketches' make column: free pictures from a prompt", icon: <PenLine size={18} />, run: () => world('sketches') },
      { id: 'character', label: 'A character', title: 'a new World character (its look, A-pose, body follow)', icon: <User size={18} />, run: async () => { await world('character'); runCommand('world.entity.new') } },
      { id: 'place', label: 'A place', title: 'a new World place (its set picture, then its set)', icon: <MapPin size={18} />, run: async () => { await world('place'); runCommand('world.entity.new') } },
      { id: 'prop', label: 'A prop', title: 'a new World prop (its picture, then its 3D model)', icon: <Box size={18} />, run: async () => { await world('prop'); runCommand('world.entity.new') } },
    ] },
    { group: 'Bring in', tiles: [
      { id: 'import', label: 'Pictures or clips…', title: 'files from the disk into the Bin (or drop them on the Bin)', icon: <Upload size={18} />, cmd: 'bin.import',
        run: () => { useLayer.getState().setLayer('bin'); runCommand('bin.import') } },
    ] },
    { group: 'Shots', tiles: [
      { id: 'shot', label: 'A shot in a 3D scene', title: 'a new shot with a scene of its own, opened in Clay: block it, take keys, record', icon: <Shapes size={18} />, cmd: 'clay.shot.new',
        run: () => { useLayer.getState().setLayer('clay'); runCommand('clay.shot.new') } },
      { id: 'from-picture', label: 'A shot from a picture or clip…', title: 'pick one in the Bin: a new shot starts from it, opened in Clay › Draft', icon: <Clapperboard size={18} />, cmd: 'global.start.animate',
        run: () => runCommand('global.start.animate') },
      { id: 'from-pictures', label: 'Shots from pictures…', title: 'in the Bin, select the pictures (Ctrl- or Shift-click), then right-click ▸ For a shot ▸ shots from these, in order', icon: <Images size={18} />,
        run: () => { useLayer.getState().setLayer('bin'); toast('Select the pictures (Ctrl- or Shift-click), then right-click ▸ For a shot ▸ shots from these, in order') } },
      { id: 'story', label: 'Write the shots', title: "Story: the storyboard and the Flow — ＋ New shot, each shot's lines and place", icon: <SquarePlus size={18} />,
        run: () => useLayer.getState().setLayer('shots') },
    ] },
  ]
}

/** D262: the project has nothing yet — no shot, no entity and nothing in the Bin (the sheet opens by itself then). */
export async function projectIsEmpty(): Promise<boolean> {
  try {
    const [shots, profiles, counts] = await Promise.all([unwrap(http.GET('/story/shots')), unwrap(http.GET('/story/profiles')), unwrap(http.GET('/assets/counts'))])
    return !shots.items.length && !profiles.items.length && !(counts.all ?? 0)
  } catch { return false }
}

export function StartSheet() {
  const open = useStart((s) => s.open)
  const path = useSession((s) => (s.project?.open ? (s.project as { path?: string }).path ?? 'open' : null))
  const layer = useLayer((s) => s.layer)
  useEffect(() => {                                                         // an empty project opens on Start, once per project opened
    if (!path) { close(); return }
    let gone = false
    void projectIsEmpty().then((empty) => { if (!gone && empty) useStart.getState().set(true) })
    return () => { gone = true }
  }, [path])
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape' && !useSession.getState().ask) { e.preventDefault(); e.stopImmediatePropagation(); close() } }
    window.addEventListener('keydown', h, { capture: true })
    return () => window.removeEventListener('keydown', h, { capture: true })
  }, [open])
  if (!open || !path) return null
  const here = LAYERS.find((l) => l.id === layer)?.label ?? 'World'
  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal start-sheet" role="dialog" aria-label="Start" data-testid="start-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="head">Start<span className="spacer" /><button className="quiet" onClick={close} title="Close (Esc)" aria-label="Close"><X size={16} /></button></div>
        <div className="body">
          {startTiles().map((g) => (
            <section key={g.group} className="start-group"><h4>{g.group}</h4>
              <div className="start-tiles">{g.tiles.map((t) => {
                const c = t.cmd ? command(t.cmd) : undefined
                return <button key={t.id} type="button" className="start-tile" data-tile={t.id} title={t.title} disabled={!!c && !isEnabled(c)}
                  onClick={() => { close(); void t.run() }}>{t.icon}<span>{t.label}</span></button>
              })}</div>
            </section>))}
          <section className="start-group"><h4>Continue</h4>
            <div className="start-tiles"><button type="button" className="start-tile" data-tile="continue" title="close Start and go on where you were" onClick={close}>
              {layer === 'bin' ? <FileImage size={18} /> : <Film size={18} />}<span>Go on in {here}</span></button></div>
          </section>
        </div>
      </div>
    </div>
  )
}
