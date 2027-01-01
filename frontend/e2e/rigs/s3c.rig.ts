// S3c look (D318, .docs/proto05/22): one person of the working copy raises an arm forwards over the head and lets it down in one go, drawn twice from the
// same keys: as somebody went before, and by calm curves. The clay and the joint's rows, frame by frame, on the processor. The page is given this scene in
// place of the shot's own, and nothing it would save is kept.
import { api, appUrl, expect, test } from '../fixtures'

const LAST = 84
test('S3c look: an arm raised, as before and by calm curves', async ({ page }) => {
  test.setTimeout(600_000); page.setDefaultTimeout(20_000)
  const out = process.env.RIG_OUT!, way = process.env.RIG_NAME!
  await page.setViewportSize({ width: 1500, height: 1050 })
  const shots = (await api<{ shots: { name: string; scene: string; time: { moments: { keyframe: string }[] } }[] }>('GET', '/board/shots')).shots, shot = shots.find((s) => s.name === 'Shot 1')!
  const order = (await api<{ board: { order: string[] } }>('GET', '/board')).board.order
  const was = await api<{ objects: { kind: string; name: string; transform: object }[]; cameras: object[] }>('GET', `/stages/${shot.scene}`), body = was.objects.find((o) => o.kind === 'mannequin' && o.name === 'char01')!
  const at = { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, key = (frame: number, up: number) => ({ frame, ease: 'smooth', transform: at, pose: { preset: 'stand', joints: { r_shoulder: [-up, 0, -12], r_elbow: [-8, 0, 0] } } })
  const cam = { ...was.cameras[0], id: 'cam_look', pos: [-1.3, 1.9, 4.3], target: [-0.1, 1.04, 0], focal_mm: 40 }
  let scene: object = { ...was, from_keyframes: null, tracks: {}, objects: [{ ...body, parent: null, transform: at, pose: key(0, 0).pose, curves: way === 'calm' ? { calm: true, stop: true, limits: {} } : null }],
    cameras: [cam], active_camera: 'cam_look', keyframes: { camera: {}, objects: { [(body as unknown as { id: string }).id]: [key(0, 0), key(24, 90), key(48, 168), key(LAST, 0)] } } }
  await page.route(`**/stages/${shot.scene}`, async (r) => {
    if (r.request().method() !== 'GET') scene = { ...scene, ...r.request().postDataJSON() }
    await r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(scene) })
  })
  await page.goto(appUrl({ next: '1' })); await expect(page.locator('.frame.st')).toBeVisible()
  const lic = page.getByTestId('licence-prompt')
  if (await lic.waitFor({ timeout: 2_500 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
  await page.locator('.st-rooms button', { hasText: 'Shot' }).click(); await page.waitForTimeout(1_500)
  await page.locator('.st-strip .st-tile').nth(order.indexOf(shot.time.moments[0].keyframe)).click()
  await page.getByRole('group', { name: 'what the middle shows' }).getByRole('button', { name: 'clay' }).click()
  await expect(page.locator('.st-clay .stage-host')).toBeVisible({ timeout: 30_000 }); await page.waitForTimeout(8_000)
  const tab = (name: string) => page.locator('.st-side .tabs2 button', { hasText: new RegExp(`^${name}$`, 'i') }).click()
  await tab('in it'); await page.getByTestId('clay-in-it').locator('.st-in-row', { hasText: 'char01' }).first().click(); await tab('picked')
  await page.getByTestId('pose-joint').selectOption('r_shoulder')
  await page.locator('.st-transport button', { hasText: 'Curves' }).click()
  const rows = page.getByTestId('figure-curves'), view = page.locator('.st-clay .stage-host'), box = page.locator('.st-frame input')
  await expect(rows).toBeVisible(); await page.waitForTimeout(1_000)
  await page.screenshot({ path: `${out}/page_${way}.png` })
  if (process.env.RIG_FIRST) return
  await rows.screenshot({ path: `${out}/${way}_rows.png` })
  await page.locator('.st-side button', { hasText: 'Done posing' }).first().click(); await view.click({ position: { x: 190, y: 60 } })                                         // nobody picked: no box over the picture
  for (let f = 0; f <= LAST; f += 2) {
    await box.fill(String(f)); await box.blur(); await page.waitForTimeout(300)
    await view.screenshot({ path: `${out}/${way}_clay_${String(f).padStart(3, '0')}.png` })
  }
})
