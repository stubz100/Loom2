// 2f rig (D295, .docs/proto05/11-the-cast.md §3): the trial's eight arrangements, each kept as one of its own, and the clay behind a new picture
// asked for in the new version's own form. Every picture is left waiting in the queue (`stage`): nothing runs on the card while the browser draws.
// Driven by scripts/w2f_clay_rig.py prepare.
import { writeFileSync } from 'node:fs'
import { api, appUrl, expect, openShell, test } from '../fixtures'

type Fig = { pose: string; pos: number[]; yaw: number }
type Shot = { n: number; name: string; words: string; place: string; out: string[]; cam: { pos: number[]; target: number[]; focal_mm: number }; a: Fig | null; b: Fig | null; pump: { pos: number[]; yaw: number } | null }
type Plan = { shot: string; stage: string; a: string; b: string; pump: string; seed: number; tail: string; a_name: string; shots: Shot[]; again: Shot; alone: { key: string; turn: 'behind' | 'side'; words: string; place: string; out: string[] }[] }
type Obj = { id: string; kind: string; profile_id: string | null; visible: boolean; transform: { pos: number[]; rot: number[]; scale: number[] } }
type Doc = { id: string; name: string; revision: number; objects: Obj[]; cameras: Record<string, unknown>[] }
type Hook = { apply(f: (d: Doc) => Doc, label: string): void; applyPose(id: string, p: string): void; state(): { current: Doc | null } }

const plan = JSON.parse(process.env.RIG_PLAN ?? '{}') as Plan, out = process.env.RIG_OUT!

