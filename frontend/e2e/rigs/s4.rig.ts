// S4 look (D315, .docs/proto05/23): somebody of the working copy walks, raises an arm and closes the hand, as three motions over one another, put there
// by mouse alone; then the clay frame by frame with the openpose over it. On the processor. The page is given this scene in place of the shot's own,
// and nothing it would save is kept.
import { api, appUrl, expect, test } from '../fixtures'

const LAST = 84
test('S4 look: three motions over one another', async ({ page }) => {
  test.setTimeout(900_000); page.setDefaultTimeout(20_000)
  const out = process.env.RIG_OUT!, first = !!process.env.RIG_FIRST
  await page.setViewportSize({ width: 1500, height: 1050 })
  const shots = (await api<{ shots: { name: string; scene: string; time: { moments: { keyframe: string }[] } }[] }>('GET', '/board/shots')).shots, shot = shots.find((s) => s.name === 'Shot 1')!
  const order = (await api<{ board: { order: string[] } }>('GET', '/board')).board.order
  const was = await api<{ objects: { id: string; kind: string; name: string; transform: object }[]; cameras: object[] }>('GET', `/stages/${shot.scene}`), body = was.objects.find((o) => o.kind === 'mannequin' && o.name.startsWith('char01'))!
  const at = { pos: [0, 0, -2.2], rot: [0, 0, 0], scale: [1, 1, 1] }, stand = { preset: 'stand', joints: {}, extra: {}, ground: 0, pins: {}, contacts: {}, gaze: null }
  const cam = { ...was.cameras[0], id: 'cam_look', pos: [-3.1, 1.7, 3.6], target: [-0.1, 1.0, -0.5], focal_mm: 40 }
  let scene: { tracks: object; objects: object[] } & Record<string, unknown> = { ...was, from_keyframes: null, tracks: {}, objects: [{ ...body, parent: null, transform: at, pose: stand, curves: null, path: null }], cameras: [cam], active_camera: 'cam_look', keyframes: { camera: {}, objects: {} } }
  await page.route(`**/stages/${shot.scene}`, async (r) => {
    if (r.request().method() !== 'GET') scene = { ...scene, ...r.request().postDataJSON() }
    await r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(scene) })
  })
  const snap = (name: string) => page.screenshot({ path: `${out}/${name}.png` })
  await page.goto(appUrl({ next: '1' })); await expect(page.locator('.frame.st')).toBeVisible()
  const lic = page.getByTestId('licence-prompt')
  if (await lic.waitFor({ timeout: 2_500 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
  await page.locator('.st-rooms button', { hasText: 'Shot' }).click(); await page.waitForTimeout(1_500)
  await page.locator('.st-strip .st-tile').nth(order.indexOf(shot.time.moments[0].keyframe)).click()
  await page.getByRole('group', { name: 'what the middle shows' }).getByRole('button', { name: 'clay' }).click()
  await expect(page.locator('.st-clay .stage-host')).toBeVisible({ timeout: 30_000 }); await page.waitForTimeout(8_000)
  const tab = (name: string) => page.locator('.st-side .tabs2 button', { hasText: new RegExp(`^${name}$`, 'i') }).click(), box = page.locator('.st-frame input'), lanes = page.locator('.st-timeline .tl-row[data-kind="clp"]')
  const go = async (f: number) => { await box.fill(String(f)); await box.blur(); await page.waitForTimeout(150) }
  await tab('in it'); await page.getByTestId('clay-in-it').locator('.st-in-row', { hasText: 'char01' }).first().click(); await tab('motions')
  // 1. a recorded walk
  await page.getByLabel('search the motions').fill('walk_loop')
  if (!(await page.getByRole('listitem').getByText('Walk_Loop', { exact: false }).first().isVisible().catch(() => false))) { await page.getByLabel('search the motions').fill(''); for (const h of await page.locator('.motion-file-head').all()) if ((await h.getAttribute('aria-expanded')) !== 'true') await h.click(); await page.waitForTimeout(6_000) }
  await page.locator('.motion-clip', { hasText: /^Walk_Loop/ }).first().click()
  await page.getByRole('button', { name: /^Apply to/ }).click(); await expect(lanes).toHaveCount(1, { timeout: 30_000 }); await snap('1_walk')
  await lanes.first().locator('.tl-bar').click(); await expect(page.getByTestId('bar-panel')).toBeVisible()
  await page.getByLabel('how many times').fill('3'); await page.getByLabel('how many times').press('Enter'); await page.waitForTimeout(1_500); await snap('2_walk_settings')
  // 2. a motion of one's own for the right arm
  const parts = async (names: string[]) => { const d = page.getByTestId('next-lies'); if (!(await d.getAttribute('open').then((x) => x !== null))) await d.locator('summary').click()
    const all = d.getByLabel('everything', { exact: true }); if (!(await all.isChecked())) await all.click(); await all.click(); for (const n of names) await d.getByLabel(n, { exact: true }).click() }
  await go(16); await parts(['right arm']); await page.getByLabel('how many frames a motion of one\'s own begins with').fill('50'); await page.getByLabel('how many frames a motion of one\'s own begins with').press('Enter')
  await page.getByRole('button', { name: /^Begin one for/ }).click(); await expect(lanes).toHaveCount(2); await snap('3_arm')
  const turn = async (joint: string, by: Record<number, number>) => { await tab('picked'); await page.getByTestId('pose-joint').selectOption(joint); for (const [i, v] of Object.entries(by)) { const n = page.locator(`[data-calm="${i}"] input`); await n.fill(String(v)); await n.press('Enter') } }
  const list = page.locator('.bar-panel'), view = page.locator('.st-clay .stage-host')
  await expect(list).toBeVisible()
  await go(34); await turn('r_shoulder', { 0: 150, 1: 10 }); await turn('r_elbow', { 0: 25 }); await snap('4_raised')
  await go(54); await page.getByRole('button', { name: 'Key what is picked' }).click(); await page.waitForTimeout(400)
  await tab('motions'); const out14 = page.getByTestId('bar-panel').getByLabel('frames it goes out over'); await out14.fill('14'); await out14.press('Enter')
  // 3. the fist, on a row of its own
  await go(34); await tab('motions'); await parts(['right hand']); const long = page.getByLabel('how many frames a motion of one\'s own begins with'); await long.fill('34'); await long.press('Enter')
  await page.getByRole('button', { name: /^Begin one for/ }).click(); await expect(lanes).toHaveCount(3)
  await go(44); await tab('picked'); await page.locator('.kv', { hasText: 'right hand' }).getByRole('button', { name: 'fist' }).first().click(); await page.waitForTimeout(500); await snap('5_fist')
  await tab('motions'); await page.waitForTimeout(300); await snap('6_settings')
  console.log(JSON.stringify((scene.objects[0] as { curves?: object }).curves), JSON.stringify((scene.tracks as Record<string, object[]>)[body.id]?.map((b) => ({ ...b, keys: ((b as { keys?: { frame: number; holds?: string[] }[] }).keys ?? []).map((k) => [k.frame, k.holds?.length]) }))), 'the figure\'s own keys', JSON.stringify((scene.keyframes as { objects: Record<string, { frame: number; holds?: string[] }[]> }).objects[body.id] ?? []).length)
  await page.locator('.st-timeline').screenshot({ path: `${out}/rows.png` })
  await tab('picked'); const done = page.locator('.st-side button', { hasText: 'Done posing' }).first(); if (await done.isVisible()) await done.click()
  await view.click({ position: { x: 190, y: 60 } }); await page.waitForTimeout(500)
  for (const f of first ? [16, 34, 44, 60] : Array.from({ length: LAST / 2 + 1 }, (_, i) => i * 2)) { await go(f); await page.waitForTimeout(250); await view.screenshot({ path: `${out}/clay_${String(f).padStart(3, '0')}.png` }) }
  await page.locator('.st-clay-row button', { hasText: 'Openpose' }).click(); await page.waitForTimeout(1_500)
  for (const f of first ? [16, 44] : Array.from({ length: LAST / 2 + 1 }, (_, i) => i * 2)) { await go(f); await page.waitForTimeout(250); await view.screenshot({ path: `${out}/pose_${String(f).padStart(3, '0')}.png` }) }
})
