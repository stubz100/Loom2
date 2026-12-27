// proto04_world D277, D282: World › a prop › Clay › Four sides — the pictures its model can be built from: the front, the left, the back and the
// right, a quarter turn apart. Each has its slot and its own ways in (the Bin, Make, a quarter turn of its neighbour, Edit); one tool cuts them
// out and frames them alike. Nothing here builds the model: that is Model's own button, with the model that reads sides (D269).
import { api } from '../../api/client'
import type { Profile } from '../../api/types'
import { CommandButton } from '../../frame/CommandButton'
import { showMenu } from '../../frame/ContextMenu'
import { Help } from '../../frame/Help'
import { paramDefaults, paramFields } from '../../frame/params'
import { RunForm } from '../../frame/RunForm'
import { useSession } from '../../store/session'
import { Candidates } from '../../ui2/world/WorldRefs'
import { FRAME_PARAMS, framing, pictureOf, picturesOf, putFraming, SIDES, sidesModel, sidesSeconds, type FrameFields } from './sidesStore'
import './sides.css'

type Version = Profile['versions'][number]

export function PropSides({ p, v }: { p: Profile; v: Version }) {
  const caps = useSession((s) => s.capabilities)
  const jobs = useSession((s) => s.jobs)
  const params = caps?.params?.frame_sides
  const defaults = paramDefaults(params, FRAME_PARAMS) as unknown as FrameFields
  const now = v.sides?.framing ?? defaults, busy = framing(jobs, p.id, v.id), n = Object.keys(picturesOf(v)).length
  const model = sidesModel(caps), secs = model ? sidesSeconds(model, n) : null
  return (
    <section className="prop-sides" data-testid="prop-sides" data-busy={busy || undefined}>
      <h3>Four sides <Help text="Pictures of the prop from the front, its left, the back and its right: the model built from them knows the sides one picture only guesses. The front and one other are enough, all four are best. It is slow, and one wrong side spoils the whole model: look at each before you build." /></h3>
      <h4>Cut out and frame alike <Help text="Each picture cut out on black in a square, all at one scale — what the model expects. It is cut from the picture it first was, so other values may be tried again and again. The framed picture takes the slot; the one it came from stays in the Bin." /></h4>
      <RunForm testId="sides-frame-form" models={[]} model={null} onModel={() => undefined} fields={paramFields(params, FRAME_PARAMS)} values={{ ...now }}
        onChange={(k: string, x: number | string | boolean) => void putFraming(p.id, v.id, { [k]: x } as Partial<FrameFields>, defaults)}
        cost={busy ? 'on its way' : n ? `≈ ${Math.round(2.5 * n)} s for ${n} picture${n === 1 ? '' : 's'}` : undefined}><CommandButton id="cast.prop.sides.frame" className="primary" text /></RunForm>
      <h4>Build <Help text="Opens Model with the model that reads the sides picked; its settings and its button are there." /></h4>
      {model ? <><div className="verbs"><CommandButton id="cast.prop.sides.model" text /></div>{secs && n > 1 ? <span className="hint">{`≈ ${Math.round(secs / 60)} min from ${n} pictures`}</span> : null}</>
        : <span className="hint">No model in this build reads an object's sides.</span>}
    </section>
  )
}

/** Four sides' centre: the four pictures, large, in the order they stand round the object. */
export function SidesCentre({ v }: { v: Version }) {
  return (
    <div className="sides-centre" data-testid="sides-centre">
      {SIDES.map((s) => {
        const pic = pictureOf(v, s.id), id = (what: string) => `cast.prop.side.${s.id}.${what}`
        const menu = ['bin', 'make', ...(s.turn ? ['turn'] : []), 'edit', 'clear'].map((what) => ({ cmd: `cast.prop.side.${s.id}.${what}` }))
        return (
          <figure key={s.id} className="side-slot" data-side={s.id} data-framed={pic?.from_asset_id ? 'yes' : undefined} onContextMenu={(e) => showMenu(e, menu)}>
            <figcaption><b>{s.label}</b> <Help text={`The ${s.id}: ${s.shows}.`} />{pic && <span className="hint">{pic.from_asset_id ? 'framed' : 'not framed'}</span>}<span className="spacer" />{pic && <CommandButton id={id('clear')} className="quiet" size={12} />}</figcaption>
            <div className="side-pic">{pic ? <img src={api.thumbUrl(pic.asset_id, 512)} alt={`the ${s.id}`} draggable={false} /> : <span className="hint">{s.shows}</span>}</div>
            <div className="verbs"><CommandButton id={id('bin')} text /><CommandButton id={id('make')} text />{s.turn && <CommandButton id={id('turn')} text />}{pic && <CommandButton id={id('edit')} text />}</div>
          </figure>
        )
      })}
    </div>
  )
}

/** Clay's left column on Four sides: the prop's candidates, each picked for a side. */
export function SidesPictures({ p, v }: { p: Profile; v: Version }) {
  return <section className="sides-pictures w-sheet cast-page" data-testid="sides-pictures"><h4>Pictures to pick from</h4><Candidates p={p} v={v} /></section>
}