test('w2f arrange: the trial’s eight, one arrangement each', async ({ page }) => {
  await openShell(page, `clay/shot/${plan.shot}`)
  const lic = page.getByTestId('licence-prompt')
  if (await lic.waitFor({ timeout: 4_000 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
  await page.evaluate((id) => { location.hash = `#shots/${id}/clay` }, plan.shot)
  await expect(page.locator('canvas.stage-canvas')).toBeVisible({ timeout: 120_000 })
  await expect.poll(() => page.evaluate(() => (window as unknown as { __loom2Stage: Hook }).__loom2Stage.state().current?.objects.length ?? 0), { timeout: 60_000 }).toBeGreaterThan(3)
  const made: Record<string, string> = {}
  for (const s of plan.shots) {
    const doc = await page.evaluate(([s, plan]) => {
      const h = (window as unknown as { __loom2Stage: Hook }).__loom2Stage, of = (pid: string) => h.state().current!.objects.find((o) => o.profile_id === pid)!
      const place = (o: Obj): Obj => {
        const f = o.profile_id === plan.a ? s.a : o.profile_id === plan.b ? s.b : o.profile_id === plan.pump ? s.pump : null
        return f ? { ...o, visible: true, transform: { ...o.transform, pos: f.pos, rot: [0, f.yaw, 0] } } : { ...o, visible: false }
      }
      h.apply((d) => ({ ...d, objects: d.objects.map(place) }), 'w2f')
      if (s.a) h.applyPose(of(plan.a).id, s.a.pose)
      if (s.b) h.applyPose(of(plan.b).id, s.b.pose)
      return JSON.parse(JSON.stringify(h.state().current)) as Doc
    }, [s, plan] as const)
    const st = await api<Doc>('POST', '/stages', { name: `Keyframe ${s.n}` })
    await api('PUT', `/stages/${st.id}`, { ...st, objects: doc.objects.filter((o) => o.visible), cameras: [{ ...doc.cameras[0], id: 'cam_1', name: s.name, ...s.cam }], active_camera: 'cam_1' })
    made[s.n] = st.id
  }
  writeFileSync(`${out}/arranged.json`, JSON.stringify(made, null, 1))
})

test('w2f prepare: every picture asked for in the form, left waiting', async ({ page }) => {
  await page.route('**/jobs', async (r) => { if (r.request().method() !== 'POST') return r.continue(); await r.continue({ postData: JSON.stringify({ ...r.request().postDataJSON(), stage: true }) }) })
  await page.goto(appUrl({ next: '1' }))
  await expect(page.locator('.frame.st')).toBeVisible()
  const lic = page.getByTestId('licence-prompt')
  if (await lic.waitFor({ timeout: 3_000 }).then(() => true, () => false)) await lic.getByRole('button', { name: 'Later' }).click()
  const form = page.getByTestId('clay-form'), who = page.getByTestId('clay-who'), words = page.locator('#st-words'), jobs: Record<string, { job: string; who: string; clicked: string[] }> = {}
  const panel = (p: Record<string, unknown>) => page.evaluate((x) => (window as unknown as { __loom2Generate: { getState(): { set(p: unknown): void } } }).__loom2Generate.getState().set(x), p)
  const base = { model_id: 'flux2-dev-fp8mixed', turbo: true, seed_mode: 'fixed', seed: plan.seed, count: 1, tier: 'custom' }
  const make = async (key: string, clicked: string[]) => {
    const [r] = await Promise.all([page.waitForResponse((x) => x.url().endsWith('/jobs') && x.request().method() === 'POST', { timeout: 120_000 }), page.locator('.st-make button.primary').click()])
    expect(r.status(), await r.text()).toBe(200)
    jobs[key] = { job: ((await r.json()) as { jobs: { id: string }[] }).jobs[0].id, who: (await who.textContent()) ?? '', clicked }
    writeFileSync(`${out}/prepared.json`, JSON.stringify(jobs, null, 1))
  }
  /** The words, the place's own picture, and which of their pictures stay out: by the form's click for who is turned away, else tile by tile. */
  const say = async (s: { words: string; place: string; out: string[] }, faces: boolean): Promise<string[]> => {
    const clicked: string[] = []
    await words.fill(''); await expect(page.locator('.st-with')).toHaveCount(0)                 // what was left out for the last one is forgotten
    await words.fill(s.words); await expect(page.locator('.st-with').first()).toBeVisible(); await page.waitForTimeout(400)
    const offer = form.locator('button', { hasText: 'face pictures out' })
    if (faces) while (await offer.count()) { clicked.push((await offer.first().textContent())!); await offer.first().click(); await page.waitForTimeout(150) }
    for (const id of s.out) { await page.locator(`.st-with-one.goes[data-id="${id}"]`).click(); await expect(page.locator(`.st-with-one.out[data-id="${id}"]`)).toBeVisible(); clicked.push(`left out ${id}`) }
    return clicked
  }
  await page.locator('#st-part-clay .st-part-head').click(); await page.locator('#st-part-clay button', { hasText: 'Put clay behind it' }).click()             // D298: a part of the band
  for (const [s, key] of [...plan.shots.map((x) => [x, String(x.n)] as const), [plan.again, 'again'] as const]) {
    await panel({ ...base, width: 1280, height: 720, refs: [{ asset_id: s.place, note: 'the bookshop they are in' }] })
    await form.locator('#st-clay-which').selectOption({ label: `Keyframe ${s.n}` })
    await expect(form.locator('img.st-clay-pic:not(.old)')).toBeVisible({ timeout: 60_000 })
    await expect(who).not.toHaveText('nobody', { timeout: 60_000 })
    const clicked = await say(s, key !== 'again')
    await expect(form.locator('button', { hasText: /^Name / })).toHaveCount(0)
    await form.locator('.segmented button', { hasText: 'guide' }).click()
    if (s.n === 1) { await expect(form.locator('.st-as-sent .st-words')).toContainText('Image 1'); await page.waitForTimeout(600); await page.screenshot({ path: `${out}/ui_form.png` }) }
    await make(key === 'again' ? '3_C_all' : `${key}_C`, clicked)
    if (key === 'again') continue
    await form.locator('.segmented button', { hasText: 'Painted over' }).click()
    await make(`${key}_D`, clicked)
    await form.locator('.segmented button', { hasText: 'guide' }).click()
  }
  // her clay alone, turned in the Cast
  await page.locator('.st-over .segmented button', { hasText: 'Cast' }).click()
  await page.locator('.st-member', { hasText: plan.a_name }).click()
  const part = page.locator('.st-cast-part[aria-label="clay"]')
  await part.locator('button', { hasText: 'Show' }).click()
  await expect(part.locator('.st-around')).toHaveAttribute('data-state', 'there', { timeout: 60_000 })
  for (const x of plan.alone) {
    await part.locator(`button[aria-label*="Clay from ${x.turn === 'side' ? 'the side' : 'behind'}"]`).click()
    await page.waitForTimeout(400)
    await page.screenshot({ path: `${out}/ui_${x.key}.png` })
    await part.locator('button', { hasText: 'Behind a new picture' }).click()
    await expect(form.locator('.st-around')).toHaveAttribute('data-state', 'there', { timeout: 60_000 })
    await panel({ ...base, width: 832, height: 1024, refs: [{ asset_id: x.place, note: 'the bookshop' }] })
    await expect(who).toContainText(x.turn === 'side' ? 'from the side' : 'from behind', { timeout: 60_000 })
    await make(x.key, await say(x, true))
  }
})
