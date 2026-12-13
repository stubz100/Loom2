// D234 (proto01_rig 02 §13): the skeleton's other racks — the guide's (its lens and the fit of the figure's hands to the reference's, D229),
// in the skeleton panel; the shell's automatic weights' (the heat's core and iterations, the transfer's reach, facing, leg distance and
// smoothing, the hybrid's smoothing), in the Shell part's Inspector — the Shell bench binds the shell again when they change.
import { useEffect, useState } from 'react'
import type { GuideSettings, Profile, ShellRig } from '../../api/types'
import { paramDefaults } from '../../frame/params'
import { Rack, type RackGroups } from '../../frame/Rack'
import { useSession } from '../../store/session'
import { useStory } from '../story/storyStore'
import { setUi, useUi } from './benchState'
import { loadShellRig, saveShellRig } from './shellRig'

type Version = Profile['versions'][number]

const GUIDE_RACK: RackGroups = [
  ['the guide', ['lens_mm', 'hands']],
  ['the hands\' fit', ['hand_points', 'passes', 'starts', 'start_curl']],
  ['the wrist', ['roll_min', 'roll_max', 'roll_step', 'flex_min', 'flex_max', 'flex_step', 'dev_min', 'dev_max', 'dev_step']],
  ['the fingers', ['spread_min', 'spread_max', 'spread_step', 'thumb_min', 'thumb_max', 'thumb_step', 'curl_min', 'curl_max', 'curl_step']],
]
const GUIDE_KEYS = GUIDE_RACK.flatMap(([, k]) => k)

export function GuideRack({ p, v }: { p: Profile; v: Version }) {
  useSession((s) => s.capabilities?.params?.guide)
  const params = useSession.getState().capabilities?.params?.guide
  const g = { ...paramDefaults(params, GUIDE_KEYS), ...(v.guide ?? {}) } as GuideSettings
  const open = v.state === 'open'
  return <Rack testId="guide-rack" title="the lens and the hands' fit" params={params} groups={GUIDE_RACK} values={g as never} editable={open} why="the version is final"
    onChange={(k, x) => { if (open) void useStory.getState().putGuide(p.id, v.id, { ...g, [k]: x } as GuideSettings) }}
    onReset={(d) => { if (open) void useStory.getState().putGuide(p.id, v.id, { ...g, ...d } as GuideSettings) }}
    help="The guide is the stage figure in the reference's stance, as Wan Animate gets it: seen through the lens set here, and with the reference's own hands — each hand's wrist turn, bend, sideways bend, finger spread, thumb and curls fitted to the picture's 21 points, starting from several wrist turns, each number moved a step up and down within its range and the steps halved when none helps. Used by the bench's guide, Test in motion and the Shell view." />
}

const SHELL_RACK: RackGroups = [
  ['the heat', ['heat_core_cm', 'iterations']],
  ['the transfer', ['reach', 'facing_deg', 'leg_cm', 'transfer_smooth']],
  ['the hybrid', ['hybrid_smooth']],
]

/** The shell rig's weighting values, read and kept here; the Shell bench reloads the rig (and binds again) on `shellRigTick`. */
export function ShellWeightsRack({ p, v }: { p: Profile; v: Version }) {
  useSession((s) => s.capabilities?.params?.shell_rig)
  const params = useSession.getState().capabilities?.params?.shell_rig
  const u = useUi()
  const [rig, setRig] = useState<ShellRig | null>(null)
  useEffect(() => { let live = true; void loadShellRig(p.id, v.id).then((r) => { if (live) setRig(r) }); return () => { live = false } }, [p.id, v.id, v.shell_asset_id, u.shellRigTick])
  const open = v.state === 'open'
  const keep = async (patch: Partial<ShellRig>) => {
    if (!open) return
    try {
      const cur = await loadShellRig(p.id, v.id)                             // the bench keeps strokes as they land: on its latest revision
      if (!cur) return
      const out = await saveShellRig(p.id, v.id, { ...cur, ...patch })
      setRig(out); setUi({ shellRigTick: (u.shellRigTick ?? 0) + 1 })
    } catch (e) { useSession.getState().toast(`The shell's weighting was not kept: ${(e as { detail?: string }).detail ?? e}`, 'error') }
  }
  if (!v.shell_asset_id) return null
  return <Rack testId="shell-rack" title="the automatic weights" params={params} groups={SHELL_RACK} values={(rig ?? {}) as never} editable={open && !!rig} why="the version is final"
    onChange={(k, x) => void keep({ [k]: x } as Partial<ShellRig>)} onReset={(d) => void keep(d as Partial<ShellRig>)}
    help="How the shell's weights are worked out before anything painted: the heat a bone gives a point falls as 1 / (distance² + core²) and is spread over the surface by a solve of so many iterations; the transfer copies the fitted mannequin's weights onto shell points within its reach (a share of the shell's size) that face the same way, a leg's only when nearer than set, then smooths them; the hybrid holds each arm to the transfer's share, smoothed so many times. The shell is bound again as they change; painting and removed faces stay." />
}
