// S3 (D317, .docs/proto05/20): somebody's 3D model drawn flat from a side for setting its joints, and bent by them to see how it follows. One
// renderer for both views, each picture copied to its view: the model stands in shares of its own height, as its joints are kept.
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { api } from '../api/client'
import type { Profile } from '../api/types'
import { applyPose, mannequin, POSES, type Mannequin } from '../suites/stage/builders'
import { bodyDims, DEFAULT_BODY, type Body } from '../suites/stage/body'
import { HAND_CURL, type HandPreset } from '../suites/stage/detailed'
import { FINGERS, SIDES, type SkeletonJoint } from '../suites/stage/jointNames'
import { bindProxy, type Proxy } from '../suites/stage/proxy'
import { loadShellRig, rigBind } from '../suites/stage/shellRig'
import { axes, type Joints, type Look } from './modelJoints'

type Version = Profile['versions'][number]

/** What one bends it into to see how it follows; nothing of it is kept. A hand's shape leaves the arms as the model holds them (no `preset`). */
const hands = (shape: HandPreset, k = 1) => Object.fromEntries(SIDES.flatMap((s) => FINGERS.flatMap((f) => [0, 1, 2].map((i) => [`${s}_${f}${i + 1}`, [HAND_CURL[shape][f][i] * k, 0, 0]]))))
export const BENDS: { id: string; label: string; preset?: string; joints: Record<string, number[]> }[] = [
  { id: 'fists', label: 'Fists', joints: hands('fist') }, { id: 'half', label: 'Hands half closed', joints: hands('fist', 0.5) },
  ...([['open', 'Hands flat'], ['relaxed', 'Hands at ease'], ['point', 'Pointing'], ['grip', 'Gripping'], ['pinch', 'Pinching']] as [HandPreset, string][]).map(([id, label]) => ({ id, label, joints: hands(id) })),
  { id: 'up', label: 'An arm up', preset: 'stand', joints: { r_shoulder: [0, 0, -155], l_shoulder: [-80, 0, 0], l_wrist: [0, 70, 0] } },
  { id: 'crossed', label: 'Arms crossed', preset: 'arms_crossed', joints: {} }, { id: 'sits', label: 'Sitting', preset: 'sit', joints: {} }, { id: 'goes', label: 'A step', preset: 'walk', joints: {} },
  { id: 'toes', label: 'On its toes', preset: 'stand', joints: { r_ankle: [40, 0, 0], l_ankle: [40, 0, 0], r_ball: [-38, 0, 0], l_ball: [-38, 0, 0] } },
]

