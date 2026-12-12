// D190 (proto01_rig 00 §15) → D230 (proto01_rig 02 §5, SB5): the skeleton panel — Clay's Library column while a character is on Skeleton
// (its Figure | Skeleton switch). The part (Body · Shell) is switched here; the panel holds the reference the body is fitted to and the shell
// made from. The hand and feet pictures (and their makes) retired with D230: the A-pose's own hands are read closer (E83), the hand's and
// foot's numbers are the Inspector's, the wrist and the shoe are placed on the Shell bench.
import { api } from '../../api/client'
import type { Profile } from '../../api/types'
import { CommandButton } from '../../frame/CommandButton'
import { Help } from '../../frame/Help'
import { useStory } from '../story/storyStore'
import { useUi } from './benchState'

type Version = Profile['versions'][number]

export default function RigPanel() {
  const p = useStory((s) => s.profile())
  const v = useStory((s) => s.version())
  const u = useUi()
  if (!p || !v || p.cls !== 'character') return null
  return (
    <div className="rig-panel" data-testid="rig-panel">
      <div className="segmented rig-parts" role="group" aria-label="the part" data-testid="rig-parts">
        <CommandButton id="cast.rig.body" text size={13} active={u.part === 'body'} /><CommandButton id="cast.rig.shell" text size={13} active={u.part === 'shell'} />
      </div>
      <BodyRefs v={v} />
    </div>
  )
}

/** The body: the A-pose it is fitted to (picked in World), the fit and the shell. */
function BodyRefs({ v }: { v: Version }) {
  const views = [['A-pose', v.anim_ref_asset_id], ['back view', v.anim_ref_back_asset_id], ['side view', v.anim_ref_side_asset_id]] as const
  return (
    <section className="rig-sec" data-testid="rig-body-refs">
      <h4>The reference <Help text="The skeleton is fitted to the A-pose picked in World (its back view shows the other side); the shell is made from it. The A-pose is made and picked in World › Make." /></h4>
      <div className="rig-thumbs">{views.filter(([, id]) => !!id).map(([label, id]) => <span key={label} className="rig-thumb still" title={label}><img src={api.thumbUrl(id!, 256)} alt={label} draggable={false} /><small>{label}</small></span>)}
        {!v.anim_ref_asset_id && <span className="hint">no A-pose picked</span>}</div>
      <div className="w-verbs"><CommandButton id="story.cast.fitBody" text /><CommandButton id="cast.shell.make" text /></div>
    </section>
  )
}
