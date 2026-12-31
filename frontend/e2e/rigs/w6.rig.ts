// D303: Info at the right on real pictures, for the author's eyes. Driven by scripts/w6_info_rig.py; it draws on the processor and starts no job.
import type { Page } from '@playwright/test'
import { api, appUrl, expect, test } from '../fixtures'

const out = process.env.RIG_OUT!, shot = (page: Page, name: string) => page.screenshot({ path: `${out}/${name}.png` })
const tab = (page: Page, name: string) => page.locator('.st-side .tabs2 button', { hasText: new RegExp(`^${name}$`) }).click()
const view = (page: Page, name: string) => page.locator('.st-over .segmented button', { hasText: new RegExp(`^${name}$`) }).first().click()
const info = (page: Page) => page.locator('.st-side').getByTestId('picture-info')
async function open(page: Page) {
  test.setTimeout(200_000); page.setDefaultTimeout(15_000)
  await page.setViewportSize({ width: 1680, height: 1050 })
  await page.goto(appUrl({ next: '1' }))
  await expect(page.locator('.frame.st')).toBeVisible()
  const lic = page.getByTestId('licence-prompt')
  if (await lic.waitFor({ timeout: 1_500 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
  const bar = page.locator('button[aria-label="dismiss"], .banner button[title="Close"]').first()
  if (await bar.count()) await bar.click()
}
type W = { items: { asset: { id: string; params: { recipe?: { refs?: unknown[]; clay?: unknown } } } }[] }

test('w6 words: people nobody has written about, their words beside their clay, and how the pictures were made', async ({ page }) => {
  await open(page)
  await view(page, 'Cast'); await page.waitForTimeout(1_000); await shot(page, 'cast_first')
  await page.locator('.st-member', { hasText: 'Mara' }).click(); await page.locator('.st-basis-row .st-part').first().click()
  await tab(page, 'info'); await expect(info(page)).toBeVisible(); await page.waitForTimeout(700); await shot(page, 'cast_info')
  await view(page, 'Clay'); await page.waitForTimeout(1_500); await shot(page, 'cast_parts')
  await tab(page, 'words'); await page.waitForTimeout(400); await shot(page, 'cast_words_beside_clay')
  await view(page, 'Sketches')
  const wall = (await api<W>('GET', '/board/wall?limit=60')).items.map((i) => i.asset), rich = wall.find((a) => (a.params.recipe?.refs?.length ?? 0) > 1) ?? wall[0]
  await page.locator(`.st-sketch[data-id="${rich.id}"]`).click(); await expect(info(page)).toHaveAttribute('data-id', rich.id); await page.waitForTimeout(700); await shot(page, 'sketch')
  await info(page).locator('.info-rest summary').click(); await info(page).locator('.info-rest').scrollIntoViewIfNeeded(); await shot(page, 'sketch_all')
  await page.locator(`.st-sketch[data-id="${rich.id}"]`).hover(); await page.locator(`.st-sketch[data-id="${rich.id}"] .eye`).first().click(); await page.waitForTimeout(1_200); await shot(page, 'large')
})

test('w6 bodies: a 3D body, a prop, a place, and a keyframe drawn over its clay', async ({ page }) => {
  await open(page)
  await view(page, 'Cast'); await page.locator('.st-member', { hasText: 'Walter' }).click()
  await view(page, 'Clay'); await page.waitForTimeout(3_000); await shot(page, 'body_parts')
  await tab(page, 'info'); await expect(info(page)).toBeVisible(); await page.waitForTimeout(700); await shot(page, 'body')
  await page.locator('.st-member', { hasText: 'Rowing boat 2151' }).click(); await page.waitForTimeout(3_000); await tab(page, 'info'); await page.waitForTimeout(700); await shot(page, 'prop')
  await page.locator('.st-member', { hasText: 'Bookshop all round' }).click(); await page.waitForTimeout(3_000); await tab(page, 'info'); await page.waitForTimeout(700); await shot(page, 'place')
  await view(page, 'Board'); await page.locator('.st-board .st-tile').nth(2).click(); await page.waitForTimeout(500); await shot(page, 'board_keyframe')
  await tab(page, 'info'); await expect(info(page)).toBeVisible(); await page.waitForTimeout(700); await shot(page, 'board_info')
  await page.locator('.st-board .st-tile').nth(2).dblclick(); await expect(page.locator('.st-stage canvas').first()).toBeVisible(); await page.waitForTimeout(2_500); await shot(page, 'open_picture')
})
