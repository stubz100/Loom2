// E74's browser half: the shot opened in Clay (Stage's code loads with it), its layered build made again in place (Process › Make the final
// shot… — the confirm-choose dialog's OK), then Make the plate ▶ on the shot's Post — exactly the product's two clicks, through the stores.
// Prints one JSON line {final_id, layers}.
const { chromium } = require('playwright')
const [shotId, stageId] = process.argv.slice(2)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
;(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: false, args: ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] })
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  page.on('console', (m) => { if (m.type() === 'error') console.error('page:', m.text()) })
  await page.goto(`http://127.0.0.1:1420/?token=e28&port=8792#clay/shot/${shotId}`)
  await page.waitForFunction(() => !!window.__loom2Stage, null, { timeout: 90000 })
  await page.evaluate(async (id) => { await window.__loom2Stage.open(id) }, stageId)
  await page.locator('canvas.stage-canvas').first().waitFor({ timeout: 60000 })
  await sleep(4000)
  // Make the final shot… in place: the dialog's OK, then wait for the passes to be on disk
  const made = page.evaluate(async () => { const m = await import('/src/suites/stage/finalShot.ts'); await m.useFinals.getState().load(); const f = await m.useFinals.getState().make(16); return f ? f.id : null })
  const ok = page.locator('.modal button.primary').first()
  await ok.waitFor({ timeout: 60000 })
  console.error('dialog:', (await page.locator('.modal').first().innerText()).slice(0, 600).replace(/\n+/g, ' | '))
  await ok.click()
  const fid = await made
  if (!fid) throw new Error('the final was not made again')
  await sleep(1500)
  const layers = await page.evaluate(async (id) => {
    const m = await import('/src/suites/stage/finalShot.ts'); await m.useFinals.getState().load()
    const f = m.useFinals.getState().finals.find((x) => x.id === id)
    await m.useFinals.getState().plate(id)
    return f.layers.map((l) => ({ id: l.id, status: l.status, method: l.method }))
  }, fid)
  await sleep(2000)
  console.log(JSON.stringify({ final_id: fid, layers }))
  await browser.close()
})().catch((e) => { console.error(e); process.exit(1) })
