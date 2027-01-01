// CS2 (proto01_UIcast 03 §3.2, 06 §2.4; D136 U6/U7/U17): the skeleton bench — Cast's Skeleton view of a character, lazily loaded with the
// stage's code. Two panes (D140: the figure pane folded into the reference's — the shell is made front-on from this picture):
//   the reference   SDPose's points (white rings) and the figure's markers (blue dots) over the animation reference, a red tick where they
//                   part by more than 3 % of the height; a white point dragged corrects what SDPose read (D191: fitted and kept when let go), a blue one
//                   sets the part it ends there and locks it. Under them the shell (or the Detailed figure) in x-ray and the skeleton, a
//                   joint the shell's volume does not hold in red, a joint clicked picks its row; *side* turns the pane to the figure in
//                   3D, from the side, orbited;
//   the guide       what Wan Animate gets — the pose pass, hands and feet, on a short motion; the reference under its first frame.
// The parts are the Inspector's (SkeletonParts): each a length in centimetres with an adult's range and a lock, the head's carriage, the
// shoulders' drop, the feet turned out, the hands at rest (*From a picture ▾* reads one of the reference set's pictures and picks the
// preset nearest SDPose's hands — D140: the fitting picture's are always open and spread).
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Lock, LockOpen, Trash2 } from 'lucide-react'
import { api } from '../../api/client'
import type { GuideSettings, Profile, StageCamera, StageDoc, StageObject } from '../../api/types'
import { CommandButton } from '../../frame/CommandButton'
import { Help } from '../../frame/Help'
import { plainly, say } from '../../frame/say'
import { askConfirm, useSession } from '../../store/session'
import { fitBlocked, shellBlocked, shellFromArmsDown, useStory, versionPointsOfShell, versionOfShell } from '../story/storyStore'
import { DEFAULT_BODY, ENDS, placedCount, rangeOf, resetPlaced, type Body, type End } from './body'
import { applyPose, JOINTS, mannequin, POSE_NAMES, POSES, type Joint, type Mannequin } from './builders'
import { HAND_PRESETS, makeDetailed } from './detailed'
import type { HandShapes } from './clayHand'
import { withFit, bindProxy, insideShell, sceneBind, setShellPoints, shellPictureFrame, stanceOf, type Proxy } from './proxy'
import { foldCells, foldImage, type PictureFrameLite } from './foldMask'
import { handsAt } from './benchHands'
import { stanceHands } from './stanceHands'
import { setShellVersion, shellRigBind } from './shellRig'
import { clearContent, loadOnce } from './gpu'
import { COCO, cropOf, readOf, defaultOf, disagreements, dragFactor, lengthCm, outside, pictureMap, handSide, pointName, ROWS, seen, setLocked, unlock, type PointKey, type Points, type RowKey, type XY } from './skeleton'
import { bench, handFromPicture, movedLast, movedOf, orderMoved, readPicture, setUi, ui, useUi } from './benchState'
import { FeetParts, HandOnShell, HandParts, ShoeOnShell } from './RigBench'
import { HumanoidSwitch } from './HumanoidSwitch'
import { ShellBench } from './ShellBench'
import { MotionRack, ShellWeightsRack, useShellRig } from './RigRacks'
import { showMenu } from '../../frame/ContextMenu'
import { cellOf } from '../story/coverage'
import { HAND_EDGES } from './passes'
import { frameAround, handEdgeColour, handPointColour, usePictureZoom, type Box } from './pictureView'
import { Loupe, ZoomBar } from './pictureZoom'

setShellPoints(versionPointsOfShell); setShellVersion(versionOfShell)   // CS3: a shell binds in its reference's stance here too (the stage's store may not be loaded); D231: by its version's rig

type Motion = 'stance' | 'walk' | 'sit' | 'point' | 'wave' | 'turn'
const MOTIONS: Motion[] = ['stance', 'walk', 'sit', 'point', 'wave', 'turn']
const JOINT_ROW: Partial<Record<Joint, RowKey>> = { head: 'head', neck: 'neck', spine: 'torso', root: 'hips', r_shoulder: 'shoulders', l_shoulder: 'shoulders',
  r_elbow: 'upper_arm', l_elbow: 'upper_arm', r_hip: 'hips', l_hip: 'hips', r_knee: 'thigh', l_knee: 'thigh' }
const ROW_JOINTS: Partial<Record<RowKey, Joint[]>> = { head: ['head'], neck: ['neck'], torso: ['spine'], shoulders: ['r_shoulder', 'l_shoulder'], hips: ['r_hip', 'l_hip'],
  upper_arm: ['r_elbow', 'l_elbow'], forearm: ['r_elbow', 'l_elbow'], thigh: ['r_knee', 'l_knee'], shin: ['r_knee', 'l_knee'] }

const bodyOf = (v: Profile['versions'][number] | undefined): Body => ({ ...DEFAULT_BODY, ...((v?.body ?? {}) as Partial<Body>), hand_rest: { ...DEFAULT_BODY.hand_rest, ...((v?.body?.hand_rest ?? {}) as object) } }) as Body
/** S3: laid over the flat picture one is measured by the sizes read from it; the joints read from the 3D model (`skeleton`) stand beside them and are kept. */
const flat = (b: Body): Body => (b.skeleton ? { ...b, skeleton: null } : b)
const saveBody = (b: Body) => useStory.getState().setSheet({ body: { ...b, skeleton: (useStory.getState().version()?.body as Body | null | undefined)?.skeleton ?? null } as never })

type Look = 'shell' | 'figure' | 'none'
const BONES: [Joint, Joint | number][] = [['root', 'spine'], ['spine', 'neck'], ['neck', 'head'], ['spine', 'r_shoulder'], ['spine', 'l_shoulder'], ['r_shoulder', 'r_elbow'],
  ['l_shoulder', 'l_elbow'], ['r_elbow', 4], ['l_elbow', 7], ['root', 'r_hip'], ['root', 'l_hip'], ['r_hip', 'r_knee'], ['l_hip', 'l_knee'], ['r_knee', 10], ['l_knee', 13]]   // a number: the marker that ends it

/** The figure's joints on its front plane (and the wrists' and ankles' markers that end the forearms and shins), in the reference's stance. */
function figureJoints(body: Body, stance: Record<string, number[]>): { joints: Record<Joint, XY>; markers: XY[] } {
  const fig = mannequin(new THREE.MeshBasicMaterial(), POSES.stand, stance, body)
  const g = new THREE.Group(); g.add(fig.root); g.updateMatrixWorld(true)
  const xy = (o: THREE.Object3D): XY => { const p = o.getWorldPosition(new THREE.Vector3()); return [p.x, p.y] }
  return { joints: Object.fromEntries(JOINTS.map((j) => [j, xy(fig.joints[j])])) as Record<Joint, XY>, markers: fig.markers.map(xy) }
}

/** D140: the shell (or the Detailed figure) in x-ray over the picture — rendered offscreen through an orthographic camera fitted to the
 *  picture by the nose and the ankles (the shell is made front-on from it), as an image under the points — and the joints the shell's
 *  volume does not hold. Nothing while the look is none or there is no map. FD3 (D228): the shell bound as a scene binds it (shellBind) —
 *  its own hands and feet, or the fitted ones (D296) — and, where its hands are cut off for the hand rig's, its picture frame, for the
 *  tint over the picture's hands. */
