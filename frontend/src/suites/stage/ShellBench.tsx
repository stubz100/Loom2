// D231 (proto01_rig 02 §9, SB1 + SB3 + SB4): the Shell bench — Clay › Skeleton's Shell part. The character's shell bound as every scene binds
// it (its version's shell rig: the weighting, the weights painted, the faces removed), in the reference's stance, orbited with the mouse;
// a joint's weight on it as a heat map; tried in place (arms up, wave, walk, sit, crouch). Its tools, as Blender's Weight Paint and its
// face delete: Add, Subtract and Smooth the picked joint's weight under a brush (mirrored left to right), Remove faces (a web at an armpit
// taken away); Undo; kept as it is let go (no save step, D191).
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { useEffect, useRef, useState } from 'react'
import { api } from '../../api/client'
import type { Profile, ShellRig } from '../../api/types'
import { Help } from '../../frame/Help'
import { askConfirm, useSession } from '../../store/session'
import type { Body } from './body'
import { applyPose, JOINTS, mannequin, POSES, type Joint, type Mannequin } from './builders'
import { clearContent, loadOnce } from './gpu'
import { bindProxy, sceneBind, stanceOf, type Proxy } from './proxy'
import { loadShellRig, rigBind, saveShellRig } from './shellRig'
import { nearestOnSegment, reweigh } from './shellWeights'
import { setUi, useUi } from './benchState'

type Version = Profile['versions'][number]
export type ShellTool = 'view' | 'add' | 'subtract' | 'smooth' | 'remove' | 'cut'
type Edits = { weights: Record<string, Record<string, number[]>>; removed: Record<string, number[]> }
const METHODS: [ShellRig['method'], string, string][] = [
  ['sleeves', 'hybrid', "the heat, each arm held to what the fitted mannequin gives it (E84: the chest kept off the arms) — the default"],
  ['heat', 'heat', 'bone heat over the surface (E36): smooth hems and laps, but an arm beside the body pulls it'],
  ['visible', 'visibility', 'bone heat where a bone sees the surface (Blender\'s Automatic Weights)'],
  ['transfer', 'transfer', 'the fitted mannequin\'s own weights, the rest filled in (Robust Weight Transfer)']]
const JOINT_LABEL: Partial<Record<Joint, string>> = { head: 'head', neck: 'neck', spine: 'spine', root: 'hips', r_shoulder: 'R upper arm', l_shoulder: 'L upper arm', r_elbow: 'R forearm',
  l_elbow: 'L forearm', r_hip: 'R thigh', l_hip: 'L thigh', r_knee: 'R shin', l_knee: 'L shin' }
const TRIES: [string, string][] = [['stance', 'A-pose'], ['arms_up', 'arms up'], ['wave', 'wave'], ['walk', 'walk'], ['sit', 'sit'], ['crouch', 'crouch']]
const ARMS_UP = { j: { r_shoulder: [0, 0, -150], l_shoulder: [0, 0, 150] } as Record<string, [number, number, number]> }
/** SB4: the limb a joint belongs to — what a Cut parts from the rest (an arm, a leg, the neck and head; the body for the trunk's joints). */
const LIMBS: string[][] = [['r_shoulder', 'r_elbow'], ['l_shoulder', 'l_elbow'], ['r_hip', 'r_knee'], ['l_hip', 'l_knee'], ['neck', 'head'], ['root', 'spine']]
const limbOf = (j: string) => LIMBS.find((l) => l.includes(j)) ?? [j]
const mirrorJoint = (j: string) => (j.startsWith('r_') ? `l_${j.slice(2)}` : j.startsWith('l_') ? `r_${j.slice(2)}` : j)

