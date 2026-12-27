// D279 rig (D277): a place all round made with World › a place › Clay › All round on the real engine — a bookshop from words and an alley round a
// photograph, their ends' band painted again, their depth read, stood, looked round; the bookshop then in a shot's Clay. Driven by scripts/d279_rig.py.
import { writeFileSync } from 'node:fs'
import { api, expect, openShell, test } from '../fixtures'

type Plan = { places: { key: string; id: string; photo: string | null; words: string; band: string }[]; scene: string; shot: string; stage: string }
type Pano = { picture_asset_id: string | null; relief_asset_id: string | null; relief_from: string | null; piece_id: string | null; around: { lens_deg: number | null }; seam: { band_at_deg: number; prompt_text: string } }
test('D279: two places all round on the GPU', async ({ page }) => {
  const env = process.env, out = env.RIG_OUT!, plan = JSON.parse(env.RIG_PLAN!) as Plan
  const r: Record<string, Record<string, number>> = {}, save = () => writeFileSync(`${out}/browser.json`, JSON.stringify(r, null, 1))
  await openShell(page, 'world/place')
  const lic = page.getByTestId('licence-prompt')
  if (await lic.waitFor({ timeout: 5_000 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
  const fold = (id: string) => page.locator(`[data-testid="round-${id}"]`)
  const unfold = async (id: string) => { if (!(await fold(id).evaluate((e) => (e as HTMLDetailsElement).open))) await fold(id).locator('summary').first().click() }
  const words = async (id: string, text: string) => { await fold(id).locator('.round-words[data-word="prompt_text"] textarea').fill(text); await page.keyboard.press('Tab') }
  const seed = async (id: string) => { await fold(id).locator('.run-row[data-field="seed"] input').fill('20261227'); await page.keyboard.press('Enter') }
  for (const p of plan.places) {
    const t: Record<string, number> = (r[p.key] = {})
    const pano = async () => (await api<{ versions: { pano: Pano | null }[] }>('GET', `/story/profiles/${p.id}`)).versions[0].pano
    // a step's button, then its landing; a job that failed ends the run at once
    const run = async (id: string, button: string | RegExp, name: string, landed: () => Promise<boolean>) => {
      const t0 = Date.now()
      await fold(id).getByRole('button', { name: button }).click()
      await expect.poll(async () => {
        const bad = (await api<{ items: { status: string; error: string | null; origin: { ref: string | null } | null }[] }>('GET', '/jobs')).items.find((j) => j.origin?.ref === p.id && j.status === 'failed')
        if (bad) throw new Error(`${p.key} · ${name}: ${bad.error}`)
        return landed()
      }, { timeout: 20 * 60_000, intervals: [1_000] }).toBe(true)
      t[name] = Math.round((Date.now() - t0) / 1000); save()
    }
    const picture = async () => (await pano())?.picture_asset_id ?? null
    await page.evaluate((id) => { location.hash = `#world/place/${id}/v1/clay/round` }, p.id)
    await expect(page.locator('[data-testid="place-round"]')).toBeVisible({ timeout: 60_000 })
    if (p.photo) {
      await unfold('around')
      await run('around', 'Read its lens', 'lens', async () => ((await pano())?.around.lens_deg ?? null) !== null)
      await words('around', p.words); await seed('around')
      await run('around', 'Paint round it', 'around', async () => !!(await picture()))
    } else {
      await unfold('words')
      await words('words', p.words); await seed('words')
      await run('words', 'Make the picture', 'words', async () => !!(await picture()))
    }
    const strip = page.locator('[data-testid="round-strip"]')
    await expect(strip).toBeVisible({ timeout: 60_000 }); await page.waitForTimeout(1_500)
    await page.screenshot({ path: `${out}/ui_${p.key}_picture.png` })
    // the join of its two ends in the middle, and the band taken there
    await unfold('turn')
    await fold('turn').getByLabel('what comes to the middle, in degrees').fill('180'); await page.keyboard.press('Enter')
    await page.waitForTimeout(800)
    await page.screenshot({ path: `${out}/ui_${p.key}_join.png` })
    await unfold('seam')
    await fold('seam').getByRole('button', { name: /Take the middle/ }).click()
    await expect.poll(async () => Math.abs((await pano())!.seam.band_at_deg)).toBe(180)
    await words('seam', p.band); await seed('seam')
    await expect.poll(async () => (await pano())!.seam.prompt_text).toBe(p.band)
    const was = await picture()
    await run('seam', 'Paint the band', 'seam', async () => (await picture()) !== was)
    await page.waitForTimeout(1_500)
    await page.screenshot({ path: `${out}/ui_${p.key}_mended.png` })
    await unfold('depth')
    await run('depth', 'Read its depth', 'depth', async () => { const x = await pano(); return !!x?.relief_asset_id && x.relief_from === x.picture_asset_id })
    await unfold('stand')
    await run('stand', 'Stand it in the place', 'stand', async () => !!(await pano())?.piece_id)
    // looked round from its middle: ahead, then a drag each to the sides and behind
    const look = page.locator('[data-testid="stage-look"] canvas')
    await expect(look).toBeVisible({ timeout: 60_000 }); await page.waitForTimeout(6_000)
    await page.screenshot({ path: `${out}/ui_${p.key}_stood.png` })
    const b = (await look.boundingBox())!
    for (let i = 1; i <= 3; i++) {
      await page.mouse.move(b.x + b.width * 0.8, b.y + b.height * 0.5); await page.mouse.down()
      await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.5, { steps: 12 }); await page.mouse.up()
      await page.waitForTimeout(800)
      await look.screenshot({ path: `${out}/look_${p.key}_${i}.png` })
    }
  }
  // the first place in a shot's scene, from Clay's library
  const first = { id: plan.scene }, name = (await api<{ name: string }>('GET', `/story/profiles/${first.id}`)).name
  await page.evaluate((id) => { location.hash = `#shots/${id}/clay` }, plan.shot)
  await expect(page.locator('canvas.stage-canvas')).toBeVisible({ timeout: 120_000 })
  const lib = page.locator('[data-testid="assemble"]')
  await lib.scrollIntoViewIfNeeded()
  await lib.locator('.lib-sources button[data-source="places"]').click()
  await lib.locator(`.lib-shelf button.preset-icon[aria-label^="${name}"]`).first().click()
  await expect.poll(async () => (await api<{ objects: { profile_id?: string | null }[] }>('GET', `/stages/${plan.stage}`)).objects.some((o) => o.profile_id === first.id), { timeout: 60_000 }).toBe(true)
  await page.waitForTimeout(8_000)
  await page.screenshot({ path: `${out}/ui_clay.png` })
  // seen from the shot's own camera, then from the place's middle
  type Cam = { cameras: { pos: number[]; target: number[] }[] }
  const cam = async () => (await api<Cam>('GET', `/stages/${plan.stage}`)).cameras[0], was = await cam()
  const pill = page.locator('.cam-pill')
  if (await pill.locator('.cam-pill-main').getAttribute('aria-pressed') !== 'true') await pill.locator('.cam-pill-main').click()
  await page.waitForTimeout(4_000)
  await page.screenshot({ path: `${out}/ui_clay_camera.png` })
  await pill.locator('button').last().click()
  await page.getByRole('menuitem', { name: /Put the camera in the place's middle/ }).click()
  await expect.poll(async () => (await cam()).pos.map((x) => Math.round(x * 10) / 10), { timeout: 20_000 }).toEqual([0, 1.6, 0])
  const now = await cam()
  now.target.forEach((x, i) => expect(x - now.pos[i]).toBeCloseTo(was.target[i] - was.pos[i], 2))                                    // it looks the way it looked
  await page.waitForTimeout(4_000)
  await page.screenshot({ path: `${out}/ui_clay_middle.png` })
})
