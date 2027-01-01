// S3 (D316, D317, .docs/proto05/20): where the joints are set in somebody's 3D body. In the middle the model twice, from the front and from a side
// that can be turned, with its joints over it: what is pulled in one moves in the other, and two views say where a joint is in depth. At the right
// what was read and how sure, the joint that is picked in centimetres, and the settings the reading runs with.
import { useEffect, useMemo, useRef, useState, type PointerEvent as Press, type RefObject } from 'react'
import { api } from '../api/client'
import type { Profile } from '../api/types'
import { CommandButton } from '../frame/CommandButton'
import { showMenu } from '../frame/ContextMenu'
import { Help } from '../frame/Help'
import { RunForm } from '../frame/RunForm'
import { useSession } from '../store/session'
import { partWord, type BodyPart } from '../suites/stage/jointNames'
import { NumField } from '../suites/stage/NumField'
import type { ModelSkeleton } from '../suites/stage/modelSkeleton'
import { Fold, Going } from './clayParts'
import { BENDS, JointScene } from './jointScene'
import { useMemberClay, type Clayed } from './memberClay'
import { memberJointMenu } from './menus'
import { across, bones, FRAMES, hangsOn, namesOf, nearestLast, partOfPoint, pointWord, pulled, sideOf, sureOf, toScreen, zoomed, type Joints, type Look } from './modelJoints'
import { rows } from './rows'
import { beginWith, frameBent, frameJoints, HOW_PARAMS, keyOf, pickJoint, pullJoint, readOf, setSkeletonHow, setSkeletonUi, showJoint, skeletonHow, skeletonOf, skeletonPart, useSkeleton, wasRead, type SkeletonPart } from './skeletonStore'

const PARTS: BodyPart[] = ['head', 'body', 'r_arm', 'r_hand', 'l_arm', 'l_hand', 'r_leg', 'l_leg']
const isFinger = (n: string) => /_hand$/.test(partOfPoint(n)) && !/_wrist$/.test(n)
const open = (v: Clayed) => v.state === 'open'

// ---- the middle ------------------------------------------------------------------------------------------------------------------------------------
function useSize(ref: RefObject<HTMLElement | null>): [number, number] {
  const [size, set] = useState<[number, number]>([0, 0])
  useEffect(() => {
    const el = ref.current; if (!el) return
    const o = new ResizeObserver(() => set([Math.round(el.clientWidth), Math.round(el.clientHeight)]))
    o.observe(el)
    return () => o.disconnect()
  }, [ref])
  return size
}

