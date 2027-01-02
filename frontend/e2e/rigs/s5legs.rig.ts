// D319 (.docs/proto05/24 §1): somebody of the working copy walks as a free motion has it; the legs close by, frame by frame, on the processor. The page is
// given this scene in place of the shot's own, and nothing it would save is kept. Run with two builds: scripts/s2_same_rig.py's `draw`.
import { api, appUrl, expect, test } from '../fixtures'

test('legs', async ({ page }) => {
  test.setTimeout(600_000); page.setDefaultTimeout(20_000)
  const out = process.env.RIG_OUT!, clip = process.env.RIG_CLIP ?? 'Walk_Loop', frames = (process.env.RIG_FRAMES ?? '8,10,12,14,16,18').split(',').map(Number)
  await page.setViewportSize({ width: 1500, height: 1050 })
  const shot = (await api<{ shots: { name: string; scene: string; time: { moments: { keyframe: string }[] } }[] }>('GET', '/board/shots')).shots.find((s) => s.name === 'Shot 1')!
  const order = (await api<{ board: { order: string[] } }>('GET', '/board')).board.order
  const was = await api<{ objects: { id: string; kind: string; name: string }[]; cameras: object[] }>('GET', `/stages/${shot.scene}`), body = was.objects.find((o) => o.kind === 'mannequin' && o.name.startsWith(process.env.RIG_WHO ?? 'char01'))!
  const files = (await api<{ items: { id: string; name: string }[] }>('GET', '/motion/files')).items, file = files.find((f) => f.name.startsWith(process.env.RIG_FILE ?? 'UAL1'))!
  const bar = { id: 'b', source: { kind: 'library', id: file.id, clip }, start: 0, length: 60, trim_in: 0, trim_out: null, loops: 1, speed: 1, blend_in: 0, blend_out: 0, in_place: true, mirror: false, path: false, foot_lock: false, ground: false, follow_ground: false, parts: null, row: 0, lies: 'instead', strength: 1, hands: false, keys: [] }
  let scene: object = { ...was, from_keyframes: null, tracks: { [body.id]: [bar] }, keyframes: { camera: {}, objects: {} },
    objects: [{ ...body, parent: null, transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] }, pose: { preset: 'stand', joints: {}, extra: {}, ground: 0, pins: {}, contacts: {}, gaze: null }, curves: null, path: null }],
    cameras: [{ ...was.cameras[0], id: 'cam_look', pos: [1.9, 0.9, 1.5], target: [0, 0.55, 0], focal_mm: 45 }], active_camera: 'cam_look' }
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
  const view = page.locator('.st-clay .stage-host'), box = page.locator('.st-frame input')
  await expect(view).toBeVisible({ timeout: 30_000 }); await page.waitForTimeout(8_000)
  await expect(page.locator('.st-timeline .tl-row[data-kind="clp"] .tl-bar')).toHaveCount(1)
  for (const f of frames) { await box.fill(String(f)); await box.blur(); await page.waitForTimeout(500); await view.screenshot({ path: `${out}/${clip}_${String(f).padStart(3, '0')}.png` }) }
})
