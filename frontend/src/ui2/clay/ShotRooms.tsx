// proto04_UI WF8 (WD1): one shot, one way round its rooms — Scene · Draft · Post, the same switch in Clay's header and in Post's (Clay's
// modes and *Post ▸*, Post's *◂ Clay* before). A room the shot cannot open yet is greyed with its reason (no scene: Scene).
import { command, isEnabled, runCommand } from '../../frame/commands'
import { useStory } from '../../suites/story/storyStore'
import { useLayer } from '../layers'

export type Room = 'scene' | 'draft' | 'post'
const ROOMS: { id: Room; label: string; cmd: string }[] = [{ id: 'scene', label: 'Scene', cmd: 'clay.mode.scene' }, { id: 'draft', label: 'Draft', cmd: 'clay.mode.draft' },
  { id: 'post', label: 'Post', cmd: 'clay.toPost' }]

/** Opens a room of the open shot from wherever it is shown: Clay's two through Clay's store (its tab too, from Post), Post's through its command. */
function go(room: Room): void {
  if (room === 'post') { runCommand('clay.toPost'); return }
  const sid = useStory.getState().shotId
  if (!sid) return
  if (useLayer.getState().layer === 'clay') { runCommand(`clay.mode.${room}`); return }
  void import('./clayStore').then((m) => { useLayer.getState().setLayer('clay'); void m.useClay.getState().openShot(sid, room) })
}

export function ShotRooms({ here }: { here: Room }) {
  useStory((s) => s.shotVersion())                                        // re-render as the shot gains a scene
  return (
    <div className="segmented c-shot-modes" role="group" aria-label="the shot's rooms" data-testid="clay-shot-modes">
      {ROOMS.map((r) => { const c = command(r.cmd); const on = r.id === here; const can = on || (c ? isEnabled(c) : false)
        return <button key={r.id} type="button" data-mode={r.id} className={on ? 'active' : ''} aria-pressed={on} disabled={!can} title={c?.hint ?? r.label} onClick={() => { if (!on) go(r.id) }}>{r.label}</button> })}
    </div>
  )
}
