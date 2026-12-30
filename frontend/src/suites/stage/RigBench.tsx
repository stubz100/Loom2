// RG3 (D187 R4, D188 F4; proto01_rig 00) → D230 (proto01_rig 02 §5, SB5): the rigging screen's hand and shoe, now the Shell bench's Hand and
// Shoe views (the hand and feet pictures retired):
//   the clay hand      the character's own hand built on its bones (clayHand.ts), on the shell's arm, its wrist dragged, the guide's 21 points
//                      on it, tried with the presets.
//   the shoe           the shell's foot from the side, the rig's heel, ball and toe on it: dragged onto the shoe they place it by hand (F4) —
//                      the shoe is then rigged whatever the shell's geometry (a robe, a trouser hem); tried bent at the ankle and the ball.
// The Inspector's parts (beside the body's): the count, the claws, each finger (Q4, Q5); the stiff sole (D189) and the foot's numbers.
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../../api/client'
import type { Profile } from '../../api/types'
import { CommandButton } from '../../frame/CommandButton'
import { showMenu } from '../../frame/ContextMenu'
import { plainly, say } from '../../frame/say'
import { Help } from '../../frame/Help'
import { useStory } from '../story/storyStore'
import { resetPlaced, type Body, type End } from './body'
import { mannequin, POSES, type Mannequin } from './builders'
import { FINGERS, HIDDEN, type HandShapes } from './clayHand'
import { HAND_PRESETS, makeDetailed, type HandPreset } from './detailed'
import { HAND_EDGES } from './passes'
import { withFit, bentFoot, bindProxy, FOOT_REACH, sceneBind, stanceOf, type FootShapes, type Proxy } from './proxy'
import { clearContent, loadOnce } from './gpu'
import { footOf, handOf, linked, moveAnkle, placeOffset, setClaw, setCount, setFinger, setFoot, type Side } from './rigEdit'
import { setUi, useUi } from './benchState'
import { shellRigBind } from './shellRig'

type Version = Profile['versions'][number]
const saveBody = (b: Body) => useStory.getState().setSheet({ body: b as never })
const handsOf = (b: Body) => (b.hand_shape as HandShapes | null | undefined) ?? null
const feetOf = (b: Body) => (b.foot_shape as FootShapes | null | undefined) ?? null
/** D230 (SB5): the clay hand on the shell's arm — the Shell bench's Hand view (the Hands view's 3D pane; the hand picture retired): the hand
 *  tried in its presets, either side, its wrist dragged where the hand should join the arm. */
export function HandOnShell({ v, body }: { v: Version; body: Body }) {
  const u = useUi()
  const shape = handsOf(body)
  return (
    <div className="skel-pane guide" aria-label="the clay hand" data-testid="rig-clay-hand">
      <span className="lab">{`${shape ? 'the clay hand' : 'the mannequin\'s hand'}${v.shell_asset_id ? say(' on the shell\'s arm · the wrist ●', ' on the arm of the 3D body · the wrist ●') : ''} · the guide's points`}</span>
      <ClayHandView body={body} side={u.side} preset={u.preset as HandPreset} shell={v.shell_asset_id ?? null} open={v.state === 'open'} />
      <div className="skel-motions" role="group" aria-label={say('the hand to try', 'the hand to look at')}>
        {HAND_PRESETS.map((p) => <button key={p} type="button" className={u.preset === p ? 'active' : ''} onClick={() => setUi({ preset: p })}>{p}</button>)}
        <span className="sep" />
        {(['r', 'l'] as const).map((s) => <button key={s} type="button" className={u.side === s ? 'active' : ''} onClick={() => setUi({ side: s })} title={s === 'r' ? 'the right hand' : 'the left hand'}>{s === 'r' ? 'right' : 'left'}</button>)}
      </div>
    </div>
  )
}

/** The character's hand in 3D: the Detailed figure in its reference's stance, its own clay hand (or the mannequin's without a shape), the
 *  guide's 21 points and their chains, from the palm; orbited with the mouse. FD3 (D228): on the shell's forearm as a scene binds it (its
 *  hand folded into the wrist), the wrist a ball dragged where the hand should join the arm — a placement by hand (D183's joint offset,
 *  right-click to reset it). */
