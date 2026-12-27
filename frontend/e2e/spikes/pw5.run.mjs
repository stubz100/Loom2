// PW5's spike views (E-W1, E-W2; D274): renders the jobs in <out>/shots.json — [{tag, path, w, h, fov, unlit?, unit?, alpha?, turn?, shots}] —
// through spikes.html#pw5 in Edge (Vite dev on 127.0.0.1:1420) and writes <out>/views/<tag>_<shot>.png and views.json.
//   node e2e/spikes/pw5.run.mjs ew1        (from frontend/; the argument is the folder under engine/spikes/out). The engine idle: rule 10.
import { chromium } from '@playwright/test'
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const outDir = join(repo, 'engine', 'spikes', 'out', process.argv[2] || 'ew1')
const jobs = JSON.parse(readFileSync(join(outDir, process.argv[3] || 'shots.json'), 'utf-8'))
const pub = join(repo, 'frontend', 'public', 'spikes', 'pw5')
mkdirSync(pub, { recursive: true })
mkdirSync(join(outDir, 'views'), { recursive: true })

const browser = await chromium.launch({ channel: 'msedge', headless: true })
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } })
page.on('pageerror', (e) => console.log('pageerror', e.message))
await page.goto('http://127.0.0.1:1420/spikes.html#pw5')
await page.waitForFunction(() => window.__pw5Ready, null, { timeout: 60_000 })
const summary = {}
for (const { path, ...job } of jobs) {
  const file = join(pub, `${job.tag}.glb`)
  copyFileSync(path, file)
  try {
    const r = await page.evaluate((j) => window.__pw5Job(j), { ...job, url: `/spikes/pw5/${job.tag}.glb?${Date.now()}` })
    for (const [k, url] of Object.entries(r.views)) writeFileSync(join(outDir, 'views', `${job.tag}_${k}.png`), Buffer.from(url.split(',')[1], 'base64'))
    summary[job.tag] = { faces: r.faces, size: r.size }
    console.log(`${job.tag}: ${r.faces} triangles, ${Object.keys(r.views).length} views`)
  } catch (e) {
    summary[job.tag] = { error: String(e).slice(0, 300) }
    console.log(`${job.tag}: ERROR ${String(e).slice(0, 300)}`)
  }
  rmSync(file)
}
await browser.close()
writeFileSync(join(outDir, 'views', 'views.json'), JSON.stringify(summary, null, 1))
