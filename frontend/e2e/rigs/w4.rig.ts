// D302's rig (.docs/proto05/13-runs-and-names.md): the runs beside the band's selector and what the model is told for a name, with a real project's
// pictures. Driven by scripts/w4_names_rig.py look; it draws on the processor and asks for no picture.
import type { Page } from '@playwright/test'
import { appUrl, expect, test } from '../fixtures'

const out = process.env.RIG_OUT!, shot = (page: Page, name: string) => page.screenshot({ path: `${out}/ui_${name}.png` })
async function open(page: Page, w = 1680, h = 1050) {
  await page.setViewportSize({ width: w, height: h })
  await page.goto(appUrl({ next: '1' }))
  await expect(page.locator('.frame.st')).toBeVisible()
  const lic = page.getByTestId('licence-prompt')
  if (await lic.waitFor({ timeout: 3_000 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
  await page.waitForTimeout(1500)
}
/** The band open at a kind: a press on the one that is open folds it. */
async function kind(page: Page, k: string) {
  const b = page.locator('.st-kinds button', { hasText: k }).first()
  if (!(await page.locator('#st-words').isVisible()) || (await b.getAttribute('aria-pressed')) !== 'true') await b.click()
  await expect(page.locator('#st-words')).toBeVisible()
}

test('w4 row: the runs of each kind, one brought back, its menu, all of them, a narrow window', async ({ page }) => {
  await open(page); await shot(page, 'folded')
  await kind(page, 'Picture'); await expect(page.locator('.st-run').first()).toBeVisible(); await page.waitForTimeout(800); await shot(page, 'picture')
  await page.locator('.st-run').first().click(); await page.waitForTimeout(1200); await shot(page, 'filled')
  await page.locator('.st-run').nth(1).click({ button: 'right' }); await page.waitForTimeout(400); await shot(page, 'menu'); await page.keyboard.press('Escape')
  await page.locator('.st-runs-all').click(); await page.waitForTimeout(1500); await shot(page, 'sheet')
  const thrown = page.locator('.st-run-sheet .segmented button', { hasText: 'thrown' })
  if (await thrown.count()) { await thrown.click(); await page.waitForTimeout(1500); await shot(page, 'sheet_thrown') }
  await page.locator('.st-run-sheet button[aria-label="close"]').click()
  for (const k of ['Place', 'Character', 'Prop']) { await kind(page, k); await page.waitForTimeout(900); await shot(page, k.toLowerCase()) }
  await kind(page, 'Picture'); await page.setViewportSize({ width: 1180, height: 800 }); await page.waitForTimeout(900); await shot(page, 'narrow')
})

test('w4 told: what the model is told for a place and for somebody', async ({ page }) => {
  await open(page)
  await kind(page, 'Picture')
  await page.locator('.st-run').first().click(); await page.waitForTimeout(1200)
  const who = page.locator('.st-with'); await shot(page, 'told_before')
  for (let i = 0; i < await who.count(); i++) { await who.nth(i).click({ button: 'right' }); await page.waitForTimeout(500); await shot(page, `told_${i}`); await page.keyboard.press('Escape') }
})