function ClayHandView({ body, side, preset, shell, open }: { body: Body; side: Side; preset: HandPreset; shell: string | null; open: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  const world = useRef<{ r: THREE.WebGLRenderer; scene: THREE.Scene; cam: THREE.PerspectiveCamera; orbit: OrbitControls; content: THREE.Group; wrist: THREE.Mesh | null; fig: Mannequin | null; px: Proxy | null; framed: string | null } | null>(null)
  const glb = useRef<{ id: string; p: Promise<THREE.Object3D> } | null>(null)
  const points = withFit(useStory((s) => s.version()?.body_points ?? null), useStory((s) => s.version()?.fit ?? null))   // D236: the stance's values
  const bodyRef = useRef(body); useEffect(() => { bodyRef.current = body }, [body])
  const sideRef = useRef(side); useEffect(() => { sideRef.current = side }, [side])
  const openRef = useRef(open); useEffect(() => { openRef.current = open }, [open])
  useEffect(() => {
    const el = host.current!
    const r = new THREE.WebGLRenderer({ antialias: true }); r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); el.appendChild(r.domElement)
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0x1d1e22)
    scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.5)); const key = new THREE.DirectionalLight(0xffffff, 1.3); key.position.set(1, 2, 3); scene.add(key)
    const cam = new THREE.PerspectiveCamera(30, 1, 0.01, 20), orbit = new OrbitControls(cam, r.domElement), content = new THREE.Group(); scene.add(content)
    const w: NonNullable<typeof world.current> = { r, scene, cam, orbit, content, wrist: null, fig: null, px: null, framed: null }
    world.current = w
    let raf = 0
    const loop = () => { raf = requestAnimationFrame(loop); r.render(scene, cam) }
    const fit = () => { const b = el.getBoundingClientRect(); r.setSize(b.width, b.height, false); cam.aspect = b.width / Math.max(1, b.height); cam.updateProjectionMatrix() }
    const ro = new ResizeObserver(fit); ro.observe(el); fit(); loop()
    // FD3: the wrist dragged on the view's plane — written as the wrist's offset from the fitted body, in its parent's frame (D183)
    const ray = new THREE.Raycaster(), plane = new THREE.Plane(), hit = new THREE.Vector3()
    let drag: { from: THREE.Vector3; start: [number, number]; moved: boolean } | null = null
    const ndc = (e: PointerEvent | MouseEvent) => { const b = r.domElement.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1) }
    const onWrist = (e: PointerEvent | MouseEvent) => { if (!w.wrist) return false; ray.setFromCamera(ndc(e), cam); return ray.intersectObject(w.wrist, false).length > 0 }
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || !openRef.current || !w.wrist || !onWrist(e)) return
      drag = { from: w.wrist.position.clone(), start: [e.clientX, e.clientY], moved: false }
      plane.setFromNormalAndCoplanarPoint(cam.getWorldDirection(new THREE.Vector3()), w.wrist.position)
      orbit.enabled = false; r.domElement.setPointerCapture(e.pointerId)
    }
    const move = (e: PointerEvent) => {
      if (!drag || !w.wrist) return
      if (!drag.moved && Math.hypot(e.clientX - drag.start[0], e.clientY - drag.start[1]) < 3) return
      drag.moved = true; ray.setFromCamera(ndc(e), cam)
      if (ray.ray.intersectPlane(plane, hit)) w.wrist.position.copy(hit)
    }
    const up = (e: PointerEvent) => {
      if (!drag) return
      const d = drag; drag = null; orbit.enabled = true
      if (r.domElement.hasPointerCapture(e.pointerId)) r.domElement.releasePointerCapture(e.pointerId)
      const marker = w.fig?.markers[sideRef.current === 'r' ? 4 : 7], parent = marker?.parent
      if (!d.moved || !w.wrist || !parent) return
      parent.updateMatrixWorld(true)
      const delta = parent.worldToLocal(w.wrist.position.clone()).sub(parent.worldToLocal(d.from.clone()))
      const k = `${sideRef.current}_wrist` as End, b = bodyRef.current, was = b.joint_offsets?.[k] ?? [0, 0, 0]
      const next = [was[0] + delta.x, was[1] + delta.y, was[2] + delta.z].map((x) => Math.max(-0.6, Math.min(0.6, +x.toFixed(4))))
      saveBody({ ...b, joint_offsets: { ...(b.joint_offsets ?? {}), [k]: next } })
    }
    const menu = (e: MouseEvent) => {
      const k = `${sideRef.current}_wrist` as End
      if (!onWrist(e) || !openRef.current || !bodyRef.current.joint_offsets?.[k]) return
      showMenu(e, [{ label: `Reset the ${sideRef.current === 'r' ? 'right' : 'left'} wrist`, run: () => saveBody(resetPlaced(bodyRef.current, k)) }])
    }
    r.domElement.addEventListener('pointerdown', down); r.domElement.addEventListener('pointermove', move); r.domElement.addEventListener('pointerup', up); r.domElement.addEventListener('contextmenu', menu)
    ;(window as unknown as { __loom2RigHand?: unknown }).__loom2RigHand = { screen: (): [number, number] | null => {   // the driver's: the wrist's place on the page
      if (!w.wrist) return null
      const b = r.domElement.getBoundingClientRect(), q = w.wrist.position.clone().project(cam)
      return [b.left + ((q.x + 1) / 2) * b.width, b.top + ((1 - q.y) / 2) * b.height] } }
    return () => { cancelAnimationFrame(raf); ro.disconnect(); r.domElement.removeEventListener('pointerdown', down); r.domElement.removeEventListener('pointermove', move); r.domElement.removeEventListener('pointerup', up); r.domElement.removeEventListener('contextmenu', menu)
      w.px?.dispose(); clearContent(content); orbit.dispose(); r.dispose(); r.forceContextLoss(); r.domElement.remove(); world.current = null }   // review K61 (V82)
  }, [])
  useEffect(() => {
    const w = world.current
    if (!w) return
    let live = true
    const t = window.setTimeout(() => void (async () => {
      const { mannequinClone } = await import('./motion/mannequins')
      const clay = new THREE.MeshLambertMaterial({ color: 0xb4b4b8 })
      const stance = stanceOf(points as never)
      const fig = mannequin(clay, POSES.stand, stance, body)
      const g = new THREE.Group(); g.add(fig.root); g.updateMatrixWorld(true)
      fig.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.visible = false })
      const model = shell ? await loadOnce(glb, shell, (id) => new GLTFLoader().loadAsync(api.assetUrl(id)).then((gltf) => gltf.scene)).catch(() => null) : null
      const starter = await mannequinClone(body.figure ?? 'female', clay).catch(() => null)   // no starter set (the e2e's fake): the shell and its wrist alone
      const rig = shell ? await shellRigBind(shell, body, points, g) : {}       // D231: its version's rig
      if (!live) return
      // FD3: the shell's forearm with its hand cut off (the fitted hand's view, whatever the scenes draw: D296), see-through — the clay hand drawn where the scenes draw it
      const px = model ? bindProxy(model, fig.joints, fig.limbs, g, { preset: 'stand', joints: stance }, { ...sceneBind(body, stance, points as never, fig.markers), ...rig, place: { ...rig.place, own_hands: false } }) : null
      const d = starter ? makeDetailed(starter.root, starter.rig, fig.joints.root.parent!, fig.joints, fig.limbs, { hands: body.hands, feet: body.feet, head: body.head, sole: body.sole, handRest: body.hand_rest, feetOut: body.feet_out, handShape: handsOf(body) }) : null
      if (d) { d.handsOnly(true, px?.stub ?? 0); d.follow(fig.joints, { ...d.handPreset('r', preset), ...d.handPreset('l', preset) }) }
      g.updateMatrixWorld(true)
      const marks = side === 'r' ? d?.wholebody?.right : d?.wholebody?.left
      w.px?.dispose(); w.px = px
      clearContent(w.content); w.content.add(g)                                 // review K61: the last hand, its points and chains freed
      w.fig = fig; w.wrist = null
      if (px) for (const m of px.meshes) { m.material = new THREE.MeshLambertMaterial({ color: 0x9aa0ab, transparent: true, opacity: 0.2, depthWrite: false }); w.content.add(m) }
      const wristAt = fig.markers[side === 'r' ? 4 : 7].getWorldPosition(new THREE.Vector3())
      if (px) {                                                                  // FD3: the skeleton's wrist, dragged where the hand should join the arm
        const k = `${side}_wrist` as End
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.006, 14, 10), new THREE.MeshBasicMaterial({ color: body.joint_offsets?.[k] ? 0xe8c46a : 0x8fd3a8, depthTest: false }))
        ball.position.copy(wristAt); ball.renderOrder = 11; w.content.add(ball); w.wrist = ball
      }
      const pts = marks?.map((m) => m.getWorldPosition(new THREE.Vector3())) ?? null
      if (marks && pts) {
        const dotMat = new THREE.MeshBasicMaterial({ color: 0x3a8bff, depthTest: false }), offMat = new THREE.MeshBasicMaterial({ color: 0x666b77, depthTest: false })
        pts.forEach((p, i) => { const s = new THREE.Mesh(new THREE.SphereGeometry(0.003, 8, 6), marks[i].userData.hidden ? offMat : dotMat); s.position.copy(p); s.renderOrder = 10; w.content.add(s) })
        const seg: number[] = []; for (const [a, b] of HAND_EDGES) if (!marks[b].userData.hidden) seg.push(...pts[a].toArray(), ...pts[b].toArray())
        const lines = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(seg, 3)), new THREE.LineBasicMaterial({ color: 0xffc94a, depthTest: false })); lines.renderOrder = 9; w.content.add(lines)
      }
      // D191: framed on the palm — the wrist and the knuckles, which no preset moves (a fist had pulled the camera into the fingers); framed
      // once per side and figure, so a drag keeps the author's orbit; without the mannequin's hand, on the wrist from the front
      const framing = `${side}/${body.figure}/${body.height_m}/${!!pts}`
      if (w.framed === framing) return
      w.framed = framing
      if (!pts) { w.cam.position.copy(wristAt).add(new THREE.Vector3(0, 0, 0.45)); w.cam.up.set(0, 1, 0); w.orbit.target.copy(wristAt); w.orbit.update(); return }
      const palm = pts[0].distanceTo(pts[9])
      const centre = pts[0].clone().lerp(pts[9], 0.9)
      const normal = pts[5].clone().sub(pts[17]).cross(pts[9].clone().sub(pts[0])).normalize()
      if (side === 'l') normal.negate()
      const reach = Math.max(0.2, palm * (px ? 6 : 4.6))                       // on the shell: back a little, the cuff in view
      w.cam.position.copy(centre).addScaledVector(normal, reach); w.cam.up.set(0, 1, 0); w.orbit.target.copy(centre); w.orbit.update()
    })().catch(() => undefined), 120)
    return () => { live = false; window.clearTimeout(t) }
  }, [body, side, preset, points, shell])
  return <div ref={host} className="skel-3d" data-testid="rig-hand-3d" />
}

