// S2 rig (D315, .docs/proto05/19 §6): the same scenes drawn by two builds of the app, on the processor — the passes and the coloured clay of each scene
// at some frames, written as files for scripts/s2_same_rig.py to compare dot by dot. RIG_NAMED=1 first puts every figure's old turns (pose.extra)
// under their joints' names. Nothing is kept: what the page would save is held back.
import { writeFileSync } from 'node:fs'
import { api, appUrl, expect, openShell, test } from '../fixtures'

type Plan = { shot: string; w: number; h: number; scenes: { id: string; frames: number[] }[] }
type Obj = { id: string; kind: string }
type Hook = {
  open(id: string): Promise<void>; setFrame(f: number): void; nameJoints?(id: string): boolean; selectCamera(id: string | null): void
  renderers(): Promise<{ passRenderer: (cam: unknown, w: number, h: number) => Promise<{ blobs: Record<string, Blob>; keypoints: unknown }> }>
  beauty(w: number, h: number, kind?: 'beauty' | 'colour'): Promise<Blob | null>; state(): { current: { id: string; objects: Obj[]; cameras: { id: string }[]; active_camera: string } | null }
}
test('S2: the same scenes', async ({ page }) => {
  test.skip(!!process.env.RIG_LOOK, 'only the look')
  const env = process.env, out = env.RIG_OUT!, plan = JSON.parse(env.RIG_PLAN!) as Plan, points: Record<string, unknown> = {}
  test.setTimeout(900_000)
  await page.route('**/stages/*', async (r) => {                                // a save is answered with what was sent and goes no further
    if (!['PUT', 'PATCH'].includes(r.request().method())) return r.continue()
    const id = new URL(r.request().url()).pathname.split('/').at(-1)
    await r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ ...(await api<object>('GET', `/stages/${id}`)), ...r.request().postDataJSON() }) })
  })
  await openShell(page, `clay/shot/${plan.shot}`)
  const lic = page.getByTestId('licence-prompt')
  if (await lic.waitFor({ timeout: 4_000 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
  await page.evaluate((id) => { location.hash = `#shots/${id}/clay` }, plan.shot)
  await expect(page.locator('canvas.stage-canvas')).toBeVisible({ timeout: 120_000 })
  await expect.poll(() => page.evaluate(() => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.state().current?.id ?? null), { timeout: 60_000 }).not.toBeNull()
  await page.waitForTimeout(3_000)                                         // the shot's own scene first: read later, it would take the place of the first one asked for
  for (const s of plan.scenes) {
    expect((await api<{ id: string }>('GET', `/stages/${s.id}`)).id).toBe(s.id)
    await page.evaluate(async (id) => { const h = (window as unknown as { __loom2Stage: Hook }).__loom2Stage; await h.open(id) }, s.id)
    await expect.poll(() => page.evaluate(() => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.state().current?.id)).toBe(s.id)
    await page.waitForTimeout(6_000)                                       // the figures' models read
    if (env.RIG_NAMED) {
      const named = await page.evaluate(() => { const h = (window as unknown as { __loom2Stage: Hook }).__loom2Stage; return h.state().current!.objects.filter((o) => o.kind === 'mannequin').map((o) => h.nameJoints!(o.id)) })
      console.log(s.id, 'renamed', JSON.stringify(named))
    }
    for (const f of s.frames) {
      const r = await page.evaluate(async ({ f, w, h: high }) => {
        const h = (window as unknown as { __loom2Stage: Hook }).__loom2Stage
        h.setFrame(f); await new Promise((ok) => setTimeout(ok, 300))
        const d = h.state().current!, cam = d.cameras.find((c) => c.id === d.active_camera) ?? d.cameras[0]
        const b64 = (b: Blob) => new Promise<string>((done) => { const x = new FileReader(); x.onload = () => done((x.result as string).split(',')[1]); x.readAsDataURL(b) })
        const p = await (await h.renderers()).passRenderer(cam, w, high), colour = await h.beauty(w, high, 'colour'), all: Record<string, string> = {}
        for (const [k, b] of Object.entries(p.blobs)) all[k] = await b64(b)
        if (colour) all.colour = await b64(colour)
        return { all, keypoints: p.keypoints, of: h.state().current!.id }
      }, { f, w: plan.w, h: plan.h })
      expect(r.of).toBe(s.id)
      for (const [k, b] of Object.entries(r.all)) writeFileSync(`${out}/${s.id}_${f}_${k}.png`, Buffer.from(b, 'base64'))
      points[`${s.id}_${f}`] = r.keypoints
    }
  }
  writeFileSync(`${out}/points.json`, JSON.stringify(points))
})

test('S2 look: an arm raised half way through a shot, its key holding the arm alone', async ({ page }) => {
  test.skip(!process.env.RIG_LOOK, 'asked for by itself')
  test.setTimeout(300_000); page.setDefaultTimeout(20_000)
  const out = process.env.RIG_OUT!
  await page.setViewportSize({ width: 1680, height: 1050 })
  await page.goto(appUrl({ next: '1' })); await expect(page.locator('.frame.st')).toBeVisible()
  const lic = page.getByTestId('licence-prompt')
  if (await lic.waitFor({ timeout: 2_500 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
  await page.locator('.st-rooms button', { hasText: 'Shot' }).click(); await page.waitForTimeout(1_500)
  const shots = (await api<{ shots: { name: string; time: { moments: { keyframe: string }[] } }[] }>('GET', '/board/shots')).shots, order = (await api<{ board: { order: string[] } }>('GET', '/board')).board.order
  await page.locator('.st-strip .st-tile').nth(order.indexOf(shots.find((s) => s.name === 'Shot 1')!.time.moments[0].keyframe)).click()
  await page.getByRole('group', { name: 'what the middle shows' }).getByRole('button', { name: 'clay' }).click()
  await expect(page.locator('.st-clay .stage-host')).toBeVisible({ timeout: 30_000 }); await page.waitForTimeout(9_000)
  const tab = (name: string) => page.locator('.st-side .tabs2 button', { hasText: new RegExp(`^${name}$`, 'i') }).click()
  const frame = async (f: number) => { await page.locator('.st-frame input').fill(String(f)); await page.locator('.st-frame input').blur(); await page.waitForTimeout(1_500) }
  const view = page.locator('.st-clay .stage-host')
  const strip = async (name: string) => { for (let f = 0; f <= 84; f += 3) { await page.locator('.st-frame input').fill(String(f)); await page.locator('.st-frame input').blur(); await page.waitForTimeout(350); await view.screenshot({ path: `${out}/${name}_${String(f).padStart(2, '0')}.png` }) } }
  await page.locator('.st-clay-row button', { hasText: 'Openpose' }).click()
  await strip('before')
  await tab('in it'); await page.getByTestId('clay-in-it').locator('.st-in-row', { hasText: 'char01' }).first().click(); await tab('picked'); await frame(42)
  const turn = async (joint: string, xyz: [number, number, number]) => {
    await page.getByTestId('pose-joint').selectOption(joint)
    for (const [i, a] of (['x', 'y', 'z'] as const).entries()) { const box = page.getByLabel(`x · y · z ° ${a}`); await box.fill(String(xyz[i])); await box.press('Enter') }
  }
  await turn('r_shoulder', [-150, 0, -20]); await turn('r_elbow', [-35, 0, 0]); await page.waitForTimeout(1_500)
  await page.screenshot({ path: `${out}/page.png` })
  await page.locator('.st-side button', { hasText: 'Done posing' }).first().click(); await page.locator('.st-clay-row').click({ position: { x: 2, y: 2 } })
  await strip('after')
  for (let i = 0; i < 6; i++) { await page.keyboard.press('Control+z'); await page.waitForTimeout(300) }
  await page.waitForTimeout(3_000)
})
