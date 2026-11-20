// E76's browser half: the shot opened in Clay (Stage's code loads with it), the camera made active, Clay's own build (makeFinal: the plate
// method is the server's `set` for a built set) and the plate rendered through the set's faces (picturePlate) — the product's "Render the
// plate". No GPU job: WebGL in this window only. Prints one JSON line {final_id, frames, method, seconds}.
const { chromium } = require('playwright')
const [shotId, stageId, camId, name, sizeArg] = process.argv.slice(2)
const size = sizeArg && sizeArg !== 'default' ? sizeArg.split('x').map(Number) : undefined   // undefined: Clay's own size (finalSize)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
;(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: false, args: ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] })
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  page.on('console', (m) => { if (m.type() === 'error') console.error('page:', m.text()) })
  await page.goto(`http://127.0.0.1:1420/?token=e28&port=8792#clay/shot/${shotId}`)
  await page.waitForFunction(() => !!window.__loom2Stage, null, { timeout: 90000 })
  await page.evaluate(async (id) => { await window.__loom2Stage.open(id) }, stageId)
  await page.locator('canvas.stage-canvas').first().waitFor({ timeout: 60000 })
  await sleep(6000)                                                                // the faces' textures load
  const t0 = Date.now()
  const out = await page.evaluate(async ({ cam, name, size }) => {
    const ss = await import('/src/suites/stage/stageStore.ts')
    ss.useStage.getState().setActiveCamera(cam)
    await new Promise((r) => setTimeout(r, 3000))
    const m = await import('/src/suites/stage/finalShot.ts')
    const f = await m.makeFinal({ rate: 16, name, shotId: null, size })
    const plate = f.layers.find((l) => l.id === 'plate')
    const g = await m.picturePlate(f)
    return { final_id: g.id, frames: g.frames, method: plate.method, layers: g.layers.map((l) => [l.id, l.status]) }
  }, { cam: camId, name, size })
  await page.screenshot({ path: require('path').join(__dirname, 'out', 'e76', `clay_${camId}.png`) })
  console.log(JSON.stringify({ ...out, seconds: Math.round((Date.now() - t0) / 1000) }))
  await browser.close()
})().catch((e) => { console.error(e); process.exit(1) })
