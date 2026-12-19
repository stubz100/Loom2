// D267 F3 rig (proto04_UI 06): one Layered shot made in Draft with the mouse — the Layered tile's *make them* (the scene's layers, rendered
// here), *make it* (the plate), its ▶ (the starter prepares the figure), then *Render the stale ▶* (the performance, the matte, the
// composition) — against the rig's orchestrator and the real engine. Driven by scripts/d267_rig.py, which writes the results and the sheet.
import { writeFileSync } from 'node:fs'
import { api, expect, openShell, test } from '../fixtures'

test('D267 F3: a Layered shot in Draft on the GPU', async ({ page }) => {
  const shot = process.env.RIG_SHOT!, out = process.env.RIG_OUT!
  const r: Record<string, unknown> = { shot, started: new Date().toISOString() }
  const save = () => writeFileSync(`${out}/browser.json`, JSON.stringify(r, null, 1))
  const t0 = Date.now(), secs = () => Math.round((Date.now() - t0) / 1000)
  await openShell(page, `clay/shot/${shot}`)
  await expect(page.locator('canvas.stage-canvas')).toBeVisible({ timeout: 180_000 })
  await page.evaluate((end) => (window as unknown as { __loom2Stage: { setRange: (a: number, b: number) => void } }).__loom2Stage.setRange(0, end), Number(process.env.RIG_END ?? 47))
  // D199's first-start Licences prompt (the scratch copy's settings never answered it) covers the page: Later, as a person would
  const lic = page.getByTestId('licence-prompt')
  if (await lic.isVisible({ timeout: 5_000 }).catch(() => false) || await lic.waitFor({ timeout: 5_000 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
  await expect(lic).toHaveCount(0)
  await page.locator('[data-testid="clay-shot-modes"] button[data-mode="draft"]').click()
  const tile = page.locator('[data-testid="draft-none"] [data-starter="layered"]')
  await tile.locator('.d-need.no button', { hasText: 'make them' }).click()
  const ask = page.locator('.modal.ask')
  await expect(ask).toBeVisible()
  r.confirm = (await ask.innerText()).slice(0, 600)
  await ask.locator('button.primary').click()
  await expect(tile.locator('.d-need.no button', { hasText: 'make it' })).toBeVisible({ timeout: 30 * 60_000 })
  r.layers_s = secs(); save()
  await tile.locator('.d-need.no button', { hasText: 'make it' }).click()
  await expect(tile.locator('.d-starter-go')).toBeEnabled({ timeout: 90 * 60_000 })
  r.plate_s = secs(); save()
  await tile.locator('.d-starter-go').click()
  await expect(page.locator('[data-testid="draft-stack"]')).toBeVisible({ timeout: 10 * 60_000 })
  r.starter_s = secs()
  const v = (await api<{ versions: { id: string; draft_graph_id: string | null }[] }>('GET', `/story/shots/${shot}`)).versions[0]
  r.graph = v.draft_graph_id; save()
  await page.locator('[data-testid="draft-foot"] button', { hasText: /Render the stale/ }).first().click()
  let run: Record<string, unknown> = {}
  await expect.poll(async () => { run = await api('GET', `/graphs/${v.draft_graph_id}/run`); return !!run.running || !!run.made || !!run.error }, { timeout: 10 * 60_000, intervals: [2_000] }).toBe(true)
  await expect.poll(async () => { run = await api('GET', `/graphs/${v.draft_graph_id}/run`); return run.running }, { timeout: 150 * 60_000, intervals: [10_000] }).toBe(false)
  r.run = run; r.run_s = secs(); r.finished = new Date().toISOString(); save()
  await page.screenshot({ path: `${out}/draft.png` })
})
