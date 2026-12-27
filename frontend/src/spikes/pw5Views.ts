// PW5's spikes (E-W1, E-W2; D274), the browser half: renders GLBs from cameras the Python side asks for. A relief all round is looked at from
// inside, unlit (its picture is its light); a prop is set to a unit cube and shot by Pixal3D's own rig, on nothing (alpha), or lit for a sheet.
// frontend/e2e/spikes/pw5.run.mjs feeds it and writes the pictures; engine/spikes/ew1_panorama.py and ew2_views.py score them.
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

interface Shot { name: string; pos: [number, number, number]; yaw?: number; pitch?: number; target?: [number, number, number] }
interface Job { tag: string; url: string; w: number; h: number; fov: number; unlit?: boolean; unit?: boolean; alpha?: boolean; turn?: number; shots: Shot[] }
declare global { interface Window { __pw5Job?: (job: Job) => Promise<{ faces: number; size: number[]; views: Record<string, string> }>; __pw5Ready?: boolean } }

export function runPw5(mount: HTMLElement, out: HTMLElement): void {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  mount.append(renderer.domElement)
  window.__pw5Job = async (job) => {
    const root = (await new GLTFLoader().loadAsync(job.url)).scene
    let faces = 0
    const made: { dispose: () => void }[] = []
    root.traverse((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh) return
      faces += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3
      made.push(m.geometry)
      if (job.unlit) {
        const src = m.material as THREE.MeshStandardMaterial
        const flat = new THREE.MeshBasicMaterial({ map: src.map, side: THREE.DoubleSide })
        m.material = flat
        made.push(flat)
        if (src.map) made.push(src.map)
      }
    })
    const box = new THREE.Box3().setFromObject(root)
    const size = box.getSize(new THREE.Vector3())
    const holder = new THREE.Group()
    if (job.unit) {                                                       // the generator's own frame: a unit cube about the origin
      root.position.sub(box.getCenter(new THREE.Vector3()))
      holder.scale.setScalar(1 / Math.max(size.x, size.y, size.z))
    }
    const turned = new THREE.Group()
    turned.add(root)
    turned.rotation.y = THREE.MathUtils.degToRad(job.turn ?? 0)
    holder.add(turned)
    const scene = new THREE.Scene()
    scene.add(holder)
    if (!job.unlit) {
      scene.add(new THREE.AmbientLight(0xffffff, 1.6))
      const lamp = new THREE.DirectionalLight(0xffffff, 1.6)              // from the camera's side, so every side is lit alike
      scene.add(lamp)
      scene.userData.lamp = lamp
    }
    scene.background = job.alpha ? null : new THREE.Color(0x202020)
    renderer.setSize(job.w, job.h, false)
    const far = Math.max(50, size.length() * 4)
    const views: Record<string, string> = {}
    for (const s of job.shots) {
      const cam = new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(job.fov / 2)) * job.h / job.w)), job.w / job.h, 0.01, far)
      cam.position.set(...s.pos)
      if (s.target) cam.lookAt(...s.target)
      else cam.rotation.set(THREE.MathUtils.degToRad(s.pitch ?? 0), THREE.MathUtils.degToRad(-(s.yaw ?? 0)), 0, 'YXZ')
      const lamp = scene.userData.lamp as THREE.DirectionalLight | undefined
      lamp?.position.copy(cam.position).add(new THREE.Vector3(0, 1.5, 0))
      renderer.render(scene, cam)
      views[s.name] = renderer.domElement.toDataURL('image/png')
    }
    for (const d of made) d.dispose()
    out.textContent = `${job.tag}: ${Math.round(faces)} triangles`
    return { faces: Math.round(faces), size: size.toArray(), views }
  }
  window.__pw5Ready = true
}
