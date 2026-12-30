// 2g rig (D295, .docs/proto05/11-the-cast.md §3): a look made in the Cast, four pictures asked for in it by *More like this* on 2f's, and six
// keyframes asked for again in it. Every picture is left waiting in the queue (`stage`): nothing runs on the card while the browser draws.
// Driven by scripts/w2g_look_rig.py prepare and after.
import { writeFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { api, appUrl, expect, test } from '../fixtures'

type Plan = { name: string; words: string; picture: string; seed: number; guide: Record<string, string>; made: number[]; redo: number[] }
type Looks = { board: string | null; looks: { id: string; name: string; words: string; pictures: { asset_id: string }[] }[]; keyframes: { keyframe: string; picture: string }[] }
const plan = JSON.parse(process.env.RIG_PLAN ?? '{}') as Plan, out = process.env.RIG_OUT!
const view = (page: Page, name: string) => page.locator('.st-over .segmented button', { hasText: name }).click()
const shot = (page: Page, name: string) => page.screenshot({ path: `${out}/ui_${name}.png` })
async function open(page: Page) {
  await page.setViewportSize({ width: 1680, height: 1050 })
  await page.goto(appUrl({ next: '1' }))
  await expect(page.locator('.frame.st')).toBeVisible()
  const lic = page.getByTestId('licence-prompt')
  if (await lic.waitFor({ timeout: 3_000 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
}
const seen = async (page: Page, where: string) => expect.poll(() => page.locator(`${where} img`).evaluateAll((all) => all.length > 0 && all.every((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0)), { timeout: 60_000 }).toBe(true)

test('w2g prepare: a look, four pictures in it and six again, left waiting', async ({ page }) => {
  await page.route(/\/jobs$/, async (r) => { if (r.request().method() !== 'POST') return r.continue(); await r.continue({ postData: JSON.stringify({ ...r.request().postDataJSON(), stage: true }) }) })
  // what the form asks for is kept and sent by the script once the browser is gone: that request has no way to wait in the queue
  await page.route(/\/looks\/redo$/, async (r) => { writeFileSync(`${out}/redo_body.json`, r.request().postData()!); await r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ jobs: [] }) }) })
  await open(page)
  const jobs: Record<string, string> = {}, note = () => writeFileSync(`${out}/prepared.json`, JSON.stringify(jobs, null, 1))
  // the look
  await view(page, 'Cast')
  await page.locator('.st-looks button', { hasText: 'New look' }).click()
  await page.locator('.modal input').fill(plan.name); await page.locator('.modal button', { hasText: 'Make it' }).click()
  const panel = page.getByTestId('look-panel')
  await panel.locator('#st-l-words').fill(plan.words)
  await page.locator('.st-add-basis button').click(); await page.locator('.ctx-menu .item', { hasText: 'From the Sketches' }).click()
  await page.locator(`.st-offer button[data-id="${plan.picture}"]`).click()
  await expect.poll(async () => { const l = (await api<Looks>('GET', '/looks')).looks[0]; return [l.words, l.pictures.map((p) => p.asset_id)] }).toEqual([plan.words, [plan.picture]])
  await page.locator('.st-offer button[aria-label="close"]').click()
  // four in it: 2f's own requests brought back into the bar by More like this, the look with them
  await view(page, 'Sketches')
  const form = page.getByTestId('look-form'), set = (p: Record<string, unknown>) => page.evaluate((x) => (window as unknown as { __loom2Generate: { getState(): { set(p: unknown): void } } }).__loom2Generate.getState().set(x), p)
  for (const n of plan.made) {
    const it = page.locator(`.st-sketch[data-id="${plan.guide[n]}"]`)
    await it.scrollIntoViewIfNeeded()
    await it.click({ button: 'right' }); await page.locator('.ctx-menu .item', { hasText: 'More like this' }).click()
    await expect(page.locator('.st-ref.clay')).toBeVisible()
    await set({ seed_mode: 'fixed', seed: plan.seed, count: 1, style_id: undefined })                 // 2f's were made without a look: this one is to have the board's
    if (!(await form.count())) await page.locator('.st-ref.look .st-clay-open').click()
    await expect(form.locator('[data-part="pictures"]')).toContainText('not shown to the models')             // D297; the first run had it go along
    await expect(form.locator('[data-part="words"] input')).toBeChecked()
    if (n === plan.made[0]) { await page.waitForTimeout(1500); await shot(page, 'bar') }
    const [r] = await Promise.all([page.waitForResponse((x) => x.url().endsWith('/jobs') && x.request().method() === 'POST', { timeout: 120_000 }), page.locator('.st-make button.primary').click()])
    expect(r.status(), await r.text()).toBe(200)
    jobs[`made_${n}`] = ((await r.json()) as { jobs: { id: string }[] }).jobs[0].id; note()
  }
  await form.locator('button[aria-label="close the form"]').click()
  // the six again
  await view(page, 'Cast'); await page.locator('.st-looks .st-member', { hasText: plan.name }).click()
  const part = page.locator('.st-cast-part[aria-label="the board in it"]'), redo = page.getByTestId('look-redo-form')
  await expect(part.locator('.st-part')).toHaveCount(plan.redo.length)
  await part.locator('button', { hasText: 'Pick those not made with it' }).click()
  await part.locator('button', { hasText: 'Redo in this look' }).click()
  await expect(redo.locator('.st-as-sent')).toContainText('sodium lamps')
  await expect(redo.locator('.st-with-one')).toHaveCount(0)
  await seen(page, '.st-cast-one'); await page.waitForTimeout(4500); await shot(page, 'redo')
  await Promise.all([page.waitForResponse((x) => x.url().endsWith('/looks/redo') && x.request().method() === 'POST', { timeout: 120_000 }), redo.locator('button.primary').click()])
  expect(Object.keys(jobs)).toHaveLength(plan.made.length)
  await redo.locator('button[aria-label="close the form"]').click()
  // a grade, for the screens: the same steps in the look's panel and over the board
  const add = async (label: string, values: string[]) => {
    await panel.locator('.st-grade button', { hasText: 'Add an adjustment' }).click(); await page.locator('.ctx-menu .item', { hasText: label }).click()
    for (const [i, v] of values.entries()) { if (!v) continue; const f = panel.locator('.st-grade-one.open .st-grade-body input').nth(i); await f.fill(v); await f.press('Enter') }
  }
  await add('Hue/Saturation', ['', '-55']); await add('Exposure', ['-0.45'])
  await expect.poll(async () => ((await api<{ looks: { grade: unknown[] }[] }>('GET', '/looks')).looks[0].grade)).toHaveLength(2)
  await page.locator('.st-cast-one').click({ position: { x: 5, y: 5 } })
  await page.waitForTimeout(6000); await seen(page, '.st-cast-one'); await shot(page, 'page')
  await view(page, 'Board'); await seen(page, '.st-board'); await page.waitForTimeout(800); await shot(page, 'board_on')
  await page.locator('.st-over button[aria-label^="Grade over the board"]').click()
  await seen(page, '.st-board'); await page.waitForTimeout(800); await shot(page, 'board_off')
  await page.locator('.st-over button[aria-label^="Grade over the board"]').click()
})

test('w2g after: the new ones beside the old', async ({ page }) => {
  await open(page)
  await view(page, 'Cast'); await page.locator('.st-looks .st-member', { hasText: plan.name }).click()
  await expect(page.locator('.st-part.new')).toHaveCount(plan.redo.length)
  await seen(page, '.st-cast-one'); await page.waitForTimeout(800); await shot(page, 'new')
})
