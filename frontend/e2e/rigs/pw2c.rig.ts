// PW2c rig (D273): blocks' faces painted from words through Properties' Paint, on the real engine — a bench seat, a parking lot, a bookshelf,
// and a long wall with a photograph cast on it, painted where the cast does not reach. Driven by scripts/pw2c_rig.py.
import { writeFileSync } from 'node:fs'
import { api, expect, openShell, test } from '../fixtures'

type Surf = { kind: string; asset_id: string | null; paint_job_id: string | null }
type Obj = { id: string; surfaces: Record<string, Surf> }
test('PW2c: faces painted from words on the GPU', async ({ page }) => {
  const env = process.env, out = env.RIG_OUT!, plan = JSON.parse(env.RIG_PLAN!) as { shot: string; photo: string; faces: { id: string; face: string; words: string }[]; wall: { id: string; words: string } | null }
  const r: Record<string, unknown> = { times: {} }, t0 = Date.now(), secs = () => Math.round((Date.now() - t0) / 1000)
  const save = () => writeFileSync(`${out}/browser.json`, JSON.stringify(r, null, 1))
  await openShell(page, `clay/shot/${plan.shot}`)
  await expect(page.locator('canvas.stage-canvas')).toBeVisible({ timeout: 120_000 })
  const lic = page.getByTestId('licence-prompt')
  if (await lic.waitFor({ timeout: 5_000 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
  const obj = (id: string) => page.evaluate((i) => (window as unknown as { __loom2Stage: { state: () => { current: { objects: Obj[] } } } }).__loom2Stage.state().current.objects.find((o) => o.id === i)!, id)
  const pick = (id: string) => page.evaluate((i) => (window as unknown as { __loom2Stage: { select: (i: string) => void } }).__loom2Stage.select(i), id)
  const fold = page.locator('[data-testid="paint-fold"]')
  const paint = async (id: string, face: string, words: string) => {
    await pick(id)
    if (!(await fold.evaluate((e) => (e as HTMLDetailsElement).open))) await fold.locator('summary').first().click()
    await fold.locator(`.paint-face[data-face="${face}"] input`).fill(words); await page.keyboard.press('Enter')
    await fold.locator('[data-field="seed"] input').fill('7'); await page.keyboard.press('Enter')
  }
  // the wall first: the photograph cast from the camera, then only what it did not reach
  if (plan.wall) {
  await pick(plan.wall.id)
  const proj = page.locator('[data-testid="project-fold"]')
  await proj.locator('summary').click()
  await proj.getByRole('button', { name: 'Cast a picture onto it…' }).click()
  await page.locator('[data-testid="bin-drawer-homes"] .b-node[data-path="imports"] .b-open').click()
  await page.locator(`.dock .bin .w-tile[data-id="${plan.photo}"] .b-corner`).click()
  await expect.poll(async () => (await obj(plan.wall.id)).surfaces.front?.kind, { timeout: 60_000 }).toBe('projected')
  r.cast = (await obj(plan.wall.id)).surfaces.front.asset_id
  await paint(plan.wall.id, 'front', plan.wall.words)
  await fold.locator('[data-field="what"] button', { hasText: 'here the cast did not reach' }).click()
  await fold.locator('[data-field="texel_m"] input').fill('1'); await page.keyboard.press('Enter')
  await fold.locator('.paint-face[data-face="front"] button').click()
  }
  for (const f of plan.faces) { await paint(f.id, f.face, f.words); await fold.locator(`.paint-face[data-face="${f.face}"] button`).click(); await page.waitForTimeout(800) }
  r.queued_s = secs(); save()
  for (const f of [...(plan.wall ? [{ id: plan.wall.id, face: 'front' }] : []), ...plan.faces]) {
    await expect.poll(async () => { const s = (await obj(f.id)).surfaces[f.face]; return !!s && !s.paint_job_id }, { timeout: 15 * 60_000, intervals: [1_000] }).toBe(true)
    const s = (await obj(f.id)).surfaces[f.face]
    ;(r.times as Record<string, unknown>)[`${f.id}.${f.face}`] = { kind: s.kind, asset_id: s.asset_id, at_s: secs() }; save()
  }
  await page.locator('.dock button[aria-label*="ollapse"], .dock-toggle').first().click({ timeout: 2_000 }).catch(() => undefined)
  await page.evaluate(() => (window as unknown as { __loom2Stage: { select: (i: string | null) => void } }).__loom2Stage.select(null))
  await page.waitForTimeout(3_000)
  await page.screenshot({ path: `${out}/scene.png` })
  r.saved = (await api<{ objects: Obj[] }>('GET', `/stages/${env.RIG_STAGE}`)).objects.map((o) => [o.id, Object.fromEntries(Object.entries(o.surfaces).map(([k, s]) => [k, s.kind]))]); save()
})
