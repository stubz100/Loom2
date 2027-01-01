// D231 (proto01_rig 02 §9): a character version's shell rig on the client — read once per version and kept (cleared when the server says
// it changed), saved from the Shell bench, and turned into the options every bind of that shell takes (scenes, the bench's views, the turn
// test): the weighting (the hybrid by default), the faces removed, the weights painted, and — for the hybrid and the transfer — the fitted
// mannequin as the source of its weights.
import * as THREE from 'three'
import { http, unwrap } from '../../api/client'
import type { ShellRig } from '../../api/types'
import { onRecords } from '../../store/records'
import type { Body } from './body'
import { asModelled, mannequin, POSES } from './builders'
import type { HandShapes } from './clayHand'
import { makeDetailed } from './detailed'
import type { BindOptions, Segment } from './proxy'
import { stanceOf } from './proxy'
import { mannequinSource, type TransferOptions, type WeightSource } from './shellWeights'

/** Which character version a shell is (the story store registers it, as proxy.setShellPoints). */
let versionOfShell: (assetId: string) => { pid: string; vid: string } | null = () => null
export const setShellVersion = (fn: typeof versionOfShell) => { versionOfShell = fn }
/** D231: the rig options of a shell by its asset — its version's rig (rigBind). */
export async function shellRigBind(assetId: string, body: Body | null, points: unknown, figureRoot: THREE.Object3D): Promise<Partial<BindOptions>> {
  const who = versionOfShell(assetId)
  const rig = who ? await loadShellRig(who.pid, who.vid) : null
  return body ? rigBind(rig, body, points, figureRoot) : { weights: rig?.method === 'visible' ? 'visible' : 'heat', edits: rig && !rig.stale ? { removed: rig.removed, weights: rig.weights, clean: rig.clean ?? 0, smooth: rig.smooth ?? 0 } : null }
}

const rigs = new Map<string, Promise<ShellRig | null>>()
onRecords('shell-rig.cache', ['story.changed', 'resync'], (f) => {
  if (f.type === 'resync') { rigs.clear(); return }
  const d = f.data as { kind?: string; id?: string; version?: string }
  if (d.kind === 'shell_rig' && d.id) rigs.delete(`${d.id}/${d.version}`)
})

/** The version's shell rig (null when it cannot be read — the bind then takes the default, the hybrid). */
export function loadShellRig(pid: string | null | undefined, vid: string | null | undefined): Promise<ShellRig | null> {
  if (!pid || !vid) return Promise.resolve(null)
  const key = `${pid}/${vid}`
  let p = rigs.get(key)
  if (!p) {
    p = unwrap(http.GET('/story/profiles/{pid}/versions/{vid}/shell-rig', { params: { path: { pid, vid } } })).catch(() => null)
    rigs.set(key, p)
  }
  return p
}

const turns = new Map<string, Promise<unknown>>()
/** D280: one change to the version's shell rig, made on the latest kept — the changes of one version take turns, so two close together (the way
 *  switched, then a smoothing) are both kept; saved on what each had read, the second was refused and lost. Null: nothing to change. */
export function changeShellRig(pid: string, vid: string, change: (cur: ShellRig) => Partial<ShellRig> | null): Promise<ShellRig | null> {
  const key = `${pid}/${vid}`
  const turn = (turns.get(key) ?? Promise.resolve()).catch(() => null).then(async () => {
    const cur = await loadShellRig(pid, vid)
    if (!cur) throw new Error('the shell rig could not be read')
    const patch = change(cur)
    if (!patch) return cur
    try { return await saveShellRig(pid, vid, { ...cur, ...patch }) }
    catch (e) { rigs.delete(key); throw e }                                    // changed elsewhere: the next one reads it again
  })
  turns.set(key, turn)
  return turn
}

/** Keep the version's shell rig (on the revision it was read at); the kept one, now the cached one too. */
async function saveShellRig(pid: string, vid: string, rig: ShellRig): Promise<ShellRig> {
  const out = await unwrap(http.PUT('/story/profiles/{pid}/versions/{vid}/shell-rig', { params: { path: { pid, vid } }, body: rig }))
  rigs.set(`${pid}/${vid}`, Promise.resolve(out))
  return out
}

const sources = new Map<string, Promise<{ skin: ReturnType<ReturnType<typeof makeDetailed>['skinJoints']> } | null>>()

/** The fitted mannequin in the reference's stance, in its own frame (the figure's root at the origin) — the source of the hybrid's and the
 *  transfer's weights; kept per body and read. Null without the starter set's mannequin. */
