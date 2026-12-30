// Wave 3 rig (D300, .docs/proto05/12-the-clay.md): the screens of a keyframe's own clay with real people, a real place and real 3D models.
// Driven by scripts/w3_clay_rig.py look; it draws on the processor and asks for no picture.
import type { Page } from '@playwright/test'
import { api, appUrl, expect, test } from '../fixtures'

type Board = { keyframes: { id: string; picture: string; arrangement: string | null; revision: number }[] }
const out = process.env.RIG_OUT!, shot = (page: Page, name: string) => page.screenshot({ path: `${out}/ui_${name}.png` })
async function open(page: Page) {
  await page.setViewportSize({ width: 1680, height: 1050 })
  await page.goto(appUrl({ next: '1' }))
  await expect(page.locator('.frame.st')).toBeVisible()
  const lic = page.getByTestId('licence-prompt')
  if (await lic.waitFor({ timeout: 3_000 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
}
const side = (page: Page, name: string) => page.locator('.st-side-switch button', { hasText: name }).click()
const tab = (page: Page, name: string) => page.locator('.tabs2 button', { hasText: name }).click()
const drawn = async (page: Page) => { await expect(page.locator('.st-clay .stage-host canvas').first()).toBeVisible(); await page.waitForTimeout(9_000) }   // models and sets load, then draw

test('w3 clay: the ways to begin, the clay in its camera and freely, laid over its picture, somebody picked, what can be added', async ({ page }) => {
  const b = await api<Board>('GET', '/board'), k = b.keyframes
  for (const x of k) if (x.arrangement) await api('PATCH', `/board/keyframes/${x.id}`, { changes: { arrangement: null } })
  await open(page)
  await page.locator('.st-over .segmented button', { hasText: 'Board' }).click()
  await page.locator('.st-board .st-tile').nth(1).dblclick()
  await side(page, 'Clay')
  await page.waitForTimeout(1500); await shot(page, 'ways')
  await page.locator('.st-begin-way[data-way="people"] #st-way-lens').fill('28')
  await page.locator('.st-begin-way[data-way="people"] button.primary').click()
  await drawn(page); await shot(page, 'people')
  await side(page, 'Both'); await page.waitForTimeout(2500); await shot(page, 'both')
  await side(page, 'Clay')
  await tab(page, 'In it'); await page.locator('.st-in-row').first().click(); await tab(page, 'Picked'); await page.waitForTimeout(1500); await shot(page, 'picked')
  await tab(page, 'Add'); await page.waitForTimeout(1500); await shot(page, 'add')
  await page.locator('.st-clay-row button', { hasText: 'Freely' }).click(); await page.waitForTimeout(2000); await shot(page, 'free')
})

test('w3 place: a keyframe begins in the bookshop, somebody of the cast stands in it, seen from behind and from above', async ({ page }) => {
  const b = await api<Board>('GET', '/board'), k = b.keyframes[2]
  if (k.arrangement) await api('PATCH', `/board/keyframes/${k.id}`, { changes: { arrangement: null } })
  await open(page)
  await page.locator('.st-over .segmented button', { hasText: 'Board' }).click()
  await page.locator('.st-board .st-tile').nth(2).dblclick()
  await side(page, 'Clay')
  const way = page.locator('.st-begin-way[data-way="place"]')
  await way.locator('select').first().selectOption({ label: 'Bookshop all round 1915' })
  await way.locator('button.primary').click()
  await drawn(page); await shot(page, 'place')
  await tab(page, 'Add'); await page.waitForTimeout(1000)
  await page.locator('.preset-icon[data-id^="char:"]').first().click(); await page.waitForTimeout(6000); await shot(page, 'place_who')
  await page.locator('.st-clay-row button', { hasText: 'Freely' }).click(); await page.waitForTimeout(3000); await shot(page, 'place_free')
})

test('w3 read: everybody in the six keyframes as read from the picture, and the clay laid over it', async ({ page }) => {
  test.setTimeout(560_000)
  const b = await api<Board>('GET', '/board')
  for (const x of b.keyframes) if (x.arrangement) await api('PATCH', `/board/keyframes/${x.id}`, { changes: { arrangement: null } })
  await open(page)
  for (const n of [0, 1, 2, 3, 4, 5]) {
    await page.locator('.st-over .segmented button', { hasText: 'Board' }).click()
    await page.locator('.st-board .st-tile').nth(n).dblclick()
    await side(page, 'Clay')
    const way = page.locator('.st-begin-way[data-way="read"]')
    await expect(way.getByTestId('read-picture')).toBeVisible()
    await page.waitForTimeout(1200); if (n < 2) await shot(page, `read_${n + 1}`)
    await way.getByRole('button', { name: 'Begin like this' }).click()
    await drawn(page); await shot(page, `read_${n + 1}_clay`)
    await side(page, 'Both'); await page.waitForTimeout(2000); await shot(page, `read_${n + 1}_both`)
    await page.locator('.st-over button', { hasText: 'Board' }).first().click()
  }
})