function useOverlay(body: Body, stance: Record<string, number[]>, look: Look, shell: string | null, map: ReturnType<typeof pictureMap>, w: number, h: number, points: Points | null, guide: GuideSettings | null = null): { url: string | null; outside: Joint[]; frame: PictureFrameLite | null } {
  const [state, setState] = useState<{ url: string | null; outside: Joint[]; key: string; frame: PictureFrameLite | null }>({ url: null, outside: [], key: '', frame: null })
  const active = !!map && (look === 'figure' || (look === 'shell' && !!shell))
  const key = active ? `${look}/${shell}/${w}x${h}` : ''
  useEffect(() => {
    if (!active || !map) return
    let live = true
    const t = window.setTimeout(() => void (async () => {
      const scale = Math.min(1, 1024 / w), W = Math.round(w * scale), H = Math.round(h * scale)
      const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
      try {
        r.setSize(W, H, false); r.setClearColor(0x000000, 0)
        const scene = new THREE.Scene()
        scene.add(new THREE.HemisphereLight(0xffffff, 0x666666, 1.8)); const sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.position.set(1, 2, 3); scene.add(sun)
        const clay = new THREE.MeshLambertMaterial({ color: 0xd8dce4, transparent: true, opacity: 0.5, depthWrite: false })
        const fig = mannequin(clay, POSES.stand, stance, body)
        const g = new THREE.Group(); g.add(fig.root); scene.add(g); g.updateMatrixWorld(true)
        fig.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.visible = false })
        let outside: Joint[] = [], frame: PictureFrameLite | null = null
        if (look === 'shell' && shell) {
          const gltf = await new GLTFLoader().loadAsync(api.assetUrl(shell))
          const opts = { ...sceneBind(body, stance, points, fig.markers), ...(await shellRigBind(shell, body, points, g)) }   // D231: its version's rig
          const pf = shellPictureFrame(gltf.scene, g, fig.joints.root, opts)
          frame = pf && opts.place?.own_hands === false ? { ...pf, cut: opts.place.cut_m } : null
          const px = bindProxy(gltf.scene, fig.joints, fig.limbs, g, { preset: 'stand', joints: stance }, opts)
          for (const m of px.meshes) { m.material = clay; scene.add(m) }
          const plain = px.meshes.map((m) => new THREE.Mesh(m.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })))
          plain.forEach((m) => m.updateMatrixWorld(true))
          outside = JOINTS.filter((j) => !insideShell(plain, fig.joints[j].getWorldPosition(new THREE.Vector3())))
          const own = (await stanceHands(body, points, guide))?.extra ?? null         // D229: in the reference's stance, the reference's own hands (D234: the guide's fit)
          await handsAt(body, fig, new THREE.MeshLambertMaterial({ color: 0xe8b98a, transparent: true, opacity: 0.85, depthWrite: false }), own, px.stub)   // the hand rig's hands, where scenes draw them
        } else {
          const { mannequinClone } = await import('./motion/mannequins')
          const { root, rig } = await mannequinClone(body.figure ?? 'female', clay)
          const d = makeDetailed(root, rig, fig.joints.root.parent!, fig.joints, fig.limbs, { hands: body.hands, feet: body.feet, head: body.head, sole: body.sole, handRest: body.hand_rest, feetOut: body.feet_out, handShape: (body.hand_shape as HandShapes | null | undefined) ?? null })
          d.follow(fig.joints, null)
        }
        const tl = map.toFig([0, 0]), br = map.toFig([w, h])
        const cam = new THREE.OrthographicCamera(tl[0], br[0], tl[1], br[1], 0.01, 100)
        cam.position.set(0, 0, 10); cam.updateProjectionMatrix()
        r.render(scene, cam)
        const blob: Blob = await new Promise((res) => r.domElement.toBlob((b) => res(b!), 'image/png'))
        if (!live) return
        const url = URL.createObjectURL(blob)
        setState((old) => { if (old.url) URL.revokeObjectURL(old.url); return { url, outside, key, frame } })
      } catch { /* no shell or no starter set: the points alone */ } finally { r.dispose(); r.forceContextLoss() }
    })(), 150)
    return () => { live = false; window.clearTimeout(t) }
  }, [active, key, body, stance, look, shell, map, w, h, points, guide])
  return active && state.key === key ? { url: state.url, outside: state.outside, frame: state.frame } : { url: null, outside: [], frame: null }
}


/** The figure's 18 markers on its front plane, in the reference's stance. */
function figureMarkers(body: Body, stance: Record<string, number[]>): XY[] {
  const fig = mannequin(new THREE.MeshBasicMaterial(), POSES.stand, stance, body)
  const g = new THREE.Group(); g.add(fig.root); g.updateMatrixWorld(true)
  return fig.markers.map((m) => { const p = m.getWorldPosition(new THREE.Vector3()); return [p.x, p.y] as XY })
}

// ------------------------------------------------------------------ the view
export default function SkeletonBench() {
  const p = useStory((s) => s.profile())
  const v = useStory((s) => s.version())
  const u = useUi()
  const rig = useShellRig(p, v), fitted_hands = rig?.own_hands === false, fitted_feet = rig?.own_feet === false   // D300 (3d): the new version shows the fitted ones only where they are switched on
  const [side, setSide] = useState<'front' | 'back'>('front')
  const key = p && v ? `${p.id}/${v.id}` : null
  const fitted = v?.body_points ?? null
  const fit = v?.fit ?? null                                                 // D236: the stance's values
  useEffect(() => {                                                          // another character or version, or a new fit: its points
    // RG3: a new read drops the drags too; D191: the moved ones are those apart from SDPose's — review K113: in the order they were moved
    // while the version stays (a refit's new points), so Mirror copies the side moved last
    const moved = movedOf(fitted as Points | null)
    if (key) setUi({ pts: fitted ? JSON.parse(JSON.stringify(fitted)) : null, forVersion: key, moved: ui.forVersion === key ? orderMoved(ui.moved, moved) : moved, handPts: null, footPts: null })
  }, [key, fitted])
  const handRead = v?.hand_points ?? null, feetRead = v?.feet_points ?? null
  useEffect(() => { setUi({ handPts: null }) }, [handRead])
  useEffect(() => { setUi({ footPts: null }) }, [feetRead])
  const body = useMemo(() => (u.part === 'shell' ? bodyOf(v) : flat(bodyOf(v))), [v, u.part])
  const stance = useMemo(() => stanceOf((u.pts ?? fitted) as never, fit), [u.pts, fitted, fit])
  if (!p || !v) return <div className="story-empty"><div>Pick a character on the left.</div></div>
  const vp = withFit(v.body_points ?? null, v.fit) as Points | null
  const views = ([['shell', say('shell', 'surface'), say("the shell's weights: painted, cut, faces removed", 'how the surface follows the joints: painted, cut, pieces taken away')], ['hand', 'hand', say("the clay hand on the shell's arm, its wrist placed")],
    ['shoe', 'shoe', say("the shoe on the shell's foot, its heel, ball and toe placed")]] as const).filter(([k]) => !plainly() || k === 'shell' || (k === 'hand' ? fitted_hands : fitted_feet))
  const shellView = views.some(([k]) => k === u.shellView) ? u.shellView : 'shell'
  return (
    <div className="skel-bench" data-profile={p.id}>
      <div className="skel-strip">
        {!plainly() && <><b>{p.name}</b><span className="muted">· {v.id} · {u.part === 'shell' ? 'shell' : 'skeleton'}</span></>}{/* D190: the part is switched in the panel */}
        {u.part === 'shell' && views.length > 1 && <span className="segmented" role="group" aria-label={say("the shell's view")} data-testid="shell-view">{/* D230 (SB5): the hand and the shoe moved here */}
          {views.map(([k, label, title]) =>
            <button key={k} type="button" className={shellView === k ? 'active' : ''} aria-pressed={shellView === k} data-view={k} title={title} onClick={() => setUi({ shellView: k })}>{label}</button>)}
        </span>}
        {u.part === 'body' && (!plainly() || v.anim_ref_back_asset_id) && <span className="segmented" role="group" aria-label={say("the reference's side", 'which picture')}>
          {(['front', 'back'] as const).map((k) => <button key={k} type="button" className={side === k ? 'active' : ''} disabled={k === 'back' && !v.anim_ref_back_asset_id} onClick={() => setSide(k)}>{k}</button>)}
        </span>}
        <span className="spacer" />
      </div>
      {u.part === 'shell' ? <div className="skel-panes" data-part="shell">
          {shellView === 'hand' ? <HandOnShell key={`h${p.id}/${v.id}`} v={v} body={body} /> : shellView === 'shoe' ? <ShoeOnShell key={`f${p.id}/${v.id}`} v={v} body={body} />
            : <ShellBench key={`s${p.id}/${v.id}`} p={p} v={v} body={body} />}</div>
        : <div className="skel-panes">
        <RefPane key={`${p.id}/${v.id}`} v={v} body={body} stance={stance} side={side} />
        {!plainly() && <GuidePane body={body} stance={stance} refId={v.anim_ref_asset_id ?? null} points={(u.pts ? withFit(u.pts, v.fit) : vp) as Points | null} shell={v.shell_asset_id ?? null} guide={v.guide ?? null} />}
      </div>}
      {u.part === 'body' && <div className="skel-foot">
        <CommandButton id="cast.skeleton.sdpose" text label={plainly() ? 'Back to the points as read' : undefined} />
        <CommandButton id="cast.skeleton.closer" text label={plainly() ? 'Read the hands closer' : undefined} />
        <CommandButton id="cast.skeleton.mirror" text />
        {!plainly() && <><CommandButton id="cast.skeleton.test" text /><CommandButton id="cast.shell.make" text /></>}
        <span className="spacer" />
        <span className="muted" data-testid="skel-kept">{u.moved.length ? `${u.moved.length} point${u.moved.length === 1 ? '' : 's'} moved by hand` : say('SDPose\'s points', 'the points as read')}{body.locks?.length ? ` · ${body.locks.length} locked` : ''}</span>
        {!plainly() && <ShellState v={v} />}
      </div>}
    </div>
  )
}

/** D139: the shell's state in the foot — made, fused (made from an arms-down picture), or why it waits (the tooltip says the whole). */
function ShellState({ v }: { v: Profile['versions'][number] }) {
  if (shellFromArmsDown(v)) return <span className="hint warn" data-shell="arms-down" title="Made from a reference whose arms touch the body: Pixal3D made them part of it. Draw the reference again in the A-pose (World's animation reference), fit, then make the shell again (D139)">· the shell's arms are fused</span>
  if (v.shell_asset_id) return <span className="muted" data-shell="made">· shell</span>
  const why = shellBlocked(v)
  return why && v.anim_ref_asset_id ? <span className="muted" data-shell="blocked" title={why}>· {v.anim_ref_note === 'arms_close' ? 'the shell needs the A-pose' : 'the shell after the fit'}</span> : null
}