function stanceMannequin(body: Body, points: unknown) {
  const key = JSON.stringify([body, (points as { pose?: unknown } | null)?.pose ?? null])
  let p = sources.get(key)
  if (!p) {
    p = (async () => {
      const stance = stanceOf(points as never)
      const mat = new THREE.MeshBasicMaterial()
      const fig = mannequin(mat, POSES.stand, stance, body)
      if (fig.own) asModelled(fig.joints, fig.own)                            // S3: as its model stands, where its joints were read
      const g = new THREE.Group(); g.add(fig.root); g.updateMatrixWorld(true)
      const { mannequinClone } = await import('./motion/mannequins')
      const { root, rig } = await mannequinClone(body.figure ?? 'female', mat)
      const d = makeDetailed(root, rig, fig.joints.root.parent!, fig.joints, fig.limbs, { hands: body.hands, feet: body.feet, head: body.head, sole: body.sole, handRest: body.hand_rest, feetOut: body.feet_out, handShape: (body.hand_shape as HandShapes | null | undefined) ?? null })
      d.follow(fig.joints, null); g.updateMatrixWorld(true)
      return { skin: d.skinJoints() }
    })().catch(() => null)
    sources.set(key, p)
    if (sources.size > 6) sources.delete(sources.keys().next().value!)
  }
  return p
}

/** The options a bind of this version's shell takes beyond the scene's (proxy.sceneBind): its weighting, its edits and — for the hybrid and
 *  the transfer — the mannequin's weights, carried from its own frame into `figureRoot`'s world (the bind's). */
/** D234: the shell rig's automatic-weight values as shellWeights takes them (cm → m, degrees → the cosine). */
export function weighCalc(rig: Partial<ShellRig>): TransferOptions {
  return { core: (rig.heat_core_cm ?? 1) / 100, maxIter: rig.iterations ?? 600, reach: rig.reach ?? 0.05, cosMin: Math.cos(THREE.MathUtils.degToRad(rig.facing_deg ?? 35)),
    legDist: (rig.leg_cm ?? 3) / 100, smooth: rig.transfer_smooth ?? 8, hybridSmooth: rig.hybrid_smooth ?? 24 }
}

/** D236: the shell rig's placing values as bindProxy takes them (cm → m). */
export function placeCalc(rig: Partial<ShellRig>): NonNullable<BindOptions['place']> {
  return { own_hands: rig.own_hands ?? true, own_feet: rig.own_feet ?? true, arm_depth: rig.arm_depth ?? true, cut_m: (rig.cut_cm ?? 1) / 100, cuff_m: (rig.cuff_cm ?? 5) / 100, inset_m: (rig.inset_cm ?? 2.5) / 100, stub_m: (rig.stub_cm ?? 4) / 100, hand_m: (rig.hand_cm ?? 18) / 100, hand_reach_m: (rig.hand_reach_cm ?? 30) / 100,
    shoe_miss_m: (rig.shoe_miss_cm ?? 6) / 100, foot_per_leg: rig.foot_per_leg ?? 0.3, point_conf: rig.point_conf ?? 0.3 }
}

export async function rigBind(rig: ShellRig | null, body: Body, points: unknown, figureRoot: THREE.Object3D): Promise<Partial<BindOptions>> {
  const method = rig?.method ?? 'sleeves'
  const edits = rig && !rig.stale ? { removed: rig.removed, weights: rig.weights, clean: rig.clean ?? 0, smooth: rig.smooth ?? 0 } : null
  const calc = rig ? weighCalc(rig) : null                                    // D234: the rack's values (kept on a stale rig too: they are the way's)
  const place = { ...placeCalc(rig ?? {}), by_hand: Object.keys(body.joint_offsets ?? {}) }   // D236: placing the shell; D183: the joints the author placed
  if ((method !== 'sleeves' && method !== 'transfer') || (method === 'sleeves' && body.skeleton)) return { weights: method, edits, calc, place }   // S3 (D316): with joints of its own the model shows which cloth is the arm's (modelSleeves.ts)
  const m = await stanceMannequin(body, points)
  if (!m) return { weights: 'heat', edits, calc, place }                                   // no starter set (the e2e's fake): the heat
  const source = (segs: Segment[]): WeightSource => {
    figureRoot.updateMatrixWorld(true)
    const src = mannequinSource(m.skin, segs), M = figureRoot.matrixWorld, N = new THREE.Matrix3().getNormalMatrix(M)
    const v = new THREE.Vector3()
    for (let i = 0; i < src.points.length; i += 3) {
      v.fromArray(src.points, i).applyMatrix4(M).toArray(src.points, i)
      v.fromArray(src.normals, i).applyMatrix3(N).normalize().toArray(src.normals, i)
    }
    return src
  }
  return { weights: method, edits, source, calc, place }
}
