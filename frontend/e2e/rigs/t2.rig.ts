// T2 rig (D291, .docs/proto05/09-consistency.md §6): the eight arrangements of the trial laid out in Clay — for each its passes (grey clay, depth,
// pose, outlines) kept on the scene by one camera of its own, and the coloured clay (the beauty frame) written as a file. No GPU job of the engine.
// Driven by scripts/t2_consistency_rig.py clay.
import { writeFileSync } from 'node:fs'
import { api, expect, openShell, test } from '../fixtures'

type Fig = { pose: string; pos: number[]; yaw: number }
type Shot = { n: number; cam: { pos: number[]; target: number[]; focal_mm: number }; a: Fig | null; b: Fig | null; pump: { pos: number[]; yaw: number } | null }
type Plan = { shot: string; stage: string; a: string; b: string; pump: string; place: string; place_name: string; pump_name: string; w: number; h: number; shots: Shot[] }
type Obj = { id: string; kind: string; profile_id: string | null; visible: boolean; transform: { pos: number[]; rot: number[]; scale: number[] } }
type Doc = { id: string; revision: number; objects: Obj[]; cameras: Record<string, unknown>[] }
type Hook = {
  open(id: string): Promise<void>; apply(f: (d: Doc) => Doc, label: string): void; applyPose(id: string, p: string): void; selectCamera(id: string | null): void
  renderPasses(): Promise<boolean>; beauty(w: number, h: number, kind?: 'beauty' | 'colour'): Promise<Blob | null>; state(): { current: Doc | null; passes: { assets: Record<string, string>; legend: unknown; camera_id: string } | null }
}
test('T2: the eight arrangements', async ({ page }) => {
  const env = process.env, out = env.RIG_OUT!, plan = JSON.parse(env.RIG_PLAN!) as Plan
  const made: Record<string, unknown> = {}
  await openShell(page, `clay/shot/${plan.shot}`)
  const lic = page.getByTestId('licence-prompt')
  if (await lic.waitFor({ timeout: 4_000 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
  await page.evaluate((id) => { location.hash = `#shots/${id}/clay` }, plan.shot)
  await expect(page.locator('canvas.stage-canvas')).toBeVisible({ timeout: 120_000 })
  const doc = () => api<Doc>('GET', `/stages/${plan.stage}`)
  const lib = page.locator('[data-testid="assemble"]')
  for (const [source, name, pid] of [['characters', 'char01', plan.a], ['characters', 'Walter', plan.b], ['props', plan.pump_name, plan.pump], ['places', plan.place_name, plan.place]] as const) {
    if ((await doc()).objects.some((o) => o.profile_id === pid)) continue
    await lib.scrollIntoViewIfNeeded()
    await lib.locator(`.lib-sources button[data-source="${source}"]`).click()
    await lib.locator(`.lib-shelf button.preset-icon[aria-label^="${name}"]`).first().click()
    await expect.poll(async () => (await doc()).objects.some((o) => o.profile_id === pid), { timeout: 60_000 }).toBe(true)
  }
  await page.waitForTimeout(8_000)                                         // the shells, the set and the model read
  for (const s of plan.shots) {
    const r = await page.evaluate(async ([s, plan]) => {
      const h = (window as unknown as { __loom2Stage: Hook }).__loom2Stage, cam = `cam_t2_${s.n}`
      const at = (pid: string) => h.state().current!.objects.find((o) => o.profile_id === pid)!
      const place = (o: Obj): Obj => {
        const f = o.profile_id === plan.a ? s.a : o.profile_id === plan.b ? s.b : null
        if (f) return { ...o, visible: true, transform: { ...o.transform, pos: f.pos, rot: [0, f.yaw, 0] } }
        if (o.profile_id === plan.pump) return s.pump ? { ...o, visible: true, transform: { ...o.transform, pos: s.pump.pos, rot: [0, s.pump.yaw, 0] } } : { ...o, visible: false }
        return [plan.a, plan.b, plan.place].includes(o.profile_id ?? '') ? { ...o, visible: false } : o
      }
      h.apply((d) => ({ ...d, objects: d.objects.map(place), cameras: [...d.cameras.filter((c) => c.id !== cam), { ...d.cameras[0], id: cam, name: `Keyframe ${s.n}`, ...s.cam }] }), 't2')
      if (s.a) h.applyPose(at(plan.a).id, s.a.pose)
      if (s.b) h.applyPose(at(plan.b).id, s.b.pose)
      h.selectCamera(cam)
      await new Promise((ok) => setTimeout(ok, 1500))
      const ok = await h.renderPasses()
      const blob = await h.beauty(plan.w, plan.h, 'colour')
      const b64 = blob ? await new Promise<string>((done) => { const f = new FileReader(); f.onload = () => done((f.result as string).split(',')[1]); f.readAsDataURL(blob) }) : null
      return { ok, cam, passes: h.state().passes, b64 }
    }, [s, plan] as const)
    expect(r.ok).toBe(true); expect(r.b64).toBeTruthy()
    writeFileSync(`${out}/clay/${s.n}_colour.png`, Buffer.from(r.b64!, 'base64'))
    made[s.n] = { camera: r.cam, passes: r.passes }
    writeFileSync(`${out}/browser.json`, JSON.stringify(made, null, 1))
    if (s.n === 1) await page.screenshot({ path: `${out}/clay/ui.png` })
  }
})
