// D231 (proto01_rig 02 §9, SB1 + SB3 + SB4): the Shell bench — Clay › Skeleton's Shell part. The character's shell bound as every scene binds
// it (its version's shell rig: the weighting, the weights painted, the faces removed), in the reference's stance, orbited with the mouse;
// a joint's weight on it as a heat map. Its tools, as Blender's Weight Paint and its face delete: Add, Subtract and Smooth the picked
// joint's weight under a brush (mirrored left to right), Remove faces (a web at an armpit taken away); Undo; kept as it is let go (no save
// step, D191). D232 (§11): tools, not presets — Body's skeleton drawn on the shell and posed by hand (a joint clicked takes the rotate
// handle, a hand or foot the move handle with the arm or leg following, the pose editor's two-bone IK; Rest back to the reference's
// stance), painting in any pose (the hit mapped back to the rest surface), a ring showing the brush, Pick (the joint under the brush), Draw
// (the picked joint toward a set weight: 1 = the region is that joint's), every joint's region in its own colour, and Grow / Shrink (the
// picked region's edge moved a ring over the surface).
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import { useEffect, useRef, useState } from 'react'
import { api } from '../../api/client'
import type { Profile, ShellRig } from '../../api/types'
import { Help } from '../../frame/Help'
import { say } from '../../frame/say'
import { askConfirm, useSession } from '../../store/session'
import type { Body } from './body'
import { applyPose, JOINTS, mannequin, POSES, type Joint, type Mannequin } from './builders'
import { clearContent, loadOnce } from './gpu'
import { figureChain, solveTwoBone, type Chain } from './ik'
import { withFit, bindProxy, sceneBind, stanceOf, type Proxy } from './proxy'
import { changeShellRig, loadShellRig, rigBind } from './shellRig'
import { nearestOnSegment, reweigh, surfaceGraph, type Graph } from './shellWeights'
import { setUi, useUi } from './benchState'

type Version = Profile['versions'][number]
export type ShellTool = 'view' | 'pose' | 'pick' | 'draw' | 'add' | 'subtract' | 'smooth' | 'remove' | 'cut'
type Edits = { weights: Record<string, Record<string, number[]>>; removed: Record<string, number[]> }
const METHODS: [ShellRig['method'], string, string][] = [
  ['sleeves', 'hybrid', "the heat, each arm held to what the fitted mannequin gives it (E84: the chest kept off the arms) — the default"],
  ['heat', 'heat', 'bone heat over the surface (E36): smooth hems and laps, but an arm beside the body pulls it'],
  ['visible', 'visibility', 'bone heat where a bone sees the surface (Blender\'s Automatic Weights)'],
  ['transfer', 'transfer', 'the fitted mannequin\'s own weights, the rest filled in (Robust Weight Transfer)']]
const JOINT_LABEL: Partial<Record<Joint, string>> = { head: 'head', neck: 'neck', spine: 'spine', root: 'hips', r_shoulder: 'R upper arm', l_shoulder: 'L upper arm', r_elbow: 'R forearm',
  l_elbow: 'L forearm', r_hip: 'R thigh', l_hip: 'L thigh', r_knee: 'R shin', l_knee: 'L shin' }
const TOOLS: [ShellTool, string, string][] = [
  ['view', 'view', 'orbit and look (left drag turns, right drag pans, the wheel zooms)'],
  ['pose', 'pose', 'move the skeleton by hand: click a joint to turn it with the handle, a hand or foot (the squares) to move it — the arm or leg follows'],
  ['pick', 'pick', 'click the shell: the joint whose region it is becomes the picked joint'],
  ['draw', 'draw', "paint the picked joint's weight toward the set weight under the brush (1: the region is that joint's)"],
  ['add', 'add', "add the picked joint's weight under the brush"],
  ['subtract', 'subtract', "take the picked joint's weight away under the brush"],
  ['smooth', 'smooth', "even the picked joint's weight under the brush"],
  ['cut', 'cut', "part the picked joint's limb from the body along the stroke: each face under it goes wholly to one side, so they part when posed instead of stretching a web (no opening at rest)"],
  ['remove', 'remove faces', 'take the faces under the brush away — a web at an armpit (it leaves an opening)']]
const PAINTS = new Set<ShellTool>(['pick', 'draw', 'add', 'subtract', 'smooth', 'cut', 'remove'])
const ENDS: [Chain, string][] = [['r_arm', 'R hand'], ['l_arm', 'L hand'], ['r_leg', 'R foot'], ['l_leg', 'L foot']]
/** The regions' colours, one per joint in JOINTS' order (distinct hues; the picked one drawn brighter). */
const PALETTE = [0xd94848, 0x4fb35a, 0xe0c43c, 0x4a72d8, 0xf08a3a, 0x9a4fc4, 0x46c8c8, 0xdb5fc8, 0xa8d23c, 0xf0a8a8, 0x2a9090, 0xc8b0f0].map((c) => new THREE.Color(c))
/** SB4: the limb a joint belongs to — what a Cut parts from the rest (an arm, a leg, the neck and head; the body for the trunk's joints). */
const LIMBS: string[][] = [['r_shoulder', 'r_elbow'], ['l_shoulder', 'l_elbow'], ['r_hip', 'r_knee'], ['l_hip', 'l_knee'], ['neck', 'head'], ['root', 'spine']]
const limbOf = (j: string) => LIMBS.find((l) => l.includes(j)) ?? [j]
const mirrorJoint = (j: string) => (j.startsWith('r_') ? `l_${j.slice(2)}` : j.startsWith('l_') ? `r_${j.slice(2)}` : j)
type Hit = { point: THREE.Vector3; rest: THREE.Vector3; normal: THREE.Vector3; mesh: THREE.SkinnedMesh; ids: number[]; bary: THREE.Vector3 }

