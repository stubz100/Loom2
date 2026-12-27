// D281 rig, second run: the place the first one made (its pictures, no new sky) — each wide sky put on with the horizon read from it, the dome's ends
// painted again with a wider band and seen from the back, the place in a shot's Clay with each. Driven by scripts/d281_rig.py --again.
import { writeFileSync } from 'node:fs'
import { api, expect, openShell, test } from '../fixtures'

type Plan = { place: string; band: string; band_px: number; band_soft_px: number; dome: string; wider: string | null; wides: Record<string, string>; shot: string; stage: string }
type Pano = { sky_asset_id: string | null; picture_asset_id: string | null; seam: { band_at_deg: number; prompt_text: string } }
type Sky = { kind: string; asset_id: string | null; horizon: number }
type Ver = { pano: Pano | null; pieces: { sky: Sky | null }[] }
test('D281: its bands at the horizon read, its ends wider', async ({ page }) => {
  const env = process.env, out = env.RIG_OUT!, plan = JSON.parse(env.RIG_PLAN!) as Plan
  const r: { times: Record<string, number>; made: Record<string, string>; horizon: Record<string, number> } = { times: {}, made: {}, horizon: {} }
  const save = () => writeFileSync(`${out}/again.json`, JSON.stringify(r, null, 1))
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
  const field = async (id: string, k: string, v: number) => { await fold(id).locator(`.run-row[data-field="${k}"] input`).first().fill(String(v)); await page.keyboard.press('Enter') }
  const seed = async (id: string) => { await fold(id).locator('.run-row[data-field="seed"] input').fill('20261227'); await page.keyboard.press('Enter') }
  const tab = (t: string) => page.evaluate(([id, x]) => { location.hash = `#world/place/${id}/v1/clay/${x}` }, [plan.place, t])
  const look = async (name: string) => {
    await expect(page.locator('[data-testid="sky-centre"] [data-testid="stage-look"] canvas')).toBeVisible({ timeout: 60_000 }); await page.waitForTimeout(5_000)
    await page.screenshot({ path: `${out}/again_${name}.png` })
  }
  const put = async (button: 'As a dome' | 'As a wide band', id: string) => {
    await form.getByRole('button', { name: button }).click()
    await expect.poll(worn, { timeout: 30_000 }).toBe(`${button === 'As a dome' ? 'dome' : 'band'} ${id}`)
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
    await page.screenshot({ path: `${out}/again_clay_${shot}.png` })
  }
  const pick = async (id: string) => {
    await tab('sky')
    await page.locator(`[data-testid="sky-pictures"] .round-tile[data-asset="${id}"]`).click()
    await expect.poll(async () => (await ver()).pano?.sky_asset_id).toBe(id)
  }
  await tab('sky'); await expect(form).toBeVisible({ timeout: 60_000 })
  if (plan.wider) {                                                       // --look: no job — the mended dome turned, in World and in the shot's Clay
    if ((await ver()).pano?.sky_asset_id !== plan.wider) await pick(plan.wider)
    await put('As a dome', plan.wider)
    for (const deg of [0, 180]) {
      await tab('sky')
      await form.locator('input[data-land="turn"]').fill(String(deg)); await page.keyboard.press('Enter')
      await expect.poll(async () => ((await ver()).pieces.find((x) => x.sky) as unknown as { transform: { rot: number[] } }).transform.rot[1]).toBe(deg)
      await look(`turned_${deg}`); await clay(`turned_${deg}`)
    }
    return
  }
  if ((await ver()).pano?.sky_asset_id !== plan.dome) await pick(plan.dome)
  await put('As a dome', plan.dome)
  for (const [model, id] of Object.entries(plan.wides)) {
    await pick(id); await put('As a wide band', id)
    r.horizon[model] = (await ver()).pieces.find((x) => x.sky)!.sky!.horizon; save()
    await look(model)
    await clay(model)
  }
  // the first picture's ends again, a wider band
  await pick(plan.dome)
  await form.getByRole('button', { name: /Repaint its ends/ }).click()
  await expect(page.locator('[data-testid="round-strip"]')).toBeVisible({ timeout: 60_000 })
  await expect.poll(async () => (await ver()).pano?.picture_asset_id).toBe(plan.dome)
  await unfold('seam')
  await words('seam', plan.band); await seed('seam')
  await field('seam', 'band_px', plan.band_px); await field('seam', 'band_soft_px', plan.band_soft_px)
  await expect.poll(async () => { const x = (await ver()).pano!.seam as unknown as Record<string, unknown>; return [x.band_px, x.band_soft_px, x.prompt_text] }).toEqual([plan.band_px, plan.band_soft_px, plan.band])
  await fold('seam').getByRole('button', { name: 'Paint the band' }).click()
  await until('wider', async () => (await ver()).pano?.picture_asset_id !== plan.dome)
  const wider = r.made.wider = (await ver()).pano!.picture_asset_id!; save()
  await pick(wider); await put('As a dome', wider)
  await form.locator('input[data-land="turn"]').fill('180'); await page.keyboard.press('Enter')                             // its ends ahead
  await look('wider'); await clay('wider')
})
