// T4 (.docs/proto05/06-how-to-build-it.md §3): the new version's picture editor and a clay's 3D view in one window. Loaded into the running
// page by scripts/t4_both_rig.py; nothing in the app imports it. The clay is the one Clay draws, put in the right half of the picture's place.
import { createRoot, type Root } from 'react-dom/client'
import { useEditor } from '../suites/edit/editorStore'
import { Stage, useStageLoad } from '../suites/stage/StageParts'
import { viewport } from '../suites/stage/stageCommands'
import { useStage } from '../suites/stage/stageStore'

type Gpu = { gpu?: { device?: { queue: { onSubmittedWorkDone(): Promise<void> } } }; gl?: { finish(): void } }
const app = () => (window as unknown as { __loom2App: { renderer: Gpu; render(): void } }).__loom2App
const frame = () => new Promise<number>((ok) => requestAnimationFrame(ok))
const editorDone = async () => { const r = app().renderer; if (r.gpu?.device) await r.gpu.device.queue.onSubmittedWorkDone(); else r.gl?.finish() }
/** The 3D view's frame really drawn: a pixel read back waits for the card. */
const clayDone = () => { const g = document.querySelector<HTMLCanvasElement>('canvas.stage-canvas')?.getContext('webgl2'); if (g) g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(4)) }
const at = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(s.length * q))] * 100) / 100 }
const sums = (xs: number[]) => ({ n: xs.length, p50: at(xs, 0.5), p95: at(xs, 0.95), max: at(xs, 1) })

let host: HTMLDivElement | null = null, root: Root | null = null
function Pane() { useStageLoad(); return <Stage /> }

/** The right half of the picture's place, empty — so the editor has the same size with the clay and without it. */
export function half(on: boolean): void {
  const pic = document.querySelector<HTMLElement>('.st-stage .edit-canvas')!                                                    // laid over its whole place (edit.css): it is told where to end
  if (on && !host) { host = document.createElement('div'); host.id = 't4-clay'; host.style.cssText = 'position:absolute;left:50%;right:0;top:0;bottom:0;display:flex;border-left:1px solid var(--line)'; document.querySelector('.st-stage')!.append(host); pic.style.right = '50%' }
  if (!on && host) { without(); host.remove(); host = null; pic.style.right = '' }
}
export async function withClay(stage: string, camera: string): Promise<void> {
  half(true)
  if (!root) { root = createRoot(host!); root.render(<Pane />) }
  await useStage.getState().open(stage)
  useStage.getState().selectCamera(camera)
}
export function without(): void { root?.unmount(); root = null }
export const things = () => ({ drawn: viewport.drawn?.() ?? [], canvases: document.querySelectorAll('canvas').length, layers: useEditor.getState().doc?.layers.length ?? 0,
  editor: (() => { const c = document.querySelector('.edit-canvas canvas') as HTMLCanvasElement | null; return c && [c.width, c.height] })(), clay: (() => { const c = document.querySelector('canvas.stage-canvas') as HTMLCanvasElement | null; return c && [c.width, c.height] })(),
  renderer: app()?.renderer.gpu ? 'WebGPU' : 'WebGL2', dpr: window.devicePixelRatio, seen: { editor: seen('.edit-canvas canvas'), clay: seen('canvas.stage-canvas') } })
/** Where a canvas is and whether it is what one sees there: its share of the place's width, and the element at five of its points. */
function seen(q: string): { from: number; to: number; top: boolean } | null {
  const c = document.querySelector<HTMLElement>(q), place = document.querySelector('.st-stage')!.getBoundingClientRect(); if (!c) return null
  const r = c.getBoundingClientRect(), box = c.closest('.edit-canvas, .stage-canvas-holder') ?? c
  const top = [[.5, .5], [.3, .4], [.7, .4], [.3, .6], [.7, .6]].every(([x, y]) => { const e = document.elementFromPoint(r.left + r.width * x, r.top + r.height * y); return !!e && box.contains(e) })
  return { from: Math.round(((r.left - place.left) / place.width) * 100) / 100, to: Math.round(((r.right - place.left) / place.width) * 100) / 100, top }
}

/** How often the window draws when nothing is asked of it: the display's own rate, or the free rate when the browser is started without it. */
export async function idle(ms = 1000): Promise<number> { let n = 0; const t0 = await frame(); let t = t0; while (t - t0 < ms) { t = await frame(); n++ } return Math.round((n / (t - t0)) * 1000) }

/** The free view turned round the scene's middle for `ms`: a new camera every frame, each drawn frame waited for on the card. */
export async function turn(ms = 5000, wait = true): Promise<{ per_second: number; gap: ReturnType<typeof sums> }> {
  const s = useStage.getState(), c = s.activeCamera()!, mid = c.target, r = Math.hypot(c.pos[0] - mid[0], c.pos[2] - mid[2]), a0 = Math.atan2(c.pos[2] - mid[2], c.pos[0] - mid[0])
  s.setView('free'); await frame(); await frame()
  const gaps: number[] = []; const t0 = await frame(); let last = performance.now(), t = t0
  while (t - t0 < ms) {
    const a = a0 + ((t - t0) / 1000) * 0.8
    viewport.freeTo!([mid[0] + r * Math.cos(a), c.pos[1], mid[2] + r * Math.sin(a)], mid)
    t = await frame()                                                                       // the view draws in this frame (its own loop was asked first)
    if (wait) clayDone()
    const now = performance.now(); gaps.push(now - last); last = now
  }
  return { per_second: Math.round((gaps.length / (gaps.reduce((x, y) => x + y, 0) / 1000)) * 10) / 10, gap: sums(gaps) }
}

/** One stroke of `n` moves on the active layer, as scripts/edit_headed_check.py perf draws it: from the move to the picture drawn on the card.
 *  `turning`: the clay is given a new camera at every move too — the worst case, a scene that plays beside the brush. */
export async function stroke(n = 60, turning = false): Promise<{ lag: ReturnType<typeof sums>; handler: ReturnType<typeof sums> }> {
  const el = document.querySelector<HTMLElement>('.edit-canvas')!, r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, w = Math.min(400, r.width * 0.6)
  const ev = (type: string, x: number, y: number) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', button: 0, buttons: type === 'pointerup' ? 0 : 1, isPrimary: true }))
  const lag: number[] = [], handler: number[] = [], c = useStage.getState().activeCamera()
  ev('pointerdown', cx - w / 2, cy)
  for (let i = 0; i < n; i++) {
    await frame()
    if (turning && c) viewport.freeTo?.([c.pos[0] + Math.sin(i / 10), c.pos[1], c.pos[2] + Math.cos(i / 10)], c.target)
    const t0 = performance.now(); ev('pointermove', cx - w / 2 + (i / n) * w, cy + Math.sin(i / 5) * 40); handler.push(performance.now() - t0)
    await frame(); await editorDone(); lag.push(performance.now() - t0)
  }
  ev('pointerup', cx + w / 2, cy)
  await frame(); useEditor.getState().undo(); await frame(); await editorDone()
  return { lag: sums(lag), handler: sums(handler) }
}
