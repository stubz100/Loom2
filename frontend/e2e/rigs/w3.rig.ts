// Wave 3 rig (D300, .docs/proto05/12-the-clay.md): the screens of a keyframe's own clay with real people, a real place and real 3D models.
// Driven by scripts/w3_clay_rig.py look; it draws on the processor and asks for no picture.
import { writeFileSync } from 'node:fs'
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

/** 3c: two people seen from the side, their basis pictures three ways, and 2f's one that failed: asked for in the form, left waiting (`stage`). */
test('w3 sides: every picture asked for in the form, left waiting', async ({ page }) => {
  test.setTimeout(560_000)
  const plan = JSON.parse(process.env.RIG_PLAN!) as { scene: string; names: string[]; seeds: number[]; place: string; words: string; alone: string }
  await page.route('**/jobs', async (r) => { if (r.request().method() !== 'POST') return r.continue(); await r.continue({ postData: JSON.stringify({ ...r.request().postDataJSON(), stage: true }) }) })
  await open(page)
  const form = page.getByTestId('clay-form'), who = page.getByTestId('clay-who'), words = page.locator('#st-words'), jobs: Record<string, { job: string; who: string }> = {}
  const panel = (p: Record<string, unknown>) => page.evaluate((x) => (window as unknown as { __loom2Generate: { getState(): { set(p: unknown): void } } }).__loom2Generate.getState().set(x), p)
  const make = async (key: string) => {
    const [r] = await Promise.all([page.waitForResponse((x) => x.url().endsWith('/jobs') && x.request().method() === 'POST', { timeout: 180_000 }), page.locator('.st-make button.primary').click()])
    expect(r.status(), await r.text()).toBe(200)
    jobs[key] = { job: ((await r.json()) as { jobs: { id: string }[] }).jobs[0].id, who: (await who.textContent()) ?? '' }
    writeFileSync(`${out}/sides.json`, JSON.stringify(jobs, null, 1))
  }
  const base = { model_id: 'flux2-dev-fp8mixed', turbo: true, seed_mode: 'fixed', count: 1, tier: 'custom', prompt_mode: 'text', style_id: null }, leave = form.locator('button[aria-label$="other sides out"]')
  await page.locator('.st-band-head button, .st-bar button').first().waitFor({ timeout: 5_000 }).catch(() => undefined)
  if (!(await page.locator('#st-part-clay').isVisible())) await page.locator('.st-kinds button', { hasText: 'Picture' }).first().click()
  await page.locator('#st-part-clay .st-part-head').click(); await page.locator('#st-part-clay button', { hasText: 'Put clay behind it' }).click()
  // 2f's one: her clay alone, turned to the side
  await panel({ ...base, seed: plan.seeds[0], width: 832, height: 1024, refs: [{ asset_id: plan.place, note: 'the bookshop' }] })
  await form.locator('#st-clay-which').selectOption({ label: plan.names[0] })
  await expect(form.locator('.st-around')).toHaveAttribute('data-state', 'there', { timeout: 120_000 })
  await form.locator('button[aria-label*="Clay from the side"]').click()
  await expect(who).toContainText('from the side', { timeout: 120_000 })
  await words.fill(plan.alone); await expect(page.locator('.st-with').first()).toBeVisible()
  await leave.click(); await expect(leave).toHaveCount(0)
  await page.waitForTimeout(800); await shot(page, 'sides_alone'); await make('alone')
  // both of them, facing each other in profile
  await words.fill(''); await expect(page.locator('.st-with')).toHaveCount(0)
  await panel({ ...base, ref_max_px: 768, seed: plan.seeds[0], width: 1280, height: 720, refs: [{ asset_id: plan.place, note: 'the bookshop they are in' }] })
  await form.locator('#st-clay-which').selectOption({ label: plan.scene })
  await expect(who).toHaveText(plan.names.map((n) => `${n}, from the side`).join(' · '), { timeout: 120_000 })
  const three = async (key: string) => { for (const [i, seed] of plan.seeds.entries()) { await panel({ seed }); await page.waitForTimeout(300); await make(`${key}_${i}`) } }
  await words.fill(plan.words); await expect(page.locator('.st-with')).toHaveCount(2); await page.waitForTimeout(800)
  await shot(page, 'sides_offer'); await three('all')
  while (await leave.count()) { await leave.first().click(); await page.waitForTimeout(150) }
  await page.waitForTimeout(600); await three('fit')
  const take = form.locator('button', { hasText: 'Take one from' })
  while (await take.count()) { const n = await take.count(); await take.first().click(); await expect(take).toHaveCount(n - 1, { timeout: 120_000 }) }
  await expect(page.locator('.st-with .st-with-one.goes')).toHaveCount(2); await page.waitForTimeout(800)
  await shot(page, 'sides_taken'); await three('side')
})
