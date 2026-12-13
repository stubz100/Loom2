// D190 (proto01_rig 00 §15) → D230 (proto01_rig 02 §5, SB5): the skeleton panel — Clay's Library column while a character is on Skeleton
// (its Figure | Skeleton switch). The part (Body · Shell) is switched here; the panel holds the reference the body is fitted to and the shell
// made from. The hand and feet pictures (and their makes) retired with D230: the A-pose's own hands are read closer (E83), the hand's and
// foot's numbers are the Inspector's, the wrist and the shoe are placed on the Shell bench.
import { api } from '../../api/client'
import type { Profile } from '../../api/types'
import { CommandButton } from '../../frame/CommandButton'
import { Help } from '../../frame/Help'
import { MeshRunForm } from '../story/MeshRunForm'
import { useStory } from '../story/storyStore'
import { useUi } from './benchState'
import { CloserRack, FitRunForm } from './FitRunForm'
import { GuideRack } from './RigRacks'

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
      <BodyRefs p={p} v={v} />
    </div>
  )
}

/** The body: the A-pose it is fitted to (picked in World), the fit and the shell — each with its run form (D232). */
function BodyRefs({ p, v }: { p: Profile; v: Version }) {
  const views = [['A-pose', v.anim_ref_asset_id], ['back view', v.anim_ref_back_asset_id], ['side view', v.anim_ref_side_asset_id]] as const
  return (
    <section className="rig-sec" data-testid="rig-body-refs">
      <h4>The reference <Help text="The skeleton is fitted to the A-pose picked in World (its back view shows the other side); the shell is made from it. The A-pose is made and picked in World › Make." /></h4>
      <div className="rig-thumbs">{views.filter(([, id]) => !!id).map(([label, id]) => <span key={label} className="rig-thumb still" title={label}><img src={api.thumbUrl(id!, 256)} alt={label} draggable={false} /><small>{label}</small></span>)}
        {!v.anim_ref_asset_id && <span className="hint">no A-pose picked</span>}</div>
      <h4>The fit <Help text="How the skeleton is fitted to the A-pose: the reader that finds the body's points, how sure a point must be to count, how strongly each proportion is drawn toward an adult's, and which measures are used. Fit the body reads the picture again; Fit again refits the points kept (also those moved by hand) with these settings at once." /></h4>
      <FitRunForm p={p} v={v}><CommandButton id="story.cast.fitBody" text /><CommandButton id="story.cast.refitBody" text /></FitRunForm>
      <CloserRack p={p} v={v} />
      <h4>The guide <Help text="What Wan Animate gets: the stage figure in the reference's stance, through a long lens, with the reference's own hands fitted (D229). Its values are in the rack." /></h4>
      <GuideRack p={p} v={v} />
      <h4>The shell <Help text="The clay shell is made from the A-pose by Pixal3D (a GPU job of some minutes). The further settings are the model's own stages: each stage's steps and guidance, the grid the surface is rebuilt on, the room round the figure and the depth's refine. Texture off makes the shape only — the shell is drawn grey anyway." /></h4>
      <MeshRunForm p={p} v={v} testId="rig-shell-form"><CommandButton id="cast.shell.make" text /></MeshRunForm>
    </section>
  )
}
