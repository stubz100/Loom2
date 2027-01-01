// proto05 wave 3 (D300, step 3d, 03 §2.3): somebody's clay in the Cast. In the middle what the open part is about — its pictures, the 3D
// view, the skeleton over the picture; at the right the parts in the order they are made, one open at a time. Today's forms stand inside,
// with the new version's words (frame/say.ts). Loaded with the first clay that is shown, because it brings the 3D view along.
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { api } from '../api/client'
import type { Profile } from '../api/types'
import { CommandButton } from '../frame/CommandButton'
import { runCommand } from '../frame/commands'
import { showMenu } from '../frame/ContextMenu'
import { assetIds, onlyAssets, useDropTarget } from '../frame/drag'
import { Help } from '../frame/Help'
import { Eye } from '../frame/PictureViewer'
import { paramDefaults, paramFields } from '../frame/params'
import { RunForm } from '../frame/RunForm'
import { useSession } from '../store/session'
import { setUi } from '../suites/stage/benchState'
import { CloserRack, FitRunForm } from '../suites/stage/FitRunForm'
import SkeletonBench, { SkeletonParts } from '../suites/stage/SkeletonBench'
import { PosesTab, useStageLoad } from '../suites/stage/StageParts'
import { CastBody } from '../suites/story/CastBody'
import { MeshRunForm } from '../suites/story/MeshRunForm'
import { FRAME_PARAMS, framing, picturesOf, putFraming, sidesModel, sidesSeconds, type FrameFields } from '../suites/story/sidesStore'
import { useStory } from '../suites/story/storyStore'
import '../suites/story/story.css'
import type { Member, MemberVersion } from './castStore'
import { Fold, Going, In3D, PickFrom, SlotRow } from './clayParts'
import { follow, going, goingSays, has, jobOf, needs, openPart, openSlot, PARTS, partNow, SLOTS, slotsOf, take, useMemberClay, type Clayed, type PartId, type SlotId } from './memberClay'
import { slotMenu } from './menus'
import { letGo } from './ownClay'
import { PlaceInside, PlaceMiddle, useCastOn } from './PlaceClayView'
import { setSkeletonHow, skeletonHow, skeletonPart, useSkeleton } from './skeletonStore'
import { HowItIsRead, SkeletonMiddle, SkeletonSide, WhichSkeleton } from './SkeletonView'

/** Today's record of the one shown, once it is read. */
function useClayed(m: Member, v: MemberVersion): { p: Profile; v: Clayed } | null {
  const p = useStory((s) => s.profiles.find((x) => x.id === m.id)), loaded = useStory((s) => s.profilesLoaded), mine = p?.versions.find((x) => x.id === v.id)
  const followed = useStory((s) => s.profileId === m.id && s.versionId === v.id)
  useEffect(() => { follow() }, [m.id, v.id, loaded, !!mine, followed])
  return p && mine && followed ? { p, v: mine } : null                       // today's commands and forms act on the one selected there
}

