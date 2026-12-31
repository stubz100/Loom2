// proto05 wave 3 (D300, step 3d): what the parts of a clay are put together from, whoever it belongs to — a picture and the ways to one,
// the row of pictures to choose from, the 3D view, the settings folded away beside a button, what is being made.
import { X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { api } from '../api/client'
import type { Profile } from '../api/types'
import { CommandButton } from '../frame/CommandButton'
import { showMenu } from '../frame/ContextMenu'
import { assetIds, onlyAssets, useDropTarget } from '../frame/drag'
import { Help } from '../frame/Help'
import { Eye } from '../frame/PictureViewer'
import { settleSuite } from '../frame/router'
import { useSession } from '../store/session'
import { NumField } from '../suites/stage/NumField'
import { setBlocks, type PlaceSetDoc } from '../suites/stage/placeSet'
import { Viewport, type ViewOwn } from '../suites/stage/StageParts'
import { viewport } from '../suites/stage/stageCommands'
import { useStage } from '../suites/stage/stageStore'
import { allRound } from '../suites/story/roundStore'
import { quiet } from './actions'
import { useBoard } from './boardStore'
import type { Member, MemberVersion } from './castStore'
import { chosen, clayed, going, goingSays, jobOf, noteOf, openSlot, partNow, SLOTS, take, useMemberClay, type Clayed, type From, type PartId, type SlotId } from './memberClay'
import { memberPoseMenu, memberViewMenu, slotMenu } from './menus'
import { holdAlone } from './ownClay'
import { useWall } from './wallStore'

const stage = () => useStage.getState()

// ---- the 3D view --------------------------------------------------------------------------------------------------------------------------------
const LOOK: ViewOwn = { alone: true, menu: () => memberViewMenu() }
const POSE: ViewOwn = { alone: true, menu: () => memberPoseMenu() }
/** Where one stands in a set without a picture: at its near end, in the middle, looking down it at eye level; on open ground a few steps back. */
export function atItsEnd(ps: PlaceSetDoc): { pos: number[]; target: number[] } {
  const bs = setBlocks(ps), edge = (i: 0 | 2, side: 1 | -1) => Math.max(...bs.map((b) => side * b.pos[i] + b.size[i] / 2))
  const x = bs.length ? (edge(0, 1) - edge(0, -1)) / 2 : 0, z = bs.length ? Math.min(edge(2, 1) - 0.5, (edge(2, 1) - edge(2, -1)) / 2 + 6) : 3
  return { pos: [x, 1.6, z], target: [x, 1.6, z - 1] }
}
/** The middle of a place's picture all round, at eye level, looking ahead (as the server's `place_view`); null when it does not stand there. */
export function inItsMiddle(v: Pick<Clayed, 'pieces' | 'pano'>): { pos: number[]; target: number[] } | null {
  const o = v.pano?.piece_id ? v.pieces?.find((x) => x.id === v.pano!.piece_id) : undefined
  if (!o || o.floor_y == null) return null
  const [x, y, z] = o.transform.pos, eye = y - o.floor_y * o.transform.scale[1]
  return { pos: [x, eye, z], target: [x, eye, z - 1] }
}
/** A place, from where its picture was taken — with All round open, from the middle of that one: the view turns half a metre ahead of there. */
export function fromInside(): void {
  const s = clayed(), round = s?.p.cls === 'place' && partNow('place', s.v) === 'round' ? inItsMiddle(s.v) : null
  const ps = stage().current?.objects.find((o) => o.kind === 'set' && o.place_set)?.place_set
  const c = round ?? (ps && !ps.sources.length ? atItsEnd(ps as PlaceSetDoc) : stage().activeCamera()); if (!c) return
  const d = c.target.map((x, i) => x - c.pos[i]), n = Math.hypot(...d) || 1
  viewport.freeTo?.(c.pos, c.pos.map((x, i) => x + (d[i] / n) * 0.5))
}
/** From the front, a little to one side and above, as close as they fill the view. */
function fromFront(member: string): void {
  const ids = stage().current?.objects.filter((o) => (o.profile_id ?? '') === member).map((o) => o.id) ?? []
  viewport.freeTo?.([0.9, 1.25, 3], [0, 0.9, 0]); viewport.frame?.(ids.length ? ids : null)
}
/** Looked at from where it is seen best — and once more when its models have come, as large as they are, unless the view was moved meanwhile. */
export function lookAt(m: Pick<Member, 'id' | 'cls'>): () => void {
  let live = true
  const look = () => (m.cls === 'place' ? fromInside() : fromFront(m.id)), at = () => JSON.stringify(viewport.freePose?.())
  const t = requestAnimationFrame(() => {
    look(); const was = at()
    void viewport.settled?.().then(() => { if (live && at() === was) look() })
  })
  return () => { live = false; cancelAnimationFrame(t) }
}
/** The 3D view, once the member stands in it. `clay`: what they are made of now — another body or model is shown when it is there. */
export function In3D({ m, v, clay, poses = false, lead, from }: { m: Member; v: MemberVersion; clay: string; poses?: boolean; lead?: ReactNode; from?: PartId }) {
  const key = `${m.id}/${v.id}`, [ready, setReady] = useState<string | null>(null), suite = useSession((s) => s.ui.suite)
  const scale = useStage((s) => s.current?.objects.find((o) => o.kind === 'mannequin' && !o.profile_id)), posing = useStage((s) => s.posing)
  useEffect(() => { let live = true; void holdAlone(m.id, v.id).then((ok) => { if (live && ok) setReady(key) }); return () => { live = false } }, [key, clay, m.id, v.id])
  useEffect(() => { if (poses && suite === 'story') settleSuite({ suite: 'stage' }) }, [poses, suite])                         // posing has keys: undo, mirror
  useEffect(() => () => { useStage.setState({ posing: false }); quiet() }, [poses])
  useEffect(() => (ready === key ? lookAt(m) : undefined), [ready, key, poses, from, m.id, m.cls])                              // eslint-disable-line react-hooks/exhaustive-deps -- the member as it was when shown
  if (ready !== key) return <>{lead && <div className="st-options st-clay-row">{lead}</div>}<div className="st-empty">Opening the 3D view …</div></>
  return <>
    <div className="st-options st-clay-row">{lead}
      {poses ? <><CommandButton id="stage.pose.mode" active={posing} text label={posing ? 'Done' : 'Pose'} /><CommandButton id="stage.pose.mirror" /><CommandButton id="stage.undo" /><CommandButton id="stage.redo" /></>
        : scale && <><label className="chk"><input type="checkbox" checked={scale.visible !== false} onChange={(e) => stage().updateObject(scale.id, { visible: e.target.checked })} /> {m.cls === 'place' ? 'somebody in it,' : 'somebody beside it,'}</label>
          <NumField label="how tall somebody beside it is, in metres" min={0.3} max={3} step={0.05} digits={2} value={(scale.body?.height_m as number | undefined) ?? 1.75} onCommit={(h) => { if (scale.body) stage().updateObject(scale.id, { body: { ...scale.body, height_m: Math.max(0.3, Math.min(3, h)) } }) }} /> m</>}
      <span className="spacer" />{!poses && <CommandButton id="studio.member.view.basis" text label="Into the basis" />}{m.cls === 'place' && <CommandButton id="studio.member.view.inside" text />}<CommandButton id="stage.frameAll" text label="Show everything" />
    </div>
    <div className="st-stage st-clay stage-look" data-testid="member-3d"><Viewport key={poses ? 'poses' : 'look'} look={!poses} own={poses ? POSE : LOOK} /></div>
  </>
}

// ---- a picture for a part -----------------------------------------------------------------------------------------------------------------------
const FROM: [From, string][] = [['here', 'Made here'], ['basis', 'Basis'], ['board', 'Board'], ['sketches', 'Sketches']]
/** Where a picture for this can come from: one all round is twice as wide as high, so the basis and the board have none. */
const fromsOf = (id: SlotId) => FROM.filter(([k]) => (id === 'round' ? k === 'here' || k === 'sketches' : id === 'sky' || k !== 'here'))
/** One picture to take, with a small icon to look at it large. */
export const Take = ({ id, now, ids, slot }: { id: string; now: string | null | undefined; ids: string[]; slot: SlotId }) => <span className="has-eye"><button type="button" data-id={id} className={id === now ? 'active' : ''} aria-pressed={id === now} title="Take it" onClick={() => void take(slot, id)}><img src={api.thumbUrl(id, 256)} alt="" loading="lazy" draggable={false} /></button><Eye id={id} among={() => ids} /></span>
/** Under the middle while a picture is being chosen: a click takes one, one of the Bin is dropped here. */
export function PickFrom({ v, mine, here = [] }: { v: MemberVersion; mine: Clayed; here?: string[] }) {
  const asking = useMemberClay((s) => s.asking)!, from = useMemberClay((s) => s.from), wall = useWall(), board = useBoard((s) => s.view), now = SLOTS[asking].get(mine)
  const ids = [...new Set(from === 'here' ? here : from === 'basis' ? v.basis.filter((b) => b.state === 'here').map((b) => b.asset_id) : from === 'board' ? (board?.keyframes ?? []).map((k) => k.picture) : wall.items.filter((i) => asking !== 'round' || allRound(i.asset)).map((i) => i.asset.id))]
  const { ref, over } = useDropTarget(onlyAssets, (p) => void take(asking, assetIds(p)[0]), () => ({ ok: true, label: SLOTS[asking].label }))
  return (
    <div ref={ref} className={`st-offer st-pick-from${over ? ' over' : ''}`} role="group" aria-label="choose a picture" data-slot={asking}>
      <div className="st-row"><b>{SLOTS[asking].label}</b><div className="segmented" role="group" aria-label="out of">{fromsOf(asking).map(([k, l]) => <button key={k} type="button" className={from === k ? 'active' : ''} aria-pressed={from === k} onClick={() => useMemberClay.setState({ from: k })}>{l}</button>)}</div>
        <CommandButton id="studio.drawer" text label="Bin" /><span className="st-facts">a click takes one; one of the Bin is dragged here</span><span className="spacer" /><button type="button" className="quiet" aria-label="close" title="Close" onClick={() => useMemberClay.setState({ asking: null })}><X size={13} /></button></div>
      <div className="st-its">{ids.map((id) => <Take key={id} id={id} now={now} ids={ids} slot={asking} />)}
        {from === 'sketches' && wall.cursor && <button type="button" onClick={() => void wall.more()}>more</button>}{!ids.length && <span className="st-facts">Nothing there yet.</span>}</div>
    </div>
  )
}
/** The picture of a part: chosen, made, turned, taken out; one is dropped on it too. */
export function SlotRow({ id, v, says }: { id: SlotId; v: Clayed; says?: string | null }) {
  const s = SLOTS[id], pic = s.get(v), open = v.state === 'open', note = says ?? (id === 'front' ? noteOf(v) : pic && !chosen(id, v) ? 'The first of the basis, as long as none is chosen.' : null), asking = useMemberClay((x) => x.asking === id)
  const { ref, over } = useDropTarget((p) => onlyAssets(p) && open, (p) => void take(id, assetIds(p)[0]), () => ({ ok: true, label: s.label })), c = (what: string) => `studio.slot.${id}.${what}`
  return (
    <div ref={ref} className={`st-slot${over ? ' over' : ''}${asking ? ' asking' : ''}`} data-slot={id} data-has={pic ? 'yes' : undefined} onContextMenu={(e) => { e.preventDefault(); showMenu(e, slotMenu(id)) }}>
      {pic && <span className="st-slot-pic has-eye"><img src={api.thumbUrl(pic, 256)} alt={s.label} draggable={false} /><Eye id={pic} edit={() => openSlot(id)} pen={false} /></span>}
      <div><b>{s.label}</b> <Help text={`${s.shows[0].toUpperCase()}${s.shows.slice(1)}.`} />{note && <p className="st-facts st-note">{note}</p>}
        <div className="st-row"><CommandButton id={c('choose')} text label={pic ? 'Another' : 'Choose'} active={asking} />{s.make !== false && <CommandButton id={c('make')} text label="Make one" />}{s.turn && <CommandButton id={c('turn')} text />}{chosen(id, v) && <CommandButton id={c('clear')} />}</div></div>
    </div>
  )
}
/** The settings a button works with, folded away beside it (D269): what is inside is made when it is opened first. */
export function Fold({ label, note, help, open = false, id, children }: { label: string; note?: string | null; help?: string; open?: boolean; id?: string; children: ReactNode }) {
  const [on, setOn] = useState(open)
  return <details className="st-fold" data-fold={id} open={open} onToggle={(e) => { if (e.target === e.currentTarget && e.currentTarget.open) setOn(true) }}><summary>{label}{note && <span className="st-facts"> · {note}</span>}{help && <> <Help text={help} /></>}</summary>{on && children}</details>
}
/** The last job of the part, while it runs or when it failed. */
export function Going({ part, p, v }: { part: PartId; p: Profile; v: Clayed }) {
  const j = useSession((s) => jobOf(s.jobs, part, p.id, v.id))
  if (going(j)) return <div className="st-row st-going"><span className="st-facts">{goingSays(j)}</span><button type="button" className="quiet" onClick={() => void useSession.getState().cancelJob(j!.id)}>Stop</button></div>
  return j?.status === 'failed' ? <p className="st-facts st-note">It failed: {j.error ?? 'see what was made'}</p> : null
}
