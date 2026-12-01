// PO0 (D204, proto02 08 §3, §7): the Post layer's place — the shot open in it, kept in the hash (#post/<shot>). Post opens the shot's scene
// document (no editor: its rate is the delivery's) and the shot's composition; the compositor's own state is the composition store's.
// One-way (D204): nothing here writes the scene.
import { create } from 'zustand'
import { http } from '../../api/client'
import { navigate } from '../../frame/router'
import { askConfirm, useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'
import { useLayer } from '../layers'

/** K4b (proto03 14): what Post's body shows — the compositor (the Final's composition, as built by PO0–PO5) or the shot's Post graph. */
export const usePostView = create<{ view: 'composition' | 'graph'; setView: (v: 'composition' | 'graph') => void }>()((set) => ({ view: 'composition', setView: (view) => set({ view }) }))

/** K4d (proto03 14): the shot's composition written from its Post graph — the first time a final with a step layer per node (the draft at
 *  the bottom, nothing copied), then that final brought up to the graph in place (each layer's edits kept) — and the Composition view
 *  opened on it. */
export async function composeFromGraph(rebase = false): Promise<boolean> {
  const s = useStory.getState().shot(), v = useStory.getState().shotVersion()
  if (!s || !v) return false
  const r = await http.POST('/story/shots/{sid}/versions/{vid}/post/compose', { params: { path: { sid: s.id, vid: v.id } }, body: { rebase } })
  if (r.error || !r.data) { useSession.getState().toast(`The composition: ${(r.error as { detail?: string } | undefined)?.detail ?? 'refused'}`, 'error'); return false }
  const [{ useFinals }, { useComposition }] = await Promise.all([import('../../suites/stage/finalShot'), import('../../suites/animate/compositionStore')])
  await useFinals.getState().load()
  await useComposition.getState().open(r.data.final.id)
  usePostView.getState().setView('composition')
  const behind = r.data.composition?.graph_behind?.length ?? 0
  useSession.getState().toast(behind ? `The composition is the graph's — ${behind} step${behind === 1 ? '' : 's'} made on an earlier draft` : "The composition is the graph's", behind ? 'info' : 'success')
  return true
}

/** K4e (proto03 14): the open final, made before K4, converted in place — asked first; nothing re-run, the composition the same file. */
export async function makeItAGraph(): Promise<boolean> {
  const { useComposition } = await import('../../suites/animate/compositionStore')
  const fid = useComposition.getState().finalId
  if (!fid) return false
  const ok = await askConfirm({ title: 'Make this Post a graph?', okLabel: 'Make it a graph',
    text: "Its steps become nodes of the shot's Post graph, each holding what it made (the earlier attempts as its earlier takes) — nothing is run again. The composition stays as it is, every edit kept; the draft stays its layers until you use the draft graph's output. A snapshot is kept first." })
  if (!ok) return false
  const r = await http.POST('/finals/{fid}/graph', { params: { path: { fid } } })
  if (r.error || !r.data) { useSession.getState().toast(`Make it a graph: ${(r.error as { detail?: string } | undefined)?.detail ?? 'refused'}`, 'error'); return false }
  await useComposition.getState().reload()
  void import('../../suites/stage/finalShot').then((m) => m.useFinals.getState().load())
  void useStory.getState().loadShots()
  const left = r.data.left?.length ?? 0
  useSession.getState().toast(left ? `A graph now — ${left} Lip-sync step${left === 1 ? '' : 's'} left as a layer` : "A graph now: its steps are the Post graph's nodes", 'success')
  return true
}

/** K4e: a converted final's draft layers from before swapped for the draft graph's output — asked first. */
export async function takeDraftOutput(): Promise<boolean> {
  const ok = await askConfirm({ title: "Use the draft graph's output?", okLabel: 'Use the draft', danger: true,
    text: "The layers kept from before (the take's footage, or the plate, the figures and the shadows) and their edits are taken out; the draft graph's output goes in at the bottom. The steps, the layers added by hand and the lines stay. A snapshot is kept first." })
  return ok ? composeFromGraph(true) : false
}

/** The shot a Post hash names: `#post/<shot>` → the id, `#post` → null, another layer's hash → undefined. */
export function shotOfHash(hash: string): string | null | undefined {
  const [layer, shot] = hash.replace(/^#/, '').split('/')
  if (layer !== 'post') return undefined
  return shot || null
}

const writeHash = (h: string): void => { if (location.hash !== h) history.replaceState(null, '', `${location.pathname}${location.search}${h}`) }

let seq = 0
/** The shot opened in Post: selected (the app's one shot selection), the layer shown, its scene document read, its composition opened —
 *  the one already open stays when it is this shot's (*Open in Post* on a chosen final), else the shot's newest. */
export async function openPost(shotId: string): Promise<void> {
  const n = ++seq
  const story = useStory.getState()
  if (!story.shots.some((x) => x.id === shotId)) await story.loadShots()
  if (n !== seq || !useStory.getState().shots.some((x) => x.id === shotId)) return
  if (useStory.getState().shotId !== shotId) useStory.getState().selectShot(shotId)
  const s = useStory.getState().shot()
  if (s?.owner_node && useStory.getState().nodeId !== s.owner_node) useStory.getState().selectNode(s.owner_node)
  writeHash(`#post/${shotId}`)
  navigate({ suite: 'final', layer: 'post' })
  const shots = await import('../shots/shotsStore')
  await shots.openShotStage()
  if (n !== seq) return
  const [{ useComposition }, { useFinals }] = await Promise.all([import('../../suites/animate/compositionStore'), import('../../suites/stage/finalShot')])
  const open = useComposition.getState().finalId
  const mine = open ? useFinals.getState().finals.find((f) => f.id === open)?.shot_id === shotId : false
  if (!mine) await shots.openShotFinal()
}

/** Mounted with the Post layer: once a project is open, the hash's shot (else the shot selected elsewhere) opened; a hash typed or followed
 *  opens its shot. Returns the cleanup. */
export function startPost(): () => void {
  let opened: string | null = null
  const go = () => {
    const pj = useSession.getState().project
    const path = pj?.open ? (pj as { path?: string }).path ?? 'open' : null
    if (!path || path === opened) return
    opened = path
    const at = shotOfHash(location.hash)
    const sid = at ?? useStory.getState().shotId
    if (sid) void openPost(sid)
    else writeHash('#post')
  }
  const offSession = useSession.subscribe((s, prev) => { if (s.project !== prev.project) go() })
  go()
  const onHash = () => {
    const at = shotOfHash(location.hash)
    if (at && opened && useLayer.getState().layer === 'post' && at !== useStory.getState().shotId) void openPost(at)
  }
  window.addEventListener('hashchange', onHash)
  return () => { offSession(); window.removeEventListener('hashchange', onHash) }
}