export function HandParts({ v }: { v: Version }) {
  const u = useUi()
  const b = useMemo(() => ({ ...(v.body ?? {}) }) as Body, [v.body])
  const open = v.state === 'open'
  const shape = handsOf(b)
  const side: Side = shape && !linked(shape) ? u.side : 'r'
  const save = (next: HandShapes) => { if (open) saveBody({ ...b, hand_shape: next as never }) }
  if (!shape) return (
    <div className="skel-group" data-group="hands">
      <div className="grp">The hands <Help text={say(`No hand of its own: its figures and the guide take the mannequin's human hand, sized by the body's hands. Start from a human hand and shape it here — a ghoul's long fingers, a dwarf's thick ones, a goblin's four.`)} /></div>
      <div className="hands"><CommandButton id="cast.rig.handHuman" text /></div>
    </div>
  )
  const hand = handOf(shape, side)
  return (
    <div className="skel-group" data-group="hands" onContextMenu={(e) => { e.preventDefault(); showMenu(e, [{ cmd: 'cast.rig.handUnlink' }, { cmd: 'cast.rig.handLink' }, { sep: true }, { cmd: 'cast.rig.handClear' }]) }}>
      <div className="grp">The hands <Help text={say(`The character's own hand, in palm lengths (the wrist to the middle finger's knuckle; its size is the body's hands factor). A finger's length is its three segments together; its width its thickness; its claw a cone past the tip (blank: the hand's). The left is the right mirrored until it is unlinked.`)} /></div>
      {!linked(shape) && <div className="kv"><span>editing</span><span className="segmented" role="group" aria-label="which hand">{(['r', 'l'] as const).map((s) =>
        <button key={s} type="button" className={side === s ? 'active' : ''} onClick={() => setUi({ side: s })}>{s === 'r' ? 'right' : 'left'}</button>)}</span></div>}
      <div className="kv"><span>fingers</span><span className="segmented" role="group" aria-label="the finger count" data-testid="rig-count">{([5, 4, 3] as const).map((n) =>
        <button key={n} type="button" disabled={!open} className={hand.count === n ? 'active' : ''} onClick={() => save(setCount(shape, side, n))}
          title={n === 5 ? 'five: a thumb and four fingers' : n === 4 ? 'four: the pinky hidden (three fingers and a thumb)' : 'three: the ring finger and the pinky hidden'}>{n}</button>)}</span></div>
      <div className="skel-row" data-row="claw"><span>claws</span>
        <input type="range" min={0} max={0.6} step={0.01} value={hand.claw} disabled={!open} aria-label="the hand's claws" onChange={(e) => save(setClaw(shape, side, Number(e.target.value)))} />
        <span className="mono">{hand.claw ? `${hand.claw.toFixed(2)} ×` : 'none'}</span><span /></div>
      {FINGERS.filter((f) => !HIDDEN[hand.count ?? 5].includes(f)).map((f) => {
        const x = hand.fingers[f]
        if (!x) return null
        const len = x.lengths.reduce((a, s) => a + s, 0)
        return (
          <div key={f} className="rig-finger" data-finger={f}>
            <div className="skel-row"><span>{f}</span>
              <input type="range" min={0.2} max={1.6} step={0.01} value={len} disabled={!open} aria-label={`the ${f}'s length`} onChange={(e) => save(setFinger(shape, side, f, { length: Number(e.target.value) }))} />
              <span className="mono">{len.toFixed(2)} ×</span><span /></div>
            <div className="skel-row sub"><span>width</span>
              <input type="range" min={0.05} max={0.45} step={0.005} value={x.width} disabled={!open} aria-label={`the ${f}'s width`} onChange={(e) => save(setFinger(shape, side, f, { width: Number(e.target.value) }))} />
              <span className="mono">{x.width.toFixed(2)} ×</span><span /></div>
            <div className="skel-row sub" onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); save(setFinger(shape, side, f, { claw: null })) }} title="right-click: the hand's claw again"><span>claw</span>
              <input type="range" min={0} max={0.6} step={0.01} value={x.claw ?? hand.claw} disabled={!open} aria-label={`the ${f}'s claw`} onChange={(e) => save(setFinger(shape, side, f, { claw: Number(e.target.value) }))} />
              <span className="mono">{x.claw === null ? 'the hand\'s' : `${x.claw.toFixed(2)} ×`}</span><span /></div>
          </div>)
      })}
      <div className="hands"><CommandButton id="cast.rig.handUnlink" text /><CommandButton id="cast.rig.handLink" text /></div>
    </div>
  )
}

