// D307 with the place in the clay: a keyframe's own clay, the bookshop standing in it, holds a picture of Qwen-Image 2.1's by its depth, asked for in
// the form. Driven by scripts/w8_qwen_rig.py room; it draws on the processor and nothing runs here: what it asks for is left waiting.
import { writeFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { api, appUrl, expect, test } from '../fixtures'

type Plan = { model: string; seed: number; words: Record<string, string>; holds: number[] }
const out = process.env.RIG_OUT!, plan = () => JSON.parse(process.env.RIG_PLAN!) as Plan, shot = (page: Page, name: string) => page.screenshot({ path: `${out}/ui_${name}.png` })

test('w8 room: a keyframe held to its own clay with the place in it', async ({ page }) => {
  test.setTimeout(600_000)
  const p = plan(), jobs: Record<string, string> = {}, form = page.getByTestId('clay-form'), who = page.getByTestId('clay-who'), words = page.locator('#st-words')
  await page.route('**/jobs', async (r) => { if (r.request().method() !== 'POST') return r.continue(); await r.continue({ postData: JSON.stringify({ ...r.request().postDataJSON(), stage: true }) }) })
  page.setDefaultTimeout(25_000)
  await page.setViewportSize({ width: 1680, height: 1050 })
  await page.goto(appUrl({ next: '1' }))
  await expect(page.locator('.frame.st')).toBeVisible()
  const lic = page.getByTestId('licence-prompt')
  if (await lic.waitFor({ timeout: 3_000 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
  const panel = (x: Record<string, unknown>) => page.evaluate((y) => (window as unknown as { __loom2Generate: { getState(): { set(q: unknown): void } } }).__loom2Generate.getState().set(y), x)
  const order = (await api<{ keyframes: { id: string; arrangement: string | null }[] }>('GET', '/board')).keyframes
  for (const [n, text] of Object.entries(p.words)) {
    expect(order[Number(n) - 1].arrangement).toBeTruthy()
    await page.locator('.st-over button', { hasText: 'Board' }).first().click()
    await page.locator('.st-board .st-tile').nth(Number(n) - 1).dblclick()
    await page.locator('.st-side-switch button', { hasText: 'Clay' }).click()
    await page.locator('.st-clay-row button', { hasText: 'Draw over it' }).click()
    await panel({ model_id: p.model, turbo: true, seed_mode: 'fixed', seed: p.seed, count: 1, tier: 'custom', prompt_mode: 'text', style_id: null, width: 1280, height: 704, ref_max_px: 640, refs: [] })
    await words.fill(text)
    await form.getByRole('group', { name: 'how the clay is given' }).locator('button', { hasText: 'a hold' }).click()
    await expect(form.getByRole('group', { name: 'what of the clay goes behind it' }).locator('button[aria-pressed="true"]')).toHaveText('its depth')
    await expect(who).toContainText('Walter', { timeout: 120_000 }); await page.waitForTimeout(1_500)
    const leave = form.locator('button[aria-label$="other sides out"]')
    while (await leave.count()) { await leave.first().click(); await page.waitForTimeout(150) }
    for (const hold of p.holds) {
      await form.locator('#st-clay-hold').fill(String(hold)); await page.waitForTimeout(400)
      const [r] = await Promise.all([page.waitForResponse((x) => x.url().endsWith('/jobs') && x.request().method() === 'POST', { timeout: 180_000 }), page.locator('.st-make button.primary').click()])
      expect(r.status(), await r.text()).toBe(200)
      jobs[`room_${n}_${Math.round(hold * 100)}`] = ((await r.json()) as { jobs: { id: string }[] }).jobs[0].id
      writeFileSync(`${out}/asked.json`, JSON.stringify(jobs, null, 1))
    }
    await shot(page, `room_${n}`)
  }
})
