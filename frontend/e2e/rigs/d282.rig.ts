// D282 rig (D277 (3)): a prop's four sides made, turned, picked, framed and built with World's own tools on the real engine. Driven by
// scripts/d282_rig.py in two steps: `make` leaves the pump's pictures to be looked at, `build` builds the pump and a chest of right pictures.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { api, expect, openShell, test } from '../fixtures'

type Side = 'front' | 'left' | 'back' | 'right'
type Plan = { step: 'make' | 'build'; pump: string; back?: string; chest?: string; shot?: string; stage?: string; framed?: boolean; own?: Record<Side, string> }
type Ver = { sides: Record<Side, { asset_id: string; from_asset_id: string | null } | null> | null; model_asset_id: string | null }
test('D282: a prop from four pictures on the GPU', async ({ page }) => {
  const out = process.env.RIG_OUT!, plan = JSON.parse(process.env.RIG_PLAN!) as Plan, file = `${out}/browser.json`
  const r: { pump: string; made: Record<string, string>; times: Record<string, number> } = plan.step === 'build' && existsSync(file) ? JSON.parse(readFileSync(file, 'utf-8')) : { pump: plan.pump, made: {}, times: {} }
  const save = () => writeFileSync(file, JSON.stringify(r, null, 1))
  const ver = async (id: string) => (await api<{ versions: Ver[] }>('GET', `/story/profiles/${id}`)).versions[0]
  const until = async (name: string, id: string, landed: () => Promise<boolean>) => {
    const t0 = Date.now()
    await expect.poll(async () => {
      const bad = (await api<{ items: { status: string; error: string | null; origin: { ref: string | null } | null }[] }>('GET', '/jobs')).items.find((j) => j.origin?.ref === id && j.status === 'failed')
      if (bad) throw new Error(`${name}: ${bad.error}`)
      return landed()
    }, { timeout: 25 * 60_000, intervals: [1_000] }).toBe(true)
    r.times[name] = Math.round((Date.now() - t0) / 1000); save()
  }
  await openShell(page, `world/prop/${plan.pump}/v1/clay/sides`)
  const lic = page.getByTestId('licence-prompt')
  if (await lic.waitFor({ timeout: 5_000 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
  const tab = (id: string, t: string) => page.evaluate(([p, x]) => { location.hash = `#world/prop/${p}/v1/clay/${x}` }, [id, t])
  const slot = (s: Side) => page.locator(`[data-testid="sides-centre"] .side-slot[data-side="${s}"]`)
  const cands = (s: Side) => page.locator(`.anim-ref-cand[data-side="side_${s}"]`)
  const ids = (s: Side) => cands(s).evaluateAll((x) => x.map((e) => e.getAttribute('data-id')!))
  const taken = async (id: string, s: Side, asset: string) => {
    await page.locator(`.anim-ref-cand[data-id="${asset}"]`).first().getByRole('button', { name: `Use as the ${s}` }).click()
    await expect.poll(async () => (await ver(id)).sides?.[s]?.asset_id, { timeout: 30_000 }).toBe(asset)
  }
  // one picture of a side: from Make's framing, or a quarter turn of its neighbour
  const make = async (name: string, s: Side) => {
    await tab(plan.pump, 'sides')
    await slot(s).getByRole('button', { name: /Frame it in Make/ }).click()
    const col = page.locator('[data-testid="world-make"]')
    await expect(col.locator('.w-framing button.active')).toHaveText(`${s} side`)
    const fewer = col.getByRole('button', { name: 'fewer' })
    while (await fewer.isEnabled()) await fewer.click()
    await page.waitForTimeout(1_000)
    await page.screenshot({ path: `${out}/ui_make_${s}.png` })
    const was = new Set(await ids(s))
    await col.getByRole('button', { name: new RegExp(`'s ${s} side ▶`) }).click()
    await until(name, plan.pump, async () => (await ids(s)).some((x) => !was.has(x)))
    r.made[name] = (await ids(s)).find((x) => !was.has(x))!; save()
  }
  const turn = async (name: string, s: Side) => {
    await tab(plan.pump, 'sides')
    const was = new Set(await ids(s))
    await slot(s).getByRole('button', { name: /^Turn the/ }).click()
    const sheet = page.locator('.modal.angle-sheet'), go = sheet.locator('.foot button.primary', { hasText: /^New angle/ })
    await expect(go).toBeEnabled({ timeout: 30_000 })
    if (s === 'left') await page.screenshot({ path: `${out}/ui_turn.png` })
    await go.click()
    await until(name, plan.pump, async () => (await ids(s)).some((x) => !was.has(x)))
    r.made[name] = (await ids(s)).find((x) => !was.has(x))!; save()
  }
  if (plan.step === 'make') {
    await make('front', 'front'); await taken(plan.pump, 'front', r.made.front)
    await turn('left', 'left'); await taken(plan.pump, 'left', r.made.left)
    await turn('right', 'right'); await taken(plan.pump, 'right', r.made.right)
    await turn('back_turned', 'back')
    await make('back_made', 'back')
    return
  }
  // framed alike, then built in Model: two buttons, each its own
  const build = async (name: string, id: string, height: string) => {
    await tab(id, 'sides')
    const form = page.locator('[data-testid="prop-sides"]')
    await expect(page.locator('[data-testid="sides-centre"] .side-slot img')).toHaveCount(4, { timeout: 30_000 })
    await page.waitForTimeout(1_500)
    await page.screenshot({ path: `${out}/ui_${name}_picked.png` })
    if (!(name === 'pump' && plan.framed)) await form.getByRole('button', { name: /Cut out and frame/ }).click()
    await until(`${name}_frame`, id, async () => Object.values((await ver(id)).sides ?? {}).filter((x) => x?.from_asset_id).length === 4)
    await page.waitForTimeout(2_000)
    await page.screenshot({ path: `${out}/ui_${name}_framed.png` })
    await form.getByRole('button', { name: /To Model, from these/ }).click()
    const model = page.locator('[data-testid="world-clay-builder"] .prop-model')
    await expect(model.locator('[data-testid="model-run-form"]')).toContainText(/from 4 sides/)
    await model.getByRole('button', { name: 'Make the 3D model' }).click()
    await page.locator('.modal.ask button.primary').click()
    await expect(model.locator('[data-status]')).toContainText('reading the 4 pictures', { timeout: 120_000 })
    await page.screenshot({ path: `${out}/ui_${name}_reading.png` })
    await until(`${name}_model`, id, async () => !!(await ver(id)).model_asset_id)
    await expect(model.locator('[data-status]')).toContainText('built from 4 sides')
    const h = model.getByLabel("the prop's height in metres")
    await h.fill(height); await h.press('Enter')
    await page.waitForTimeout(5_000)
    await page.screenshot({ path: `${out}/ui_${name}_model.png` })
  }
  if (!plan.framed) { await tab(plan.pump, 'sides'); await taken(plan.pump, 'back', plan.back!) }
  await build('pump', plan.pump, '2.2')
  // the chest's own pictures, each picked in the Bin for its side
  await tab(plan.chest!, 'sides')
  const bin = page.locator('.dock .bin')
  for (const s of ['front', 'left', 'back', 'right'] as const) {
    await slot(s).getByRole('button', { name: /From the Bin/ }).click()
    await expect(bin).toBeVisible()
    await page.locator('[data-testid="bin-drawer-homes"] .b-node[data-path="imports"] .b-open').click()
    await bin.locator(`.bin-grid .w-tile[data-id="${plan.own![s]}"]`).locator('.b-corner[aria-label$=": the ' + s + '"]').click()
    await expect.poll(async () => (await ver(plan.chest!)).sides?.[s]?.asset_id, { timeout: 30_000 }).toBe(plan.own![s])
  }
  await build('chest', plan.chest!, '0.9')
  // both in a shot's scene
  await page.evaluate((id) => { location.hash = `#shots/${id}/clay` }, plan.shot!)
  await expect(page.locator('canvas.stage-canvas')).toBeVisible({ timeout: 120_000 })
  const lib = page.locator('[data-testid="assemble"]')
  await lib.scrollIntoViewIfNeeded()
  await lib.locator('.lib-sources button[data-source="props"]').click()
  for (const id of [plan.pump, plan.chest!]) {
    const name = (await api<{ name: string }>('GET', `/story/profiles/${id}`)).name
    await lib.locator(`.lib-shelf button.preset-icon[aria-label^="${name}"]`).first().click()
    await expect.poll(async () => (await api<{ objects: { profile_id?: string | null }[] }>('GET', `/stages/${plan.stage}`)).objects.some((o) => o.profile_id === id), { timeout: 60_000 }).toBe(true)
  }
  await page.waitForTimeout(6_000)
  await page.screenshot({ path: `${out}/ui_clay.png` })
})
