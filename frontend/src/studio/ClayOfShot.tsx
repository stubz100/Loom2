// proto05 wave 4d (D304): what the shot's own tab says of its clay — for each keyframe whether its clay is in it, was changed since or is not in
// it; how they are laid over each other; and the clay as a film. The view of it is ShotClayView.tsx, loaded with the first one shown.
import { ArrowDownToLine, SquareArrowOutUpRight } from 'lucide-react'
import { api } from '../api/client'
import type { StageDoc } from '../api/types'
import { CommandButton } from '../frame/CommandButton'
import { Help } from '../frame/Help'
import { RunForm } from '../frame/RunForm'
import { useSession } from '../store/session'
import { useStage } from '../suites/stage/stageStore'
import { numberOf } from './boardStore'
import { rows } from './rows'
import type { Making, Standing, Taken } from './shotClay'
import { filmIsOlder, HEIGHTS, making, openItsClay, setMaking, standingOf, takeClayOf, takenOf, useShotScene, withOwn } from './shotScene'
import type { BoardShot } from './shotStore'
import { secs } from './shotTime'

const KEYS = ['line_up', 'ease', 'others', 'walls']
/** How the clay of the keyframes is taken: declared by the server, kept for the next shot too. */
export function HowTaken() {
  const params = useSession((s) => s.capabilities?.params?.shot_clay)
  useShotScene((s) => s.mine)
  return params ? <RunForm testId="shot-clay-settings" models={[]} model={null} onModel={() => undefined} {...rows<Making>(params, KEYS, making(), setMaking)} /> : null
}
const SAYS: Record<Standing, string> = { in: 'its clay is in it', changed: 'its clay was changed since', out: 'its clay is not in it', none: 'it has no clay yet' }
const LAID: Record<Taken['lined'], string> = { same: '', place: 'laid by the place', people: 'laid by the people in both', as_is: 'laid as it is' }
const itsDoc = (b: BoardShot) => (s: { current: StageDoc | null }) => (b.scene && s.current?.id === b.scene ? s.current : null)

/** Under a keyframe in the shot's list, once the shot has clay. */
export function ClayOfKeyframe({ b, kid }: { b: BoardShot; kid: string }) {
  const doc = useStage(itsDoc(b))
  if (!doc) return null
  const how = standingOf(doc, kid), n = numberOf(kid), its = doc.from_keyframes?.taken ?? [], lined = (how === 'in' || how === 'changed') && its[0]?.keyframe !== kid ? takenOf(doc, kid)?.lined : undefined
  const laid = lined ? LAID[lined] + (lined === 'as_is' && doc.from_keyframes?.line_up === 'auto' ? ': neither the place nor anybody is in both' : '') : ''
  return <div className={`st-moment-clay ${how}`} data-clay={how}><span className="st-facts">{SAYS[how]}{laid && ` · ${laid}`}</span>
    {!b.fixed && how !== 'none' && how !== 'in' && <button type="button" onClick={() => void takeClayOf([kid])}><ArrowDownToLine size={12} /> {how === 'out' ? 'Take it in' : 'Take it again'}</button>}
    {n > 0 && <button type="button" className="quiet" title={how === 'none' ? 'The ways to begin its clay' : 'Open its own clay'} aria-label={`open the clay of keyframe ${n}`} onClick={() => void openItsClay(kid)}><SquareArrowOutUpRight size={12} /></button>}</div>
}

/** The part about the clay, under the keyframes. */
export function ClayOfShot({ b }: { b: BoardShot }) {
  const doc = useStage(itsDoc(b)), height = useShotScene((s) => s.height), going = useShotScene((s) => s.recording), film = b.recorded, end = doc?.range?.end
  if (!b.scene) return null
  return (
    <section className="st-shot-clay" data-testid="shot-clay">
      <label>Its clay</label>
      {end !== undefined && end < b.time.frames - 1 && <p className="st-facts st-note">It ends at {secs(end + 1, b.time.fps)}; the shot is longer.</p>}
      {withOwn(b).length > 0 && !b.fixed && <><details className="st-more"><summary>How the keyframes’ clay is taken in</summary><HowTaken /></details><div className="st-row"><CommandButton id="studio.shot.clay.takeAll" text /></div></>}
      <div className="st-row"><CommandButton id="studio.shot.clay.record" text /><select aria-label="how high the film is" disabled={going !== null} value={height} onChange={(e) => useShotScene.setState({ height: Number(e.target.value) })}>{HEIGHTS.map((h) => <option key={h} value={h}>{h} high</option>)}</select>
        <Help text="The clay as a film, through its camera, over the whole shot. It is drawn here, picture by picture; no model runs. It goes into the Bin." /></div>
      {!b.fixed && <div className="st-row"><CommandButton id="studio.clip.fromClay" text label="A clip from its movement" /></div>}
      {going !== null && <div className="st-row"><progress value={going} max={1} aria-label="recording" /><span className="st-facts">{Math.round(going * 100)} %</span></div>}
      {film && going === null && <><video key={film.clip_id} className="st-clay-film" src={api.fileUrl(`/clips/${film.clip_id}/proxy.mp4`)} controls loop muted playsInline preload="metadata" aria-label="the recorded clay" style={{ aspectRatio: `${film.size.w} / ${film.size.h}` }} />
        <span className="st-facts">{film.size.w} × {film.size.h} · {secs(film.frames, film.fps)}{doc && filmIsOlder(b) ? ' · of the clay before a change' : ''}</span></>}
      <div className="st-row"><CommandButton id="studio.shot.clay.begin" text /><CommandButton id="studio.shot.clay.away" text /></div>
    </section>
  )
}