// ------------------------------------------------------------------ the reference
type Group = 'body' | 'hands' | 'feet'
const GROUP_OF: Record<PointKey, Group> = { pose: 'body', hand_left: 'hands', hand_right: 'hands', feet: 'feet' }
function RefPane({ v, body, stance, side }: { v: Profile['versions'][number]; body: Body; stance: Record<string, number[]>; side: 'front' | 'back' }) {
  const u = useUi()
  // viewport check: `c0` — where the press was on screen; under 3 px of travel it is a click, not a drop (a click locked a part, moved a point)
  const [drag, setDrag] = useState<{ kind: 'white' | 'blue'; key: string; k: number; at: XY; c0: XY; cl: XY; moved: boolean; lp?: { rect: DOMRect; perUnit: number } } | null>(null)
  const [hover, setHover] = useState<string | null>(null)                  // D227: the point under the pointer, named
  const [show, setShow] = useState<Record<Group, boolean>>({ body: true, hands: true, feet: true })
  const host = useRef<HTMLDivElement>(null)
  const shell = v.shell_asset_id ?? null
  const [look, setLook] = useState<Look>(shell ? 'shell' : 'figure')
  const [view, setView] = useState<'front' | 'side'>('front')
  const fig = useMemo(() => figureMarkers(body, stance), [body, stance])
  const skel = useMemo(() => figureJoints(body, stance), [body, stance])
  const pts = u.pts
  const id = side === 'back' ? v.anim_ref_back_asset_id : v.anim_ref_asset_id
  const [w, h] = (pts?.canvas?.length === 2 ? pts.canvas : [1280, 720]) as [number, number]
  const map = useMemo(() => (pts && side === 'front' ? pictureMap(pts.pose, fig) : null), [pts, side, fig])
  const over = useOverlay(body, stance, look, shell, view === 'front' ? map : null, w, h, (v.body_points ?? null) as Points | null, v.guide ?? null)
  // the figure fills the pane (the SVG letterboxes it); review K113: cropped to the read (SDPose's points), not to the points as dragged —
  // the picture re-cropped under the pointer after every drop
  const crop = (pts && side === 'front' ? cropOf(readOf((v.body_points ?? null) as Points | null) ?? pts, w, h) ?? [0, 0, w, h] : null) as Box | null
  const { ref: zoomRef, ...zoom } = usePictureZoom(crop ?? [0, 0, w, h], `${v.id}/${side}/${id}`)   // D227: the wheel zooms, a drag on the picture pans
  // FD3 (D228): the tint over each hand — what comes off the shell for the hand rig's hand — following a hand point as it is dragged
  const dragHand = drag?.kind === 'white' && (drag.key === 'hand_left' || drag.key === 'hand_right') ? drag : null
  const folds = useMemo(() => {
    if (!over.frame || !pts) return []
    return (['hand_left', 'hand_right'] as const).map((key) => {
      const hand = ((pts[key] ?? []) as number[][]).map((q, k) => (dragHand?.key === key && dragHand.k === k ? [dragHand.at[0], dragHand.at[1], q[2] ?? 1] : q))
      const f = foldCells(over.frame, hand, 1, 0.07, handSide(pts, key) === 'right' ? [pts.pose[3], pts.pose[4]] : [pts.pose[6], pts.pose[7]])
      const url = f ? foldImage(f) : null
      return f && url ? { key, url, x: f.x, y: f.y, w: f.w * f.step, h: f.h * f.step } : null
    }).filter((f): f is NonNullable<typeof f> => !!f)
  }, [over.frame, pts, dragHand?.key, dragHand?.k, dragHand?.at])
  if (!id) return <div className="skel-pane"><span className="hint">{say("No animation reference yet — Cast's *Make an animation reference*.", side === 'back' ? 'There is no picture from behind.' : 'There is no picture from the front yet.')}</span></div>
  const open = v.state === 'open'                                          // review K113: a final version's points are not dragged (they looked kept)
  const at = (e: React.PointerEvent): XY => zoom.toPic(e.clientX, e.clientY)
  const r = zoom.view[3] / 110                                               // D227: in the view's pixels, so a ring keeps its size on screen
  const small = r * (zoom.zoom >= 3 ? 1 : 0.55)                               // the hands' and feet's: full size once they are zoomed to
  const rows = (key: PointKey) => (pts?.[key] ?? []) as number[][]
  const move = (e: React.PointerEvent<SVGSVGElement>) => { if (zoom.move(e)) return; if (drag) setDrag({ ...drag, at: at(e), cl: [e.clientX, e.clientY], lp: host.current ? { rect: host.current.getBoundingClientRect(), perUnit: zoom.perUnit() } : undefined, moved: drag.moved || Math.hypot(e.clientX - drag.c0[0], e.clientY - drag.c0[1]) > 3 }) }
  const press = (e: React.PointerEvent, d: { kind: 'white' | 'blue'; key: string; k: number }) => {
    if (e.button !== 0 || !open) return
    ;(e.target as Element).setPointerCapture?.(e.pointerId)
    setDrag({ ...d, at: at(e), c0: [e.clientX, e.clientY], cl: [e.clientX, e.clientY], moved: false })
  }
  const named = (name: string) => ({ onPointerEnter: () => setHover(name), onPointerLeave: () => setHover((h0) => (h0 === name ? null : h0)) })
  const P = pts as unknown as Record<string, number[][] | undefined> | null
  const sideOf = { hand_left: handSide(pts, 'hand_left'), hand_right: handSide(pts, 'hand_right') }   // whose hand each list is: its nearer wrist
  const leftHand = sideOf.hand_left === 'left' ? 'hand_left' : 'hand_right', rightHand = leftHand === 'hand_left' ? 'hand_right' : 'hand_left'
  const nameOf = (key: PointKey, k: number) => pointName(key, k, key === 'hand_left' || key === 'hand_right' ? sideOf[key] : undefined)
  const base = crop ?? ([0, 0, w, h] as Box)
  const frames: [string, string, string, Box | null][] = P ? [                   // D227: one click to a part (the character's left and right)
    ['head', 'Head', 'the head', frameAround([0, 14, 15, 16, 17].map((k) => P.pose?.[k]), 0.6, base[3] * 0.1)],
    ['lhand', 'L hand', "the character's left hand (on the picture's right)", frameAround([...(P[leftHand] ?? []), P.pose?.[7]], 0.3, base[3] * 0.06)],
    ['rhand', 'R hand', "the character's right hand (on the picture's left)", frameAround([...(P[rightHand] ?? []), P.pose?.[4]], 0.3, base[3] * 0.06)],
    ['lfoot', 'L foot', "the character's left foot", frameAround([...(P.feet ?? []).slice(0, 3), P.pose?.[13]], 0.45, base[3] * 0.08)],
    ['rfoot', 'R foot', "the character's right foot", frameAround([...(P.feet ?? []).slice(3, 6), P.pose?.[10]], 0.45, base[3] * 0.08)],
  ] : []
  const drop = () => {
    if (!drag || !pts || !drag.moved || !open) { setDrag(null); return }                   // a click: nothing moved, nothing kept or locked
    if (drag.kind === 'white') {
      const next = JSON.parse(JSON.stringify(pts)) as Points
      const list = (next as unknown as Record<string, number[][]>)[drag.key]
      list[drag.k] = [Math.round(drag.at[0] * 10) / 10, Math.round(drag.at[1] * 10) / 10, list[drag.k]?.[2] ?? 1]
      setUi({ pts: next, moved: drag.key === 'pose' ? movedLast(ui.moved, drag.k) : ui.moved })
      if (v.state === 'open' && !fitBlocked(v)) void useStory.getState().refitBody(next as never).then((ok) => {   // D191: fitted and kept as it is let go
        if (!ok) { const was = (v.body_points ?? null) as Points | null; setUi({ pts: was ? JSON.parse(JSON.stringify(was)) : null, moved: movedOf(was) }) } })
    } else if (map) {
      const f = dragFactor(body, fig, drag.k, map.toFig(drag.at))
      if (f) { saveBody(setLocked(body, f.factor, f.value)); useSession.getState().toast(`${f.factor} set to ×${f.value.toFixed(2)} and locked — the fit keeps it`, 'info') }
    }
    setDrag(null)
  }
  const ticks = pts && side === 'front' && show.body ? disagreements(pts.pose, fig) : []
  const toPic = (p: XY): XY => map!.toPic(p)
  const end = (b: Joint | number): XY => toPic(typeof b === 'number' ? skel.markers[b] : skel.joints[b])
  const tools = (
    <div className="tools">
      <span className="segmented" role="group" aria-label="over the picture">
        {(['shell', 'figure', 'none'] as const).map((k) => <button key={k} type="button" className={look === k ? 'active' : ''} disabled={k === 'shell' && !shell}
          title={k === 'shell' ? (shell ? say('the shell in x-ray, the skeleton inside') : say('no shell yet — Make the shell ▶', 'no 3D body yet')) : k === 'figure' ? say('the Detailed figure in x-ray, the skeleton inside', 'the plain figure seen through, the skeleton inside') : 'the points alone'}
          onClick={() => setLook(k)}>{k === 'none' ? 'points' : k === 'shell' ? say('shell') : k}</button>)}
      </span>
      <span className="segmented" role="group" aria-label="the view">
        {(['front', 'side'] as const).map((k) => <button key={k} type="button" className={view === k ? 'active' : ''} onClick={() => setView(k)}
          title={k === 'side' ? 'the figure in 3D from the side, orbited with the mouse' : 'the picture, the figure over it'}>{k}</button>)}
      </span>
    </div>
  )
  if (view === 'side') return (
    <div className="skel-pane ref" aria-label={say('the reference')}>
      <span className="lab" title={say("D183: drag a joint (blue) or a hand's or foot's end (green) to place it on the shell — the shell is bound again from the placed skeleton; right-click a placed one to reset it, Reset puts them all back where the fitted body has them",
        "Drag a joint (blue) or the end of a hand or foot (green) to where it is in the 3D body; the surface follows. A right-click puts one back, Reset all of them.")}>the figure · side</span>
      {tools}
      <FigurePane body={body} stance={stance} shell={shell} look={look} points={withFit(v.body_points ?? null, v.fit) as Points | null} open={v.state === 'open'} guide={v.guide ?? null} />
    </div>
  )
  return (
    <div className="skel-pane ref" aria-label={say('the reference')} onContextMenu={(e) => { e.preventDefault(); showMenu(e, [{ cmd: 'cast.skeleton.sdpose', ...(plainly() ? { label: 'Back to the points as read' } : {}) }, { cmd: 'story.cast.refitBody' }, { cmd: 'cast.skeleton.closer' }, { cmd: 'cast.skeleton.mirror' }, ...(plainly() ? [] : [{ cmd: 'cast.shell.make' }]),
      ...(crop ? [{ sep: true as const }, { label: 'Fit the picture', run: zoom.fit }, ...frames.map(([, , title, b]) => ({ label: `Zoom to ${title.replace(/ \(.*\)$/, '')}`, run: () => { if (b) zoom.frame(b) }, disabled: !b }))] : [])]) }}>
      <span className="lab">{say("the reference · SDPose's points ○ · the figure's ●", "the picture · its points ○ · the figure's ●")}</span>
      {tools}
      <div className="skel-ref" ref={host}>
        {!crop && <img src={api.assetUrl(id)} alt={say('the animation reference')} draggable={false} />}
        {crop && <svg ref={zoomRef} viewBox={zoom.view.join(' ')} data-testid="skel-ref-svg" onPointerDown={zoom.down} onPointerMove={move} onPointerUp={() => { if (!zoom.up()) drop() }} onPointerLeave={drop}>
          <image href={api.assetUrl(id)} x={0} y={0} width={w} height={h}><title>{say('the animation reference')}</title></image>
          {over.url && <image href={over.url} x={0} y={0} width={w} height={h} className="xray" />}
          {look === 'shell' && show.hands && folds.map((f) => <image key={f.key} href={f.url} x={f.x} y={f.y} width={f.w} height={f.h} preserveAspectRatio="none" className="fold" data-fold={f.key}>
            <title>{say("the model's own hand is cut off here — the hand rig's hand is drawn instead", "their own hand is cut off here and the fitted one drawn")}</title></image>)}
          {map && look !== 'none' && BONES.map(([a, b]) => { const p = end(a), q = end(b)
            return <line key={`${a}-${b}`} x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} className="bone" /> })}
          {map && look !== 'none' && JOINTS.map((j) => { const p = toPic(skel.joints[j]), out = over.outside.includes(j), sel = (ROW_JOINTS[u.row as RowKey] ?? []).includes(j)
            return <circle key={j} cx={p[0]} cy={p[1]} r={r * (out ? 0.75 : 0.45)} className={`joint${out ? ' out' : ''}${sel ? ' sel' : ''}`} data-joint={j}
              onClick={() => { if (JOINT_ROW[j]) setUi({ row: JOINT_ROW[j]! }) }}><title>{`${j}${out ? say(' — outside the shell') : ''}: click for its row`}</title></circle> })}
          {ticks.map((t) => <line key={`t${t.k}`} x1={t.at[0]} y1={t.at[1]} x2={t.fig[0]} y2={t.fig[1]} className="tick" />)}
          {show.hands && (['hand_left', 'hand_right'] as const).flatMap((key) => {   // D227: the hands' chains in the Hands view's colours
            const hp = rows(key), pos = (k: number) => (drag?.kind === 'white' && drag.key === key && drag.k === k ? drag.at : hp[k])
            return HAND_EDGES.map(([a, b], e) => (seen(hp[a]) && seen(hp[b])
              ? <line key={`${key}e${e}`} x1={pos(a)[0]} y1={pos(a)[1]} x2={pos(b)[0]} y2={pos(b)[1]} className="hand-edge" style={{ stroke: handEdgeColour(e, HAND_EDGES.length) }} /> : null))
          })}
          {(['pose', 'hand_left', 'hand_right', 'feet'] as const).filter((key) => show[GROUP_OF[key]]).flatMap((key) => rows(key).map((pt, k) => {
            if (!seen(pt)) return null
            const q = drag?.kind === 'white' && drag.key === key && drag.k === k ? drag.at : [pt[0], pt[1]]
            const name = nameOf(key, k)
            return <circle key={`${key}${k}`} cx={q[0]} cy={q[1]} r={key === 'pose' ? r : small} className={`white${key === 'pose' && ui.moved.includes(k) ? ' moved' : ''}`} data-k={k} data-key={key}
              style={key === 'hand_left' || key === 'hand_right' ? { stroke: handPointColour(k, HAND_EDGES) } : undefined} {...named(name)}
              onPointerDown={(e) => press(e, { kind: 'white', key, k })}><title>{`${name} — ${say("SDPose's", 'as read')}${open ? ': drag where it is; the body is fitted and kept when you let go' : ` (${say('a final version')})`}`}</title></circle>
          }))}
          {map && show.body && fig.map((f, k) => { const q = drag?.kind === 'blue' && drag.k === k ? drag.at : map.toPic(f)
            return <circle key={`b${k}`} cx={q[0]} cy={q[1]} r={r * 0.5} className="blue" data-k={k} {...named(`${pointName('pose', k)} · the figure's`)}
              onPointerDown={(e) => press(e, { kind: 'blue', key: 'pose', k })}><title>{`${COCO[k]} — the figure's${open ? ': drag to set the part it ends (locked)' : ` (${say('a final version')})`}`}</title></circle> })}
        </svg>}
        {crop && drag?.moved && <Loupe src={api.assetUrl(id)} w={w} h={h} at={drag.at} anchor={drag.cl} rect={drag.lp?.rect ?? null} perUnit={drag.lp?.perUnit ?? 0} />}
        <div className="skel-hints">{/* D191: over the picture's foot — a line coming or going no longer rescales the picture under a drag */}
          {(drag || hover) && <span className="hint named" data-testid="skel-point">{drag ? nameOf(drag.kind === 'blue' ? 'pose' : drag.key as PointKey, drag.k) : hover}</span>}{/* D227: over the picture — the zoom line keeps its height */}
          {!pts && <span className="hint">{say("Fit the body first: its points come from the reference (Cast's body section).", 'The sizes are read from the picture first: its points come from there.')}</span>}
          {ticks.length > 0 && <span className="hint warn">{ticks.length} point{ticks.length === 1 ? '' : 's'} apart from the figure's</span>}
          {look === 'shell' && over.outside.length > 0 && <span className="hint warn" title={over.outside.join(', ')}>{over.outside.length} joint{over.outside.length === 1 ? '' : 's'} {say('outside the shell')}</span>}
        </div>
      </div>
      {crop && <ZoomBar zoom={zoom.zoom} fit={zoom.fit} testId="skel-zoom">
        {frames.map(([k, label, title, b]) => <button key={k} type="button" disabled={!b} data-frame={k} title={`Zoom to ${title}`} onClick={() => { if (b) zoom.frame(b) }}>{label}</button>)}
        <span className="sep" />
        <span className="segmented" role="group" aria-label="the points shown">
          {(['body', 'hands', 'feet'] as const).map((g) => <button key={g} type="button" className={show[g] ? 'active' : ''} aria-pressed={show[g]} data-group={g}
            title={`${show[g] ? 'Hide' : 'Show'} the ${g === 'body' ? "body's points (SDPose's and the figure's)" : g === 'hands' ? "hands' points" : "feet's points"}`} onClick={() => setShow({ ...show, [g]: !show[g] })}>{g}</button>)}
        </span>
      </ZoomBar>}
    </div>
  )
}

