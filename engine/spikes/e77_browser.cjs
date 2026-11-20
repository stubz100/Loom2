// E77's browser half (E76's, with a mode): the shot opened in Clay, the camera made active, Clay's own build (makeFinal) and — mode `plate` —
// the plate rendered through the built set's faces (picturePlate); mode `make` stops after makeFinal (a generated plate: its still and
// clip are engine jobs the orchestrator queues). No GPU job here: WebGL in this window only. Prints one JSON line.
const { chromium } = require('playwright')
const path = require('path')
const [shotId, stageId, camId, name, sizeArg, mode] = process.argv.slice(2)
const size = sizeArg && sizeArg !== 'default' ? sizeArg.split('x').map(Number) : undefined
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
;(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: false, args: ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] })
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  page.on('console', (m) => { if (m.type() === 'error') console.error('page:', m.text()) })
  await page.goto(`http://127.0.0.1:1420/?token=e28&port=8792#clay/shot/${shotId}`)
  await page.waitForFunction(() => !!window.__loom2Stage, null, { timeout: 90000 })
  await page.evaluate(async (id) => { await window.__loom2Stage.open(id) }, stageId)
  await page.locator('canvas.stage-canvas').first().waitFor({ timeout: 60000 })
  await sleep(6000)
  const t0 = Date.now()
  const out = await page.evaluate(async ({ cam, name, size, mode }) => {
    const ss = await import('/src/suites/stage/stageStore.ts')
    ss.useStage.getState().setActiveCamera(cam)
    await new Promise((r) => setTimeout(r, 3000))
    const m = await import('/src/suites/stage/finalShot.ts')
    const f = await m.makeFinal({ rate: 16, name, shotId: null, size })
    const plate = f.layers.find((l) => l.id === 'plate')
    const g = mode === 'plate' ? await m.picturePlate(f) : f
    return { final_id: g.id, frames: g.frames, method: plate.method, extras: (plate.extras || []).length, layers: g.layers.map((l) => [l.id, l.status]) }
  }, { cam: camId, name, size, mode })
  await page.screenshot({ path: path.join(__dirname, 'out', 'e77', `clay_${mode}.png`) })
  console.log(JSON.stringify({ ...out, seconds: Math.round((Date.now() - t0) / 1000) }))
  await browser.close()
})().catch((e) => { console.error(e); process.exit(1) })