/** One view: the model flat from a side, its joints over it. Empty ground dragged moves both views, or turns this one. */
function Pane({ scene, look, turns, joints, s, v, still, draw, photo }: { scene: JointScene | null; look: Look; turns: boolean; joints: Joints | null; s: ModelSkeleton | null; v: Clayed; still: boolean; draw: string
  photo?: { url: string; box: number[] } | null }) {
  const host = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), [w, h] = useSize(host), sel = useSkeleton((x) => x.sel), frame = useSkeleton((x) => x.frame), colours = useSkeleton((x) => x.colours), bent = useSkeleton((x) => !!x.bend)
  const held = useRef<{ x: number; y: number; name: string | null; from: Look; moved: boolean; pan: boolean } | null>(null), now = useRef({ look, w, h }), [over, setOver] = useState<string | null>(null)
  useEffect(() => { now.current = { look, w, h } })
  useEffect(() => { if (w && h && !turns) setSkeletonUi({ wide: w / h }) }, [w, h, turns])
  useEffect(() => {
    const c = canvas.current; if (!c || !scene || !w || !h) return
    const t = requestAnimationFrame(() => { const r = Math.min(2, window.devicePixelRatio || 1); if (c.width !== Math.round(w * r) || c.height !== Math.round(h * r)) { c.width = Math.round(w * r); c.height = Math.round(h * r) } scene.draw(c, look, { colours, bent }) })
    return () => cancelAnimationFrame(t)
  }, [scene, look, w, h, colours, bent, draw])
  useEffect(() => {                                                              // the wheel zooms about the pointer; React's own listener could not keep the page from scrolling
    const el = host.current; if (!el) return
    const wheel = (e: WheelEvent) => { e.preventDefault(); const b = el.getBoundingClientRect(), n = now.current; setSkeletonUi({ moved: true, look: { ...useSkeleton.getState().look, ...pick(zoomed(n.look, Math.exp(e.deltaY * 0.0012), e.clientX - b.left, e.clientY - b.top, n.w, n.h)) } }) }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])
  const at = (n: string) => toScreen(joints![n], look, w, h)
  const down = (e: Press, name: string | null) => {
    if (e.button > 1 || (name && e.button)) return
    e.stopPropagation(); host.current?.setPointerCapture(e.pointerId)
    if (name) { if (name !== sel) pickJoint(name) }
    held.current = { x: e.clientX, y: e.clientY, name, from: useSkeleton.getState().look, moved: false, pan: !turns || e.button === 1 || e.shiftKey }
  }
  const by = (e: Press) => across(e.clientX - held.current!.x, e.clientY - held.current!.y, look, h)
  const move = (e: Press) => {
    const d = held.current; if (!d) return
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 3) return
    d.moved = true
    if (d.name) { if (!still && s) setSkeletonUi({ draft: { ...s.joints, ...pulled(s.joints, d.name, by(e), useSkeleton.getState().along) } }) }
    else if (d.pan) { const b = across(e.clientX - d.x, e.clientY - d.y, { ...d.from, yaw: look.yaw, pitch: look.pitch }, h); setSkeletonUi({ moved: true, look: { ...useSkeleton.getState().look, at: d.from.at.map((x, i) => x - b[i]) as Look['at'] } }) }
    else setSkeletonUi({ look: { ...d.from, yaw: turn(d.from.yaw - (e.clientX - d.x) * 0.4), pitch: Math.min(85, Math.max(-85, d.from.pitch + (e.clientY - d.y) * 0.4)) } })
  }
  const up = (e: Press) => { const d = held.current, b = d && by(e); held.current = null; if (d?.name && b && d.moved && !still) void pullJoint(d.name, b) }
  const near = look.span < 0.5, other = frame === 'r_hand' ? 'l' : frame === 'l_hand' ? 'r' : '', shows = (n: string) => !other || sideOf(n) !== other || n === sel           // a hand alone: the other one's joints lie over it from the side
  const names = joints ? nearestLast(Object.keys(joints).filter((n) => shows(n) && (near || !isFinger(n) || n === sel)), joints, look, sel) : [], said = over ?? sel, k = h / look.span
  return <div ref={host} className="st-joints-pane" data-view={turns ? 'side' : 'front'} onPointerDown={(e) => down(e, null)} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { held.current = null; setSkeletonUi({ draft: null }) }}>
    {photo && h > 0 && <img src={photo.url} alt="" draggable={false} style={{ height: (photo.box[5] * k) / (photo.box[3] - photo.box[1]),
      left: toScreen([0, 0, 0], look, w, h)[0] - (((photo.box[0] + photo.box[2]) / 2) * k) / (photo.box[3] - photo.box[1]), top: toScreen([0, 0, 0], look, w, h)[1] - (photo.box[3] * k) / (photo.box[3] - photo.box[1]) }} />}
    <canvas ref={canvas} className={photo ? 'thin' : ''} />
    {joints && h > 0 && <svg width={w} height={h}>
      {bones(joints).filter(([, b]) => shows(b)).map(([a, b]) => { const [x1, y1] = at(a), [x2, y2] = at(b); return <line key={`${a}${b}`} x1={x1} y1={y1} x2={x2} y2={y2} className={isFinger(b) ? 'thin' : ''} data-side={sideOf(b) ?? 'm'} /> })}
      {names.map((n) => { const [x, y] = at(n), sure = s && sureOf(n, s, readOf(v)); return <circle key={n} cx={x} cy={y} r={n === sel ? 7 : isFinger(n) ? 4.5 : 5.5} data-joint={n} data-side={sideOf(n) ?? 'm'}
        className={`${n === sel ? 'sel' : ''}${sure?.doubt ? ' doubt' : ''}${s?.by_hand.includes(n) ? ' hand' : ''}`} onPointerDown={(e) => down(e, n)} onPointerEnter={() => setOver(n)} onPointerLeave={() => setOver(null)}
        onContextMenu={(e) => { e.preventDefault(); pickJoint(n); showMenu(e, memberJointMenu()) }} /> })}
      {said && joints[said] && <text x={at(said)[0] + 11} y={at(said)[1] - 9}>{pointWord(said)}</text>}
    </svg>}
    <span className="st-joints-from">{turns ? sideWord(look) : 'from the front'}</span>
  </div>
}
const pick = ({ at, span }: Look) => ({ at, span })
const turn = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180
const SIDES: [string, number, number][] = [['its left', 90, 0], ['its right', -90, 0], ['behind', 180, 0], ['above', 0, 85], ['below', 0, -85]]
const sideWord = (l: Look) => { const s = SIDES.find(([, y, p]) => Math.abs(turn(l.yaw - y)) < 1 && Math.abs(l.pitch - p) < 1); return s ? `from ${s[0]}` : `turned ${Math.round(l.yaw)}°${Math.round(l.pitch) ? `, ${Math.abs(Math.round(l.pitch))}° ${l.pitch > 0 ? 'down' : 'up'}` : ''}` }