// ------------------------------------------------------------------ the figure from the side (the reference pane's *side*)
/** FD3 (D228): the shell tried in place — its hands and feet bent as a shot bends them, in the bench's own view (no job). */
type Try = 'stance' | 'fist' | 'wave' | 'step'
const TRIES: [Try, string, string][] = [['stance', 'A-pose', 'as it stands: the joints can be dragged'], ['fist', 'fist', 'both hands closed'],
  ['wave', 'wave', 'the left arm raised (the side this view looks at), its hand at rest'], ['step', 'step', 'a step: the hips and knees bent, the back foot pushing off at the ball']]
/** POSES.wave mirrored: the side view looks at the figure's left, where a raised right arm hides behind the body. */
const WAVE_LEFT = { j: { l_shoulder: [0, 0, 150], l_elbow: [0, 0, -35], r_shoulder: [0, 0, -8], head: [0, 15, 0] } as Record<string, [number, number, number]> }
/** The try's pose on the joints (the stance for the A-pose and the fist), the hands' finger turns and the feet's bends. */
function tryOn(t: Try, J: Record<Joint, THREE.Object3D>, stance: Record<string, number[]>): { feet: Record<string, number[]> | null } {
  applyPose(J, t === 'wave' ? WAVE_LEFT : t === 'step' ? POSES.walk : POSES.stand, t === 'stance' || t === 'fist' ? stance : undefined)
  return { feet: t === 'step' ? { l_ball: [30, 0, 0] } : null }
}
const tryHands = (t: Try, d: { handPreset: (side: 'r' | 'l', preset: 'fist') => Record<string, number[]> }) => (t === 'fist' ? { ...d.handPreset('r', 'fist'), ...d.handPreset('l', 'fist') } : null)
function FigurePane({ body, stance, shell, look, points, open, guide }: { body: Body; stance: Record<string, number[]>; shell: string | null; look: Look; points: Points | null; open: boolean; guide: GuideSettings | null }) {
  const host = useRef<HTMLDivElement>(null)
  const openRef = useRef(open); useEffect(() => { openRef.current = open }, [open])   // review K113: a final version's joints are not dragged (they looked kept)
  const [outside, setOutside] = useState<Joint[]>([])                       // the joints the shell's volume does not hold (ringed)
  const [tryPose, setTry] = useState<Try>('stance')                          // FD3 (D228): the shell tried in place
  const tryRef = useRef(tryPose); useEffect(() => { tryRef.current = tryPose }, [tryPose])
  const u = useUi()
  // viewport check: `framed` — the figure the camera was framed on (framed again only for another figure or height, never after an edit: the
  // orbit snapped back to the side after every drop); `pressed` — a press under way (a ball drag or an orbit): the rebuild waits for its end
  const world = useRef<{ r: THREE.WebGLRenderer; scene: THREE.Scene; cam: THREE.PerspectiveCamera; orbit: OrbitControls; content: THREE.Group; balls: Map<Joint, THREE.Mesh>; ends: Map<End, THREE.Mesh>; fig?: Mannequin
    framed?: string; pressed?: boolean; pressAt?: [number, number]; clickOk?: boolean; px?: Proxy | null } | null>(null)
  const glb = useRef<{ id: string; p: Promise<THREE.Object3D> } | null>(null)            // review K61: the shell parsed once, not on every rebuild
  const bodyRef = useRef(body)
  useEffect(() => { bodyRef.current = body }, [body])                       // the body the drag writes over: the latest
  useEffect(() => {                                                          // the viewer, once
    const el = host.current!
    const r = new THREE.WebGLRenderer({ antialias: true })
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    el.appendChild(r.domElement)
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0x1d1e22)
    scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.6)); const key = new THREE.DirectionalLight(0xffffff, 1.4); key.position.set(2, 4, 3); scene.add(key)
    const grid = new THREE.GridHelper(4, 8, 0x555a66, 0x33363d); scene.add(grid)
    const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 50)
    const orbit = new OrbitControls(cam, r.domElement)
    const content = new THREE.Group(); scene.add(content)
    const w: NonNullable<typeof world.current> = { r, scene, cam, orbit, content, balls: new Map<Joint, THREE.Mesh>(), ends: new Map<End, THREE.Mesh>() }
    world.current = w
    let raf = 0
    const loop = () => { raf = requestAnimationFrame(loop); r.render(scene, cam) }
    const fit = () => { const b = el.getBoundingClientRect(); r.setSize(b.width, b.height, false); cam.aspect = b.width / Math.max(1, b.height); cam.updateProjectionMatrix() }
    const ro = new ResizeObserver(fit); ro.observe(el); fit(); loop()
    const click = (e: MouseEvent) => {
      if (!w.clickOk) return                                              // viewport check: the end of a drag or an orbit is no click on a row
      const b = r.domElement.getBoundingClientRect()
      const ray = new THREE.Raycaster(); ray.setFromCamera(new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1), cam)
      const hit = ray.intersectObjects([...w.balls.values()], false)[0]
      const j = hit?.object.userData.joint as Joint | undefined
      if (j && JOINT_ROW[j]) setUi({ row: JOINT_ROW[j]! })
    }
    r.domElement.addEventListener('click', click)
    // D183 (C2c): a joint or an end dragged on the view's plane is placed there — written as its offset from the fitted body, in its
    // parent's frame (body.joint_offsets); the figure is built again from it and the shell bound again
    const ray = new THREE.Raycaster(), plane = new THREE.Plane(), hitAt = new THREE.Vector3()
    let drag: { key: Joint | End; ball: THREE.Mesh; from: THREE.Vector3; start: [number, number]; moved: boolean } | null = null
    const ndc = (e: PointerEvent) => { const b = r.domElement.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1) }
    const press = (e: PointerEvent) => { w.pressed = true; w.pressAt = [e.clientX, e.clientY] }
    const release = (e: PointerEvent) => { w.pressed = false; w.clickOk = !!w.pressAt && Math.hypot(e.clientX - w.pressAt[0], e.clientY - w.pressAt[1]) < 3 }
    r.domElement.addEventListener('pointerdown', press, { capture: true }); window.addEventListener('pointerup', release, { capture: true })
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || !openRef.current || tryRef.current !== 'stance') return   // FD3: a joint is placed in the A-pose only
      ray.setFromCamera(ndc(e), cam)
      const hit = ray.intersectObjects([...w.balls.values(), ...w.ends.values()], false)[0]
      const key = (hit?.object.userData.joint ?? hit?.object.userData.end) as Joint | End | undefined
      if (!hit || !key || key === 'root') return
      drag = { key, ball: hit.object as THREE.Mesh, from: hit.object.position.clone(), start: [e.clientX, e.clientY], moved: false }
      plane.setFromNormalAndCoplanarPoint(cam.getWorldDirection(new THREE.Vector3()), hit.object.position)
      orbit.enabled = false
      r.domElement.setPointerCapture(e.pointerId)
    }
    const move = (e: PointerEvent) => {
      if (!drag) return
      if (!drag.moved && Math.hypot(e.clientX - drag.start[0], e.clientY - drag.start[1]) < 3) return
      drag.moved = true
      ray.setFromCamera(ndc(e), cam)
      if (ray.ray.intersectPlane(plane, hitAt)) drag.ball.position.copy(hitAt)
    }
    const up = (e: PointerEvent) => {
      if (!drag) return
      const d = drag; drag = null; orbit.enabled = true
      if (r.domElement.hasPointerCapture(e.pointerId)) r.domElement.releasePointerCapture(e.pointerId)
      const fig = w.fig
      if (!d.moved || !fig) return
      const parent = ((JOINTS as readonly string[]).includes(d.key) ? fig.joints[d.key as Joint] : endObject(fig, d.key as End)).parent
      if (!parent) return
      parent.updateMatrixWorld(true)
      const delta = parent.worldToLocal(d.ball.position.clone()).sub(parent.worldToLocal(d.from.clone()))
      const b = bodyRef.current, was = b.joint_offsets?.[d.key] ?? [0, 0, 0]
      const next = [was[0] + delta.x, was[1] + delta.y, was[2] + delta.z].map((x) => Math.max(-0.6, Math.min(0.6, +x.toFixed(4))))
      saveBody({ ...b, joint_offsets: { ...(b.joint_offsets ?? {}), [d.key]: next } })
    }
    // review K113 (D183: Reset clears one or all): a right-click on a placed joint or end — not the end of a right-drag pan — resets it
    const menu = (e: MouseEvent) => {
      e.preventDefault()
      if (!w.clickOk || !openRef.current) return
      ray.setFromCamera(ndc(e as PointerEvent), cam)
      const hit = ray.intersectObjects([...w.balls.values(), ...w.ends.values()], false)[0]
      const key = (hit?.object.userData.joint ?? hit?.object.userData.end) as Joint | End | undefined
      const b = bodyRef.current
      if (!key || !b.joint_offsets?.[key]) return
      showMenu(e, [{ label: `Reset ${key.replace(/_/g, ' ')}`, run: () => saveBody(resetPlaced(bodyRef.current, key)) },
        { label: 'Reset all placed', run: () => saveBody(resetPlaced(bodyRef.current, null)) }])
    }
    r.domElement.addEventListener('contextmenu', menu)
    r.domElement.addEventListener('pointerdown', down); r.domElement.addEventListener('pointermove', move); r.domElement.addEventListener('pointerup', up)
    return () => { cancelAnimationFrame(raf); ro.disconnect(); r.domElement.removeEventListener('click', click); r.domElement.removeEventListener('contextmenu', menu); r.domElement.removeEventListener('pointerdown', press, { capture: true }); window.removeEventListener('pointerup', release, { capture: true }); r.domElement.removeEventListener('pointerdown', down); r.domElement.removeEventListener('pointermove', move); r.domElement.removeEventListener('pointerup', up)
      w.px?.dispose(); clearContent(w.content); orbit.dispose(); r.dispose(); r.forceContextLoss(); r.domElement.remove(); world.current = null }   // review K61 (V82): the GL context goes now
  }, [])
  useEffect(() => {                                                          // the figure, whenever the body, the stance or the look change
    const w = world.current
    if (!w) return
    let live = true
    let t = 0
    const build = () => {
      if (w.pressed) { t = window.setTimeout(build, 150); return }        // viewport check: never rebuilt under a drag (a ball detached mid-drag saved a wild offset)
      // review K61: everything the last build made freed — the balls and lines, the mannequin, the Detailed clone, the shell's meshes (only the
      // balls and lines were, and the views grew GPU buffers while a slider was dragged)
      w.px?.dispose(); w.px = null
      clearContent(w.content); w.balls.clear(); w.ends.clear()
      const clay = new THREE.MeshLambertMaterial({ color: 0xb4b4b8 })
      const fig = mannequin(clay, POSES.stand, stance, body)
      w.fig = fig
      const g = new THREE.Group(); g.add(fig.root); w.content.add(g); g.updateMatrixWorld(true)
      const H = body.height_m
      const placed = body.joint_offsets ?? {}
      // the skeleton: a ball per joint, a line along each part; D183: the ends too, a placed one a little larger and warmer
      const pts: THREE.Vector3[] = []
      for (const j of JOINTS) {
        const at = fig.joints[j].getWorldPosition(new THREE.Vector3())
        const on = (ROW_JOINTS[ui.row as RowKey] ?? []).includes(j)
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.022 * H / 1.75, 12, 8), new THREE.MeshBasicMaterial({ color: on ? 0xf0a030 : placed[j] ? 0xe8c46a : 0x2f9be8, depthTest: false }))
        if (placed[j]) ball.scale.setScalar(1.25)
        ball.position.copy(at); ball.renderOrder = 3; ball.userData.joint = j; ball.userData.owned = true; w.content.add(ball); w.balls.set(j, ball)
      }
      for (const k of ENDS) {
        const at = endObject(fig, k).getWorldPosition(new THREE.Vector3())
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.016 * H / 1.75, 10, 8), new THREE.MeshBasicMaterial({ color: placed[k] ? 0xe8c46a : 0x8fd3a8, depthTest: false }))
        if (placed[k]) ball.scale.setScalar(1.25)
        ball.position.copy(at); ball.renderOrder = 3; ball.userData.end = k; ball.userData.owned = true; w.content.add(ball); w.ends.set(k, ball)
      }
      ;(window as unknown as { __loom2SkeletonBench?: unknown }).__loom2SkeletonBench = { screen: (key: string): [number, number] | null => {   // the driver's: a ball's place on the page
        const o = w.balls.get(key as Joint) ?? w.ends.get(key as End)
        if (!o) return null
        const b = w.r.domElement.getBoundingClientRect(), p = o.position.clone().project(w.cam)
        return [b.left + ((p.x + 1) / 2) * b.width, b.top + ((1 - p.y) / 2) * b.height] } }
      const link = (a: Joint, b: Joint | THREE.Object3D) => pts.push(fig.joints[a].getWorldPosition(new THREE.Vector3()), b instanceof THREE.Object3D ? b.getWorldPosition(new THREE.Vector3()) : fig.joints[b].getWorldPosition(new THREE.Vector3()))
      link('root', 'spine'); link('spine', 'neck'); link('neck', 'head'); link('spine', 'r_shoulder'); link('spine', 'l_shoulder'); link('r_shoulder', 'r_elbow'); link('l_shoulder', 'l_elbow')
      link('r_elbow', fig.markers[4]); link('l_elbow', fig.markers[7]); link('root', 'r_hip'); link('root', 'l_hip'); link('r_hip', 'r_knee'); link('l_hip', 'l_knee'); link('r_knee', fig.markers[10]); link('l_knee', fig.markers[13])
      const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x2f9be8, depthTest: false })); lines.renderOrder = 2; lines.userData.owned = true; w.content.add(lines)
      fig.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.visible = false })                     // the Simple boxes: the Detailed figure or the shell instead
      const trying = tryPose !== 'stance'
      if (trying) { lines.visible = false; for (const b of [...w.balls.values(), ...w.ends.values()]) b.visible = false }   // FD3: no joint placed while a try is shown
      if (look === 'none') setOutside([])
      else if (look === 'shell' && shell) {
        void loadOnce(glb, shell, (id) => new GLTFLoader().loadAsync(api.assetUrl(id)).then((gltf) => gltf.scene)).then(async (model) => {
          const rig = await shellRigBind(shell, body, points, g)              // D231: its version's rig
          if (!live) return
          const px = bindProxy(model, fig.joints, fig.limbs, g, { preset: 'stand', joints: stance }, { ...sceneBind(body, stance, points, fig.markers), ...rig })   // FD3: as a scene binds it; it reads the model, never changes it
          w.px = px
          for (const m of px.meshes) { const mat = m.material as THREE.MeshLambertMaterial; mat.transparent = true; mat.opacity = 0.42; mat.depthWrite = false; w.content.add(m) }
          if (trying) setOutside([])
          else {
            const plain = px.meshes.map((m) => new THREE.Mesh(m.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })))
            plain.forEach((m) => m.updateMatrixWorld(true))
            const out = [...w.balls].filter(([, ball]) => !insideShell(plain, ball.position)).map(([j]) => j)
            plain.forEach((m) => (m.material as THREE.Material).dispose())
            for (const j of out) { const ball = w.balls.get(j)!; (ball.material as THREE.MeshBasicMaterial).color.set(0xe5484d); ball.scale.setScalar(1.6) }
            setOutside(out)
          }
          const { feet } = tryOn(tryPose, fig.joints, stance); g.updateMatrixWorld(true)   // FD3: the try on the bound shell (its bones are the joints)
          if (feet) px.feet(feet)
          const handMat = new THREE.MeshLambertMaterial({ color: 0xe8b98a })                 // the hand rig's hands, where scenes draw them
          const d = await handsAt(body, fig, handMat, null, px.stub)
          const own = tryPose === 'stance' ? (await stanceHands(body, points, guide))?.extra ?? null : null   // D229: the A-pose with the reference's own hands
          if (!live) return
          d.follow(fig.joints, own ?? tryHands(tryPose, d))
        }).catch(() => undefined)
      } else {
        setOutside([])
        void import('./motion/mannequins').then((m) => m.mannequinClone(body.figure ?? 'female', clay)).then(({ root, rig }) => {
          if (!live) return
          const d = makeDetailed(root, rig, fig.joints.root.parent!, fig.joints, fig.limbs, { hands: body.hands, feet: body.feet, head: body.head, sole: body.sole, handRest: body.hand_rest, feetOut: body.feet_out, handShape: (body.hand_shape as HandShapes | null | undefined) ?? null })
          tryOn(tryPose, fig.joints, stance); fig.joints.root.parent!.updateMatrixWorld(true)
          d.follow(fig.joints, tryHands(tryPose, d))
          d.object.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { (m.material as THREE.MeshLambertMaterial).transparent = true; (m.material as THREE.MeshLambertMaterial).opacity = 0.55 } })
        }).catch(() => { fig.root.traverse((o) => { if ((o as THREE.Mesh).isMesh && !o.userData.joint) o.visible = true }) })   // no starter set: the boxes
      }
      const framing = `${H}:${body.figure ?? ''}`
      if (w.framed !== framing) {                                         // viewport check: framed once per figure — an edit keeps the author's orbit
        w.framed = framing
        const half = THREE.MathUtils.degToRad(w.cam.fov / 2), halfW = Math.atan(Math.tan(half) * w.cam.aspect)
        const d = Math.max((0.6 * H) / Math.tan(half), (0.56 * H) / Math.tan(halfW))   // the figure whole, arms out, in a narrow pane too
        w.cam.position.set(d, H * 0.5, 0)                                   // from the side: the depth the picture cannot show
        w.orbit.target.set(0, H * 0.5, 0); w.orbit.update()
      }
    }
    t = window.setTimeout(build, 120)
    return () => { live = false; window.clearTimeout(t) }
  }, [body, stance, shell, look, u.row, points, tryPose, guide])
  return (
    <>
      <div ref={host} className="skel-3d" />
      <div className="skel-motions" role="group" aria-label={say('try the shell', 'bend it')} data-testid="skel-try">{/* FD3 (D228): the shell tried in place */}
        {TRIES.map(([k, label, title]) => <button key={k} type="button" className={tryPose === k ? 'active' : ''} aria-pressed={tryPose === k} data-try={k} title={title} onClick={() => setTry(k)}>{label}</button>)}
      </div>
      {look === 'shell' && outside.length > 0 && <span className="hint warn" title={outside.join(', ')}>{outside.length} joint{outside.length === 1 ? '' : 's'} {say('outside the shell')}</span>}
      {placedCount(body) > 0 && <span className="hint" data-testid="placed-joints">{placedCount(body)} placed by hand · <button type="button" className="quiet" disabled={!open} title="The joints and ends back where the fitted body puts them (right-click one on the figure to reset it alone)" onClick={() => saveBody(resetPlaced(body, null))}>Reset</button></span>}
    </>
  )
}