// ------------------------------------------------------------------ the feet & legs
/** D230 (SB5): the shoe on the shell — the Shell bench's Shoe view (the Feet & legs view's 3D pane; the feet picture retired): its heel, ball
 *  and toe placed by hand on the shoe, the ankle dragged, the shoe bent to try it. */
export function ShoeOnShell({ v, body }: { v: Version; body: Body }) {
  const u = useUi()
  return (
    <div className="skel-pane guide" aria-label={say('the shoe on the shell', 'the shoe on the 3D body')} data-testid="rig-shoe">
      <span className="lab">{say('the shoe on the shell · its heel, ball and toe', 'the shoe on the 3D body · its heel, ball and toe')}</span>
      <ShoeView v={v} body={body} side={u.side} />
    </div>
  )
}

type Bend = 'flat' | 'down' | 'up' | 'push'
const BENDS: Record<Bend, [number, number]> = { flat: [0, 0], down: [30, 0], up: [-20, 0], push: [0, 30] }

/** The shell's foot from the side: its rig's ankle, heel, ball and toe (draggable onto the shoe — a placement by hand, F4; the ankle is the
 *  skeleton's own, placed by hand as Body › side places it, D191), the shoe bent to try it; says whether the shoe is rigged and by how much
 *  the foot misses it. */
