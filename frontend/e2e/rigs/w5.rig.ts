// Wave 3, step 3f (D300, .docs/proto05/12-the-clay.md §4): the whole way once, in the window itself. Driven by scripts/w5_shop_rig.py look;
// it draws on the processor. Nothing runs here: `ask` leaves its pictures waiting.
import { readFileSync, writeFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { api, appUrl, expect, test } from '../fixtures'

type Board = { keyframes: { id: string; picture: string; arrangement: string | null }[] }
type Plan = { place: string; name: string; stands: number[]; seeds: number[]; cast: 'own' | 'empty'; empty?: string; full: boolean; ask: number[]; steps: { cast?: string; view?: boolean; n: number }[]; words: Record<string, string> }
type Place = { revision: number; versions: { place_set: { surfaces: Record<string, unknown> }; pieces: { surfaces: Record<string, unknown> }[] }[] }
const out = process.env.RIG_OUT!, plan = () => JSON.parse(process.env.RIG_PLAN!) as Plan, shot = (page: Page, name: string) => page.screenshot({ path: `${out}/ui_${name}.png` })
async function open(page: Page) {
  page.setDefaultTimeout(25_000)
  await page.setViewportSize({ width: 1680, height: 1050 })
  await page.goto(appUrl({ next: '1' }))
  await expect(page.locator('.frame.st')).toBeVisible()
  const lic = page.getByTestId('licence-prompt')
  if (await lic.waitFor({ timeout: 3_000 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
}
const side = (page: Page, name: string) => page.locator('.st-side-switch button', { hasText: name }).click()
const tab = (page: Page, name: string) => page.locator('.tabs2 button', { hasText: name }).click()
const cast = async (id: string) => { const v = (await api<Place>('GET', `/story/profiles/${id}`)).versions[0]; return [...Object.keys(v.place_set.surfaces), ...v.pieces.flatMap((x) => Object.keys(x.surfaces))] }
async function keyframe(page: Page, n: number) {
  const back = page.locator('.st-over button', { hasText: 'Board' }).first()
  await back.click()
  await page.locator('.st-board .st-tile').nth(n - 1).dblclick()
  await side(page, 'Clay')
}
/** A keyframe's clay from today's arrangement of the same name, with the room stood in it. */
async function begin(page: Page, n: number, p: Plan) {
  const k = (await api<Board>('GET', '/board')).keyframes[n - 1]
  if (k.arrangement) { await api('PATCH', `/board/keyframes/${k.id}`, { changes: { arrangement: null } }); await page.reload(); await expect(page.locator('.frame.st')).toBeVisible() }
  await keyframe(page, n)
  const way = page.getByTestId('clay-ways').locator('.st-begin-way[data-way="scene"]')
  await way.locator('select[aria-label="which arrangement"]').selectOption({ label: `Keyframe ${n}` }); await way.locator('button.primary').click()
  await expect(page.locator('.st-clay .stage-host canvas').first()).toBeVisible()
  await tab(page, 'Add'); await page.getByTestId('clay-add').locator('button[data-source="cast"]').click()
  await page.getByTestId('clay-add').locator('.preset-icon', { hasText: p.name }).first().click()
  await tab(page, 'In it'); await page.locator('.st-in-row', { hasText: p.name }).click(); await tab(page, 'Picked')
  for (const [i, v] of p.stands.entries()) { const f = page.locator('.st-side').getByLabel(/^position/).nth(i); await f.fill(String(v)); await f.press('Enter') }
  await page.waitForTimeout(9_000)
}

test('w5 room: the first keyframe’s picture cast on the room, which then stands in the two others', async ({ page }) => {
  test.setTimeout(900_000)
  const p = plan()
  await open(page)
  await begin(page, 1, p)
  await shot(page, 'room_plain')
  await side(page, 'Both'); await page.waitForTimeout(2_500); await shot(page, 'room_both')
  await side(page, 'Clay')
  await page.locator('.st-menus button', { hasText: /^Clay$/ }).click()
  await page.locator('.ctx-menu .item', { hasText: 'Cast a picture on the place' }).last().click()
  const form = page.getByTestId('cast-on'), pic = page.getByTestId('cast-preview')
  if (p.cast === 'empty') {
    await form.locator('button', { hasText: 'Another picture' }).click()
    await form.getByTestId('small-bin').locator('.st-home', { hasText: 'Sketches' }).first().click()
    await form.getByTestId('small-bin').locator(`button[data-id="${p.empty}"]`).click()
    await form.locator('label', { hasText: 'stands before it in the clay' }).locator('input').uncheck()
  }
  await expect(pic).toHaveAttribute('data-state', 'there'); await page.waitForTimeout(2_000)
  await shot(page, `cast_form_${p.cast}`)
  const t = Date.now()
  await form.locator('button', { hasText: 'Cast it' }).click()
  await expect(page.locator('.toast', { hasText: 'The picture lies on' })).toBeVisible({ timeout: 180_000 })
  console.log('cast in', Date.now() - t, 'ms on', await cast(p.place))
  await page.waitForTimeout(4_000); await shot(page, `cast_done_${p.cast}`)
  await page.locator('.st-clay-row button', { hasText: 'Freely' }).click(); await page.waitForTimeout(2_500); await shot(page, `cast_free_${p.cast}`)
  for (const n of [3, 4]) { await begin(page, n, p); await shot(page, `cast_${n}_${p.cast}`) }
  await page.locator('.st-side').getByRole('button', { name: 'Show them in the Cast' }).click()
  await side(page, 'Clay'); await page.waitForTimeout(9_000); await shot(page, `cast_list_${p.cast}`)
})

test('w5 ask: every picture asked for in the form, left waiting', async ({ page }) => {
  test.setTimeout(900_000)
  const p = plan(), jobs: Record<string, { job: string; who: string }> = p.full || p.ask.length < 2 ? JSON.parse(readFileSync(`${out}/asked.json`, 'utf8')) : {}, words = page.locator('#st-words'), form = page.getByTestId('clay-form'), who = page.getByTestId('clay-who')
  await page.route('**/jobs', async (r) => { if (r.request().method() !== 'POST') return r.continue(); await r.continue({ postData: JSON.stringify({ ...r.request().postDataJSON(), stage: true }) }) })
  await open(page)
  const panel = (x: Record<string, unknown>) => page.evaluate((y) => (window as unknown as { __loom2Generate: { getState(): { set(p: unknown): void } } }).__loom2Generate.getState().set(y), x)
  const base = { model_id: 'flux2-dev-fp8mixed', turbo: true, seed_mode: 'fixed', count: 1, tier: 'custom', prompt_mode: 'text', style_id: null, width: 1280, height: 720, ref_max_px: 1024, refs: [] }
  const make = async (key: string) => {
    const [r] = await Promise.all([page.waitForResponse((x) => x.url().endsWith('/jobs') && x.request().method() === 'POST', { timeout: 180_000 }), page.locator('.st-make button.primary').click()])
    expect(r.status(), await r.text()).toBe(200)
    jobs[key] = { job: ((await r.json()) as { jobs: { id: string }[] }).jobs[0].id, who: (await who.textContent()) ?? '' }
    writeFileSync(`${out}/asked.json`, JSON.stringify(jobs, null, 1))
  }
  const three = async (key: string) => { for (const [i, seed] of p.seeds.entries()) { await panel({ seed }); await page.waitForTimeout(300); await make(`${key}_${i}`) } }
  const leave = form.locator('button[aria-label$="other sides out"]'), basis = async (ids: string[]) => api('PUT', `/cast/${p.place}/versions/v1/basis`, { basis: ids.map((asset_id) => ({ asset_id, shows: '', cut_from: null })) })
  for (const n of p.ask) {
    const text = `${p.words[n].replace('{a}', '@char01').replace('{b}', '@Walter')}. They are in @${p.name}. A cinematic photograph, warm lamp light.`
    // as before 3e: the people alone in the clay, the place by the one picture there is of it
    if (!p.full) {
    await basis([p.empty!])
    await keyframe(page, n)
    await page.locator('.st-clay-row button', { hasText: 'Draw over it' }).click()
    await words.fill(''); await panel({ ...base, seed: p.seeds[0] })
    await form.locator('#st-clay-which').selectOption({ label: `Keyframe ${n}`, })
    const today = form.locator('#st-clay-which optgroup[label="From today’s Clay"] option', { hasText: new RegExp(`^Keyframe ${n}$`) })
    await form.locator('#st-clay-which').selectOption((await today.getAttribute('value'))!)
    await words.fill(text); await expect(page.locator('.st-with')).toHaveCount(3)
    await expect(who).toContainText('Walter', { timeout: 120_000 }); await page.waitForTimeout(1_500)
    while (await leave.count()) { await leave.first().click(); await page.waitForTimeout(150) }
    await page.waitForTimeout(600); await shot(page, `ask_bare_${n}`); await three(`bare_${n}`)
    } else { await keyframe(page, n); await page.waitForTimeout(3_000) }
    // the room in the clay, and the place as this very camera sees it
    await basis([])
    await page.locator('.st-clay-row button', { hasText: 'Draw over it' }).click()
    if (p.full) { await words.fill(''); await panel({ ...base, seed: p.seeds[0] }); await words.fill(text); await expect(page.locator('.st-with')).toHaveCount(3) }
    await expect(who).toContainText('Walter', { timeout: 120_000 })
    await form.locator(`button[aria-label="take one of ${p.name} from this camera"]`).click()
    await expect(page.locator('.toast', { hasText: `One more basis picture of ${p.name}` }).last()).toBeVisible({ timeout: 120_000 })
    while (await leave.count()) { await leave.first().click(); await page.waitForTimeout(150) }
    await page.waitForTimeout(1_500); const w = p.full ? 'full' : 'room'; await shot(page, `ask_${w}_${n}`); await three(`${w}_${n}`)
  }
})

/** The grey of a view filled in the editor (`fill`) and cast on the room; then another keyframe's view of it is taken. The form says how much is grey. */
test('w5 steps: a filled view cast on the room, and the next camera’s view of it', async ({ page }) => {
  test.setTimeout(900_000)
  const p = plan(), words = page.locator('#st-words'), who = page.getByTestId('clay-who'), bare = page.getByTestId('clay-bare')
  await open(page)
  const says = async (n: number, name: string) => {
    await page.locator('.st-clay-row button', { hasText: 'Draw over it' }).click()
    await words.fill(`@Walter in @${p.name}`)
    await expect(who).toContainText('Walter', { timeout: 120_000 }); await page.waitForTimeout(2_500)
    console.log(`keyframe ${n}, ${name}:`, (await bare.count()) ? await bare.textContent() : 'nothing is grey'); await shot(page, `grey_${n}_${name}`)
  }
  for (const x of p.steps) {
    await keyframe(page, x.n); await expect(page.locator('.st-clay .stage-host canvas').first()).toBeVisible(); await page.waitForTimeout(9_000)
    if (x.cast) {
      await says(x.n, 'before'); await keyframe(page, x.n); await page.waitForTimeout(5_000)
      await page.locator('.st-menus button', { hasText: /^Clay$/ }).click()
      await page.locator('.ctx-menu .item', { hasText: 'Cast a picture on the place' }).last().click()
      const form = page.getByTestId('cast-on')
      await form.locator('button', { hasText: 'Another picture' }).click()
      await form.getByTestId('small-bin').locator('.st-home', { hasText: 'Imports' }).first().click()
      await form.getByTestId('small-bin').locator(`button[data-id="${x.cast}"]`).click()
      await form.locator('label', { hasText: 'stands before it in the clay' }).locator('input').uncheck()
      await expect(page.getByTestId('cast-preview')).toHaveAttribute('data-state', 'there'); await page.waitForTimeout(2_000)
      await form.locator('button', { hasText: 'Cast it' }).click()
      await expect(page.locator('.toast', { hasText: 'The picture lies on' })).toBeVisible({ timeout: 180_000 })
      await page.waitForTimeout(4_000); await shot(page, `filled_${x.n}`)
      await says(x.n, 'after')
    }
    if (x.view) {
      await api('PUT', `/cast/${p.place}/versions/v1/basis`, { basis: [] })
      await says(x.n, 'view')
      await page.getByTestId('clay-form').locator(`button[aria-label="take one of ${p.name} from this camera"]`).click()
      await expect(page.locator('.toast', { hasText: `One more basis picture of ${p.name}` }).last()).toBeVisible({ timeout: 120_000 })
    }
  }
})
