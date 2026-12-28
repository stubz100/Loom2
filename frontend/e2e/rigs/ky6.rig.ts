// KY6 rig (D278): a shot's three keys held by H3, through the app — the keys taken in Clay, their drawn pictures given from the Bin, From keys on
// the Shot keys lane, H3 picked on the clip node, Render the stale. Driven by scripts/ky6_rig.py.
import { writeFileSync } from 'node:fs'
import { api, expect, openShell, test } from '../fixtures'

type Plan = { before: string[]; shot: string; pics: string[]; at: number[]; words: string; seed: number; size: [number, number] }
type Version = { id: string; draft_graph_id: string | null; keys: { id: string; frame: number; picture: string | null }[] }
type Node = { id: string; kind: string; takes: { outputs: Record<string, { clip_id?: string }> }[] }
test('KY6: From keys on H3 on the GPU', async ({ page }) => {
  const out = process.env.RIG_OUT!, plan = JSON.parse(process.env.RIG_PLAN!) as Plan
  const version = async () => (await api<{ versions: Version[] }>('GET', `/story/shots/${plan.shot}`)).versions[0]
  await openShell(page, `shots/${plan.shot}/clay`)
  const lic = page.getByTestId('licence-prompt')
  if (await lic.waitFor({ timeout: 5_000 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
  await expect(page.locator('canvas.stage-canvas')).toBeVisible({ timeout: 120_000 })
  const tl = page.locator('.stage-timeline')
  for (const [i, f] of plan.at.entries()) {
    await tl.locator('.frame-field').fill(String(f)); await tl.locator('.frame-field').dispatchEvent('change')
    await tl.locator('button', { hasText: /^Shot key$/ }).click()
    await expect.poll(async () => (await version()).keys.length, { timeout: 60_000 }).toBe(i + 1)
  }
  const v = await version()
  for (const [i, f] of plan.at.entries()) await api('POST', `/story/shots/${plan.shot}/versions/${v.id}/keys/${v.keys.find((k) => k.frame === f)!.id}/picture`, { asset_id: plan.pics[i], from_bin: true })
  await expect.poll(async () => (await version()).keys.map((k) => k.picture), { timeout: 30_000 }).toEqual(plan.pics)
  await page.waitForTimeout(2_000)
  await page.screenshot({ path: `${out}/ui_keys.png` })
  await tl.locator(`.tl-row[data-row="shk:${plan.shot}"] .tl-label`).click({ button: 'right' })
  await page.locator('.ctx-menu button.item', { hasText: /^From keys$/ }).click()
  await expect.poll(async () => (await version()).draft_graph_id, { timeout: 60_000 }).toBeTruthy()
  const gid = (await version()).draft_graph_id!
  const clip = page.locator('[data-testid="draft-stack"] .d-item[data-id="clip"]')
  await clip.click()
  const insp = page.locator('[data-testid="draft-inspector"]'), runs = insp.locator('[data-testid="draft-runs"]')
  const set = async (key: string, value: string) => { const f = insp.locator(`[data-prop="${key}"]`); await f.fill(value); await f.blur() }
  await expect(insp.locator('[data-prop="model_id"] option:checked')).toHaveText(/^LTX · /)                 // what From keys starts with
  await insp.locator('[data-prop="model_id"]').selectOption({ label: (await insp.locator('[data-prop="model_id"] option', { hasText: /^H3 · / }).textContent())! })
  await set('prompt_text', plan.words); await set('width', String(plan.size[0])); await set('height', String(plan.size[1])); await set('seeds', String(plan.seed))
  await expect(runs).toContainText('H3: 124 frames at 24 fps', { timeout: 30_000 })
  await expect(runs).toContainText('1024×576')
  await page.screenshot({ path: `${out}/ui_node.png` })
  await page.locator('[data-testid="draft-foot"] button', { hasText: 'Render the stale' }).click()
  await expect.poll(async () => {
    const bad = (await api<{ items: { id: string; status: string; error: string | null }[] }>('GET', '/jobs')).items.find((j) => j.status === 'failed' && !plan.before.includes(j.id))
    if (bad) throw new Error(`the clip: ${bad.error}`)
    return clip.getAttribute('data-state')
  }, { timeout: 15 * 60_000, intervals: [1_000] }).toBe('done')
  const node = (await api<{ nodes: Node[] }>('GET', `/graphs/${gid}`)).nodes.find((n) => n.id === 'clip')!
  writeFileSync(`${out}/browser.json`, JSON.stringify({ graph: gid, runs: (await runs.locator('.d-runs').textContent()), clip: node.takes[node.takes.length - 1].outputs.out.clip_id }, null, 1))
  await clip.click()
  await expect(page.locator('[data-testid="draft-video"]')).toBeVisible({ timeout: 30_000 })
  await page.waitForTimeout(2_500)
  await page.screenshot({ path: `${out}/ui_made.png` })
})