export class JointScene {
  private r: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 10)
  private model: THREE.Group | null = null
  private raw: THREE.Object3D | null = null
  private clay = new THREE.MeshLambertMaterial({ color: 0xb4b4b8, side: THREE.DoubleSide })
  private looks = new Map<THREE.Mesh, THREE.Material>()
  private bent: { key: string; fig: Mannequin; holder: THREE.Group; px: Proxy } | null = null
  private gone = false
  /** Where the model was cut out of its picture: left, top, right, bottom, and the picture's own size. */
  box: number[] | null = null
  constructor() {
    this.r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
    this.r.setPixelRatio(1)
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8a92, 2.1))
    const sun = new THREE.DirectionalLight(0xffffff, 1.3); sun.position.set(1.5, 3, 4); this.scene.add(sun)
  }
  async load(assetId: string): Promise<void> {
    const gltf = await new GLTFLoader().loadAsync(api.assetUrl(assetId))
    if (this.gone) return
    const s = gltf.scene, b = new THREE.Box3().setFromObject(s, true), mid = b.getCenter(new THREE.Vector3()), k = 1 / Math.max(1e-6, b.max.y - b.min.y), g = new THREE.Group()
    this.raw = s; this.box = (s.userData?.loom2 as { figure_box?: number[] } | undefined)?.figure_box ?? null
    const shown = s.clone(true)
    shown.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const was = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial
      this.looks.set(m, new THREE.MeshLambertMaterial({ map: was.map ?? null, color: was.map ? 0xffffff : 0xb4b4b8, vertexColors: !!m.geometry.attributes.color && !was.map, side: THREE.DoubleSide })) })
    g.scale.setScalar(k); g.position.set(-mid.x * k, -b.min.y * k, -mid.z * k); g.add(shown)
    this.model = g; this.scene.add(g)
  }
  /** The model laid on its joints and bent; the places of its joints then, in the same shares. Null while there is no model. */
  async bend(pid: string, v: Version, how: string): Promise<Joints | null> {
    const body = { ...DEFAULT_BODY, ...(v.body as Body) }, s = body.skeleton, b = BENDS.find((x) => x.id === how)
    if (!this.raw || !s || !b) return null
    const kept = await loadShellRig(pid, v.id), key = `${JSON.stringify(s.joints)}${kept?.revision ?? 0}`
    if (this.gone) return null
    if (this.bent?.key !== key) {
      this.unbend()
      const fig = mannequin(this.clay, POSES.stand, undefined, body), holder = new THREE.Group(), unit = fig.own!.scale * bodyDims(body).scale
      holder.add(fig.root); holder.scale.setScalar(1 / unit); holder.position.set(fig.own!.origin.x, 0, fig.own!.origin.z); holder.updateMatrixWorld(true)
      const rig = await rigBind(kept, body, null, holder)
      if (this.gone || this.bent) return null
      const px = bindProxy(this.raw.clone(true), fig.joints, fig.limbs, holder, null, { visible: true, hands: true, ...rig })
      fig.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.visible = false })
      this.scene.add(holder); this.bent = { key, fig, holder, px }
      px.meshes.forEach((m, i) => { const o = px.own[(m.userData.mesh as number | undefined) ?? i] as THREE.MeshStandardMaterial | null
        this.looks.set(m, new THREE.MeshLambertMaterial({ map: o?.map ?? null, color: o?.map ? 0xffffff : 0xb4b4b8, vertexColors: !o?.map && !!m.geometry.attributes.color, side: THREE.DoubleSide })); this.scene.add(m) })
    }
    const { fig, holder, px } = this.bent!
    const own = fig.own!
    if (b.preset) applyPose(fig.joints, POSES[b.preset] ?? POSES.stand, b.joints); else applyPose(fig.joints, POSES.stand, { ...own.stance, ...b.joints }, own.hip - own.rootY)
    holder.updateMatrixWorld(true); px.back()
    const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3()).toArray(), J = fig.joints as Record<SkeletonJoint, THREE.Object3D>
    return { ...Object.fromEntries(Object.keys(J).filter((j) => s.joints[j]).map((j) => [j, at(J[j as SkeletonJoint])])),
      ...Object.fromEntries(fig.own!.points.map((p) => [p.name, J[p.on].localToWorld(p.at.clone()).toArray()])) }
  }
  private unbend(): void {
    if (!this.bent) return
    const { holder, px } = this.bent; this.bent = null
    for (const m of px.meshes) { this.looks.get(m)?.dispose(); this.looks.delete(m) }
    holder.removeFromParent(); px.dispose()
  }
  /** One view's picture. */
  draw(to: HTMLCanvasElement, l: Look, o: { colours: boolean; bent: boolean }): void {
    const w = to.width, h = to.height
    if (!w || !h) return
    const { to: dir, up } = axes(l), at = new THREE.Vector3(...l.at), c = this.cam, half = l.span / 2
    Object.assign(c, { left: (-half * w) / h, right: (half * w) / h, top: half, bottom: -half })
    c.position.copy(at).addScaledVector(new THREE.Vector3(...dir), 4); c.up.set(...up); c.lookAt(at); c.updateProjectionMatrix()
    const bent = o.bent && !!this.bent
    if (this.model) this.model.visible = !bent
    for (const m of this.bent?.px.meshes ?? []) m.visible = bent
    for (const [m, look] of this.looks) m.material = o.colours ? look : this.clay
    this.r.setSize(w, h, false); this.r.setClearColor(0x000000, 0); this.r.render(this.scene, c)
    const g = to.getContext('2d')
    g?.clearRect(0, 0, w, h); g?.drawImage(this.r.domElement, 0, 0)
  }
  dispose(): void {
    this.gone = true; this.unbend()
    for (const m of this.looks.values()) { (m as THREE.MeshLambertMaterial).map?.dispose(); m.dispose() }
    this.raw?.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose() })
    this.clay.dispose(); this.r.dispose(); this.r.forceContextLoss()
  }
}