function ShoeView({ v, body, side }: { v: Version; body: Body; side: Side }) {
  const host = useRef<HTMLDivElement>(null)
  const [bend, setBend] = useState<Bend>('flat')
  const [state, setState] = useState<{ rigged: boolean; missed: number; off: boolean; placed: boolean; ankle: boolean } | null>(null)
  const world = useRef<{ r: THREE.WebGLRenderer; scene: THREE.Scene; cam: THREE.PerspectiveCamera; orbit: OrbitControls; content: THREE.Group; balls: Map<string, THREE.Mesh>;
    ankle: THREE.Vector3 | null; fig: Mannequin | null; feet: ((extra: Record<string, number[]> | null) => void) | null; px: Proxy | null } | null>(null)
  const glb = useRef<{ id: string; p: Promise<THREE.Object3D> } | null>(null)            // review K61: the shell parsed once, not on every rebuild
  const bodyRef = useRef(body); useEffect(() => { bodyRef.current = body }, [body])
  const sideRef = useRef(side); useEffect(() => { sideRef.current = side }, [side])
  const openRef = useRef(v.state === 'open'); useEffect(() => { openRef.current = v.state === 'open' }, [v.state])   // review K113: a final version's points are not dragged
  const shell = v.shell_asset_id ?? null
  const points = withFit(v.body_points ?? null, v.fit)                     // D236
  useEffect(() => {
    const el = host.current!
    const r = new THREE.WebGLRenderer({ antialias: true }); r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); el.appendChild(r.domElement)
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0x1d1e22)
    scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.5)); const key = new THREE.DirectionalLight(0xffffff, 1.3); key.position.set(-2, 3, 1); scene.add(key)
    scene.add(new THREE.GridHelper(2, 20, 0x555a66, 0x33363d))
    const cam = new THREE.PerspectiveCamera(30, 1, 0.01, 20), orbit = new OrbitControls(cam, r.domElement), content = new THREE.Group(); scene.add(content)
    const w: NonNullable<typeof world.current> = { r, scene, cam, orbit, content, balls: new Map(), ankle: null, fig: null, feet: null, px: null }
    world.current = w
    let raf = 0
    const loop = () => { raf = requestAnimationFrame(loop); r.render(scene, cam) }
    const fit = () => { const b = el.getBoundingClientRect(); r.setSize(b.width, b.height, false); cam.aspect = b.width / Math.max(1, b.height); cam.updateProjectionMatrix() }
    const ro = new ResizeObserver(fit); ro.observe(el); fit(); loop()
    // F4: a heel, ball or toe dragged on the view's plane — the three written as the foot's placement by hand, metres from the ankle
    const ray = new THREE.Raycaster(), plane = new THREE.Plane(), hit = new THREE.Vector3()
    let drag: { ball: THREE.Mesh; moved: boolean; start: [number, number] } | null = null
    const ndc = (e: PointerEvent) => { const b = r.domElement.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1) }
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || !openRef.current) return
      ray.setFromCamera(ndc(e), cam)
      const got = ray.intersectObjects([...w.balls.values()], false)[0]
      if (!got) return
      drag = { ball: got.object as THREE.Mesh, moved: false, start: [e.clientX, e.clientY] }
      plane.setFromNormalAndCoplanarPoint(cam.getWorldDirection(new THREE.Vector3()), got.object.position)
      orbit.enabled = false; r.domElement.setPointerCapture(e.pointerId)
    }
    const move = (e: PointerEvent) => {
      if (!drag) return
      if (!drag.moved && Math.hypot(e.clientX - drag.start[0], e.clientY - drag.start[1]) < 3) return
      drag.moved = true; ray.setFromCamera(ndc(e), cam)
      if (ray.ray.intersectPlane(plane, hit)) drag.ball.position.copy(hit)
    }
    const up = (e: PointerEvent) => {
      if (!drag) return
      const d = drag; drag = null; orbit.enabled = true
      if (r.domElement.hasPointerCapture(e.pointerId)) r.domElement.releasePointerCapture(e.pointerId)
      const f = feetOf(bodyRef.current), A = w.ankle
      if (!d.moved || !A) return
      const s = sideRef.current, a = A.toArray() as [number, number, number]
      if (d.ball.userData.key === 'ankle') {                                   // D191: the skeleton's ankle placed by hand
        const fig = w.fig
        if (!fig) return
        const toLocal = (k: Side, move: number[]) => { const m = fig.markers[k === 'r' ? 10 : 13], at = m.getWorldPosition(new THREE.Vector3())
          return m.parent!.worldToLocal(at.clone().add(new THREE.Vector3(...move))).sub(m.parent!.worldToLocal(at.clone())).toArray() }
        saveBody(moveAnkle(bodyRef.current, s, d.ball.position.clone().sub(A).toArray(), toLocal)); return
      }
      if (!f) return
      const flat = (m: THREE.Mesh) => m.position.clone().applyMatrix4((m.userData.unbend as THREE.Matrix4 | undefined) ?? new THREE.Matrix4())   // review K113: on the shoe as it stands
      const place = Object.fromEntries((['heel', 'ball', 'toe'] as const).map((k) => [k, placeOffset(flat(w.balls.get(k)!).toArray() as [number, number, number], a, s, linked(f))]))
      saveBody({ ...bodyRef.current, foot_shape: setFoot(f, s, { place: place as never }) as never })
    }
    r.domElement.addEventListener('pointerdown', down); r.domElement.addEventListener('pointermove', move); r.domElement.addEventListener('pointerup', up)
    return () => { cancelAnimationFrame(raf); ro.disconnect(); r.domElement.removeEventListener('pointerdown', down); r.domElement.removeEventListener('pointermove', move); r.domElement.removeEventListener('pointerup', up)
      w.px?.dispose(); clearContent(content); orbit.dispose(); r.dispose(); r.forceContextLoss(); r.domElement.remove(); world.current = null }   // review K61 (V82)
  }, [])
  useEffect(() => {
    const w = world.current
    if (!w || !shell) return
    let live = true
    const t = window.setTimeout(() => void (async () => {
      const model = await loadOnce(glb, shell, (id) => new GLTFLoader().loadAsync(api.assetUrl(id)).then((gltf) => gltf.scene))   // review K61: parsed once
      const rigG = new THREE.Group()                                          // D231: the rig's source in the bind's frame (the group below, at the origin)
      const rig = await shellRigBind(shell, body, points, rigG)
      if (!live) return
      const clay = new THREE.MeshLambertMaterial({ color: 0xb4b4b8, transparent: true, opacity: 0.5, depthWrite: false })   // see-through: a hem or a robe hides no shoe
      const stance = stanceOf(points as never)
      const fig = mannequin(clay, POSES.stand, stance, body)
      const g = new THREE.Group(); g.add(fig.root); g.updateMatrixWorld(true)
      fig.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.visible = false })
      const f = feetOf(body)
      const px = bindProxy(model, fig.joints, fig.limbs, g, { preset: 'stand', joints: stance }, { stance, visible: true, hands: true, points: points as never, markers: fig.markers, feet: f ? { shape: f, size: body.feet } : null, ...rig, place: { ...rig.place, own_feet: false } })   // the fitted foot's view (D296)
      w.px?.dispose(); clearContent(w.content); w.balls.clear(); w.content.add(g)   // review K61: the last mannequin, shell and balls freed
      w.px = px
      for (const m of px.meshes) { m.material = clay; w.content.add(m) }
      w.feet = px.feet; w.fig = fig
      const fpt = px.footPoints[side]
      const A = (fpt?.ankle ?? fig.markers[side === 'r' ? 10 : 13].getWorldPosition(new THREE.Vector3())).clone()
      w.ankle = A
      const ball = (key: string, at: THREE.Vector3, colour: number, size = 0.012) => { const m = new THREE.Mesh(new THREE.SphereGeometry(size, 12, 8), new THREE.MeshBasicMaterial({ color: colour, depthTest: false })); m.position.copy(at); m.renderOrder = 5; m.userData.key = key; w.content.add(m); return m }
      w.balls.set('ankle', ball('ankle', A, body.joint_offsets?.[`${side}_ankle`] ? 0xe8c46a : 0x8fd3a8, 0.01))   // D191: dragged too (D183's colours)
      if (fpt) for (const [k, colour] of [['heel', 0xff5ad0], ['ball', 0xffc94a], ['toe', 0x3a8bff]] as const) { const at = k === 'ball' ? fpt.ball ?? fpt.heel.clone().lerp(fpt.toe, 0.72) : fpt[k]; w.balls.set(k, ball(k, at, colour)) }
      ;(window as unknown as { __loom2RigShoe?: unknown }).__loom2RigShoe = { screen: (key: string): [number, number] | null => {   // the driver's: a point's place on the page
        const o = w.balls.get(key)
        if (!o) return null
        const b = w.r.domElement.getBoundingClientRect(), q = o.position.clone().project(w.cam)
        return [b.left + ((q.x + 1) / 2) * b.width, b.top + ((1 - q.y) / 2) * b.height] } }
      const [ea, eb] = BENDS[bend]
      // review K113: the heel, ball and toe drawn on the bent shoe (they stayed where the flat one has them); a drag there is taken back to
      // the shoe as it stands before it is written
      const bent = bentFoot(g, side, () => px.feet({ [`${side}_ankle`]: [ea, 0, 0], [`${side}_ball`]: [eb, 0, 0] }))
      for (const k of ['heel', 'ball', 'toe'] as const) { const m = w.balls.get(k); if (m) { m.position.applyMatrix4(bent[k]); m.userData.unbend = bent[k].clone().invert() } }
      const toeAt = fpt?.toe ?? A.clone().add(new THREE.Vector3(0, -A.y, 0.2))
      const target = A.clone().lerp(toeAt, 0.5).setY(Math.max(0.03, A.y * 0.6))      // the foot's middle
      const out = side === 'r' ? -1 : 1                                          // from the foot's own side, a little ahead: its sideways place shows
      w.cam.position.copy(target).add(new THREE.Vector3(out * 0.85, 0.22, 0.4)); w.cam.up.set(0, 1, 0); w.orbit.target.copy(target); w.orbit.update()
      const own = f ? footOf(f, side) : null
      setState(fpt ? { rigged: fpt.rigged, missed: fpt.missed, off: rig.place?.own_feet !== false, placed: !!own?.place, ankle: !!body.joint_offsets?.[`${side}_ankle`] } : null)
    })().catch(() => undefined), 150)
    return () => { live = false; window.clearTimeout(t) }
  }, [body, side, shell, points, bend])
  if (!shell) return <div className="hint rig-none">{say('No shell yet — the shoe is the shell\'s own', 'No 3D body yet: the shoe is its own.')} {!plainly() && <CommandButton id="cast.shell.make" text />}</div>
  const f = feetOf(body)
  return (
    <>
      <div ref={host} className="skel-3d" data-testid="rig-shoe-3d" />
      <div className="skel-motions" role="group" aria-label="the shoe bent">
        {(['flat', 'down', 'up', 'push'] as const).map((k) => <button key={k} type="button" className={bend === k ? 'active' : ''} onClick={() => setBend(k)}
          title={k === 'flat' ? 'as it stands' : k === 'down' ? 'toes down 30° at the ankle' : k === 'up' ? 'toes up 20° at the ankle' : 'the toes bent up 30° at the ball (a step\'s push-off)'}>{k === 'push' ? 'push-off' : k === 'down' ? 'toes down' : k === 'up' ? 'toes up' : 'flat'}</button>)}
        <span className="sep" />
        {(['r', 'l'] as const).map((s) => <button key={s} type="button" className={side === s ? 'active' : ''} onClick={() => setUi({ side: s })}>{s === 'r' ? 'right' : 'left'}</button>)}
      </div>
      <span className={`hint${state && (!state.rigged || (state.placed && state.missed > FOOT_REACH)) ? ' warn' : ''}`} data-testid="rig-shoe-state" data-rigged={state?.rigged ? '1' : '0'}>
        {!f ? <>no foot of its own — the shoe rides on the shin <CommandButton id="cast.rig.feetPlain" text size={12} /></> : !state ? 'binding…'
          : state.rigged ? (state.placed ? (state.missed > FOOT_REACH ? `placed by hand ${Math.round(state.missed * 100)} cm off the shoe — drag them onto it or Find the foot again` : 'rigged · placed by hand') : 'rigged')
          : `the foot misses the shoe by ${Math.round(state.missed * 100)} cm — drag its heel, ball and toe onto it`}{state?.ankle ? ' · the ankle placed by hand' : ''}{state?.off ? ' · off: the clay keeps the model’s own feet' : ''}
      </span>
    </>
  )
}

