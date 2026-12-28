// KY7 rig (D278): Clip from references through the app — a shot's Draft started from its tile, the pictures picked in the Bin, the words written,
// Render the stale. Driven by scripts/ky7_rig.py.
import { writeFileSync } from 'node:fs'
import { api, expect, openShell, test } from '../fixtures'

type Plan = { before: string[]; shot: string; pics: string[]; words: string; seed: number }
type Node = { id: string; kind: string; takes: { outputs: Record<string, { clip_id?: string }> }[] }
test('KY7: Clip from references on the GPU', async ({ page }) => {
  const out = process.env.RIG_OUT!, plan = JSON.parse(process.env.RIG_PLAN!) as Plan
  await openShell(page, `clay/shot/${plan.shot}/draft`)
  const lic = page.getByTestId('licence-prompt')
  if (await lic.waitFor({ timeout: 5_000 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
  const tile = page.locator('[data-starter="from_references"]')
  await expect(tile.locator('.d-starter-go')).toBeEnabled({ timeout: 60_000 })
  await page.screenshot({ path: `${out}/ui_tiles.png` })
  await tile.locator('.d-starter-go').click()
  const insp = page.locator('[data-testid="draft-inspector"]'), refs = insp.locator('[data-testid="clip-references"]'), runs = insp.locator('[data-testid="draft-runs"]')
  await expect(refs).toBeVisible({ timeout: 30_000 })
  for (const [i, id] of plan.pics.entries()) {
    await refs.locator('button', { hasText: 'From the Bin' }).click()
    if (!i) await page.locator('[data-testid="bin-drawer-homes"] .b-node[data-path="imports"] .b-open').click()
    await page.locator(`.b-drawer .bin-grid .w-tile[data-id="${id}"] .b-corner`).click()
    await expect(refs.locator('.d-ref')).toHaveCount(i + 1, { timeout: 30_000 })
  }
  const set = async (key: string, value: string) => { const f = insp.locator(`[data-prop="${key}"]`); await f.fill(value); await f.blur() }
  await set('prompt_text', plan.words); await set('seed', String(plan.seed))
  await expect(runs).toContainText('H3 references: 124 frames at 24 fps (5.2 s) · 864×480 · 4 steps', { timeout: 30_000 })
  await expect(insp.locator('[data-testid="draft-words"]')).toContainText(plan.words)
  await page.waitForTimeout(1_500)
  await page.screenshot({ path: `${out}/ui_node.png` })
  await page.locator('[data-testid="draft-foot"] button', { hasText: 'Render the stale' }).click()
  const clip = page.locator('[data-testid="draft-stack"] .d-item[data-id="clip"]')
  await expect.poll(async () => {
    const bad = (await api<{ items: { id: string; status: string; error: string | null }[] }>('GET', '/jobs')).items.find((j) => j.status === 'failed' && !plan.before.includes(j.id))
    if (bad) throw new Error(`the clip: ${bad.error}`)
    return clip.getAttribute('data-state')
  }, { timeout: 15 * 60_000, intervals: [1_000] }).toBe('done')
  const gid = (await api<{ versions: { draft_graph_id: string }[] }>('GET', `/story/shots/${plan.shot}`)).versions[0].draft_graph_id
  const node = (await api<{ nodes: Node[] }>('GET', `/graphs/${gid}`)).nodes.find((n) => n.id === 'clip')!
  writeFileSync(`${out}/browser.json`, JSON.stringify({ graph: gid, runs: await runs.locator('.d-runs').textContent(), words: await insp.locator('[data-testid="draft-words"]').textContent(), clip: node.takes[node.takes.length - 1].outputs.out.clip_id }, null, 1))
  await expect(page.locator('[data-testid="draft-video"]')).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(2_500)
  await page.screenshot({ path: `${out}/ui_made.png` })
})
