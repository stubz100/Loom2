// K5e (proto03 15) — the sketch layer's rig, the browser half (engine/spikes/k5e_rig.py runs it): the shot's Clay in headless Edge on
// SwiftShader (the GPU stays the engine's — rule 10), looked at through the shot's camera; Draw; E81's board drawn with the mouse stroke by
// stroke inside the camera's frame; Draft › From a sketch; the words written into the still's and the clip's prompts; Render the stale; the
// still and the clip waited for. Screenshots and driver.json into K5E_OUT.
//   node e2e/spikes/k5e.run.mjs            (from frontend/, with the K5E_* environment the rig sets)
import { chromium } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const E = process.env
const [port, token, shot, stage, out] = [E.K5E_PORT, E.K5E_TOKEN, E.K5E_SHOT, E.K5E_STAGE, E.K5E_OUT]
const strokes = JSON.parse(readFileSync(join(out, 'strokes.json'), 'utf-8'))
const t0 = Date.now()
const log = (m) => console.log(`${new Date().toISOString().slice(11, 19)} driver: ${m}`)
const api = async (path, init = {}) => {
  const r = await fetch(`http://127.0.0.1:${port}${path}`, { ...init, headers: { 'X-Loom-Token': token, 'Content-Type': 'application/json', ...(init.headers ?? {}) } })
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`)
  return r.json()
}
const until = async (what, f, ms) => {
  const end = Date.now() + ms
  for (;;) {
    const v = await f().catch(() => null)
    if (v) return v
    if (Date.now() > end) throw new Error(`timed out: ${what}`)
    await new Promise((r) => setTimeout(r, 1000))
  }
}
const times = {}

const browser = await chromium.launch({ channel: 'msedge', headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] })
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
page.on('pageerror', (e) => log(`pageerror ${e.message}`))
try {
  await page.goto(`http://127.0.0.1:1420/?token=${token}&port=${port}#shots/${shot}/clay`)
  await page.locator('.frame.ui2').waitFor()
  await page.waitForFunction(() => !!window.__loom2Session?.getState().project?.open)
  const gl = await page.evaluate(() => {                                     // rule 10: the page's WebGL is SwiftShader, not the card
    const c = document.createElement('canvas').getContext('webgl2')
    const x = c?.getExtension('WEBGL_debug_renderer_info')
    return x ? c.getParameter(x.UNMASKED_RENDERER_WEBGL) : String(c?.getParameter(c.RENDERER))
  })
  log(`WebGL: ${gl}`)
  if (!/swiftshader/i.test(gl)) throw new Error(`the page renders on the GPU (${gl}) — refused while the engine runs (rule 10)`)
  await page.locator('canvas.stage-canvas').waitFor()
  const later = page.locator('.modal', { hasText: 'Licences' }).locator('button', { hasText: 'Later' })   // D193's first-run ask: left to the author
  if (await later.waitFor({ timeout: 5000 }).then(() => true, () => false)) { await later.click(); log('the licences ask: Later') }
  await page.locator('.cam-pill .cam-pill-main').waitFor()
  if (!(await page.locator('.frame-guides').count())) await page.locator('.cam-pill .cam-pill-main').click()   // look through the shot's camera
  await page.locator('.frame-guides').waitFor()
  await page.locator('.gizmo-bar').getByRole('button', { name: /^Draw/ }).click()
  const bar = page.locator('[data-testid="sketch-bar"]')
  await bar.waitFor()
  const width = bar.locator('label', { hasText: 'width' }).locator('input')
  await width.fill('4'); await width.press('Tab')                                    // E81's 3 px at 848 is 4–5 px at 1280
  const f = await page.locator('.frame-guides').boundingBox()
  log(`the camera's frame on screen ${Math.round(f.width)}×${Math.round(f.height)} at ${Math.round(f.x)},${Math.round(f.y)}; ${strokes.length} strokes`)
  const at = ([u, v]) => [f.x + u * f.width, f.y + v * f.height]
  for (const s of strokes) {
    const pts = s.map(at)
    await page.mouse.move(pts[0][0], pts[0][1])
    await page.mouse.down()
    for (const [x, y] of pts.slice(1)) await page.mouse.move(x, y)
    await page.mouse.up()
    await page.waitForTimeout(40)
  }
  const kept = await until('the strokes kept with the scene', async () => {
    const st = await api(`/stages/${stage}`)
    const n = (st.sketch ?? []).flatMap((l) => l.keys).reduce((a, k) => a + k.strokes.length, 0)
    return n === strokes.length ? n : null
  }, 60_000)
  times.drawn_s = Math.round((Date.now() - t0) / 1000)
  log(`${kept} strokes kept with the scene`)
  await page.screenshot({ path: join(out, 'k5e-board.png') })
  // Draft › From a sketch
  await page.locator('[data-testid="clay-shot-modes"] button', { hasText: 'Draft' }).click()
  await page.locator('[data-testid="draft-none"] button', { hasText: 'From a sketch' }).click()
  const stack = page.locator('[data-testid="draft-stack"]')
  await stack.locator('.d-item[data-id="clip"]').waitFor({ timeout: 120_000 })
  const gid = await until('the draft', async () => (await api(`/story/shots/${shot}`)).versions[0].draft_graph_id, 30_000)
  const write = async (nid, prop, words) => {                                  // the Inspector's field, committed on leaving it
    await stack.locator(`.d-item[data-id="${nid}"]`).click()
    const box = page.locator(`[data-prop="${prop}"]`).first()
    await box.click(); await box.fill(words); await box.press('Tab')
    await until(`${nid}'s ${prop}`, async () => (await api(`/graphs/${gid}`)).nodes.find((n) => n.id === nid)?.props?.[prop] === words, 20_000)
  }
  await write('still', 'prompt', E.K5E_WORDS)
  await write('clip', 'prompt_text', E.K5E_CLIP_WORDS)
  // Render the stale: the still (Klein 9B), then the clip — one job at a time on the queue
  const t1 = Date.now()
  await page.locator('[data-testid="draft-foot"] button', { hasText: 'Render the stale' }).click()
  const state = (nid) => stack.locator(`.d-item[data-id="${nid}"]`).getAttribute('data-state')
  await until('the still', async () => { const s = await state('still'); if (s === 'failed') throw new Error('the still failed'); return s === 'done' }, 40 * 60_000)
  times.still_s = Math.round((Date.now() - t1) / 1000)
  log(`the still done in ${times.still_s} s`)
  await stack.locator('.d-item[data-id="sketch_pass"]').click()                 // a picture node shows once it is run
  await page.locator('[data-testid="draft-picture"]').waitFor()
  await page.waitForTimeout(800)
  await page.screenshot({ path: join(out, 'k5e-sketch-pass.png') })
  await stack.locator('.d-item[data-id="still"]').click()
  await page.waitForTimeout(1500)
  await page.screenshot({ path: join(out, 'k5e-still.png') })
  await until('the clip', async () => { const s = await state('clip'); if (s === 'failed') throw new Error('the clip failed'); return s === 'done' }, 60 * 60_000)
  times.clip_s = Math.round((Date.now() - t1) / 1000) - times.still_s
  log(`the clip done in ${times.clip_s} s`)
  await stack.locator('.d-item[data-id="clip"]').click()
  await page.waitForTimeout(2500)
  await page.screenshot({ path: join(out, 'k5e-clip.png') })
  writeFileSync(join(out, 'driver.json'), JSON.stringify({ graph: gid, webgl: gl, frame: f, times }, null, 1))
} catch (e) {
  log(`FAILED ${e.message}`)
  await page.screenshot({ path: join(out, 'k5e-failed.png') }).catch(() => {})
  await browser.close()
  process.exit(1)
}
await browser.close()