// ---- the middle -------------------------------------------------------------------------------------------------------------------------------
/** A picture of a part, large: another one is dropped on it. */
function Large({ id, v, among }: { id: SlotId; v: Clayed; among: SlotId[] }) {
  const s = SLOTS[id], pic = s.get(v)
  const { ref, over } = useDropTarget((p) => onlyAssets(p) && v.state === 'open', (p) => void take(id, assetIds(p)[0]), () => ({ ok: true, label: s.label }))
  if (!pic) return null
  return <figure ref={ref} className={`st-large${over ? ' over' : ''}`} data-large={id} onContextMenu={(e) => showMenu(e, slotMenu(id))} onDoubleClick={() => runCommand(`studio.slot.${id}.open`)}>
    <img src={api.thumbUrl(pic, 1024)} alt={s.label} draggable={false} /><Eye id={pic} among={() => among.map((x) => SLOTS[x].get(v)).filter((x): x is string => !!x)} edit={(p) => openSlot(p === pic ? id : among.find((x) => SLOTS[x].get(v) === p) ?? id)} /><figcaption>{s.label}</figcaption></figure>
}
function Pictures({ part, v, name }: { part: 'standing' | 'sides'; v: Clayed; name: string }) {
  const ids = slotsOf(part), any = ids.some((id) => SLOTS[id].get(v)), first = ids[0]
  if (!any) return <div className="st-empty">{part === 'standing' ? `${name}’s clay begins with one picture: ${SLOTS.front.shows}, on a plain ground.` : `Pictures of ${name} from each side, a quarter turn apart. The front and one other are enough.`}
    <div className="st-row st-begin"><CommandButton id={`studio.slot.${first}.choose`} text label="Choose one" /><CommandButton id={`studio.slot.${first}.make`} text label="Make one" /></div></div>
  return <div className="st-larges" data-testid="large-pictures">{ids.map((id) => <Large key={id} id={id} v={v} among={ids} />)}</div>
}

function Skeleton({ p, v }: { p: Profile; v: Clayed }) {
  const part = skeletonPart(v, useSkeleton((s) => s.part))
  useEffect(() => { useStory.getState().setSkeleton(true); return () => useStory.getState().setSkeleton(false) }, [])
  useEffect(() => { if (part !== 'joints') setUi({ part: part === 'surface' ? 'shell' : 'body', shellView: 'shell' }) }, [part])
  if (part === 'joints') return <SkeletonMiddle p={p} v={v} />
  return <div className="st-member-skeleton"><SkeletonBench /></div>
}

export function MemberClayMiddle({ m, v }: { m: Member; v: MemberVersion }) {
  const c = useClayed(m, v), asking = useMemberClay((s) => s.asking), open = useMemberClay((s) => s.part)
  useStageLoad()
  useEffect(() => () => void letGo(), [])
  if (!c) return <div className="st-empty">Reading …</div>
  const part = partNow(m.cls, c.v, { ...useMemberClay.getState(), part: open }), look: PartId = part ?? (m.cls === 'prop' ? 'model' : m.cls === 'place' ? 'set' : 'body')
  const clay = [c.v.shell_asset_id, c.v.model_asset_id, c.v.height_m, c.v.shell_from, look === 'sizes' ? JSON.stringify(c.v.body) : JSON.stringify(c.v.body?.skeleton?.joints ?? 0)].join(), blocked = look === 'skeleton' && needs(look, c.v)
  return <div className="st-member-clay" data-testid="member-clay" data-part={look}>
    {look === 'set' || look === 'round' || look === 'sky' ? <PlaceMiddle key={`${m.id}/${v.id}`} m={m} v={v} c={c.v} part={look} /> : look === 'standing' || look === 'sides' ? <Pictures part={look} v={c.v} name={m.name} />
      : look === 'skeleton' && !blocked ? <Skeleton key={`${m.id}/${v.id}`} p={c.p} v={c.v} />
        : m.cls === 'prop' && !c.v.model_asset_id ? <div className="st-empty">{going(jobOf(useSession.getState().jobs, 'model', m.id, v.id)) ? 'The model is being made.' : `${m.name} has no 3D model yet.`}{SLOTS.model.get(c.v) ? '' : ' It is made from a picture, from four, or comes as a file.'}
          {!going(jobOf(useSession.getState().jobs, 'model', m.id, v.id)) && <div className="st-row st-begin"><CommandButton id="studio.slot.model.choose" text label={SLOTS.model.get(c.v) ? 'Another picture' : 'Choose a picture'} /><CommandButton id="studio.slot.model.make" text label="Make one" /><CommandButton id="studio.member.model.file" text label="From a file…" /></div>}</div>
          : <In3D m={m} v={v} clay={clay} poses={look === 'poses'} />}
    {asking && m.cls !== 'place' && slotsOf(look).includes(asking) && <PickFrom v={v} mine={c.v} />}
  </div>
}