export function FeetParts({ v }: { v: Version }) {
  const u = useUi()
  const b = useMemo(() => ({ ...(v.body ?? {}) }) as Body, [v.body])
  const open = v.state === 'open'
  const shape = feetOf(b)
  const side: Side = shape && !linked(shape) ? u.side : 'r'
  if (!shape) return (
    <div className="skel-group" data-group="feet">
      <div className="grp">The feet <Help text={say(`No foot of its own: the shoe rides on the shin and the guide's feet are the mannequin's. Start from a plain foot and place its heel, ball and toe on the shoe by hand (Shell › shoe).`)} /></div>
      <div className="hands"><CommandButton id="cast.rig.feetPlain" text /></div>
    </div>
  )
  const foot = footOf(shape, side)
  const save = (patch: Parameters<typeof setFoot>[2]) => { if (open) saveBody({ ...b, foot_shape: setFoot(shape, side, patch) as never }) }
  return (
    <div className="skel-group" data-group="feet" onContextMenu={(e) => { e.preventDefault(); showMenu(e, [{ cmd: 'cast.rig.feetUnlink' }, { cmd: 'cast.rig.feetLink' }, { cmd: 'cast.rig.placeReset' }, { sep: true }, { cmd: 'cast.rig.feetClear' }]) }}>
      <div className="grp">The feet <Help text={say(`The character's own foot, in foot lengths (the heel to the toe), seen from the side. A stiff sole (a boot, a clog) bends at the ankle only. Placed by hand, the heel, ball and toe sit where you dragged them on the shoe; otherwise they are found from these numbers and the shell. The left is the right mirrored until it is unlinked.`)} /></div>
      {!linked(shape) && <div className="kv"><span>editing</span><span className="segmented" role="group" aria-label="which foot">{(['r', 'l'] as const).map((s) =>
        <button key={s} type="button" className={side === s ? 'active' : ''} onClick={() => setUi({ side: s })}>{s === 'r' ? 'right' : 'left'}</button>)}</span></div>}
      <div className="kv"><span>sole</span><span className="segmented" role="group" aria-label="the sole" data-testid="rig-sole">
        <button type="button" disabled={!open} className={!foot.stiff ? 'active' : ''} onClick={() => save({ stiff: false })} title="it bends at the ankle and rolls on the ball">bends</button>
        <button type="button" disabled={!open} className={foot.stiff ? 'active' : ''} onClick={() => save({ stiff: true })} title="a stiff sole (a boot, a clog): it bends at the ankle only">stiff</button></span></div>
      {([['ankle_at', 'ankle along', -0.2, 0.6], ['heel_up', 'heel up', 0, 1], ['toe_up', 'toe up', 0, 0.6], ['ball_at', 'ball along', 0.5, 0.9]] as const).map(([k, label, lo, hi]) => (
        <div key={k} className="skel-row" data-row={k}><span>{label}</span>
          <input type="range" min={lo} max={hi} step={0.01} value={Number(foot[k])} disabled={!open || !!foot.place} aria-label={`the foot's ${label}`} onChange={(e) => save({ [k]: Number(e.target.value) })} />
          <span className="mono">{Number(foot[k]).toFixed(2)} ×</span><span /></div>))}
      <div className="kv"><span>placed</span><span>{foot.place ? 'by hand on the shoe' : say('from these and the shell', 'from these and the 3D body')}</span></div>
      <div className="hands"><CommandButton id="cast.rig.placeReset" text /><CommandButton id="cast.rig.feetUnlink" text /><CommandButton id="cast.rig.feetLink" text /></div>
    </div>
  )
}
