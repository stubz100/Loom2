// D281 rig (D277 (2)): a place's skies made with World's own tools on the real engine — one all round from words, its ends' band painted again, and a wide
// one on each of two image models from Make's framing; each put on the place and looked at, then the place in a shot's Clay. Driven by scripts/d281_rig.py.
import { writeFileSync } from 'node:fs'
import { api, expect, openShell, test } from '../fixtures'

type Plan = { place: string; words: string; band: string; wide: string; models: string[]; shot: string; stage: string }
type Pano = { sky_asset_id: string | null; picture_asset_id: string | null; seam: { band_at_deg: number; prompt_text: string } }
type Sky = { kind: string; asset_id: string | null; horizon: number }
type Ver = { pano: Pano | null; pieces: { sky: Sky | null }[] }
test('D281: a place\'s skies on the GPU', async ({ page }) => {
  const env = process.env, out = env.RIG_OUT!, plan = JSON.parse(env.RIG_PLAN!) as Plan
  const r: { times: Record<string, number>; made: Record<string, string>; horizon: Record<string, number> } = { times: {}, made: {}, horizon: {} }
  const save = () => writeFileSync(`${out}/browser.json`, JSON.stringify(r, null, 1))
  const ver = async () => (await api<{ versions: Ver[] }>('GET', `/story/profiles/${plan.place}`)).versions[0]
  const worn = async () => { const s = (await ver()).pieces.find((x) => x.sky)?.sky; return `${s?.kind} ${s?.asset_id}` }
  const until = async (name: string, landed: () => Promise<boolean>) => {
    const t0 = Date.now()
    await expect.poll(async () => {
      const bad = (await api<{ items: { status: string; error: string | null; origin: { ref: string | null } | null }[] }>('GET', '/jobs')).items.find((j) => j.origin?.ref === plan.place && j.status === 'failed')
      if (bad) throw new Error(`${name}: ${bad.error}`)
      return landed()
    }, { timeout: 20 * 60_000, intervals: [1_000] }).toBe(true)
    r.times[name] = Math.round((Date.now() - t0) / 1000); save()
  }
  await openShell(page, 'world/place')
  const lic = page.getByTestId('licence-prompt')
  if (await lic.waitFor({ timeout: 5_000 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
  const fold = (id: string) => page.locator(`[data-testid="round-${id}"]`), form = page.locator('[data-testid="place-sky"]')
  const unfold = async (id: string) => { if (!(await fold(id).evaluate((e) => (e as HTMLDetailsElement).open))) await fold(id).locator('summary').first().click() }
  const words = async (id: string, text: string) => { await fold(id).locator('.round-words[data-word="prompt_text"] textarea').fill(text); await page.keyboard.press('Tab') }
  const seed = async (id: string) => { await fold(id).locator('.run-row[data-field="seed"] input').fill('20261227'); await page.keyboard.press('Enter') }
  const tab = (t: string) => page.evaluate(([id, x]) => { location.hash = `#world/place/${id}/v1/clay/${x}` }, [plan.place, t])
  // the place in 3D from its middle: ahead, then a drag each to the sides and behind
  const look = async (name: string) => {
    const c = page.locator('[data-testid="sky-centre"] [data-testid="stage-look"] canvas')
    await expect(c).toBeVisible({ timeout: 60_000 }); await page.waitForTimeout(5_000)
    await page.screenshot({ path: `${out}/ui_${name}.png` })
    const b = (await c.boundingBox())!
    for (let i = 1; i <= 3; i++) {
      await page.mouse.move(b.x + b.width * 0.8, b.y + b.height * 0.4); await page.mouse.down()
      await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.4, { steps: 12 }); await page.mouse.up()
      await page.waitForTimeout(800)
      await c.screenshot({ path: `${out}/look_${name}_${i}.png` })
    }
  }
  const put = async (button: 'As a dome' | 'As a wide band', id: string) => {
    await form.getByRole('button', { name: button }).click()
    await expect.poll(worn, { timeout: 30_000 }).toBe(`${button === 'As a dome' ? 'dome' : 'band'} ${id}`)
  }
  // all round, from words
  await tab('sky')
  await expect(form).toBeVisible({ timeout: 60_000 })
  await unfold('sky'); await words('sky', plan.words); await seed('sky')
  await fold('sky').getByRole('button', { name: 'Make the sky' }).click()
  await until('dome', async () => !!(await ver()).pano?.sky_asset_id)
  const dome = r.made.dome = (await ver()).pano!.sky_asset_id!; save()
  await put('As a dome', dome); await look('dome')
  // its ends painted again with All round's band, then the new picture taken as the sky
  await form.getByRole('button', { name: /Repaint its ends/ }).click()
  await expect(page.locator('[data-testid="round-strip"]')).toBeVisible({ timeout: 60_000 })
  await expect.poll(async () => (await ver()).pano?.picture_asset_id).toBe(dome)
  await unfold('seam')
  await fold('seam').getByRole('button', { name: /Take the middle/ }).click()
  await expect.poll(async () => Math.abs((await ver()).pano!.seam.band_at_deg)).toBe(180)
  await words('seam', plan.band); await seed('seam')
  await expect.poll(async () => (await ver()).pano!.seam.prompt_text).toBe(plan.band)
  await fold('seam').getByRole('button', { name: 'Paint the band' }).click()
  await until('ends', async () => (await ver()).pano?.picture_asset_id !== dome)
  const ends = r.made.ends = (await ver()).pano!.picture_asset_id!; save()
  await tab('sky')
  await page.locator(`[data-testid="sky-pictures"] .round-tile[data-asset="${ends}"]`).click()
  await expect.poll(async () => (await ver()).pano?.sky_asset_id).toBe(ends)
  await put('As a dome', ends); await look('ends')
  // a wide one on each model
  const make = page.locator('[data-testid="world-make"]')
  for (const model of plan.models) {
    await form.getByRole('button', { name: /A wide sky in Make/ }).click()
    await expect(make.locator('.w-framing button.active')).toHaveText('wide sky')
    const card = make.locator(`button.model-card[data-model="${model}"]`)
    await card.click(); await expect(card).toHaveAttribute('aria-pressed', 'true')
    await make.getByLabel('this picture only').fill(plan.wide)
    const fewer = make.getByRole('button', { name: 'fewer' })
    while (await fewer.isEnabled()) await fewer.click()                                    // one picture a model
    const cands = page.locator('[data-testid="anim-ref-candidates"] .anim-ref-cand[data-side="sky"]'), ids = async () => cands.evaluateAll((x) => x.map((e) => e.getAttribute('data-id')!))
    const was = new Set(await ids())
    await page.screenshot({ path: `${out}/ui_make_${model}.png` })
    await make.getByRole('button', { name: /'s wide sky ▶/ }).click()
    await until(model, async () => (await ids()).some((x) => !was.has(x)))
    const id = r.made[model] = (await ids()).find((x) => !was.has(x))!; save()
    await page.locator(`.anim-ref-cand[data-id="${id}"]`).getByRole('button', { name: 'Use as the sky' }).click()
    await expect.poll(async () => (await ver()).pano?.sky_asset_id).toBe(id)
    await tab('sky')
    await put('As a wide band', id)
    r.horizon[model] = (await ver()).pieces.find((x) => x.sky)!.sky!.horizon; save()
    await look(model)
  }
  // the place in a shot's scene: the last band, then the dome — the scene follows the place
  const name = (await api<{ name: string }>('GET', `/story/profiles/${plan.place}`)).name
  const clay = async (shot: string) => {
    await page.evaluate((id) => { location.hash = `#shots/${id}/clay` }, plan.shot)
    await expect(page.locator('canvas.stage-canvas')).toBeVisible({ timeout: 120_000 })
    if (!(await api<{ objects: { profile_id?: string | null }[] }>('GET', `/stages/${plan.stage}`)).objects.some((o) => o.profile_id === plan.place)) {
      const lib = page.locator('[data-testid="assemble"]')
      await lib.scrollIntoViewIfNeeded()
      await lib.locator('.lib-sources button[data-source="places"]').click()
      await lib.locator(`.lib-shelf button.preset-icon[aria-label^="${name}"]`).first().click()
      await expect.poll(async () => (await api<{ objects: { profile_id?: string | null }[] }>('GET', `/stages/${plan.stage}`)).objects.some((o) => o.profile_id === plan.place), { timeout: 60_000 }).toBe(true)
    }
    const pill = page.locator('.cam-pill .cam-pill-main')
    if (await pill.getAttribute('aria-pressed') !== 'true') await pill.click()
    await page.waitForTimeout(6_000)
    await page.screenshot({ path: `${out}/ui_clay_${shot}.png` })
  }
  await clay('band')
  await tab('sky')
  await page.locator(`[data-testid="sky-pictures"] .round-tile[data-asset="${ends}"]`).click()
  await expect.poll(async () => (await ver()).pano?.sky_asset_id).toBe(ends)
  await put('As a dome', ends)
  await clay('dome')
})
