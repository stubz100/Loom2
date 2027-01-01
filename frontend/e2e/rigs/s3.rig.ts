// S3 (D316, D317): the joints in a 3D body, on real ones, for the author's eyes. Driven by scripts/s3_skeleton_rig.py.
import type { Page } from '@playwright/test'
import { api, appUrl, expect, openShell, test } from '../fixtures'

const out = process.env.RIG_OUT!, shot = (page: Page, name: string) => page.screenshot({ path: `${out}/${name}.png` })
const view = (page: Page, name: string) => page.locator('.st-over .segmented button', { hasText: new RegExp(`^${name}$`) }).first().click()
async function open(page: Page) {
  test.setTimeout(300_000); page.setDefaultTimeout(15_000)
  await page.setViewportSize({ width: 1680, height: 1050 })
  await page.goto(appUrl({ next: '1' }))
  await expect(page.locator('.frame.st')).toBeVisible()
  const lic = page.getByTestId('licence-prompt')
  if (await lic.waitFor({ timeout: 1_500 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
}
async function skeleton(page: Page, who: string) {
  await view(page, 'Cast'); await page.locator('.st-member', { hasText: who }).first().click(); await view(page, 'Clay')
  const head = page.locator('.st-part-of[data-part=skeleton] .st-part-head > button')
  if (await head.getAttribute('aria-expanded') !== 'true') await head.click()
  await expect(page.getByTestId('member-skeleton')).toHaveAttribute('data-ready', 'yes', { timeout: 60_000 })
}

async function theShot(page: Page) {
  await page.locator('.st-rooms button', { hasText: 'Shot' }).click(); await page.waitForTimeout(1_200)
  const shots = (await api<{ shots: { name: string; time: { moments: { keyframe: string }[] } }[] }>('GET', '/board/shots')).shots, order = (await api<{ board: { order: string[] } }>('GET', '/board')).board.order
  await page.locator('.st-strip .st-tile').nth(order.indexOf(shots.find((s) => s.name === 'Shot 1')!.time.moments[0].keyframe)).click()
  await page.getByRole('group', { name: 'what the middle shows' }).getByRole('button', { name: 'clay' }).click()
  await expect(page.locator('.st-clay .stage-host')).toBeVisible({ timeout: 30_000 }); await page.waitForTimeout(8_000)
}

test('s3 look: the screen, a hand, the feet, its picture behind, bent', async ({ page }) => {
  const faults: string[] = []; page.on('pageerror', (e) => faults.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') faults.push(m.text()) })
  await open(page)
  for (const [who, n] of [['Walter', 'walter'], ['char01', 'char01']] as const) {
    await skeleton(page, who); const s = page.getByTestId('member-skeleton'); await page.waitForTimeout(900); await shot(page, `${n}_whole`)
    await s.getByRole('button', { name: 'Right hand' }).click(); await page.waitForTimeout(500); await shot(page, `${n}_hand`)
    await s.locator('.st-joints-pane[data-view=front] circle[data-joint=r_index2]').click(); await page.waitForTimeout(300); await shot(page, `${n}_picked`)
    await s.getByRole('button', { name: 'Feet' }).click(); await page.waitForTimeout(500); await shot(page, `${n}_feet`)
    await s.getByRole('button', { name: 'All of it' }).click(); const behind = s.getByLabel('its picture behind')
    if (await behind.isEnabled()) { await behind.check(); await page.waitForTimeout(900); await shot(page, `${n}_behind`); await behind.uncheck() }
    for (const b of ['fists', 'up', 'sits', 'toes']) { await s.getByLabel('bend it').selectOption(b); await expect(s).toHaveAttribute('data-bent', b, { timeout: 60_000 }); await page.waitForTimeout(500); await shot(page, `${n}_bent_${b}`) }
    await s.getByLabel('bend it').selectOption('')
  }
  console.log(faults.slice(0, 8))
})

test('s3 hands: four hands in six shapes, two feet rolling', async ({ page }) => {
  await open(page)
  for (const [who, n] of [['Walter', 'walter'], ['char01', 'char01']] as const) {
    await skeleton(page, who); const s = page.getByTestId('member-skeleton'), bend = async (b: string) => { await s.getByLabel('bend it').selectOption(b); await expect(s).toHaveAttribute('data-bent', b, { timeout: 60_000 }); await page.waitForTimeout(450) }
    for (const [side, l] of [['Right hand', 'r'], ['Left hand', 'l']] as const) { await s.getByRole('button', { name: side }).click(); for (const b of ['open', 'relaxed', 'point', 'grip', 'pinch', 'fists']) { await bend(b); await s.locator('.st-joints-panes').screenshot({ path: `${out}/hands_${n}_${l}_${b}.png` }) } }
    await s.getByLabel('bend it').selectOption(''); await s.getByRole('button', { name: 'Feet' }).click(); await page.waitForTimeout(500); await s.locator('.st-joints-panes').screenshot({ path: `${out}/feet_${n}_flat.png` })
    await bend('toes'); await s.locator('.st-joints-panes').screenshot({ path: `${out}/feet_${n}_toes.png` })
  }
})

test('s3 others: the points over the picture, the surface, the poses, today\'s own screens, and the clay of a shot with its openpose', async ({ page }) => {
  const faults: string[] = []; page.on('pageerror', (e) => faults.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') faults.push(m.text()) })
  await open(page)
  for (const [who, n] of [['Walter', 'walter'], ['char01', 'char01']] as const) {
    await skeleton(page, who); const side = page.getByTestId('member-parts')
    for (const [b, file] of [['Over the picture', 'picture'], ['Surface', 'surface']] as const) { await side.getByRole('button', { name: b }).click(); await page.waitForTimeout(3_500); await shot(page, `${n}_${file}`) }
    await side.getByRole('button', { name: 'Joints' }).click()
  }
  await theShot(page)
  const stage = page.locator('.st-clay .stage-host')
  for (const f of [0, 42, 84]) {
    await page.locator('.st-frame input').fill(String(f)); await page.locator('.st-frame input').blur(); await page.waitForTimeout(1_500); await stage.screenshot({ path: `${out}/shot_${f}_clay.png` })
    await page.locator('.st-clay-row button', { hasText: 'Openpose' }).click(); await page.waitForTimeout(1_200); await stage.screenshot({ path: `${out}/shot_${f}_pose.png` }); await page.locator('.st-clay-row button', { hasText: 'Openpose' }).click()
  }
  console.log(faults.slice(0, 8))
})

test('s3 today: today\'s own screens of somebody with a read skeleton', async ({ page }) => {
  test.setTimeout(200_000); page.setDefaultTimeout(15_000); await page.setViewportSize({ width: 1680, height: 1050 })
  const faults: string[] = []; page.on('pageerror', (e) => faults.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') faults.push(m.text()) })
  await openShell(page, 'world/character/prf_0e484e9e/v1/clay'); const tabs = page.getByTestId('world-clay-tabs')
  for (const t of ['Figure', 'Skeleton', 'Poses']) { await tabs.getByRole('button', { name: t }).click(); await page.waitForTimeout(4_000); await shot(page, `today_${t.toLowerCase()}`) }
  console.log(faults.slice(0, 8))
})

test('s3 arm: the raised arm of the shot, its surface smoothed by so much', async ({ page }) => {
  await open(page); const url = '/story/profiles/prf_28c451ab/versions/v1/shell-rig', was = await api<{ smooth: number; hybrid_smooth: number }>('GET', url)
  const put = async (x: object) => { const now = await api<{ revision: number }>('GET', url); await api('PUT', url, { ...now, ...x }) }
  try {
    for (const [n, x] of [['smooth10', { smooth: 10 }], ['hybrid60', { smooth: 0, hybrid_smooth: 60 }]] as const) {
      await put(x); await page.reload(); await theShot(page)
      await page.locator('.st-frame input').fill('84'); await page.locator('.st-frame input').blur(); await page.waitForTimeout(1_500); await page.locator('.st-clay .stage-host').screenshot({ path: `${out}/arm_${n}.png` })
    }
  } finally { await put({ smooth: was.smooth, hybrid_smooth: was.hybrid_smooth }) }
})

type Version = { body: { skeleton: { of: string; by_hand: string[]; joints: Record<string, number[]> } | null }; skeleton_read: { at: string; lost: string[]; off_cm: Record<string, number> } | null }
test('s3 read: both bodies read on the card, one after the other', async ({ page }) => {
  await open(page)
  for (const [who, n, pid] of [['Walter', 'walter', 'prf_28c451ab'], ['char01', 'char01', 'prf_0e484e9e']] as const) {
    await skeleton(page, who); const v = async () => (await api<{ versions: Version[] }>('GET', `/story/profiles/${pid}`)).versions.at(-1)!
    const was = (await v()).skeleton_read?.at, t0 = Date.now(), side = page.getByTestId('member-parts')
    await side.getByRole('button', { name: /^Read them (again|from the 3D body)$/ }).click()
    await expect(side.locator('.st-going')).toBeVisible({ timeout: 30_000 }); await shot(page, `${n}_reading`)
    await expect.poll(async () => {
      const jobs = (await api<{ items: { status: string; error: string | null; recipe: { kind: string } }[] }>('GET', '/jobs')).items.filter((j) => j.recipe.kind === 'model_joints'), bad = jobs.find((j) => j.status === 'failed')
      if (bad) throw new Error(`the reading failed: ${bad.error}`)
      return (await v()).skeleton_read?.at
    }, { timeout: 420_000, intervals: [1_000] }).not.toBe(was)
    const r = await v(); console.log(who, `${Math.round((Date.now() - t0) / 1000)} s`, Object.keys(r.body.skeleton!.joints).length, 'lost', r.skeleton_read!.lost)
    await page.waitForTimeout(1_000); await shot(page, `${n}_read`)
    await side.locator('[data-fold=joints-r_hand] summary').click(); await side.locator('.st-joint-row[data-joint=r_index3]').click(); await page.waitForTimeout(500); await shot(page, `${n}_read_hand`)
    await side.locator('[data-fold=skeleton-how] summary').click(); await page.waitForTimeout(400); await shot(page, `${n}_read_how`); await side.locator('[data-fold=skeleton-how] summary').click()
  }
})