// ---- the parts, at the right ---------------------------------------------------------------------------------------------------------------------
function PropHeight({ p, v }: { p: Profile; v: Clayed }) {
  return <div className="st-row"><label htmlFor="st-clay-high">Height</label><input id="st-clay-high" type="number" key={`${p.id}${v.id}${v.height_m ?? ''}`} defaultValue={v.height_m ?? ''} min={0.01} max={100} step={0.05} placeholder="1.0" disabled={v.state !== 'open'}
    onBlur={(e) => { const t = e.target.value.trim(), h = t ? Number(t) : null; if (h !== (v.height_m ?? null) && (h === null || h > 0)) useStory.getState().setSheet({ height_m: h }) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /> m
    <Help text="A model comes out at no particular size: it stands in the clay this high. A flat thing, a letter or a rug, is this long along its longest side." /></div>
}
function Sides({ p, v }: { p: Profile; v: Clayed }) {
  const caps = useSession((s) => s.capabilities), jobs = useSession((s) => s.jobs), params = caps?.params?.frame_sides, defaults = paramDefaults(params, FRAME_PARAMS) as unknown as FrameFields
  const n = Object.keys(picturesOf(v)).length, busy = framing(jobs, p.id, v.id), model = sidesModel(caps), secs = model && sidesSeconds(model, n)
  return <>
    <h4>Cut out and frame alike <Help text="Each picture cut out on black in a square, all at one scale, as the model needs them. It is always cut from the picture chosen first, so other values can be tried again and again." /></h4>
    <RunForm testId="member-sides-form" models={[]} model={null} onModel={() => undefined} fields={paramFields(params, FRAME_PARAMS)} values={{ ...(v.sides?.framing ?? defaults) }} onChange={(k: string, x: number | string | boolean) => void putFraming(p.id, v.id, { [k]: x } as Partial<FrameFields>, defaults)}
      cost={busy ? 'on its way' : n ? `≈ ${Math.round(2.5 * n)} s` : undefined}><CommandButton id="studio.member.sides.frame" text /></RunForm>
    <h4>Build from these <Help text="Opens 3D model with the model that reads the sides picked; its settings and its button are there." /></h4>
    {model ? <div className="st-row"><CommandButton id="studio.member.sides.build" text />{secs && n > 1 ? <span className="st-facts">≈ {Math.round(secs / 60)} min</span> : null}</div> : <p className="st-facts">No model here reads the sides of a thing.</p>}
  </>
}
/** Once the 3D body has joints of its own, a slider of the sizes would seem to do nothing: said where the sliders are. */
const OnlyTheHeight = ({ v }: { v: Clayed }) => (v.shell_asset_id && v.body?.skeleton ? <p className="st-facts" data-testid="only-the-height">The 3D body bends by its own joints. Of the sizes only the height changes it.</p> : null)
function SkeletonPanel({ p, v }: { p: Profile; v: Clayed }) {
  const part = skeletonPart(v, useSkeleton((x) => x.part))
  return <><WhichSkeleton v={v} />{part === 'joints' ? <SkeletonSide p={p} v={v} /> : <>{part === 'picture' && <><OnlyTheHeight v={v} /><CloserRack p={p} v={v} /></>}<SkeletonParts /></>}</>
}
/** Under *Make it*: the joints are read from the 3D body as soon as it is made, or not; how, folded beneath. */
function ThenTheSkeleton({ p, v }: { p: Profile; v: Clayed }) {
  useSession((s) => s.capabilities?.params?.skeleton)
  const on = skeletonHow(v).after_model
  return <><label className="chk"><input type="checkbox" checked={on} onChange={(e) => void setSkeletonHow(p.id, v.id, { after_model: e.target.checked })} /> find its skeleton when it is done <Help text="The joints, the fingers and the feet are read from the 3D body as soon as it is made. Off: it is made alone, and the skeleton is read or set later, in Skeleton." /></label>
    {on && <Fold id="skeleton-after" label="How the skeleton is read"><HowItIsRead p={p} v={v} /></Fold>}</>
}
function Inside({ part, p, v }: { part: PartId; p: Profile; v: Clayed }) {
  const need = needs(part, v)
  if (need) return <><p className="st-facts">{need.says}</p><div className="st-row"><button type="button" onClick={() => openPart(p.cls, need.first)}>{need.label}</button></div></>
  switch (part) {
    case 'standing': return <>{slotsOf('standing').map((id) => <SlotRow key={id} id={id} v={v} />)}</>
    case 'sizes': return <>
      <div className="st-row"><CommandButton id="studio.member.sizes.read" text /><CommandButton id="studio.member.sizes.again" text /></div><Going part={part} p={p} v={v} />
      <Fold label="How they are read"><FitRunForm p={p} v={v} /></Fold><OnlyTheHeight v={v} /><CastBody p={p} v={v} /></>
    case 'body': return <><MeshRunForm p={p} v={v} testId="member-body-form"><CommandButton id="studio.member.body.make" text label={v.shell_asset_id ? 'Make it again' : 'Make it'} /></MeshRunForm><ThenTheSkeleton p={p} v={v} /><Going part={part} p={p} v={v} /></>
    case 'skeleton': return <SkeletonPanel p={p} v={v} />
    case 'poses': return <div className="st-clay-props"><PosesTab /></div>
    case 'model': return <><SlotRow id="model" v={v} /><MeshRunForm p={p} v={v} testId="member-model-form" sides><CommandButton id="studio.member.model.make" text label={v.model_asset_id ? 'Make it again' : 'Make it'} /></MeshRunForm><Going part={part} p={p} v={v} />
      <div className="st-row"><CommandButton id="studio.member.model.file" text label="From a file…" />{v.model_asset_id && <CommandButton id="studio.member.model.remove" text label="Take it out" />}</div><PropHeight p={p} v={v} /></>
    case 'set': case 'round': case 'sky': return <PlaceInside part={part} p={p} v={v} />
    case 'sides': return <>{slotsOf('sides').map((id) => <SlotRow key={id} id={id} v={v} />)}<Sides p={p} v={v} /></>
  }
}

export function MemberClaySide({ m, v }: { m: Member; v: MemberVersion }) {
  const c = useClayed(m, v), open = useMemberClay((s) => s.part), jobs = useSession((s) => s.jobs), box = useRef<HTMLDivElement>(null)
  const now = c ? partNow(m.cls, c.v, { ...useMemberClay.getState(), part: open }) : null
  useCastOn(c?.p, c?.v)
  useEffect(() => { box.current?.querySelector('[data-part].open')?.scrollIntoView({ block: 'nearest' }) }, [now])
  if (!c) return <div className="st-panel st-none">Reading …</div>
  return (
    <div className="st-parts-of" ref={box} data-testid="member-parts">
      {c.v.state !== 'open' && <p className="st-facts st-note">The look of this version is fixed. A new version can be changed.</p>}
      {PARTS[m.cls].map((x) => { const on = now === x.id, busy = goingSays(jobOf(jobs, x.id, m.id, v.id))
        return <section key={x.id} className={`st-part-of${on ? ' open' : ''}`} data-part={x.id}>
          <div className="st-part-head"><button type="button" aria-expanded={on} onClick={() => openPart(m.cls, on ? null : x.id)}>{on ? <ChevronDown size={14} /> : <ChevronRight size={14} />}<b>{x.label}</b><span className={busy ? 'busy' : ''}>{busy ?? has(x.id, c.v) ?? 'none yet'}</span></button><Help text={x.help} /></div>
          {on && <div className="st-part-body"><Inside part={x.id} p={c.p} v={c.v} /></div>}
        </section> })}
    </div>
  )
}