/** D183: the wrist and ankle markers a hand can place (builders.mannequin's marker order). */
const END_MARKER: Record<End, number> = { r_wrist: 4, l_wrist: 7, r_ankle: 10, l_ankle: 13 }
const endObject = (fig: Mannequin, k: End): THREE.Object3D => fig.markers[END_MARKER[k]]

// ------------------------------------------------------------------ the guide
function GuidePane({ body, stance, refId, points, shell, guide }: { body: Body; stance: Record<string, number[]>; refId: string | null; points: Points | null; shell: string | null; guide: GuideSettings | null }) {
  const [motion, setMotion] = useState<Motion>('stance')
  const [ghost, setGhost] = useState(true)
  const [frames, setFrames] = useState<{ urls: string[]; kp: number[][] | null } | null>(null)
  const [i, setI] = useState(0)
  useEffect(() => {
    let live = true
    const t = window.setTimeout(() => {
      void (async () => {
        const [w, h] = [360, 540]
        let blobs: Blob[] = [], kp: number[][] | null = null
        if (motion === 'turn') {
          const { renderTurn } = await import('./turnTest')
          blobs = (await renderTurn(body, 24, 12, w, h, undefined, points as never, shell, guide)).blobs
        } else {
          const { StageEngine } = await import('./engine')
          const { GUIDE_LENS_MM } = await import('./turnTest')                  // D229: a long lens, as the A-pose picture is
          const lens = guide?.lens_mm ?? GUIDE_LENS_MM                                   // D234: the guide's rack
          const H = body.height_m, vfov = 2 * Math.atan((36 / (w / h)) / 2 / lens), dist = H / (0.7 * 2 * Math.tan(vfov / 2))
          const cam: StageCamera = { id: 'cam', name: 'Guide', pos: [0, H * 0.55, dist], target: [0, H * 0.5, 0], roll: 0, focal_mm: lens, sensor_mm: 36 }
          const joints = motion === 'stance' ? stance : (POSES[motion].j as Record<string, number[]>)
          const extra = motion === 'stance' ? ((await stanceHands(body, points, guide))?.extra ?? {}) : {}   // D229: the reference's own hands in its stance
          const fig = { id: 'fig', kind: 'mannequin', name: 'figure', preset: 'adult', asset_id: null, transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, parent: null, parent_joint: null,
            locked: false, visible: true, colour_id: 1, pose: { preset: motion === 'stance' ? 'stand' : motion, joints, extra }, billboard: false, profile_id: null, version: null, body: body as never,
            detail: body.figure ?? 'female', path: null, shadow_proxy: shell, light: null, lens_deg: null, plate_asset_id: null, floor_y: null, plate_camera_id: null, level: null, things: [], things_document_id: null, height_m: null, place_set: null, view_layer: null, scatter: null, repeat: null, surfaces: {}, paint: null, paint_words: {}, pieces: [], curves: null, pieces_out: false, piece_of: null, ground: null, sky: null } as unknown as StageObject
          const doc = { schema_version: 3, id: 'guide', name: 'guide', size: { w, h, fps: 12 }, objects: [fig], cameras: [cam], active_camera: 'cam', keyframes: { camera: {}, objects: {} },
            range: { start: 0, end: 0 }, passes: [], group_id: null, revision: 0, created_at: '', updated_at: '' } as unknown as StageDoc
          const e = new StageEngine(document.createElement('canvas'), { onPick: () => undefined, onTransformed: () => undefined, onPosed: () => undefined })
          try { e.sync(doc); const r = await e.renderSequence([{ cam, doc }], w, h, 'pose', doc); blobs = r.blobs; kp = (r.keypoints[0]?.[0] ?? null) as number[][] | null } finally { e.dispose() }
        }
        if (!live) return
        setFrames((old) => { old?.urls.forEach((x) => URL.revokeObjectURL(x)); return { urls: blobs.map((b) => URL.createObjectURL(b)), kp } }); setI(0)
      })()
    }, 250)
    return () => { live = false; window.clearTimeout(t) }
  }, [body, stance, motion, points, shell, guide])
  useEffect(() => { if (motion !== 'turn' || !frames || frames.urls.length < 2) return; const t = window.setInterval(() => setI((n) => (n + 1) % frames.urls.length), 1000 / 12); return () => window.clearInterval(t) }, [motion, frames])
  // the reference under the stance's frame: its nose and ankles onto the guide's
  const under = useMemo(() => {
    const kp = frames?.kp, pose = points?.pose
    if (!ghost || motion !== 'stance' || !kp || !pose || !seen(pose[0]) || !seen(pose[10]) || !seen(pose[13]) || !refId) return null
    const aG = [(kp[10][0] + kp[13][0]) / 2, (kp[10][1] + kp[13][1]) / 2], aP = [(pose[10][0] + pose[13][0]) / 2, (pose[10][1] + pose[13][1]) / 2]
    const s = Math.hypot(kp[0][0] - aG[0], kp[0][1] - aG[1]) / Math.max(1e-6, Math.hypot(pose[0][0] - aP[0], pose[0][1] - aP[1]))
    const [cw, ch] = (points?.canvas ?? [1280, 720]) as number[]
    return { left: aG[0] - aP[0] * s, top: aG[1] - aP[1] * s, width: cw * s, height: ch * s }
  }, [frames, points, ghost, motion, refId])
  return (
    <div className="skel-pane guide" aria-label="the guide">
      <span className="lab">the guide · what Wan Animate gets</span>
      <div className="skel-guide">
        <div className="frame" style={{ aspectRatio: '360 / 540' }}>
          {under && <img className="under" src={api.assetUrl(refId!)} alt="" style={{ left: `${(under.left / 360) * 100}%`, top: `${(under.top / 540) * 100}%`, width: `${(under.width / 360) * 100}%`, height: `${(under.height / 540) * 100}%` }} />}
          {frames?.urls[i] && <img className="pose" src={frames.urls[i]} alt="the pose guide" />}
        </div>
      </div>
      <div className="skel-motions" role="group" aria-label="the motion">
        {MOTIONS.map((m) => <button key={m} type="button" className={motion === m ? 'active' : ''} onClick={() => setMotion(m)}>{m === 'stance' ? 'A-pose' : m}</button>)}
        <button type="button" className={ghost ? 'active' : ''} aria-pressed={ghost} disabled={motion !== 'stance'} onClick={() => setGhost(!ghost)} title="The reference under the A-pose's frame">onion skin</button>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ the parts (the Inspector)


export function SkeletonParts() {
  const p = useStory((s) => s.profile())
  const v = useStory((s) => s.version())
  const profiles = useStory((s) => s.profiles)
  const u = useUi()
  const [busy, setBusy] = useState(false)
  const refPage = useStory((s) => s.refPage)
  const rig = useShellRig(p, v)
  if (!p || !v) return null
  const fitted = { hands: !plainly() || rig?.own_hands === false, feet: !plainly() || rig?.own_feet === false }
  if (u.part === 'shell' && u.shellView === 'hand' && fitted.hands) return <div className="story-insp skel-parts"><h4>{p.name}'s hands</h4><HandParts v={v} /></div>        // RG3 → D230: beside the hand on the shell
  if (u.part === 'shell' && u.shellView === 'shoe' && fitted.feet) return <div className="story-insp skel-parts"><h4>{p.name}'s feet</h4><FeetParts v={v} /></div>
  if (u.part === 'shell') return <div className="story-insp skel-parts"><h4>{say(`${p.name}'s shell`, 'How the surface follows')} <Help text={say("The clay shell is bound to the skeleton by a weight per joint at every point of its surface. The Shell bench shows a joint's weight, bends the shell to check it and paints it by hand; Remove faces takes a web away. Everything is kept per version and used by every scene.")} /></h4>
    <div className="hint">{v.shell_asset_id ? say('the tools are on the bench', 'The tools are over the view.') : say('no shell yet')}</div>
    <div className="rig-sec"><ShellWeightsRack p={p} v={v} /></div></div>
  const b = flat(bodyOf(v))
  const open = v.state === 'open'
  const set = (patch: Partial<Body>) => { if (open) saveBody({ ...b, ...patch }) }
  const first = ROWS.find((r) => outside(b, r))
  const groups = [...new Set(ROWS.map((r) => r.group))]
  const others = profiles.filter((x) => x.cls === 'character' && x.id !== p.id && x.versions.some((y) => y.body))
  const fromPicture = async (assetId: string) => {                         // D140: a picture of the character's — the fitting picture's hands are always open
    setBusy(true)
    try {
      const r = await handFromPicture(b, await readPicture(assetId))
      if (r) set({ hand_rest: { ...b.hand_rest, preset: r.preset, curl: r.curl } })
      else useSession.getState().toast('No hands found in that picture — pick one that shows them', 'info')
    } finally { setBusy(false) }
  }
  const pictures = Object.values(refPage?.assets ?? {}).sort((x, y) => (x.id === v.hero_asset_id ? -1 : y.id === v.hero_asset_id ? 1 : x.created_at < y.created_at ? -1 : 1))
  const pictureMenu = (e: React.MouseEvent) => showMenu(e, pictures.length
    ? pictures.slice(0, 20).map((a) => { const c = cellOf(a); return { label: a.id === v.hero_asset_id ? say('the hero', 'the first one') : c ? `${c.shot} · ${c.angle}` : `${say('a reference', 'a picture')} (${a.created_at.slice(0, 10)})`, run: () => void fromPicture(a.id) } })
    : [{ label: say('no pictures in the reference set yet', 'no pictures yet'), disabled: true, run: () => undefined }])
  return (
    <div className="story-insp skel-parts">
      <h4>{say(`${p.name}'s skeleton`, 'Joints')} <Help text={say("Each part as a length at the figure's height, the factor of the default adult in its tooltip. The grey band is an adult's range: outside it the row turns amber — a child or a creature is yours to decide. A lock keeps a part through the fit (a point moved on the reference fits the body again); unlocked, the fit takes it back at once.")} /></h4>
      <div className="kv">
        <span>height</span><span className="mono">{b.height_m.toFixed(2)} m</span>
        <span>figure</span><span className="segmented" role="group" aria-label="figure">{(['female', 'male'] as const).map((k) => <button key={k} type="button" disabled={!open} className={b.figure === k ? 'active' : ''} onClick={() => set({ figure: k })}
          aria-label={`${k} figure`} title={`A ${k === 'female' ? 'woman' : 'man'}'s figure: the mannequin the skeleton is drawn on`}>{k === 'female' ? '♀' : '♂'}</button>)}</span>
        <span>kind</span><HumanoidSwitch b={b} open={open} set={set} />
      </div>
      {groups.map((g) => (
        <div key={g} className="skel-group">
          <div className="grp">{g}</div>
          {ROWS.filter((r) => r.group === g).map((r) => {
            const val = Number(b[r.factor] ?? defaultOf(r.factor)), [lo, hi] = rangeOf(b, r.factor as string), locked = (b.locks ?? []).includes(r.factor as string)
            const pct = (x: number) => `${((x - lo) / (hi - lo)) * 100}%`
            return (
              <div key={r.key} className={`skel-row${outside(b, r) ? ' amber' : ''}${u.row === r.key ? ' sel' : ''}`} data-row={r.key} onClick={() => setUi({ row: r.key })}
                onContextMenu={(e) => { e.preventDefault(); if (open) saveBody({ ...unlock(b, r.factor), [r.factor]: defaultOf(r.factor) }) }} title={`×${val.toFixed(3)} · right-click: back to the adult's (unlocked)`}>
                <span>{r.label}</span>
                <input type="range" min={lo} max={hi} step={0.005} value={val} disabled={!open} aria-label={r.label}
                  style={{ ['--band-lo' as string]: pct(r.band[0]), ['--band-hi' as string]: pct(r.band[1]) }}
                  onChange={(e) => saveBody(setLocked(b, r.factor, Number(e.target.value)))} />
                <span className="mono">{lengthCm(b, r.key).toFixed(1)} cm</span>
                <button type="button" className="quiet lock" aria-pressed={locked} disabled={!open} title={locked ? 'Locked: the fit leaves it — click to let the fit set it' : 'The fit sets it — click to keep it as it is'}
                  onClick={(e) => { e.stopPropagation(); if (!locked) { saveBody(setLocked(b, r.factor, val)); return }
                    saveBody(unlock(b, r.factor))                                      // D191: unlocked, the fit takes it back at once
                    const pts = bench.points() ?? (v.body_points as Points | null); if (pts && !fitBlocked(v)) void useStory.getState().refitBody(pts as never) }}>{locked ? <Lock size={12} /> : <LockOpen size={12} />}</button>
              </div>
            )
          })}
        </div>
      ))}
      <div className="skel-group">
        <div className="grp">Carriage</div>
        {([['head_forward', 'head forward', -30, 40, '°'], ['shoulder_drop', 'shoulder drop', 0, 3, '×'], ['feet_out', 'feet turned out', -20, 45, '°']] as const).map(([k, label, lo, hi, unit]) => (
          <div key={k} className="skel-row" data-row={k}><span>{label}</span>
            <input type="range" min={lo} max={hi} step={unit === '×' ? 0.05 : 1} value={Number(b[k] ?? (k === 'shoulder_drop' ? 1 : 0))} disabled={!open} aria-label={label} onChange={(e) => set({ [k]: Number(e.target.value) } as Partial<Body>)} />
            <span className="mono">{unit === '×' ? `×${Number(b[k] ?? 1).toFixed(2)}` : `${Math.round(Number(b[k] ?? 0))}°`}</span><span /></div>))}
      </div>
      <div className="skel-group">
        <div className="grp">Hands at rest <Help text={say("How the hands are held where a pose turns no finger — every figure of this character starts from it. From a picture reads one of the reference set's pictures — pick one that shows the hands (the animation reference's are always open and spread) — and picks the preset and curl nearest them.")} /></div>
        <div className="hands">
          <button type="button" className="quiet" disabled={!open || busy} onClick={pictureMenu} title="read the hands of one of the character's pictures (SDPose, a short job)">{busy ? 'reading the hands…' : 'From a picture ▾'}</button>
          {HAND_PRESETS.map((h) => <button key={h} type="button" disabled={!open} className={b.hand_rest.preset === h ? 'active' : ''} onClick={() => set({ hand_rest: { ...b.hand_rest, preset: h } })}>{h}</button>)}
        </div>
        {([['curl', 0, 1.6, 0.05, '×'], ['spread', -10, 30, 1, '°'], ['thumb', -30, 40, 1, '°']] as const).map(([k, lo, hi, step, unit]) => (
          <div key={k} className="skel-row"><span>{k}</span>
            <input type="range" min={lo} max={hi} step={step} value={b.hand_rest[k]} disabled={!open} aria-label={`the hand's ${k}`} onChange={(e) => set({ hand_rest: { ...b.hand_rest, [k]: Number(e.target.value) } })} />
            <span className="mono">{unit === '×' ? `×${b.hand_rest[k].toFixed(2)}` : `${Math.round(b.hand_rest[k])}°`}</span><span /></div>))}
      </div>
      {fitted.hands && <HandParts v={v} />}{/* D230 (SB5): the hand's and the foot's numbers beside the body's */}
      {fitted.feet && <FeetParts v={v} />}
      {!plainly() && <><div className="rig-sec"><MotionRack b={b} open={open} set={set} /></div>{/* D236: the figure in scenes */}
      <div className="skel-group" data-group="poses">
        <div className="grp">Poses <Help text={`${p.name}'s own poses, fitted to this body in Animate › Clay: Pose the figure, pin what must stay, then Save for ${p.name}… One named as a starter pose (crouch, sit …) stands in for it on ${p.name}'s figures.`} /></div>
        {Object.keys(v.poses ?? {}).length ? Object.entries(v.poses).map(([n, x]) => {
          const pinned = Object.keys(x.pins ?? {}).length
          return (
            <div key={n} className="skel-row" data-pose={n}><span>{n}</span>
              <span className="hint">{POSE_NAMES.includes(n) ? 'its starter pose' : `from ${x.preset ?? 'stand'}`}{pinned ? ` · ${pinned} pinned` : ''}</span><span />
              <button type="button" className="quiet danger" title={`Delete ${p.name}'s "${n}"`}
                onClick={() => void askConfirm({ title: `Delete ${p.name}'s "${n}"?`, okLabel: 'Delete', danger: true }).then((ok) => { if (ok) void useStory.getState().deleteCharacterPose(p.id, v.id, n) })}><Trash2 size={12} /></button>
            </div>)
        }) : <div className="hint">none yet</div>}
      </div></>}
      {b.humanoid ? <div className="skel-status" data-status="humanoid">a humanoid — no adult's ranges</div>
        : first ? <div className="skel-status warn">{first.label} {Number(b[first.factor]) > first.band[1] ? 'long' : 'short'} for an adult — check its points</div> : <div className="skel-status">every part in an adult's range</div>}
      {others.length > 0 && open && <div className="kv"><span>copy from</span>
        <select aria-label="copy the skeleton from" value="" onChange={(e) => { const o = others.find((x) => x.id === e.target.value); const ob = o?.versions.find((y) => y.id === o.current)?.body
          if (ob) set({ ...Object.fromEntries((['head', 'neck', 'torso', 'shoulders', 'hips', 'arms', 'elbow', 'legs', 'knee', 'hands', 'feet', 'head_forward', 'shoulder_drop', 'feet_out'] as const).map((k) => [k, (ob as Body)[k]])), hand_rest: { ...b.hand_rest, ...(ob as Body).hand_rest } } as Partial<Body>) }}>
          <option value="">another character…</option>{others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></div>}
    </div>
  )
}
