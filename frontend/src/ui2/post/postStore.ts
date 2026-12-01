// PO0 (D204, proto02 08 §3, §7): the Post layer's place — the shot open in it, kept in the hash (#post/<shot>). Post opens the shot's scene
// document (no editor: its rate is the delivery's) and the shot's composition; the compositor's own state is the composition store's.
// One-way (D204): nothing here writes the scene.
import { create } from 'zustand'
import { http } from '../../api/client'
import { navigate } from '../../frame/router'
import { useSession } from '../../store/session'
import { useStory } from '../../suites/story/storyStore'
import { useLayer } from '../layers'

/** K4b (proto03 14): what Post's body shows — the compositor (the Final's composition, as built by PO0–PO5) or the shot's Post graph. */
export const usePostView = create<{ view: 'composition' | 'graph'; setView: (v: 'composition' | 'graph') => void }>()((set) => ({ view: 'composition', setView: (view) => set({ view }) }))

/** K4d (proto03 14): the shot's composition written from its Post graph — the first time a final with a step layer per node (the draft at
 *  the bottom, nothing copied), then that final brought up to the graph in place (each layer's edits kept) — and the Composition view
 *  opened on it. */
export async function composeFromGraph(): Promise<boolean> {
  const s = useStory.getState().shot(), v = useStory.getState().shotVersion()
  if (!s || !v) return false
  const r = await http.POST('/story/shots/{sid}/versions/{vid}/post/compose', { params: { path: { sid: s.id, vid: v.id } } })
  if (r.error || !r.data) { useSession.getState().toast(`The composition: ${(r.error as { detail?: string } | undefined)?.detail ?? 'refused'}`, 'error'); return false }
  const [{ useFinals }, { useComposition }] = await Promise.all([import('../../suites/stage/finalShot'), import('../../suites/animate/compositionStore')])
  await useFinals.getState().load()
  await useComposition.getState().open(r.data.final.id)
  usePostView.getState().setView('composition')
  const behind = r.data.composition?.graph_behind?.length ?? 0
  useSession.getState().toast(behind ? `The composition is the graph's — ${behind} step${behind === 1 ? '' : 's'} made on an earlier draft` : "The composition is the graph's", behind ? 'info' : 'success')
  return true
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
