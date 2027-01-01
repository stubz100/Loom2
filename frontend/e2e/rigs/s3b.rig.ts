// S3b (D315, .docs/proto05/21): what the two shots' clay gives their clips to follow, for each model that follows it, and where everybody's joints are in
// it. Driven by scripts/s3b_follow_rig.py; it draws on the processor and starts no job.
import { writeFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { api, appUrl, expect, test } from '../fixtures'

const out = process.env.RIG_OUT!, shot = (page: Page, name: string) => page.screenshot({ path: `${out}/${name}.png` })
type Shot = { id: string; name: string; scene: string | null; time: { fps: number; frames: number; moments: { keyframe: string }[] } }
type Obj = { id: string; kind: string; name: string }
type Hook = { setFrame(f: number): void; sampleAt(f: number): Promise<{ cameras: { id: string }[]; active_camera: string } | null>; state(): { current: { id: string; objects: Obj[]; cameras: { id: string }[]; active_camera: string } | null }
  renderers(): Promise<{ passRenderer: (cam: unknown, w: number, h: number) => Promise<{ keypoints: unknown }> }> }

async function open(page: Page) {
  page.setDefaultTimeout(20_000)
  await page.setViewportSize({ width: 1680, height: 1050 })
  await page.goto(appUrl({ next: '1' })); await expect(page.locator('.frame.st')).toBeVisible()
  const lic = page.getByTestId('licence-prompt')
  if (await lic.waitFor({ timeout: 1_500 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
  await page.locator('.st-rooms button', { hasText: 'Shot' }).click()
}
const middle = (page: Page, n: string) => page.getByRole('group', { name: 'what the middle shows' }).getByRole('button', { name: n }).click()

test('s3b draw: what the clips follow, drawn by the form, and the joints in it', async ({ page }) => {
  test.setTimeout(1_200_000)
  await open(page)
  const order = (await api<{ board: { order: string[] } }>('GET', '/board')).board.order, shots = (await api<{ shots: Shot[] }>('GET', '/board/shots')).shots
  for (const name of (process.env.RIG_SHOTS ?? 'still above').split(' ')) {
    const s = shots.find((x) => (x.name === 'Above') === (name === 'above') && x.scene)!
    await page.locator('.st-strip .st-tile').nth(order.indexOf(s.time.moments[0].keyframe)).click(); await page.waitForTimeout(1_200)
    await middle(page, 'clay')
    await expect(page.locator('.st-clay .stage-host')).toBeVisible({ timeout: 30_000 }); await page.waitForTimeout(9_000)
    // ---- where everybody is, in the two shapes the models read it in
    for (const [tag, w, h, fps, n, each] of [['wan', 832, 480, 16, 81, 8], ['ltx', 1024, 576, 24, 121, 12]] as const) {
      const frames = await page.evaluate(async ({ w, h, n, each, step }) => {
        const k = (window as unknown as { __loom2Stage: Hook }).__loom2Stage, all: Record<string, unknown> = {}
        for (let i = 0; i < n; i += each) {
          k.setFrame(Math.round(i * step)); await new Promise((ok) => setTimeout(ok, 400))
          const d = (await k.sampleAt(Math.round(i * step)))!, cam = d.cameras.find((c) => c.id === d.active_camera) ?? d.cameras[0]      // the camera where it is then
          all[i] = (await (await k.renderers()).passRenderer(cam, w, h)).keypoints
        }
        return { of: k.state().current!.id, who: k.state().current!.objects.filter((o) => o.kind === 'mannequin').map((o) => o.name), all }
      }, { w, h, n, each, step: s.time.fps / fps })
      expect(frames.of).toBe(s.scene)
      writeFileSync(`${out}/points_${name}_${tag}.json`, JSON.stringify({ w, h, fps, ...frames }))
    }
    // ---- what each model follows, drawn by the form's own button
    await page.locator('.st-side .tabs2 button', { hasText: /^shot$/i }).click()
    await page.getByTestId('shot-clay').getByRole('button', { name: 'A clip from its movement' }).click()
    const form = page.getByTestId('clip-form'), fold = form.locator('[data-fold="clip-drawn"]'); await expect(form).toHaveAttribute('data-way', 'clay')
    const cards = form.getByRole('group', { name: 'the model that makes the clip' })
    await fold.locator('summary').click()
    // a shot keeps one drawing of its depth and one of its poses: the depth for LTX takes the place of the one for Wan, so what is drawn last is made first
    for (const [follows, model, tag] of [['its poses', /^Fun Control/, 'pose_wan'], ['its depth', /^Fun Control/, 'depth_wan'], ['its depth', /^LTX(?!-)/, 'depth_ltx']] as const) {
      if (process.env.RIG_DRAW && !process.env.RIG_DRAW.split(' ').includes(tag)) continue
      await form.getByRole('button', { name: follows }).click(); await page.waitForTimeout(700)
      await cards.getByRole('button', { name: model }).click(); await page.waitForTimeout(1_200)
      const now = fold.getByText('As the clay moves now.'), t0 = Date.now()
      if (!(await now.isVisible())) { await fold.getByRole('button', { name: 'Draw the clay for it' }).click(); await expect(now).toBeVisible({ timeout: 330_000 }) }
      await page.waitForTimeout(1_500); await shot(page, `form_${name}_${tag}`)
      console.log(name, tag, `${Math.round((Date.now() - t0) / 1000)} s`, await fold.locator('video').getAttribute('src'), '|', await form.getByTestId('clip-runs').textContent())
    }
  }
})

test('s3b clay: the clay of both shots as a film', async ({ page }) => {
  test.setTimeout(1_200_000)
  await open(page)
  const order = (await api<{ board: { order: string[] } }>('GET', '/board')).board.order, shots = (await api<{ shots: Shot[] }>('GET', '/board/shots')).shots
  for (const name of (process.env.RIG_SHOTS ?? 'still above').split(' ')) {
    const s = shots.find((x) => (x.name === 'Above') === (name === 'above') && x.scene)!
    await page.locator('.st-strip .st-tile').nth(order.indexOf(s.time.moments[0].keyframe)).click(); await page.waitForTimeout(1_200)
    await middle(page, 'clay')
    await expect(page.locator('.st-clay .stage-host')).toBeVisible({ timeout: 30_000 }); await page.waitForTimeout(9_000)
    await page.locator('.st-side .tabs2 button', { hasText: /^shot$/i }).click()
    const its = async () => (await api<{ shots: (Shot & { recorded: { clip_id: string } | null })[] }>('GET', '/board/shots')).shots.find((x) => x.id === s.id)!.recorded?.clip_id ?? null, was = await its(), t0 = Date.now()
    await page.getByTestId('shot-clay').getByRole('combobox').first().selectOption('480')
    await page.getByTestId('shot-clay').getByRole('button', { name: 'Record the clay' }).click()
    await expect.poll(its, { timeout: 500_000 }).not.toBe(was)
    writeFileSync(`${out}/clay_${name}.txt`, (await its())!); console.log(name, 'recorded in', Math.round((Date.now() - t0) / 1000), 's')
  }
})