export function SkeletonMiddle({ p, v }: { p: Profile; v: Clayed }) {
  const u = useSkeleton(), s = skeletonOf(v), key = keyOf(p.id, v), [scene, setScene] = useState<JointScene | null>(null), [bentAt, setBentAt] = useState<Joints | null>(null), [fault, setFault] = useState<string | null>(null)
  useEffect(() => { beginWith(key) }, [key])
  const at = readOf(v)?.at ?? null, was = useRef({ key, at, s })
  useEffect(() => { const w = was.current; was.current = { key, at, s }; if (w.key === key && w.at !== at) wasRead(w.s) }, [key, at, s])
  useEffect(() => {
    const id = v.shell_asset_id; if (!id) return
    let live = true; const sc = new JointScene()
    void sc.load(id).then(() => { if (live) { setFault(null); setScene(sc) } }, () => { if (live) setFault('The 3D body could not be opened.') })
    return () => { live = false; setScene(null); sc.dispose() }
  }, [v.shell_asset_id])
  const joints = s?.joints
  useEffect(() => {
    let live = true
    if (!scene || !u.bend || !joints) { const t = window.setTimeout(() => { if (live && bentAt) { setBentAt(null); if (joints) frameBent(joints) } }); return () => { live = false; window.clearTimeout(t) } }
    void scene.bend(p.id, v, u.bend).then((x) => { if (live) { setBentAt(x); if (x) frameBent(x) } }, () => { if (live) { setSkeletonUi({ bend: '' }); setFault('It could not be bent.') } })
    return () => { live = false }
  }, [scene, u.bend, joints, p.id, v.id])                                         // eslint-disable-line react-hooks/exhaustive-deps -- the version's own fields that matter are its joints
  const bent = !!u.bend, shown = bent ? bentAt : u.draft ?? joints ?? null, front = useMemo(() => ({ ...u.look, yaw: 0, pitch: 0 }), [u.look]), from = v.shell_from ?? v.anim_ref_asset_id
  const photo = u.behind && !bent && scene?.box?.length === 6 && from ? { url: api.thumbUrl(from, 1024), box: scene.box } : null, still = bent || !open(v)
  return <div className="st-joints" data-testid="member-skeleton" data-ready={scene ? 'yes' : undefined} data-bent={bentAt ? u.bend : undefined}>
    <div className="st-options st-clay-row">
      <div className="segmented" role="group" aria-label="what both show">{FRAMES.map(([id, l]) => <button key={id} type="button" className={u.frame === id ? 'active' : ''} aria-pressed={u.frame === id} disabled={id !== 'whole' && !joints} title={`${l}, in both views`} onClick={() => frameJoints(id, shown)}>{l}</button>)}</div>
      <label className="st-bend">Bend it <select aria-label="bend it" value={u.bend} disabled={!joints || !scene} title="To see how the surface follows these joints. Nothing of it is kept." onChange={(e) => setSkeletonUi({ bend: e.target.value, draft: null })}>
        <option value="">as it stands</option>{BENDS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select></label>
      <label className="chk"><input type="checkbox" checked={u.colours} onChange={(e) => setSkeletonUi({ colours: e.target.checked })} /> its colours</label>
      <label className="chk" title={scene && !scene.box ? 'This 3D body does not say where in its picture it stood' : 'The picture it was made from, behind the front view'}><input type="checkbox" checked={u.behind} disabled={!scene?.box || bent} onChange={(e) => setSkeletonUi({ behind: e.target.checked })} /> its picture behind</label>
      <span className="spacer" /><CommandButton id="studio.member.skeleton.undo" /><CommandButton id="studio.member.skeleton.redo" />
      <Help text="Pull a joint in either view: what is moved in one moves in the other. The wheel comes closer. Dragging beside it moves the front view and turns the other; with Shift, or the middle button, it moves that one too." />
    </div>
    {fault ? <div className="st-empty">{fault}</div> : <div className="st-joints-panes">
      <Pane scene={scene} look={front} turns={false} joints={shown} s={s} v={v} still={still} draw={bent ? JSON.stringify(bentAt?.r_wrist ?? 0) + u.bend : ''} photo={photo} />
      <div className="st-joints-turned"><Pane scene={scene} look={u.look} turns joints={shown} s={s} v={v} still={still} draw={bent ? JSON.stringify(bentAt?.r_wrist ?? 0) + u.bend : ''} />
        <div className="st-row st-joints-sides" role="group" aria-label="seen from">{SIDES.map(([l, yaw, pitch]) => <button key={l} type="button" className="quiet" onClick={() => setSkeletonUi({ look: { ...u.look, yaw, pitch } })}>{l}</button>)}
          <input type="range" min={-180} max={180} step={1} value={Math.round(turn(u.look.yaw))} aria-label="turned by" onChange={(e) => setSkeletonUi({ look: { ...u.look, yaw: Number(e.target.value), pitch: Math.abs(u.look.pitch) > 80 ? 0 : u.look.pitch } })} /></div></div>
    </div>}
  </div>
}

// ---- at the right ------------------------------------------------------------------------------------------------------------------------------------
type KeypointCaps = { model_id: string | null; models: { id: string; label: string; short?: string; hint?: string | null; seconds?: number | null }[] }
/** What a reading runs with, kept as it is set; the same rows stand under *Make it* in 3D body. */
export function HowItIsRead({ p, v }: { p: Profile; v: Clayed }) {
  const caps = useSession((s) => s.capabilities), k = caps?.keypoints as KeypointCaps | undefined, how = skeletonHow(v)
  return <RunForm testId="skeleton-form" models={(k?.models ?? []).map((m) => ({ id: m.id, label: m.short ?? m.label, hint: m.hint, seconds: null, measured: true }))} model={how.model_id || null} onModel={(id) => void setSkeletonHow(p.id, v.id, { model_id: id })}
    {...rows(caps?.params?.skeleton, [...HOW_PARAMS], how, (x) => void setSkeletonHow(p.id, v.id, x))} />
}

const AXES: [label: string, plus: string][] = [['across', 'to its left'], ['up', 'from the floor'], ['forward', 'to the front']]
function Picked({ name, s, v }: { name: string; s: ModelSkeleton; v: Clayed }) {
  const along = useSkeleton((x) => x.along), cm = (v.body?.height_m ?? 1.75) * 100, sure = sureOf(name, s, readOf(v)), ends = !Object.keys(s.joints).some((n) => hangsOn(n) === name)
  return <div className="st-joint" data-joint={name}><div className="st-row"><b>{pointWord(name)}</b><span className={`st-facts${sure.doubt ? ' st-note' : ''}`}>{sure.says}</span></div>
    <div className="st-row st-joint-at">{AXES.map(([l, plus], i) => <label key={l} title={`${plus}, in centimetres`}>{l} <NumField label={`${pointWord(name)}, ${l}`} value={s.joints[name][i] * cm} step={0.1} digits={1} onCommit={(x) => { const by: [number, number, number] = [0, 0, 0]; by[i] = x / cm - s.joints[name][i]; void pullJoint(name, by) }} /></label>)}<span className="st-facts">cm</span></div>
    {!ends && <label className="chk"><input type="checkbox" checked={along} onChange={(e) => setSkeletonUi({ along: e.target.checked })} /> takes along what hangs on it</label>}
    <div className="st-row"><CommandButton id="studio.member.skeleton.other" text /><CommandButton id="studio.member.skeleton.back" text /></div></div>
}

export function SkeletonSide({ p, v }: { p: Profile; v: Clayed }) {
  const s = skeletonOf(v), sel = useSkeleton((x) => x.sel), read = readOf(v), doubts = s ? Object.keys(s.joints).filter((n) => sureOf(n, s, read).doubt).length : 0, older = !!s && s.how === 'model' && s.of !== v.shell_asset_id
  useSession((x) => x.capabilities?.params?.skeleton)                              // drawn again when the declarations land
  const first = Object.keys(s?.joints ?? {})
  return <>
    <div className="st-row"><CommandButton id="studio.member.skeleton.read" text label={s ? 'Read them again' : 'Read them from the 3D body'} />{s ? <CommandButton id="studio.member.skeleton.hands" text label="The hands only" /> : <CommandButton id="studio.member.skeleton.begin" text />}
      <Help text="loom2 looks at the 3D body from many sides and reads the joints in each; a joint is where the sides agree. The hips usually come out a few centimetres high and the shoulders a little: look at those first. What was set by hand stays. Begun from the sizes, every joint stands where somebody of these sizes has it, to be pulled into place." /></div>
    <Going part="skeleton" p={p} v={v} />
    <Fold id="skeleton-how" label="How they are read"><HowItIsRead p={p} v={v} /></Fold>
    {older && <p className="st-facts st-note">These joints were read from an older 3D body.</p>}
    {!s ? <p className="st-facts">There are no joints in the 3D body yet: it bends by the sizes.</p> : <>
      {sel && s.joints[sel] ? <Picked name={sel} s={s} v={v} /> : <p className="st-facts">{doubts ? `${doubts} want a look. ` : Object.keys(read?.off_cm ?? {}).length && !older ? 'All of them were seen clearly. ' : ''}Pick one in the list or in a view.</p>}
      <div className="st-joint-list">{PARTS.map((part) => { const names = namesOf(part, s.joints), d = names.filter((n) => sureOf(n, s, read).doubt).length, h = names.filter((n) => s.by_hand.includes(n)).length
        return names.length > 0 && <Fold key={part} id={`joints-${part}`} label={partWord(part)} note={[d && `${d} to look at`, h && `${h} by hand`].filter(Boolean).join(', ') || null}>
          {names.map((n) => { const sure = sureOf(n, s, read); return <button key={n} type="button" data-joint={n} className={`st-joint-row${n === sel ? ' active' : ''}${sure.doubt ? ' doubt' : ''}`} onClick={() => showJoint(n, s.joints)} onContextMenu={(e) => { e.preventDefault(); pickJoint(n); showMenu(e, memberJointMenu()) }}><span>{pointWord(n)}</span><small>{sure.says}</small></button> })}</Fold> })}</div>
      {first.length > 0 && <div className="st-row"><CommandButton id="studio.member.skeleton.backAll" text /><CommandButton id="studio.member.skeleton.out" text label="Take it out" /></div>}
    </>}
  </>
}

// ---- which of the three ------------------------------------------------------------------------------------------------------------------------------
const WHICH: [SkeletonPart, string, string][] = [['joints', 'Joints', 'Where they stand in the 3D body'], ['picture', 'Over the picture', 'The sizes read from the picture from the front, with its points'], ['surface', 'Surface', 'How the surface follows the joints: painted, cut, smoothed']]
export function WhichSkeleton({ v }: { v: Clayed }) {
  const now = skeletonPart(v, useSkeleton((x) => x.part))
  return <div className="segmented" role="group" aria-label="what of the skeleton">{WHICH.map(([id, l, says]) => <button key={id} type="button" className={now === id ? 'active' : ''} aria-pressed={now === id}
    disabled={id === 'picture' ? !v.body_points : !v.shell_asset_id} title={id === 'picture' ? (v.body_points ? says : 'The sizes were not read from a picture yet') : v.shell_asset_id ? says : 'There is no 3D body yet'} onClick={() => { useMemberClay.setState({ asking: null }); setSkeletonUi({ part: id }) }}>{l}</button>)}</div>
}
