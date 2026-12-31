// D304: the Shot room on real keyframes, for the author's eyes. Driven by scripts/w7_shot_rig.py; it draws on the processor and starts no job.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { api, appUrl, expect, test } from '../fixtures'

const out = process.env.RIG_OUT!, shot = (page: Page, name: string) => page.screenshot({ path: `${out}/${name}.png` })
const tab = (page: Page, name: string) => page.locator('.st-side .tabs2 button', { hasText: new RegExp(`^${name}$`) }).click()
const view = (page: Page, name: string) => page.locator('.st-over .segmented button', { hasText: new RegExp(`^${name}$`) }).first().click()
const room = (page: Page, name: string) => page.locator('.st-rooms button', { hasText: name }).click()
async function open(page: Page) {
  test.setTimeout(200_000); page.setDefaultTimeout(15_000)
  await page.setViewportSize({ width: 1680, height: 1050 })
  await page.goto(appUrl({ next: '1' }))
  await expect(page.locator('.frame.st')).toBeVisible()
  const lic = page.getByTestId('licence-prompt')
  if (await lic.waitFor({ timeout: 1_500 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
  const bar = page.locator('button[aria-label="dismiss"], .banner button[title="Close"]').first()
  if (await bar.count()) await bar.click()
}

test('w7 look: no shot yet, two made of the keyframes, the timeline, and the board that says so', async ({ page }) => {
  for (const s of (await api<{ shots: { id: string }[] }>('GET', '/board/shots')).shots) await api('DELETE', `/board/shots/${s.id}`)
  await open(page)
  await room(page, 'Shot'); await page.waitForTimeout(1_200); await shot(page, 'none')
  const strip = page.locator('.st-strip .st-tile')
  await strip.nth(0).click(); await strip.nth(1).click({ modifiers: ['Shift'] }); await page.waitForTimeout(500); await shot(page, 'picked')
  await page.locator('.st-foot-do button').first().click(); await page.waitForTimeout(1_500); await shot(page, 'shot')
  await strip.nth(2).click(); await strip.nth(4).click({ modifiers: ['Shift'] }); await page.waitForTimeout(500); await shot(page, 'more_picked')
  await page.locator('.st-foot-do button').first().click(); await page.waitForTimeout(1_500)
  await page.locator('.st-moment').nth(1).click(); await tab(page, 'keyframe'); await page.waitForTimeout(700); await shot(page, 'keyframe')
  await tab(page, 'info'); await page.waitForTimeout(900); await shot(page, 'info')
  await tab(page, 'shot')
  await page.locator('.st-moment').nth(1).click({ button: 'right' }); await page.waitForTimeout(300); await shot(page, 'menu'); await page.keyboard.press('Escape')
  await room(page, 'Storyboard'); await view(page, 'Board'); await page.waitForTimeout(1_200); await shot(page, 'board')
})

type Shots = { shots: { id: string; name: string; graph: string | null; scene: string | null; time: { fps: number; frames: number; moments: { keyframe: string; frame: number }[] } }[] }
test('w7 clip: the clips made on the card, their ways, their settings and all of them', async ({ page }) => {
  await open(page)
  await room(page, 'Shot'); await page.waitForTimeout(2_500)
  await page.getByRole('group', { name: 'what the middle shows' }).getByRole('button', { name: 'clip' }).click()
  await expect(page.getByTestId('shot-viewer')).toHaveAttribute('data-clip', /.+/, { timeout: 20_000 })
  await shot(page, 'c_clip')
  const ways = page.getByTestId('shot-ways').locator('.st-way button[data-node]')                                       // those there are: a click makes no other
  for (let i = 0; i < await ways.count(); i++) { await ways.nth(i).click(); await page.waitForTimeout(900); await shot(page, `c_way_${i + 1}`) }
  await tab(page, 'takes'); await page.waitForTimeout(900); await shot(page, 'c_takes')
  await tab(page, 'info'); await page.waitForTimeout(900); await shot(page, 'c_info')
})

test('w7 clay: the clay of a shot out of three keyframes, its lanes, a motion, its curves, and what the shot says of it', async ({ page }) => {
  for (const s of (await api<Shots>('GET', '/board/shots')).shots.filter((x) => x.name === 'Clay look')) await api('DELETE', `/board/shots/${s.id}`)
  const board = await api<{ board: { order: string[] }; keyframes: { id: string; arrangement: string | null }[] }>('GET', '/board'), taken = new Set((await api<Shots>('GET', '/board/shots')).shots.flatMap((s) => s.time.moments.map((m) => m.keyframe)))
  const can = board.board.order.map((id) => !taken.has(id) && !!board.keyframes.find((k) => k.id === id)?.arrangement), at = can.findIndex((_, i) => can[i] && can[i + 1] && can[i + 2]), ids = board.board.order.slice(at, at + 3)
  console.log('keyframes', at + 1, 'to', at + 3)
  const made = (await api<{ shot: { id: string } }>('POST', '/board/shots', { keyframes: ids, name: 'Clay look' })).shot
  await api('PATCH', `/board/shots/${made.id}`, { time: { fps: 24, frames: 144, moments: ids.map((keyframe, i) => ({ keyframe, frame: i * 48 })) } })
  await open(page)
  await room(page, 'Shot'); await page.locator('.st-strip .st-tile').nth(at).click(); await page.waitForTimeout(1_200)
  const middle = (name: string) => page.getByRole('group', { name: 'what the middle shows' }).getByRole('button', { name }).click()
  await middle('clay'); await page.waitForTimeout(1_200); await shot(page, 'k_ways')
  await page.locator('.st-begin-way[data-way="keyframes"] summary').click(); await page.waitForTimeout(300); await shot(page, 'k_ways_how')
  await page.locator('.st-begin-way[data-way="keyframes"] button.primary').click()
  await expect(page.locator('.st-clay .stage-host')).toBeVisible({ timeout: 30_000 }); await page.waitForTimeout(9_000)
  const frame = async (f: number) => { await page.locator('.st-frame input').fill(String(f)); await page.waitForTimeout(1_600) }
  await tab(page, 'shot')
  for (const f of [0, 24, 48, 72, 96]) { await frame(f); await shot(page, `k_at_${f}`) }
  await tab(page, 'in it'); await page.waitForTimeout(400); await shot(page, 'k_in_it')
  await page.getByTestId('clay-in-it').locator('.st-in-row').first().click(); await page.waitForTimeout(700); await tab(page, 'picked'); await page.waitForTimeout(700); await shot(page, 'k_picked')
  await page.locator('.st-timeline .tl-key').nth(1).click({ button: 'right' }); await page.waitForTimeout(300); await shot(page, 'k_key_menu'); await page.keyboard.press('Escape')
  await page.locator('.st-menus button', { hasText: /^Motion$/ }).click(); await page.waitForTimeout(300); await shot(page, 'k_menu'); await page.keyboard.press('Escape')
  await tab(page, 'motions'); await page.waitForTimeout(2_500); await shot(page, 'k_motions')
  await page.locator('.st-transport button', { hasText: 'Curves' }).click(); await page.waitForTimeout(700); await shot(page, 'k_curves'); await page.locator('.st-transport button', { hasText: 'Curves' }).click()
  await page.locator('.st-clay-row button', { hasText: 'Freely' }).click(); await page.waitForTimeout(1_500); await shot(page, 'k_freely')
  await middle('keyframes'); await page.waitForTimeout(900); await shot(page, 'k_keyframes')
})

test('w7 along: the second keyframe gets its clay, both shots get theirs, and what their clips follow is drawn', async ({ page }) => {
  await open(page); test.setTimeout(840_000)
  const second = (await api<{ board: { order: string[] }; keyframes: { id: string; arrangement: string | null }[] }>('GET', '/board')), k2 = second.keyframes.find((k) => k.id === second.board.order[1])!
  if (!process.env.RIG_POSED) {
    await view(page, 'Board'); await page.locator('.st-board .st-tile').nth(1).dblclick()
    await page.locator('.st-side-switch button', { hasText: 'Clay' }).click()
    if (!k2.arrangement) { const way = page.locator('.st-begin-way[data-way="keyframe"]'); await way.locator('.st-begin-tiles .st-tile').first().click(); await way.locator('button.primary').click() }
    await expect(page.locator('.st-clay .stage-host canvas').first()).toBeVisible(); await page.waitForTimeout(9_000); await shot(page, 'a_copied')
    for (const [who, where] of [['char01', 'at the left'], ['Walter', 'at the right']]) {
      await tab(page, 'in it'); await page.locator('.st-in-row', { hasText: who }).first().click(); await tab(page, 'picked')
      await page.locator('.st-clay-props button', { hasText: 'Pose from the picture' }).click(); await page.waitForTimeout(300); await shot(page, `a_menu_${who}`)
      await page.locator('.ctx-menu .item', { hasText: where }).click(); await page.waitForTimeout(2_500); await shot(page, `a_pose_${who}`)
    }
  }
  const shots = (await api<Shots>('GET', '/board/shots')).shots
  await room(page, 'Shot')
  for (const [name, s] of [['still', shots.find((x) => x.name !== 'Above')!], ['above', shots.find((x) => x.name === 'Above')!]] as const) {
    const at = second.board.order.indexOf(s.time.moments[0].keyframe), middle = (n: string) => page.getByRole('group', { name: 'what the middle shows' }).getByRole('button', { name: n }).click()
    await page.locator('.st-strip .st-tile').nth(at).click(); await page.waitForTimeout(1_200); await middle('clay'); await page.waitForTimeout(1_000)
    if (!s.scene) await page.locator('.st-begin-way[data-way="keyframes"] button.primary').click()
    await expect(page.locator('.st-clay .stage-host')).toBeVisible({ timeout: 30_000 }); await page.waitForTimeout(9_000)
    for (const f of [0, 28, 56, 84, 112]) { await page.locator('.st-frame input').fill(String(f)); await page.waitForTimeout(1_600); await shot(page, `a_${name}_${f}`) }
    await tab(page, 'shot'); await page.getByTestId('shot-clay').getByRole('button', { name: 'A clip from its movement' }).click()
    const form = page.getByTestId('clip-form'); await expect(form).toHaveAttribute('data-way', 'clay')
    const fold = form.locator('[data-fold="clip-drawn"]'); await fold.locator('summary').click()
    const t0 = Date.now()
    await fold.getByRole('button', { name: 'Draw the clay for it' }).click()
    await expect(fold).toContainText('As the clay moves now.', { timeout: 330_000 }); console.log(name, 'drawn in', Math.round((Date.now() - t0) / 1000), 's')
    await page.waitForTimeout(1_500); await shot(page, `a_${name}_form`)
    const src = await fold.locator('video').getAttribute('src'); console.log(name, src)
  }
})

test('w7 graph: the shot opened as a graph, its steps and one that is not made yet', async ({ page }) => {
  await open(page)
  await room(page, 'Shot'); await page.waitForTimeout(1_500)
  await page.locator('.st-strip .st-tile').nth(0).click(); await page.waitForTimeout(1_200)
  await page.getByRole('group', { name: 'what the middle shows' }).getByRole('button', { name: 'graph' }).click()
  const graph = page.getByTestId('shot-graph')
  await expect(graph.locator('.d-node').first()).toBeVisible(); await page.waitForTimeout(2_500); await shot(page, 'g_all')
  for (const kind of ['keyframes', 'scene_sequence', 'clip_from_depth', 'clip_from_references', 'frame']) {
    const c = graph.locator(`.d-node[data-kind="${kind}"]`).first()
    await c.click({ position: { x: 30, y: 8 } }); await page.waitForTimeout(900); await shot(page, `g_${kind}`)
  }
  await page.getByTestId('shot-ways').getByRole('button', { name: 'A clip from a picture' }).first().click(); await page.waitForTimeout(900); await shot(page, 'g_onward')
  await graph.locator('.d-node[data-kind="picture_to_clip"]').last().click({ button: 'right', position: { x: 30, y: 8 } }); await page.waitForTimeout(400); await shot(page, 'g_menu')
})

/** Points along an ellipse, or a part of it, in the picture's own measure (0–1 across and down). */
const round = (x: number, y: number, rx: number, ry: number, from = 0, to = 360): [number, number][] => Array.from({ length: 25 }, (_, i) => { const a = ((from + (to - from) * i / 24) * Math.PI) / 180; return [x + rx * Math.cos(a), y + ry * Math.sin(a)] })
// a kitchen: the floor's edge, a window with its cross at the left, somebody standing, a round table on three legs, a lamp hanging over it
const KITCHEN: [number, number][][] = [
  [[0.05, 0.66], [0.95, 0.66]], [[0.1, 0.16], [0.32, 0.16], [0.32, 0.5], [0.1, 0.5], [0.1, 0.16]], [[0.21, 0.16], [0.21, 0.5]], [[0.1, 0.33], [0.32, 0.33]],
  round(0.46, 0.3, 0.028, 0.055), [[0.44, 0.37], [0.4, 0.62], [0.42, 0.9]], [[0.48, 0.37], [0.52, 0.62], [0.5, 0.9]], [[0.44, 0.37], [0.48, 0.37]], [[0.4, 0.66], [0.52, 0.66]],
  round(0.72, 0.62, 0.13, 0.045), [[0.62, 0.65], [0.6, 0.9]], [[0.82, 0.65], [0.84, 0.9]], [[0.72, 0.665], [0.72, 0.94]], [[0.72, 0.04], [0.72, 0.22]], [[0.72, 0.22], [0.66, 0.32], [0.78, 0.32], [0.72, 0.22]],
]
// a sitting cat, seen a little from above
const CAT = (x: number, y: number, k: number): [number, number][][] => [
  round(x, y, 0.028 * k, 0.045 * k), [[x - 0.024 * k, y - 0.03 * k], [x - 0.022 * k, y - 0.075 * k], [x - 0.006 * k, y - 0.045 * k]], [[x + 0.024 * k, y - 0.03 * k], [x + 0.022 * k, y - 0.075 * k], [x + 0.006 * k, y - 0.045 * k]],
  round(x, y + 0.115 * k, 0.045 * k, 0.085 * k, -62, 242), [[x + 0.04 * k, y + 0.17 * k], [x + 0.085 * k, y + 0.16 * k], [x + 0.095 * k, y + 0.1 * k]],
]

test('w7 lines: a sketch by hand on an empty clay and a cat drawn into a keyframe’s clay, asked for as pictures and left waiting', async ({ page }) => {
  await open(page); test.setTimeout(420_000)
  const paper = JSON.parse(readFileSync(`${out}/paper.json`, 'utf8')) as { tile: number }, jobs: Record<string, { job: string }> = existsSync(`${out}/lines.json`) ? JSON.parse(readFileSync(`${out}/lines.json`, 'utf8')) : {}, words = page.locator('#st-words'), form = page.getByTestId('clay-form'), leave = form.locator('button[aria-label$="other sides out"]'), what = form.getByRole('group', { name: 'what of the clay goes behind it' })
  await page.route('**/jobs', async (r) => { if (r.request().method() !== 'POST') return r.continue(); await r.continue({ postData: JSON.stringify({ ...r.request().postDataJSON(), stage: true }) }) })
  const panel = (x: Record<string, unknown>) => page.evaluate((y) => (window as unknown as { __loom2Generate: { getState(): { set(p: unknown): void } } }).__loom2Generate.getState().set(y), x)
  const base = { seed_mode: 'fixed', seed: 20261231, count: 1, tier: 'custom', prompt_mode: 'text', style_id: null, width: 1280, height: 720, ref_max_px: 1024 }
  const models = [['dev', { model_id: 'flux2-dev-fp8mixed', turbo: true }], ['klein', { model_id: 'klein-9b', turbo: false }]] as const
  const sheet = async (tile: number) => {
    await page.locator('.st-over button', { hasText: 'Board' }).first().click(); await page.locator('.st-board .st-tile').nth(tile).dblclick()
    await page.locator('.st-side-switch button', { hasText: 'Clay' }).click()
    await expect(page.locator('.st-clay .stage-host canvas').first()).toBeVisible({ timeout: 30_000 }); await page.waitForTimeout(tile === paper.tile ? 2_500 : 9_000)
  }
  const draw = async (lines: [number, number][][]) => {                                           // through the camera the picture stands in the middle of the view, 16:9
    const b = (await page.locator('.st-clay .stage-host').boundingBox())!, w = Math.min(b.width, (b.height * 16) / 9), h = (w * 9) / 16, x0 = b.x + (b.width - w) / 2, y0 = b.y + (b.height - h) / 2
    for (const l of lines) {
      await page.locator('.st-tools button[aria-label*="Draw over it by hand"]').click()
      await page.mouse.move(x0 + l[0][0] * w, y0 + l[0][1] * h); await page.mouse.down()
      for (const [x, y] of l.slice(1)) await page.mouse.move(x0 + x * w, y0 + y * h, { steps: 6 })
      await page.mouse.up(); await page.waitForTimeout(120)
    }
  }
  const ask = async (name: string, show: string) => {
    if (await form.count() === 0) await page.locator('.st-clay-row button', { hasText: 'Draw over it' }).click()
    await what.getByRole('button', { name: show, exact: true }).click(); await page.waitForTimeout(1_500); await shot(page, `l_${name}`)
    for (const [m, set] of models) {
      await panel({ ...base, ...set }); await page.waitForTimeout(800)
      if (name === 'cat') {                                                                       // nine basis pictures are too many for the card: the sides this camera does not see stay out, as the form offers
        await expect(page.locator('.st-with')).toHaveCount(2)
        while (await leave.count()) { await leave.first().click(); await page.waitForTimeout(300) }
        await expect(page.locator('.st-make')).not.toContainText('too many for the card'); await shot(page, `l_cat_${m}`)
      }
      const [r] = await Promise.all([page.waitForResponse((x) => x.url().endsWith('/jobs') && x.request().method() === 'POST', { timeout: 120_000 }), page.locator('.st-make button.primary').click()])
      expect(r.status(), await r.text()).toBe(200); jobs[`${name}_${m}`] = { job: ((await r.json()) as { jobs: { id: string }[] }).jobs[0].id }
      writeFileSync(`${out}/lines.json`, JSON.stringify(jobs, null, 1))
    }
  }
  if (!jobs.sketch_klein) {
    await sheet(paper.tile); if (!(await page.locator('.st-clay-row button[aria-label*="A picture from what is drawn"]').count())) await draw(KITCHEN); await page.waitForTimeout(800); await shot(page, 'l_drawn')
    await page.locator('.st-clay-row button', { hasText: 'Draw over it' }).click()
    await words.fill('The kitchen of an old lighthouse in the evening. A woman in a red coat stands beside a round wooden table with a teapot on it, a lamp hangs over the table, a window at the left shows the sea. A cinematic photograph, warm lamp light.')
    await ask('sketch', 'only the lines')
  }
  if (!jobs.cat_klein) {
    await sheet(4); if (!(await page.locator('.st-clay-row button[aria-label*="A picture from what is drawn"]').count())) await draw(CAT(0.5, 0.5, 1.5)); await page.waitForTimeout(800); await shot(page, 'l_cat')
    await page.locator('.st-clay-row button', { hasText: 'Draw over it' }).click()
    await words.fill('@char01 and @Walter stand in an old second-hand bookshop, seen from above. A ginger cat sits on the floor between them. A cinematic photograph, warm lamp light.')
    await page.waitForTimeout(2_500)
    await ask('cat', 'the clay and the lines')
  }
})
