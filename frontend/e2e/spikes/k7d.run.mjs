// K7d (proto03 17) — the crowd rig's browser half (engine/spikes/k7d_rig.py runs it, with Vite on 1420 and the rig's orchestrator on 8792),
// in a visible Edge while no engine job runs (rule 10: the page's WebGL and the engine take turns). One step:
//   bake <out> <pid>       the place picked in the Story store; its fitted set baked by the set builder's own bakeSet()
//   final <out> <stage>    the scene opened, its range 0–120; the final made (every layer's passes, the Crowd view layer's alone on grey) and
//                          its plate (the built set) rendered in the page; prints the final's id
//   node e2e/spikes/k7d.run.mjs <step> <out> <id>   (from frontend/)
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const [step, out, id] = process.argv.slice(2)
const URL = 'http://127.0.0.1:1420/?token=e28&port=8792'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (m) => console.error(`${new Date().toISOString().slice(11, 19)} driver: ${m}`)

mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'msedge', headless: false, args: ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] })
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
page.on('console', (m) => { if (m.type() === 'error') console.error('page:', m.text()) })
const res = {}
try {
  await page.goto(URL)
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 60_000 })
  await sleep(4000)
  await page.evaluate(async () => { const m = await import('/src/suites/story/storyStore.ts'); await m.useStory.getState().loadProfiles() })
  const t0 = Date.now()
  if (step === 'bake') {
    res.ok = await page.evaluate(async (pid) => {
      const s = await import('/src/suites/story/storyStore.ts')
      s.useStory.getState().selectProfile(pid)
      const b = await import('/src/suites/story/setBuilder.ts')
      return b.bakeSet()
    }, id)
  } else if (step === 'final') {
    await page.evaluate(async (sid) => { const s = await import('/src/suites/stage/stageStore.ts'); await s.st().open(sid) }, id)
    await sleep(6000)                                                                      // the set's faces and the passers' shells arrive
    res.final_id = await page.evaluate(async () => {
      const s = await import('/src/suites/stage/stageStore.ts')
      const f = await import('/src/suites/stage/finalShot.ts')
      const st = s.st()
      st.setRange(0, 120)
      st.setFrame(0)
      await st.flush()
      const fin = await f.makeFinal({ rate: 16, name: 'K7d crowd', plate: null, onProgress: (d, t, what) => { if (d % 40 === 0) console.error(`${d}/${t} ${what}`) } })
      await f.useFinals.getState().load()
      await f.useFinals.getState().plate(fin.id)
      return fin.id
    })
  }
  res.seconds = Math.round((Date.now() - t0) / 1000)
  await page.screenshot({ path: join(out, `browser_${step}.png`) })
  log(`${step}: ${JSON.stringify(res)}`)
} finally {
  await browser.close()
}
console.log(JSON.stringify(res))
