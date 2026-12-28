// The Bin's 3D models as loaded, one copy for every engine that shows them (the Clay view's, the one that renders for a job, a bench's): a
// file is read and parsed once, each thing gets a clone sharing its geometry, materials and pictures (`userData.shared`: disposeObject
// leaves them). A model is freed when the last engine that asked for it ends.
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { api } from '../../api/client'
import { disposeObject } from './gpu'

type Loader = (assetId: string) => Promise<THREE.Object3D>
const load: Loader = (assetId) => new GLTFLoader().loadAsync(api.assetUrl(assetId)).then((g) => g.scene)
const held = new Map<string, { model: Promise<THREE.Object3D>; by: Set<object> }>()

const mark = (scene: THREE.Object3D, shared: boolean): void => scene.traverse((o) => {
  const m = o as THREE.Mesh
  if (!m.isMesh) return
  m.geometry.userData.shared = shared
  for (const x of Array.isArray(m.material) ? m.material : [m.material]) x.userData.shared = shared
})

/** A clone of the model for `owner` (an engine), read once however many ask; a failed read is tried again by the next. */
export function sharedGlb(owner: object, assetId: string, read: Loader = load): Promise<THREE.Object3D> {
  let h = held.get(assetId)
  if (!h) {
    const made = { model: read(assetId).then((scene) => { mark(scene, true); return scene }), by: new Set<object>() }
    made.model.catch(() => { if (held.get(assetId) === made) held.delete(assetId) })
    held.set(assetId, h = made)
  }
  h.by.add(owner)
  return h.model.then((scene) => cloneSkinned(scene))
}

/** `owner` has ended: the models nobody else holds are freed. */
export function freeSharedGlbs(owner: object): void {
  for (const [id, h] of held) {
    if (!h.by.delete(owner) || h.by.size) continue
    held.delete(id)
    void h.model.then((scene) => { mark(scene, false); disposeObject(scene) }).catch(() => undefined)
  }
}