export function ShellBench({ p, v, body }: { p: Profile; v: Version; body: Body }) {
  const host = useRef<HTMLDivElement>(null)
  const u = useUi()
  const shell = v.shell_asset_id ?? null
  const points = v.body_points ?? null
  const open = v.state === 'open'
  const [rig, setRig] = useState<ShellRig | null>(null)
  const [binding, setBinding] = useState(false)
  const [bound, setBound] = useState(false)                                   // a bind finished (the driver waits on it)
  const [pulled, setPulled] = useState<number | null>(null)
  const [tryPose, setTry] = useState('stance')
  const world = useRef<{ r: THREE.WebGLRenderer; scene: THREE.Scene; cam: THREE.PerspectiveCamera; orbit: OrbitControls; content: THREE.Group
    px: Proxy | null; fig: Mannequin | null; g: THREE.Group | null; framed: boolean } | null>(null)
  const glb = useRef<{ id: string; p: Promise<THREE.Object3D> } | null>(null)
  const edits = useRef<Edits>({ weights: {}, removed: {} })
  const undo = useRef<Edits[]>([])
  const rigRef = useRef(rig); useEffect(() => { rigRef.current = rig }, [rig])
  const uiRef = useRef(u); useEffect(() => { uiRef.current = u })
  const openRef = useRef(open); useEffect(() => { openRef.current = open }, [open])
  const tryRef = useRef(tryPose); useEffect(() => { tryRef.current = tryPose }, [tryPose])
  const [bindKey, setBindKey] = useState(0)                                    // a new bind: the rig's way or faces changed, an undo
  const [tidy, setTidy] = useState({ clean: 0, smooth: 0 })                    // SB4: the rig's tidying, kept 0.4 s after the last change
  const fns = useRef<{ brush: (at: THREE.Vector3, tool: ShellTool) => void; keep: (rebind: boolean) => Promise<void>; colour: () => void; pose: (t: string) => void } | null>(null)

  // the version's rig
  useEffect(() => {
    let live = true
    void loadShellRig(p.id, v.id).then((r) => { if (!live || !r) return; setRig(r); setTidy({ clean: r.clean ?? 0, smooth: r.smooth ?? 0 }); edits.current = { weights: JSON.parse(JSON.stringify(r.stale ? {} : r.weights ?? {})), removed: JSON.parse(JSON.stringify(r.stale ? {} : r.removed ?? {})) }; undo.current = []; setBindKey((k) => k + 1) })
    return () => { live = false }
  }, [p.id, v.id, shell])

  useEffect(() => {                                                          // SB4: the tidying kept, and the shell bound again with it
    const r = rigRef.current
    if (!r || !open || ((r.clean ?? 0) === tidy.clean && (r.smooth ?? 0) === tidy.smooth)) return
    const t = window.setTimeout(() => void saveShellRig(p.id, v.id, { ...r, clean: tidy.clean, smooth: tidy.smooth, weights: edits.current.weights, removed: edits.current.removed })
      .then((out) => { setRig(out); setBindKey((x) => x + 1) }).catch((e) => useSession.getState().toast(`The shell rig was not kept: ${(e as { detail?: string }).detail ?? e}`, 'error')), 400)
    return () => window.clearTimeout(t)
  }, [tidy, open, p.id, v.id])

  // the viewer, once
  useEffect(() => {
    const el = host.current!
    const r = new THREE.WebGLRenderer({ antialias: true }); r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); el.appendChild(r.domElement)
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0x1d1e22)
    scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.5)); const key = new THREE.DirectionalLight(0xffffff, 1.2); key.position.set(1, 2, 3); scene.add(key)
    scene.add(new THREE.GridHelper(4, 8, 0x555a66, 0x33363d))
    const cam = new THREE.PerspectiveCamera(30, 1, 0.02, 50), orbit = new OrbitControls(cam, r.domElement), content = new THREE.Group(); scene.add(content)
    orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }
    const w: NonNullable<typeof world.current> = { r, scene, cam, orbit, content, px: null, fig: null, g: null, framed: false }
    world.current = w
    let raf = 0
    const loop = () => { raf = requestAnimationFrame(loop); r.render(scene, cam) }
    const fit = () => { const b = el.getBoundingClientRect(); r.setSize(b.width, b.height, false); cam.aspect = b.width / Math.max(1, b.height); cam.updateProjectionMatrix() }
    const ro = new ResizeObserver(fit); ro.observe(el); fit(); loop()
    // the brush: a press with a tool other than View paints (the orbit waits); let go, the rig is kept
    const ray = new THREE.Raycaster()
    let stroke: { tool: ShellTool } | null = null
    const ndc = (e: PointerEvent) => { const b = r.domElement.getBoundingClientRect(); return new THREE.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1) }
    const hitAt = (e: PointerEvent): THREE.Vector3 | null => {
      if (!w.px) return null
      ray.setFromCamera(ndc(e), cam)
      return ray.intersectObjects(w.px.meshes, false)[0]?.point ?? null
    }
    const down = (e: PointerEvent) => {
      const tool = uiRef.current.shellTool
      if (e.button !== 0 || tool === 'view' || !openRef.current || tryRef.current !== 'stance' || !w.px) return
      const at = hitAt(e)
      if (!at) return
      undo.current.push(JSON.parse(JSON.stringify(edits.current))); if (undo.current.length > 40) undo.current.shift()
      stroke = { tool }
      orbit.enabled = false; r.domElement.setPointerCapture(e.pointerId)
      fns.current?.brush(at, tool)
    }
    const move = (e: PointerEvent) => { if (!stroke) return; const at = hitAt(e); if (at) fns.current?.brush(at, stroke.tool) }
    const up = (e: PointerEvent) => {
      if (!stroke) return
      const tool = stroke.tool; stroke = null; orbit.enabled = true
      if (r.domElement.hasPointerCapture(e.pointerId)) r.domElement.releasePointerCapture(e.pointerId)
      void fns.current?.keep(tool === 'remove')
    }
    r.domElement.addEventListener('pointerdown', down); r.domElement.addEventListener('pointermove', move); r.domElement.addEventListener('pointerup', up)
    ;(window as unknown as { __loom2ShellBench?: unknown }).__loom2ShellBench = {         // the driver's: a world point's place on the page, the rig's edits
      screen: (x: number, y: number, z: number): [number, number] => { const b = r.domElement.getBoundingClientRect(), q = new THREE.Vector3(x, y, z).project(cam); return [b.left + ((q.x + 1) / 2) * b.width, b.top + ((1 - q.y) / 2) * b.height] },
      joint: (j: string): [number, number, number] | null => { const o = w.fig?.joints[j as Joint]; if (!o) return null; const q = o.getWorldPosition(new THREE.Vector3()); return [q.x, q.y, q.z] },
      edits: () => edits.current,
      strokeAt: (x: number, y: number, z: number): void => {               // one stroke of the tool at a world point, as a press and a let-go there
        const tool = uiRef.current.shellTool
        if (tool === 'view' || !openRef.current || !w.px) return
        undo.current.push(JSON.parse(JSON.stringify(edits.current)))
        fns.current?.brush(new THREE.Vector3(x, y, z), tool); void fns.current?.keep(tool === 'remove') },
      pick: (x: number, y: number): boolean => { const b = r.domElement.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2(((x - b.left) / b.width) * 2 - 1, -((y - b.top) / b.height) * 2 + 1), cam); return !!w.px && ray.intersectObjects(w.px.meshes, false).length > 0 },
      vertex: (i: number): [number, number, number] | null => { const m = w.px?.meshes[0]; if (!m) return null; const a = m.geometry.attributes.position; return i < a.count ? [a.getX(i), a.getY(i), a.getZ(i)] : null } }
    return () => { cancelAnimationFrame(raf); ro.disconnect(); r.domElement.removeEventListener('pointerdown', down); r.domElement.removeEventListener('pointermove', move); r.domElement.removeEventListener('pointerup', up)
      w.px?.dispose(); clearContent(content); orbit.dispose(); r.dispose(); r.forceContextLoss(); r.domElement.remove(); world.current = null }
  }, [])

  /** The brush at a point: the picked joint's weight added, taken or smoothed within the radius (and at the mirrored point on the mirrored
   *  joint), or the faces there removed. */
  const brush = (at: THREE.Vector3, tool: ShellTool) => {
    const w = world.current
    if (!w?.px || !w.fig) return
    const s = uiRef.current, R = s.shellRadius, k = s.shellStrength
    const cx = (w.fig.joints.r_shoulder.getWorldPosition(new THREE.Vector3()).x + w.fig.joints.l_shoulder.getWorldPosition(new THREE.Vector3()).x) / 2
    const spots: [THREE.Vector3, string][] = [[at, s.shellJoint]]
    if (s.shellMirror) spots.push([new THREE.Vector3(2 * cx - at.x, at.y, at.z), mirrorJoint(s.shellJoint)])
    const segOf = (j: string) => w.px!.segments.findIndex((sg) => sg.j === j)
    const spineSeg = segOf('spine')
    for (const m of w.px.meshes) {
      const mi = String(m.userData.mesh), orig = m.userData.orig as Int32Array
      const pos = m.geometry.attributes.position as THREE.BufferAttribute
      const si = m.geometry.attributes.skinIndex as THREE.BufferAttribute, sw = m.geometry.attributes.skinWeight as THREE.BufferAttribute
      for (const [c, joint] of spots) {
        const seg = segOf(joint)
        if (tool !== 'remove' && seg < 0) continue
        const near: number[] = []
        for (let i = 0; i < pos.count; i++) { const dx = pos.getX(i) - c.x, dy = pos.getY(i) - c.y, dz = pos.getZ(i) - c.z; if (dx * dx + dy * dy + dz * dz < R * R) near.push(i) }
        if (!near.length) continue
        if (tool === 'cut') {                                                  // SB4: each triangle here wholly the limb's or the body's
          const limb = new Set(limbOf(joint).flatMap((j) => w.px!.segments.map((sg, k) => (sg.j === j ? k : -1)).filter((k) => k >= 0)))
          const painted = (edits.current.weights[mi] ??= {})
          const tris = new Set(near.map((i) => Math.floor(i / 3)))
          const cen = new THREE.Vector3()
          const nearest = (inside: boolean) => { let d = Infinity; w.px!.segments.forEach((sg, k) => { if (limb.has(k) === inside) d = Math.min(d, nearestOnSegment(cen, sg.a, sg.b)) }); return d }
          for (const t of tris) {
            const mean = new Map<number, number>()
            for (let q = 0; q < 3; q++) for (let k2 = 0; k2 < 4; k2++) { const sg = si.getComponent(t * 3 + q, k2), x = sw.getComponent(t * 3 + q, k2); if (x > 0) mean.set(sg, (mean.get(sg) ?? 0) + x / 3) }
            cen.set(0, 0, 0); for (let q = 0; q < 3; q++) cen.add(new THREE.Vector3(pos.getX(t * 3 + q), pos.getY(t * 3 + q), pos.getZ(t * 3 + q))); cen.divideScalar(3)
            const side = nearest(true) < nearest(false)                         // the side its middle is nearer: a clean seam (the weights' own 0.5 was ragged)
            const keep = [...mean].filter(([sg]) => limb.has(sg) === side)
            const slots = keep.length ? keep : [[side ? seg : (spineSeg >= 0 ? spineSeg : 0), 1] as [number, number]]
            const top = slots.sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((a, [, x]) => a + x, 0) || 1
            const next = [0, 0, 0, 0, 0, 0, 0, 0]; top.forEach(([sg, x], k2) => { next[k2] = sg; next[4 + k2] = Math.round((x / sum) * 1e4) / 1e4 })
            for (let q = 0; q < 3; q++) { const i = t * 3 + q; for (let k2 = 0; k2 < 4; k2++) { si.setComponent(i, k2, next[k2]); sw.setComponent(i, k2, next[4 + k2]) } painted[String(orig[i])] = next }
          }
          si.needsUpdate = true; sw.needsUpdate = true
          continue
        }
        if (tool === 'remove') {
          const gone = new Set(edits.current.removed[mi] ?? [])
          for (const i of near) { const t = Math.floor(i / 3); gone.add(Math.floor(orig[t * 3] / 3)); for (let q = 0; q < 3; q++) pos.setXYZ(t * 3 + q, pos.getX(t * 3), pos.getY(t * 3), pos.getZ(t * 3)) }   // shown gone at once
          edits.current.removed[mi] = [...gone].sort((a, b) => a - b)
          pos.needsUpdate = true
          continue
        }
        let mean = 0
        if (tool === 'smooth') { for (const i of near) for (let q = 0; q < 4; q++) if (si.getComponent(i, q) === seg) mean += sw.getComponent(i, q); mean /= near.length }
        const painted = (edits.current.weights[mi] ??= {})
        for (const i of near) {
          const d = Math.sqrt((pos.getX(i) - c.x) ** 2 + (pos.getY(i) - c.y) ** 2 + (pos.getZ(i) - c.z) ** 2), f = k * (1 - d / R) ** 2
          const slots = [0, 1, 2, 3].map((q) => si.getComponent(i, q)).concat([0, 1, 2, 3].map((q) => sw.getComponent(i, q)))
          const next = reweigh(slots, seg, tool === 'add' ? (x) => x + f * (1 - x) : tool === 'subtract' ? (x) => x * (1 - f) : (x) => x + f * (mean - x), spineSeg >= 0 ? spineSeg : 0)
          for (let q = 0; q < 4; q++) { si.setComponent(i, q, next[q]); sw.setComponent(i, q, next[4 + q]) }
          painted[String(orig[i])] = next
        }
        si.needsUpdate = true; sw.needsUpdate = true
      }
    }
    colour()
  }

  /** The rig kept as it is let go (`rebind`: faces removed — the weights are computed again without them). */
  const keep = async (rebind: boolean) => {
    const r = rigRef.current
    if (!r || !openRef.current) return
    try {
      const out = await saveShellRig(p.id, v.id, { ...r, weights: edits.current.weights, removed: edits.current.removed })
      setRig(out)
      if (rebind) setBindKey((x) => x + 1)
    } catch (e) { useSession.getState().toast(`The shell rig was not kept: ${(e as { detail?: string }).detail ?? e}`, 'error') }
  }

  /** The picked joint's weight as a heat map (blue none … red whole), and the torso's share the upper arms pull. */
  const colour = () => {
    const w = world.current
    if (!w?.px || !w.fig) return
    const seg = w.px.segments.findIndex((sg) => sg.j === uiRef.current.shellJoint)
    const arms = new Set(['r_shoulder', 'l_shoulder'].map((j) => JOINTS.indexOf(j as Joint)))
    const P = (j: Joint) => w.fig!.joints[j].getWorldPosition(new THREE.Vector3())
    const rs = P('r_shoulder'), ls = P('l_shoulder'), hip = P('root'), half = Math.abs(rs.x - ls.x) / 2, cx = (rs.x + ls.x) / 2
    let torso = 0, pull = 0
    for (const m of w.px.meshes) {
      const pos = m.geometry.attributes.position, si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight
      let col = m.geometry.attributes.color as THREE.BufferAttribute | undefined
      if (!col || col.count !== pos.count) { col = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3); m.geometry.setAttribute('color', col) }
      for (let i = 0; i < pos.count; i++) {
        let a = 0, arm = 0
        for (let q = 0; q < 4; q++) { const s = si.getComponent(i, q), x = sw.getComponent(i, q); if (s === seg) a += x; if (arms.has(s)) arm += x }
        col.setXYZ(i, 0.3 + 0.7 * a, 0.36 * (1 - a) + 0.12 * a, 0.42 * (1 - a) + 0.1 * a)
        if (Math.abs(pos.getX(i) - cx) < half * 0.85 && pos.getY(i) > hip.y && pos.getY(i) < rs.y - 0.08) { torso++; if (arm > 0.2) pull++ }
      }
      col.needsUpdate = true
    }
    setPulled(torso ? pull / torso : null)
  }

  // the bind: the shell by its version's rig, in the reference's stance
  useEffect(() => {
    const w = world.current
    if (!w || !shell || !rig) return
    let live = true
    setBinding(true)
    void (async () => {
      const model = await loadOnce(glb, shell, (id) => new GLTFLoader().loadAsync(api.assetUrl(id)).then((gltf) => gltf.scene))
      const stance = stanceOf(points as never)
      const fig = mannequin(new THREE.MeshBasicMaterial(), POSES.stand, stance, body)
      const g = new THREE.Group(); g.add(fig.root); g.updateMatrixWorld(true)
      fig.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.visible = false })
      const r = { ...rig, weights: edits.current.weights, removed: edits.current.removed, clean: rigRef.current?.clean ?? rig.clean, smooth: rigRef.current?.smooth ?? rig.smooth }
      const opts = { ...sceneBind(body, stance, points as never, fig.markers), ...(await rigBind(r as ShellRig, body, points, g)) }
      if (!live) return
      const px = bindProxy(model, fig.joints, fig.limbs, g, { preset: 'stand', joints: stance }, opts)
      w.px?.dispose(); clearContent(w.content)
      w.content.add(g); w.px = px; w.fig = fig; w.g = g
      const mat = new THREE.MeshLambertMaterial({ vertexColors: true })
      for (const m of px.meshes) { m.material = mat; w.content.add(m) }
      fns.current?.colour()
      fns.current?.pose(tryRef.current)
      if (!w.framed) {
        w.framed = true
        const H = body.height_m
        w.cam.position.set(0, H * 0.62, H * 2.6); w.orbit.target.set(0, H * 0.55, 0); w.orbit.update()
      }
      setBinding(false); setBound(true)
    })().catch((e) => { setBinding(false); useSession.getState().toast(`The shell could not be bound: ${e instanceof Error ? e.message : e}`, 'error') })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shell, rig?.method, rig?.shell_asset_id, bindKey, body, points])

  const pose = (t: string) => {
    const w = world.current
    if (!w?.fig || !w.g) return
    applyPose(w.fig.joints, t === 'arms_up' ? ARMS_UP : t === 'stance' ? POSES.stand : POSES[t] ?? POSES.stand, t === 'stance' ? stanceOf(points as never) : undefined)
    w.g.updateMatrixWorld(true)
  }
  useEffect(() => { fns.current = { brush, keep, colour, pose } })            // the handlers and effects call the latest
  useEffect(() => { fns.current?.pose(tryPose) }, [tryPose])
  useEffect(() => { fns.current?.colour() }, [u.shellJoint])

  const setMethod = async (m: ShellRig['method']) => {
    const r = rigRef.current
    if (!r || !open || r.method === m) return
    try { const out = await saveShellRig(p.id, v.id, { ...r, method: m, weights: edits.current.weights, removed: edits.current.removed }); setRig(out) }
    catch (e) { useSession.getState().toast(`The shell rig was not kept: ${(e as { detail?: string }).detail ?? e}`, 'error') }
  }
  const doUndo = () => { const prev = undo.current.pop(); if (!prev) return; edits.current = prev; void keep(true) }
  const reset = () => void askConfirm({ title: `Clear the weights painted and the faces removed on ${p.name}'s shell?`, okLabel: 'Clear', danger: true }).then((ok) => {
    if (!ok) return
    undo.current.push(JSON.parse(JSON.stringify(edits.current))); edits.current = { weights: {}, removed: {} }; void keep(true) })
  const paintedCount = Object.values(edits.current.weights).reduce((a, m) => a + Object.keys(m).length, 0)
  const removedCount = Object.values(edits.current.removed).reduce((a, l) => a + l.length, 0)

  if (!shell) return <div className="hint rig-none">No shell yet — make it from the A-pose (Body › Make the shell ▶)</div>
  return (
    <div className="skel-pane shell-bench" data-testid="shell-bench" data-bound={binding || !bound ? '0' : '1'}>
      <span className="lab">the shell as scenes bind it · {JOINT_LABEL[u.shellJoint as Joint] ?? u.shellJoint}'s weight{binding ? ' · binding…' : ''}</span>
      <div className="shell-tools" role="toolbar" aria-label="the shell's tools">
        <span className="segmented" role="group" aria-label="the weighting" data-testid="shell-method">
          {METHODS.map(([m, label, title]) => <button key={m} type="button" className={rig?.method === m ? 'active' : ''} aria-pressed={rig?.method === m} disabled={!open} title={title} data-method={m} onClick={() => void setMethod(m)}>{label}</button>)}
        </span>
        <Help text="How the shell follows the skeleton. The hybrid (default) keeps an arm from pulling the chest; heat, visibility and transfer are the other ways (E84). Pick a joint to see its weight (red = whole). Add, Subtract and Smooth paint the picked joint's weight under the brush; Cut parts the picked joint's limb from the body along the stroke (the faces there go wholly to one side, so they part when posed instead of stretching a web); Remove faces takes faces away (it leaves an opening). Clean and Smooth all tidy the whole shell. Mirror paints the other side too. Painting is done in the A-pose; the try row bends the shell to check. Each stroke is kept as it is let go." />
        <span className="sep" />
        <select aria-label="the joint" value={u.shellJoint} onChange={(e) => setUi({ shellJoint: e.target.value })} data-testid="shell-joint">
          {JOINTS.map((j) => <option key={j} value={j}>{JOINT_LABEL[j] ?? j}</option>)}
        </select>
        <span className="segmented" role="group" aria-label="the tool" data-testid="shell-tool">
          {(['view', 'add', 'subtract', 'smooth', 'cut', 'remove'] as const).map((t) => <button key={t} type="button" className={u.shellTool === t ? 'active' : ''} aria-pressed={u.shellTool === t} disabled={!open && t !== 'view'} data-tool={t}
            title={t === 'view' ? 'orbit and look (left drag turns, right drag pans, the wheel zooms)' : t === 'remove' ? 'take the faces under the brush away — a web at an armpit (it leaves an opening)'
              : t === 'cut' ? "part the picked joint's limb from the body along the stroke: each face under it goes wholly to one side, so they part when posed instead of stretching a web (no opening at rest)" : `${t} the picked joint's weight under the brush`}
            onClick={() => { setUi({ shellTool: t }); if (t !== 'view') setTry('stance') }}>{t === 'remove' ? 'remove faces' : t}</button>)}
        </span>
        <label className="shell-num" title="the brush's radius">r <input type="range" min={0.01} max={0.15} step={0.005} value={u.shellRadius} onChange={(e) => setUi({ shellRadius: Number(e.target.value) })} aria-label="the brush's radius" /><span className="mono">{Math.round(u.shellRadius * 100)} cm</span></label>
        <label className="shell-num" title="the brush's strength">s <input type="range" min={0.05} max={1} step={0.05} value={u.shellStrength} onChange={(e) => setUi({ shellStrength: Number(e.target.value) })} aria-label="the brush's strength" /><span className="mono">{u.shellStrength.toFixed(2)}</span></label>
        <button type="button" className={u.shellMirror ? 'active' : ''} aria-pressed={u.shellMirror} onClick={() => setUi({ shellMirror: !u.shellMirror })} title="paint the other side too (left ↔ right)">mirror</button>
        <label className="shell-num" title="every weight under this share dropped, the rest normalised — over the whole shell">clean <input type="range" min={0} max={0.2} step={0.01} value={tidy.clean} disabled={!open} onChange={(e) => setTidy({ ...tidy, clean: Number(e.target.value) })} aria-label="clean under" data-testid="shell-clean" /><span className="mono">{tidy.clean.toFixed(2)}</span></label>
        <label className="shell-num" title="the weights smoothed over the surface this many times — over the whole shell">smooth all <input type="range" min={0} max={20} step={1} value={tidy.smooth} disabled={!open} onChange={(e) => setTidy({ ...tidy, smooth: Number(e.target.value) })} aria-label="smooth all" data-testid="shell-smooth-all" /><span className="mono">{tidy.smooth}</span></label>
        <button type="button" disabled={!open || !undo.current.length} onClick={doUndo} title="the last stroke undone" data-testid="shell-undo">undo</button>
        <button type="button" className="quiet danger" disabled={!open || (!paintedCount && !removedCount)} onClick={reset} title="the weights painted and the faces removed cleared">reset</button>
      </div>
      <div ref={host} className="skel-3d" data-testid="shell-3d" />
      <div className="skel-motions" role="group" aria-label="try the shell" data-testid="shell-try">
        {TRIES.map(([k, label]) => <button key={k} type="button" className={tryPose === k ? 'active' : ''} aria-pressed={tryPose === k} data-try={k} onClick={() => { setTry(k); if (k !== 'stance') setUi({ shellTool: 'view' }) }}>{label}</button>)}
        <span className="spacer" />
        <span className="muted" data-testid="shell-state">{pulled != null ? `the arms pull ${Math.round(pulled * 100)} % of the torso` : ''}{paintedCount ? ` · ${paintedCount} painted` : ''}{removedCount ? ` · ${removedCount} faces removed` : ''}{rig?.stale ? ' · the rig was for an older shell' : ''}</span>
      </div>
    </div>
  )
}