export function ShellBench({ p, v, body }: { p: Profile; v: Version; body: Body }) {
  const host = useRef<HTMLDivElement>(null)
  const u = useUi()
  const shell = v.shell_asset_id ?? null
  const points = withFit(v.body_points ?? null, v.fit)                     // D236: the stance's values
  const open = v.state === 'open'
  const [rig, setRig] = useState<ShellRig | null>(null)
  const [binding, setBinding] = useState(false)
  const [bound, setBound] = useState(false)                                   // a bind finished (the driver waits on it)
  const [pulled, setPulled] = useState<number | null>(null)
  const [posed, setPosed] = useState(false)                                   // D232: the skeleton moved by hand (Rest puts it back)
  const [grabbed, setGrabbed] = useState<string | null>(null)                 // the joint or hand / foot on the handle
  const world = useRef<{ r: THREE.WebGLRenderer; scene: THREE.Scene; cam: THREE.PerspectiveCamera; orbit: OrbitControls; content: THREE.Group
    px: Proxy | null; fig: Mannequin | null; g: THREE.Group | null; framed: boolean
    gizmo: TransformControls; sk: THREE.Group; ring: THREE.Mesh; picks: THREE.Object3D[]; sync: (() => void) | null
    cx: number; rest: { rs: THREE.Vector3; ls: THREE.Vector3; hip: THREE.Vector3 } | null; ik: { chain: Chain; proxy: THREE.Object3D } | null
    graphs: WeakMap<THREE.BufferGeometry, Graph> } | null>(null)
  const glb = useRef<{ id: string; p: Promise<THREE.Object3D> } | null>(null)
  const edits = useRef<Edits>({ weights: {}, removed: {} })
  const undo = useRef<Edits[]>([])
  const rigRef = useRef(rig); useEffect(() => { rigRef.current = rig }, [rig])
  const uiRef = useRef(u); useEffect(() => { uiRef.current = u })
  const openRef = useRef(open); useEffect(() => { openRef.current = open }, [open])
  const posedRef = useRef(posed); useEffect(() => { posedRef.current = posed }, [posed])
  const [bindKey, setBindKey] = useState(0)                                    // a new bind: the rig's way or faces changed, an undo
  const [tidy, setTidy] = useState({ clean: 0, smooth: 0 })                    // SB4: the rig's tidying, kept 0.4 s after the last change
  const tidied = useRef(tidy)                                                 // D280: the tidying last read or sent, so a value put back while one is being kept is kept too
  const fns = useRef<{ brush: (at: THREE.Vector3, tool: ShellTool) => void; keep: (rebind: boolean) => Promise<void>; colour: () => void; rest: () => void
    grab: (what: { joint?: Joint; chain?: Chain } | null) => void; pick: (h: Hit) => void } | null>(null)

  // the version's rig
  useEffect(() => {
    let live = true
    void loadShellRig(p.id, v.id).then((r) => { if (!live || !r) return; setRig(r); tidied.current = { clean: r.clean ?? 0, smooth: r.smooth ?? 0 }; setTidy(tidied.current); edits.current = { weights: JSON.parse(JSON.stringify(r.stale ? {} : r.weights ?? {})), removed: JSON.parse(JSON.stringify(r.stale ? {} : r.removed ?? {})) }; undo.current = []; setBindKey((k) => k + 1) })
    return () => { live = false }
  }, [p.id, v.id, shell, u.shellRigTick])                                    // D234: the weighting's rack kept the rig

  useEffect(() => {                                                          // SB4: the tidying kept, and the shell bound again with it
    if (!rigRef.current || !open || (tidied.current.clean === tidy.clean && tidied.current.smooth === tidy.smooth)) return
    const t = window.setTimeout(() => { tidied.current = tidy; void changeShellRig(p.id, v.id, () => ({ ...tidy, ...edits.current }))
      .then((out) => { setRig(out); setBindKey((x) => x + 1) }).catch((e) => useSession.getState().toast(`${say('The shell rig was not kept', 'Not kept')}: ${(e as { detail?: string }).detail ?? e}`, 'error')) }, 400)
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
    const gizmo = new TransformControls(cam, r.domElement); gizmo.setSize(0.8)    // D232: the pose editor's handle (ST2)
    scene.add(gizmo.getHelper())
    const sk = new THREE.Group(); scene.add(sk)
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false, side: THREE.DoubleSide }))
    ring.renderOrder = 12; ring.visible = false; scene.add(ring)
    const w: NonNullable<typeof world.current> = { r, scene, cam, orbit, content, px: null, fig: null, g: null, framed: false, gizmo, sk, ring, picks: [], sync: null,
      cx: 0, rest: null, ik: null, graphs: new WeakMap() }
    world.current = w
    gizmo.addEventListener('dragging-changed', (e) => { orbit.enabled = !(e as unknown as { value: boolean }).value })
    gizmo.addEventListener('objectChange', () => { if (w.ik) solveIk(w); setPosed(true) })
    let raf = 0
    const loop = () => { raf = requestAnimationFrame(loop); w.sync?.(); r.render(scene, cam) }
    const fit = () => { const b = el.getBoundingClientRect(); r.setSize(b.width, b.height, false); cam.aspect = b.width / Math.max(1, b.height); cam.updateProjectionMatrix() }
    const ro = new ResizeObserver(fit); ro.observe(el); fit(); loop()
    // the brush: a press with a paint tool paints (the orbit waits); let go, the rig is kept. Pose: a press on a joint or a hand / foot takes the handle
    const ray = new THREE.Raycaster()
    let stroke: { tool: ShellTool } | null = null
    let press: [number, number] | null = null
    const ndcOf = (x: number, y: number) => { const b = r.domElement.getBoundingClientRect(); return new THREE.Vector2(((x - b.left) / b.width) * 2 - 1, -((y - b.top) / b.height) * 2 + 1) }
    const hitAt = (x: number, y: number): Hit | null => {
      if (!w.px) return null
      ray.setFromCamera(ndcOf(x, y), cam)
      const h = ray.intersectObjects(w.px.meshes, false)[0]
      if (!h?.face) return null
      const m = h.object as THREE.SkinnedMesh
      const ids = [h.face.a, h.face.b, h.face.c]
      const posedAt = ids.map((i) => m.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(m.matrixWorld))
      const tri = new THREE.Triangle(posedAt[0], posedAt[1], posedAt[2])
      const bary = tri.getBarycoord(h.point, new THREE.Vector3()) ?? new THREE.Vector3(1 / 3, 1 / 3, 1 / 3)
      const pos = m.geometry.attributes.position as THREE.BufferAttribute
      const rest = new THREE.Vector3()                                         // the hit on the rest surface: the brush paints in any pose
      ids.forEach((i, k) => rest.addScaledVector(new THREE.Vector3().fromBufferAttribute(pos, i), bary.getComponent(k)))
      return { point: h.point.clone(), rest, normal: tri.getNormal(new THREE.Vector3()), mesh: m, ids, bary }
    }
    const showRing = (h: Hit | null) => {
      const tool = uiRef.current.shellTool
      ring.visible = !!h && PAINTS.has(tool) && tool !== 'pick' && openRef.current
      if (!h || !ring.visible) return
      ring.position.copy(h.point).addScaledVector(h.normal, 0.003)
      ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), h.normal)
      ring.scale.setScalar(uiRef.current.shellRadius)
    }
    const down = (e: PointerEvent) => {
      if (e.button !== 0 || gizmo.dragging || gizmo.axis !== null) return    // the handle takes its own press
      const tool = uiRef.current.shellTool
      press = [e.clientX, e.clientY]
      if (tool === 'pose') {
        ray.setFromCamera(ndcOf(e.clientX, e.clientY), cam)
        const h = ray.intersectObjects(w.picks, false)[0]
        if (h) fns.current?.grab(h.object.userData as { joint?: Joint; chain?: Chain })
        return
      }
      if (tool === 'view' || !openRef.current || !w.px) return
      const h = hitAt(e.clientX, e.clientY)
      if (!h) return
      if (tool === 'pick') { fns.current?.pick(h); return }
      undo.current.push(JSON.parse(JSON.stringify(edits.current))); if (undo.current.length > 40) undo.current.shift()
      stroke = { tool }
      orbit.enabled = false; r.domElement.setPointerCapture(e.pointerId)
      fns.current?.brush(h.rest, tool)
    }
    const move = (e: PointerEvent) => {
      const h = PAINTS.has(uiRef.current.shellTool) ? hitAt(e.clientX, e.clientY) : null
      showRing(h)
      if (stroke && h) fns.current?.brush(h.rest, stroke.tool)
    }
    const up = (e: PointerEvent) => {
      const at = press; press = null
      if (uiRef.current.shellTool === 'pose' && at && Math.hypot(e.clientX - at[0], e.clientY - at[1]) < 4 && !gizmo.dragging) {
        ray.setFromCamera(ndcOf(e.clientX, e.clientY), cam)
        if (!ray.intersectObjects(w.picks, false).length && gizmo.axis === null) fns.current?.grab(null)   // a click on nothing lets the handle go
      }
      if (!stroke) return
      const tool = stroke.tool; stroke = null; orbit.enabled = true
      if (r.domElement.hasPointerCapture(e.pointerId)) r.domElement.releasePointerCapture(e.pointerId)
      void fns.current?.keep(tool === 'remove')
    }
    const leave = () => { ring.visible = false }
    r.domElement.addEventListener('pointerdown', down); r.domElement.addEventListener('pointermove', move); r.domElement.addEventListener('pointerup', up); r.domElement.addEventListener('pointerleave', leave)
    ;(window as unknown as { __loom2ShellBench?: unknown }).__loom2ShellBench = {         // the driver's: a world point's place on the page, the rig's edits
      screen: (x: number, y: number, z: number): [number, number] => { const b = r.domElement.getBoundingClientRect(), q = new THREE.Vector3(x, y, z).project(cam); return [b.left + ((q.x + 1) / 2) * b.width, b.top + ((1 - q.y) / 2) * b.height] },
      joint: (j: string): [number, number, number] | null => { const o = w.fig?.joints[j as Joint]; if (!o) return null; const q = o.getWorldPosition(new THREE.Vector3()); return [q.x, q.y, q.z] },
      edits: () => edits.current,
      strokeAt: (x: number, y: number, z: number): void => {               // one stroke of the tool at a rest point, as a press and a let-go there
        const tool = uiRef.current.shellTool
        if (!PAINTS.has(tool) || tool === 'pick' || !openRef.current || !w.px) return
        undo.current.push(JSON.parse(JSON.stringify(edits.current)))
        fns.current?.brush(new THREE.Vector3(x, y, z), tool); void fns.current?.keep(tool === 'remove') },
      pick: (x: number, y: number): boolean => !!hitAt(x, y),
      vertex: (i: number): [number, number, number] | null => { const m = w.px?.meshes[0]; if (!m) return null; const a = m.geometry.attributes.position; return i < a.count ? [a.getX(i), a.getY(i), a.getZ(i)] : null },
      posedVertex: (i: number): [number, number, number] | null => { const m = w.px?.meshes[0] as THREE.SkinnedMesh | undefined; if (!m || i >= m.geometry.attributes.position.count) return null; const q = m.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(m.matrixWorld); return [q.x, q.y, q.z] },
      turn: (j: string, deg: [number, number, number]): void => {            // a joint turned as the handle would (degrees, its own frame)
        const o = w.fig?.joints[j as Joint]; if (!o) return
        o.rotation.set(THREE.MathUtils.degToRad(deg[0]), THREE.MathUtils.degToRad(deg[1]), THREE.MathUtils.degToRad(deg[2]), 'YXZ'); w.g?.updateMatrixWorld(true); setPosed(true) },
      grab: (what: { joint?: string; chain?: string } | null): void => fns.current?.grab(what as never),
      grabbed: () => (!gizmo.object ? null : w.ik ? w.ik.chain : JOINTS.find((j) => w.fig?.joints[j] === gizmo.object) ?? null),
      weightAt: (i: number, j: string): number => { const m = w.px?.meshes[0]; const seg = w.px?.segments.findIndex((s) => s.j === j) ?? -1; if (!m || seg < 0) return 0; let a = 0; for (let q = 0; q < 4; q++) if (m.geometry.attributes.skinIndex.getComponent(i, q) === seg) a += m.geometry.attributes.skinWeight.getComponent(i, q); return a } }
    return () => { cancelAnimationFrame(raf); ro.disconnect(); r.domElement.removeEventListener('pointerdown', down); r.domElement.removeEventListener('pointermove', move); r.domElement.removeEventListener('pointerup', up); r.domElement.removeEventListener('pointerleave', leave)
      gizmo.detach(); gizmo.dispose(); w.px?.dispose(); clearContent(content); clearContent(sk); orbit.dispose(); r.dispose(); r.forceContextLoss(); r.domElement.remove(); world.current = null }
  }, [])

  /** The brush at a rest point: the picked joint's weight drawn, added, taken or smoothed within the radius (and at the mirrored point on the
   *  mirrored joint), or the faces there cut or removed. */
  const brush = (at: THREE.Vector3, tool: ShellTool) => {
    const w = world.current
    if (!w?.px || !w.fig) return
    const s = uiRef.current, R = s.shellRadius, k = s.shellStrength, target = s.shellWeight
    const spots: [THREE.Vector3, string][] = [[at, s.shellJoint]]
    if (s.shellMirror) spots.push([new THREE.Vector3(2 * w.cx - at.x, at.y, at.z), mirrorJoint(s.shellJoint)])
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
          const limb = new Set(limbOf(joint).flatMap((j) => w.px!.segments.map((sg, k2) => (sg.j === j ? k2 : -1)).filter((k2) => k2 >= 0)))
          const painted = (edits.current.weights[mi] ??= {})
          const tris = new Set(near.map((i) => Math.floor(i / 3)))
          const cen = new THREE.Vector3()
          const nearest = (inside: boolean) => { let d = Infinity; w.px!.segments.forEach((sg, k2) => { if (limb.has(k2) === inside) d = Math.min(d, nearestOnSegment(cen, sg.a, sg.b)) }); return d }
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
        const f0 = tool === 'draw' ? (f: number) => (x: number) => x + f * (target - x) : tool === 'add' ? (f: number) => (x: number) => x + f * (1 - x)
          : tool === 'subtract' ? (f: number) => (x: number) => x * (1 - f) : (f: number) => (x: number) => x + f * (mean - x)
        for (const i of near) {
          const d = Math.sqrt((pos.getX(i) - c.x) ** 2 + (pos.getY(i) - c.y) ** 2 + (pos.getZ(i) - c.z) ** 2), f = k * (1 - d / R) ** 2
          const slots = [0, 1, 2, 3].map((q) => si.getComponent(i, q)).concat([0, 1, 2, 3].map((q) => sw.getComponent(i, q)))
          const next = reweigh(slots, seg, f0(f), spineSeg >= 0 ? spineSeg : 0)
          for (let q = 0; q < 4; q++) { si.setComponent(i, q, next[q]); sw.setComponent(i, q, next[4 + q]) }
          painted[String(orig[i])] = next
        }
        si.needsUpdate = true; sw.needsUpdate = true
      }
    }
    colour()
  }

  /** D232: Grow / Shrink — the picked joint's region moved a ring over the surface (each vertex takes the most / least of its own and its
   *  neighbours' weight for that joint; mirrored with the mirror on). */
  const region = (op: 'grow' | 'shrink') => {
    const w = world.current
    if (!w?.px || !openRef.current) return
    undo.current.push(JSON.parse(JSON.stringify(edits.current))); if (undo.current.length > 40) undo.current.shift()
    const s = uiRef.current
    const joints = s.shellMirror && mirrorJoint(s.shellJoint) !== s.shellJoint ? [s.shellJoint, mirrorJoint(s.shellJoint)] : [s.shellJoint]
    const spineSeg = w.px.segments.findIndex((sg) => sg.j === 'spine')
    let changed = 0
    for (const m of w.px.meshes) {
      const mi = String(m.userData.mesh), orig = m.userData.orig as Int32Array
      const pos = m.geometry.attributes.position as THREE.BufferAttribute
      const si = m.geometry.attributes.skinIndex as THREE.BufferAttribute, sw = m.geometry.attributes.skinWeight as THREE.BufferAttribute
      let g = w.graphs.get(m.geometry)
      if (!g) { g = surfaceGraph(pos); w.graphs.set(m.geometry, g) }
      for (const j of joints) {
        const seg = w.px.segments.findIndex((sg) => sg.j === j)
        if (seg < 0) continue
        const of = (i: number) => { let a = 0; for (let q = 0; q < 4; q++) if (si.getComponent(i, q) === seg) a += sw.getComponent(i, q); return a }
        const W = new Float64Array(g.m), n = new Float64Array(g.m)
        for (let i = 0; i < g.n; i++) { W[g.ids[i]] += of(i); n[g.ids[i]]++ }
        for (let x = 0; x < g.m; x++) W[x] = n[x] ? W[x] / n[x] : 0
        const N = Float64Array.from(W)
        for (let e = 0; e < g.ea.length; e++) {
          const a = g.ea[e], b = g.eb[e]
          if (op === 'grow') { N[a] = Math.max(N[a], W[b]); N[b] = Math.max(N[b], W[a]) } else { N[a] = Math.min(N[a], W[b]); N[b] = Math.min(N[b], W[a]) }
        }
        const painted = (edits.current.weights[mi] ??= {})
        for (let i = 0; i < g.n; i++) {
          const want = N[g.ids[i]]
          if (Math.abs(want - of(i)) < 1e-3) continue
          const slots = [0, 1, 2, 3].map((q) => si.getComponent(i, q)).concat([0, 1, 2, 3].map((q) => sw.getComponent(i, q)))
          const next = reweigh(slots, seg, () => want, spineSeg >= 0 ? spineSeg : 0)
          for (let q = 0; q < 4; q++) { si.setComponent(i, q, next[q]); sw.setComponent(i, q, next[4 + q]) }
          painted[String(orig[i])] = next; changed++
        }
        si.needsUpdate = true; sw.needsUpdate = true
      }
    }
    colour()
    if (changed) void keep(false)
    else undo.current.pop()
  }

  /** The rig kept as it is let go (`rebind`: faces removed — the weights are computed again without them). */
  const keep = async (rebind: boolean) => {
    if (!rigRef.current || !openRef.current) return
    try {
      const out = await changeShellRig(p.id, v.id, () => ({ ...edits.current }))
      setRig(out)
      if (rebind) setBindKey((x) => x + 1)
    } catch (e) { useSession.getState().toast(`${say('The shell rig was not kept', 'Not kept')}: ${(e as { detail?: string }).detail ?? e}`, 'error') }
  }

  /** The picked joint's weight as a heat map (blue none … red whole), or every joint's region in its colour; and the torso's share the upper
   *  arms pull (measured on the rest surface, so a pose does not change it). */
  const colour = () => {
    const w = world.current
    if (!w?.px || !w.fig || !w.rest) return
    const regions = uiRef.current.shellShow === 'regions'
    const seg = w.px.segments.findIndex((sg) => sg.j === uiRef.current.shellJoint)
    const arms = new Set(['r_shoulder', 'l_shoulder'].map((j) => w.px!.segments.findIndex((sg) => sg.j === j)))
    const { rs, ls, hip } = w.rest, half = Math.abs(rs.x - ls.x) / 2, cx = (rs.x + ls.x) / 2
    let torso = 0, pull = 0
    const c = new THREE.Color()
    for (const m of w.px.meshes) {
      const pos = m.geometry.attributes.position, si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight
      let col = m.geometry.attributes.color as THREE.BufferAttribute | undefined
      if (!col || col.count !== pos.count) { col = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3); m.geometry.setAttribute('color', col) }
      for (let i = 0; i < pos.count; i++) {
        let a = 0, arm = 0
        if (regions) c.setRGB(0, 0, 0)
        for (let q = 0; q < 4; q++) {
          const s = si.getComponent(i, q), x = sw.getComponent(i, q)
          if (s === seg) a += x
          if (arms.has(s)) arm += x
          if (regions && x > 0) { const k = PALETTE[s % PALETTE.length]; c.r += k.r * x; c.g += k.g * x; c.b += k.b * x }
        }
        if (regions) { const lift = 0.45 + 0.55 * a; col.setXYZ(i, c.r * lift + 0.25 * a, c.g * lift + 0.25 * a, c.b * lift + 0.25 * a) }
        else col.setXYZ(i, 0.3 + 0.7 * a, 0.36 * (1 - a) + 0.12 * a, 0.42 * (1 - a) + 0.1 * a)
        if (Math.abs(pos.getX(i) - cx) < half * 0.85 && pos.getY(i) > hip.y && pos.getY(i) < rs.y - 0.08) { torso++; if (arm > 0.2) pull++ }
      }
      col.needsUpdate = true
    }
    setPulled(torso ? pull / torso : null)
  }

  /** D232: the skeleton over the shell — a dot per joint, a square per hand and foot, the bones as lines; drawn through the shell. */
  const drawSkeleton = (w: NonNullable<typeof world.current>, fig: Mannequin) => {
    clearContent(w.sk); w.picks = []
    const H = body.height_m, rad = 0.014 * H
    const dot = new THREE.SphereGeometry(rad, 12, 8), sq = new THREE.BoxGeometry(rad * 2, rad * 2, rad * 2)
    const mat = (c: number) => new THREE.MeshBasicMaterial({ color: c, depthTest: false, transparent: true, opacity: 0.9 })
    for (const j of JOINTS) { const o = new THREE.Mesh(dot, mat(0xffffff)); o.renderOrder = 11; o.userData = { joint: j }; o.name = j; w.sk.add(o); w.picks.push(o) }
    for (const [ch] of ENDS) { const o = new THREE.Mesh(sq, mat(0x9fd0ff)); o.renderOrder = 11; o.userData = { chain: ch }; o.name = ch; w.sk.add(o); w.picks.push(o) }
    const isJoint = new Set<THREE.Object3D>(JOINTS.map((j) => fig.joints[j]))
    const pairs: [() => THREE.Vector3, () => THREE.Vector3][] = []
    const at = (o: THREE.Object3D) => () => o.getWorldPosition(new THREE.Vector3())
    const end = (ch: Chain) => () => { const c = figureChain(fig.limbs, ch); return fig.joints[c.lower].localToWorld(new THREE.Vector3(0, -c.b, 0)) }
    for (const j of JOINTS) { let q = fig.joints[j].parent; while (q && !isJoint.has(q)) q = q.parent; if (q) pairs.push([at(q), at(fig.joints[j])]) }
    for (const [ch] of ENDS) pairs.push([at(fig.joints[figureChain(fig.limbs, ch).lower]), end(ch)])
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pairs.length * 6), 3))
    const lines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, opacity: 0.55 })); lines.renderOrder = 10; w.sk.add(lines)
    w.sync = () => {
      const tool = uiRef.current.shellTool, pick = uiRef.current.shellJoint
      const shown = tool === 'pose' ? 0.95 : 0.35
      w.picks.forEach((o) => {
        const d = o.userData as { joint?: Joint; chain?: Chain }
        o.position.copy(d.joint ? fig.joints[d.joint].getWorldPosition(new THREE.Vector3()) : end(d.chain!)())
        const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial
        m.opacity = shown; m.color.set(d.joint === pick ? 0xf0a040 : d.joint ? 0xffffff : 0x9fd0ff)
      })
      const a = lg.attributes.position as THREE.BufferAttribute
      pairs.forEach(([p0, p1], k) => { const x = p0(), y = p1(); a.setXYZ(k * 2, x.x, x.y, x.z); a.setXYZ(k * 2 + 1, y.x, y.y, y.z) })
      a.needsUpdate = true; lg.computeBoundingSphere()
      ;(lines.material as THREE.LineBasicMaterial).opacity = tool === 'pose' ? 0.8 : 0.3
    }
  }

  // the bind: the shell by its version's rig, bound in the reference's stance (a pose made by hand put back on after)
  useEffect(() => {
    const w = world.current
    if (!w || !shell || !rig) return
    let live = true
    setBinding(true)
    void (async () => {
      const model = await loadOnce(glb, shell, (id) => new GLTFLoader().loadAsync(api.assetUrl(id)).then((gltf) => gltf.scene))
      const stance = stanceOf(points as never)
      const held = posedRef.current && w.fig ? JOINTS.map((j) => w.fig!.joints[j].quaternion.clone()) : null
      const fig = mannequin(new THREE.MeshBasicMaterial(), POSES.stand, stance, body)
      const g = new THREE.Group(); g.add(fig.root); g.updateMatrixWorld(true)
      fig.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.visible = false })
      const r = { ...rig, weights: edits.current.weights, removed: edits.current.removed, clean: rigRef.current?.clean ?? rig.clean, smooth: rigRef.current?.smooth ?? rig.smooth }
      const opts = { ...sceneBind(body, stance, points as never, fig.markers), ...(await rigBind(r as ShellRig, body, points, g)) }
      if (!live) return
      const px = bindProxy(model, fig.joints, fig.limbs, g, { preset: 'stand', joints: stance }, opts)
      w.gizmo.detach(); w.ik?.proxy.removeFromParent(); w.ik = null; setGrabbed(null)
      w.px?.dispose(); clearContent(w.content)
      w.content.add(g); w.px = px; w.fig = fig; w.g = g
      const P = (j: Joint) => fig.joints[j].getWorldPosition(new THREE.Vector3())
      w.rest = { rs: P('r_shoulder'), ls: P('l_shoulder'), hip: P('root') }; w.cx = (w.rest.rs.x + w.rest.ls.x) / 2
      const mat = new THREE.MeshLambertMaterial({ vertexColors: true })
      for (const m of px.meshes) { m.material = mat; w.content.add(m) }
      drawSkeleton(w, fig)
      if (held) { JOINTS.forEach((j, k) => fig.joints[j].quaternion.copy(held[k])); g.updateMatrixWorld(true) }
      fns.current?.colour()
      if (!w.framed) {
        w.framed = true
        const H = body.height_m
        w.cam.position.set(0, H * 0.62, H * 2.6); w.orbit.target.set(0, H * 0.55, 0); w.orbit.update()
      }
      setBinding(false); setBound(true)
    })().catch((e) => { setBinding(false); useSession.getState().toast(`${say('The shell could not be bound', 'The 3D body could not follow the skeleton')}: ${e instanceof Error ? e.message : e}`, 'error') })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shell, rig?.method, rig?.shell_asset_id, bindKey, body, points])

  /** D232: a joint (the rotate handle, its own frame) or a hand / foot (the move handle; the arm or leg follows) on the handle; null lets go. */
  const grab = (what: { joint?: Joint; chain?: Chain } | null) => {
    const w = world.current
    if (!w?.fig) return
    w.gizmo.detach(); w.ik?.proxy.removeFromParent(); w.ik = null
    if (what?.joint && w.fig.joints[what.joint]) {
      w.gizmo.setMode('rotate'); w.gizmo.setSpace('local'); w.gizmo.attach(w.fig.joints[what.joint])
      setUi({ shellJoint: what.joint }); setGrabbed(what.joint)
    } else if (what?.chain) {
      const c = figureChain(w.fig.limbs, what.chain)
      const proxy = new THREE.Object3D(); proxy.position.copy(w.fig.joints[c.lower].localToWorld(new THREE.Vector3(0, -c.b, 0))); w.scene.add(proxy)
      w.ik = { chain: what.chain, proxy }
      w.gizmo.setMode('translate'); w.gizmo.setSpace('world'); w.gizmo.attach(proxy)
      setGrabbed(what.chain)
    } else setGrabbed(null)
  }
  /** D232: Rest — the skeleton back in the reference's stance. */
  const rest = () => {
    const w = world.current
    if (!w?.fig || !w.g) return
    grab(null)
    applyPose(w.fig.joints, POSES.stand, stanceOf(points as never))
    w.g.updateMatrixWorld(true); setPosed(false)
  }
  /** D232: Pick — the joint with the most weight at the hit (its nearest corner) becomes the picked joint. */
  const pick = (h: Hit) => {
    const w = world.current
    if (!w?.px) return
    const k = [0, 1, 2].reduce((a, b) => (h.bary.getComponent(b) > h.bary.getComponent(a) ? b : a), 0), i = h.ids[k]
    const si = h.mesh.geometry.attributes.skinIndex, sw = h.mesh.geometry.attributes.skinWeight
    let best = -1, bw = 0
    for (let q = 0; q < 4; q++) if (sw.getComponent(i, q) > bw) { bw = sw.getComponent(i, q); best = si.getComponent(i, q) }
    const j = w.px.segments[best]?.j
    if (j && (JOINTS as readonly string[]).includes(j)) setUi({ shellJoint: j })
  }
  useEffect(() => { fns.current = { brush, keep, colour, rest, grab, pick } })   // the handlers and effects call the latest
  useEffect(() => { fns.current?.colour() }, [u.shellJoint, u.shellShow])
  useEffect(() => { if (u.shellTool !== 'pose') fns.current?.grab(null) }, [u.shellTool])

  const setMethod = async (m: ShellRig['method']) => {
    if (!rigRef.current || !open) return
    try { setRig(await changeShellRig(p.id, v.id, (cur) => cur.method === m ? null : { method: m, ...edits.current })) }
    catch (e) { useSession.getState().toast(`${say('The shell rig was not kept', 'Not kept')}: ${(e as { detail?: string }).detail ?? e}`, 'error') }
  }
  const doUndo = () => { const prev = undo.current.pop(); if (!prev) return; edits.current = prev; void keep(true) }
  const reset = () => void askConfirm({ title: say(`Clear the weights painted and the faces removed on ${p.name}'s shell?`), okLabel: 'Clear', danger: true }).then((ok) => {
    if (!ok) return
    undo.current.push(JSON.parse(JSON.stringify(edits.current))); edits.current = { weights: {}, removed: {} }; void keep(true) })
  useEffect(() => {                                                          // the driver's Grow / Shrink and Rest, as the buttons
    const h = (window as unknown as { __loom2ShellBench?: Record<string, unknown> }).__loom2ShellBench
    if (h) { h.region = region; h.rest = rest; h.posed = () => posedRef.current }
  })
  const paintedCount = Object.values(edits.current.weights).reduce((a, m) => a + Object.keys(m).length, 0)
  const removedCount = Object.values(edits.current.removed).reduce((a, l) => a + l.length, 0)
  const jointName = JOINT_LABEL[u.shellJoint as Joint] ?? u.shellJoint
  const grabName = grabbed ? (JOINT_LABEL[grabbed as Joint] ?? ENDS.find(([c]) => c === grabbed)?.[1] ?? grabbed) : null

  if (!shell) return <div className="hint rig-none">{say('No shell yet — make it from the A-pose (Body › Make the shell ▶)', 'There is no 3D body yet.')}</div>
  return (
    <div className="skel-pane shell-bench" data-testid="shell-bench" data-bound={binding || !bound ? '0' : '1'} data-posed={posed ? '1' : '0'}>
      <span className="lab">{say('the shell as scenes bind it', 'the 3D body')} · {u.shellShow === 'regions' ? 'every joint\'s region' : `${jointName}'s weight`}{binding ? ' · binding…' : ''}</span>
      <div className="shell-tools" role="toolbar" aria-label={say("the shell's tools", 'tools for the surface')}>
        <span className="segmented" role="group" aria-label="the weighting" data-testid="shell-method">
          {METHODS.map(([m, label, title]) => <button key={m} type="button" className={rig?.method === m ? 'active' : ''} aria-pressed={rig?.method === m} disabled={!open} title={say(title)} data-method={m} onClick={() => void setMethod(m)}>{label}</button>)}
        </span>
        <Help text={say("How the shell follows the skeleton. The hybrid (default) keeps an arm from pulling the chest; heat, visibility and transfer are the other ways (E84). Pose moves the skeleton by hand: click a joint (a dot) and turn it with the handle, or a hand or foot (a square) and move it — the arm or leg follows; Rest puts it back. Paint in any pose: Pick takes the joint under the brush, Draw paints the picked joint toward the weight set (1: the region is that joint's), Add, Subtract and Smooth change it; Regions shows every joint's region in its colour; Grow and Shrink move the picked region's edge a ring over the surface. Cut parts the picked joint's limb from the body along the stroke; Remove faces takes faces away (it leaves an opening). Clean and Smooth all tidy the whole shell. Mirror does the other side too. Each stroke is kept as it is let go.")} />
        <span className="sep" />
        <select aria-label="the joint" value={u.shellJoint} onChange={(e) => setUi({ shellJoint: e.target.value })} data-testid="shell-joint">
          {JOINTS.map((j) => <option key={j} value={j}>{JOINT_LABEL[j] ?? j}</option>)}
        </select>
        <span className="segmented" role="group" aria-label={say('what the shell shows')} data-testid="shell-show">
          <button type="button" className={u.shellShow === 'joint' ? 'active' : ''} aria-pressed={u.shellShow === 'joint'} data-show="joint" title="the picked joint's weight: blue none … red whole" onClick={() => setUi({ shellShow: 'joint' })}>weight</button>
          <button type="button" className={u.shellShow === 'regions' ? 'active' : ''} aria-pressed={u.shellShow === 'regions'} data-show="regions" title="every joint's region in its own colour, the picked one brighter" onClick={() => setUi({ shellShow: 'regions' })}>regions</button>
        </span>
        <span className="segmented" role="group" aria-label="the tool" data-testid="shell-tool">
          {TOOLS.map(([t, label, title]) => <button key={t} type="button" className={u.shellTool === t ? 'active' : ''} aria-pressed={u.shellTool === t} disabled={!open && t !== 'view' && t !== 'pose'} data-tool={t}
            title={say(title)} onClick={() => setUi({ shellTool: t })}>{label}</button>)}
        </span>
        <label className="shell-num" title="the brush's radius">{say('r', 'brush')} <input type="range" min={0.01} max={0.15} step={0.005} value={u.shellRadius} onChange={(e) => setUi({ shellRadius: Number(e.target.value) })} aria-label="the brush's radius" /><span className="mono">{Math.round(u.shellRadius * 100)} cm</span></label>
        <label className="shell-num" title="the brush's strength">{say('s', 'strength')} <input type="range" min={0.05} max={1} step={0.05} value={u.shellStrength} onChange={(e) => setUi({ shellStrength: Number(e.target.value) })} aria-label="the brush's strength" /><span className="mono">{u.shellStrength.toFixed(2)}</span></label>
        {u.shellTool === 'draw' && <label className="shell-num" title="the weight Draw paints the picked joint toward (1: the region is that joint's; 0: none of it)">{say('w', 'weight')} <input type="range" min={0} max={1} step={0.05} value={u.shellWeight} onChange={(e) => setUi({ shellWeight: Number(e.target.value) })} aria-label="the weight drawn" data-testid="shell-weight" /><span className="mono">{u.shellWeight.toFixed(2)}</span></label>}
        <button type="button" className={u.shellMirror ? 'active' : ''} aria-pressed={u.shellMirror} onClick={() => setUi({ shellMirror: !u.shellMirror })} title="paint the other side too (left ↔ right)">mirror</button>
        <label className="shell-num" title={say('every weight under this share dropped, the rest normalised — over the whole shell')}>clean <input type="range" min={0} max={0.2} step={0.01} value={tidy.clean} disabled={!open} onChange={(e) => setTidy({ ...tidy, clean: Number(e.target.value) })} aria-label="clean under" data-testid="shell-clean" /><span className="mono">{tidy.clean.toFixed(2)}</span></label>
        <label className="shell-num" title={say('the weights smoothed over the surface this many times — over the whole shell')}>smooth all <input type="range" min={0} max={20} step={1} value={tidy.smooth} disabled={!open} onChange={(e) => setTidy({ ...tidy, smooth: Number(e.target.value) })} aria-label="smooth all" data-testid="shell-smooth-all" /><span className="mono">{tidy.smooth}</span></label>
        <button type="button" disabled={!open || !undo.current.length} onClick={doUndo} title="the last stroke undone" data-testid="shell-undo">undo</button>
        <button type="button" className="quiet danger" disabled={!open || (!paintedCount && !removedCount)} onClick={reset} title="the weights painted and the faces removed cleared">reset</button>
      </div>
      <div ref={host} className="skel-3d" data-testid="shell-3d" />
      <div className="skel-motions shell-pose" role="group" aria-label="the pose and the region" data-testid="shell-pose">
        <button type="button" disabled={!posed} onClick={rest} title={say("the skeleton back in the reference's stance (the A-pose)")} data-testid="shell-rest">rest</button>
        <button type="button" disabled={!open} onClick={() => region('grow')} title={`${jointName}'s region grown a ring over the surface${u.shellMirror ? ' (and the other side)' : ''}`} data-testid="shell-grow">grow</button>
        <button type="button" disabled={!open} onClick={() => region('shrink')} title={`${jointName}'s region shrunk a ring${u.shellMirror ? ' (and the other side)' : ''}`} data-testid="shell-shrink">shrink</button>
        <span className="muted">{u.shellTool === 'pose' ? (grabName ? `${grabName} on the handle` : 'click a joint or a hand / foot') : posed ? 'posed by hand' : 'the A-pose'}</span>
        <span className="spacer" />
        <span className="muted" data-testid="shell-state">{pulled != null ? `the arms pull ${Math.round(pulled * 100)} % of the torso` : ''}{paintedCount ? ` · ${paintedCount} painted` : ''}{removedCount ? ` · ${removedCount} faces removed` : ''}{rig?.stale ? say(' · the rig was for an older shell', ' · painted on an older 3D body') : ''}</span>
      </div>
    </div>
  )
}

/** D232: a hand or foot moved on the handle — the two-bone chain solved to it (the pose editor's IK, ST2). */
function solveIk(w: { fig: Mannequin | null; g: THREE.Group | null; ik: { chain: Chain; proxy: THREE.Object3D } | null }) {
  if (!w.fig || !w.ik) return
  const c = figureChain(w.fig.limbs, w.ik.chain)
  const upper = w.fig.joints[c.upper], lower = w.fig.joints[c.lower]
  const parent = upper.parent!
  parent.updateWorldMatrix(true, false)
  const target = parent.worldToLocal(w.ik.proxy.getWorldPosition(new THREE.Vector3()))
  const s = solveTwoBone(upper.position, target, c.a, c.b, new THREE.Vector3(...c.bend))
  const rad = THREE.MathUtils.degToRad
  upper.rotation.set(rad(s.upper[0]), rad(s.upper[1]), rad(s.upper[2]), 'YXZ')
  lower.rotation.set(rad(s.lower[0]), rad(s.lower[1]), rad(s.lower[2]), 'YXZ')
  w.g?.updateMatrixWorld(true)
}
